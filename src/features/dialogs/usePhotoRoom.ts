import { useState } from 'react'
import { generatedScene, type GeneratedScene } from '@/domain/generated-scene'
import { atOrigin, type Outline } from '@/domain/geometry/outline'
import { LOOKS_BATCH, withLooks, type LooksAnswer, type PieceToDetail } from '@/domain/photo-furniture'
import {
  catalogEntries,
  estimatedOutline,
  furnitureItems,
  measurementFields,
  ownedFurniture,
  ownedItems,
  proposedMatches,
  type Measurement,
  type MeasurementField,
  type Photo,
  type PhotoAnalysis,
} from '@/domain/photo-room'
import { RoomDraftSchema, rectangleOutline, roomSize, type RoomDraft } from '@/domain/room'
import type { Scene } from '@/domain/scene'
import { useLayoutStore } from '@/store/layout-store'
import { analyzePhotos, detailFurniture, generateRoom } from './claude-api'
import { toRequestPhoto, type PreparedPhoto } from './photo-files'
import { useClaudeCall } from './useClaudeCall'

/** Where the user stands between their photos and the finished room. */
export type PhotoRoomStep =
  | { type: 'photos'; error?: string }
  | { type: 'analyzing' }
  | { type: 'shape'; analysis: PhotoAnalysis; error?: string }
  | { type: 'furniture'; analysis: PhotoAnalysis; error?: string }
  | { type: 'measurements'; analysis: PhotoAnalysis; fields: readonly MeasurementField[]; error?: string }
  | { type: 'generating' }
  | { type: 'detailing'; progress: string }

/** A step where the user fills in a form, and that can show why the call after it failed. */
type FormStep = Exclude<PhotoRoomStep, { type: 'analyzing' | 'generating' | 'detailing' }>

/** The shape of the room: as Claude saw it (undefined if it made no sense), and as the user left it. */
export interface PhotoRoomShape {
  estimate: Outline | undefined
  outline: Outline
}

/** What became of the looks of the new furniture: how many pieces stay without one, and why if Claude failed. */
export interface DetailResult {
  simple: number
  error?: string
}

export interface PhotoRoom {
  step: PhotoRoomStep
  /** Undefined before the first analysis. */
  shape: PhotoRoomShape | undefined
  reshape: (outline: Outline) => void
  /** The catalog model of each piece the user already has, by item key: proposed by Claude, then up to the user. */
  matches: ReadonlyMap<string, string>
  match: (itemKey: string, modelId: string | undefined) => void
  /** The new furniture gets a detailed 3D look once the room is generated. */
  detailed: boolean
  setDetailed: (detailed: boolean) => void
  /** First call to Claude, then the user confirms the shape of the room. */
  analyze: (room: RoomDraft, photos: readonly PreparedPhoto[]) => Promise<void>
  /** The shape is right: goes on with the furniture the user already has, if they have any. */
  confirmShape: (room: RoomDraft, photos: readonly PreparedPhoto[], analysis: PhotoAnalysis) => Promise<void>
  /** The furniture is sorted out: asks for the measurements, or goes straight to the second call if there are none. */
  confirmFurniture: (room: RoomDraft, photos: readonly PreparedPhoto[], analysis: PhotoAnalysis) => Promise<void>
  /** Second call to Claude, then those that detail the new furniture; the room is added and shown whatever becomes of these. */
  generate: (room: RoomDraft, photos: readonly PreparedPhoto[], analysis: PhotoAnalysis, measurements: readonly Measurement[]) => Promise<void>
  /** Stops the call in progress and goes back to the step before it, or builds the room without the missing details. */
  cancel: () => void
  /** Goes back to the form before this one. */
  back: () => void
}

/** There is furniture to look for in the catalog, and a catalog to look in. */
const hasMatching = (analysis: PhotoAnalysis): boolean => furnitureItems(analysis).length > 0 && useLayoutStore.getState().models.length > 0

const beforeMeasurements = (analysis: PhotoAnalysis): FormStep => ({ type: hasMatching(analysis) ? 'furniture' : 'shape', analysis })

/** What Claude needs to find each new piece in the photos again. */
const piecesToDetail = (created: GeneratedScene['created'], { items }: PhotoAnalysis): PieceToDetail[] =>
  created.map(({ itemKey, model: { id, name, size, shape, seatDepth, returnSide } }) => {
    const item = items.find((i) => i.key === itemKey)
    return { id, name, size, shape, seatDepth, returnSide, description: item ? `${item.description} ${item.location}` : '' }
  })

/**
 * The steps of a room built from photos. It is the draft of a form: nothing reaches the store before
 * the end. `onDone` is called once the new scene is in place.
 */
export function usePhotoRoom(onDone: (scene: Scene, details: DetailResult) => void): PhotoRoom {
  const [step, setStep] = useState<PhotoRoomStep>({ type: 'photos' })
  const [shape, setShape] = useState<PhotoRoomShape>()
  const [matches, setMatches] = useState<ReadonlyMap<string, string>>(new Map())
  const [detailed, setDetailed] = useState(true)
  const { run: runCall, cancel } = useClaudeCall()

  /** The pieces the user already has, as they are in the catalog now. */
  const currentOwned = () => ownedFurniture(matches, useLayoutStore.getState().models)

  /** Runs a call to Claude; `previous` is the step to come back to if it fails or is cancelled. */
  const run = async <T>(previous: FormStep, call: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> => {
    const result = await runCall(call)
    if (result.type === 'done') return result.answer
    setStep(result.type === 'failed' ? { ...previous, error: result.error } : previous)
    return undefined
  }

  /**
   * Asks for the looks of the new furniture, a few pieces at a time. A call that fails or is cancelled ends it: what was
   * received before is kept.
   */
  const detail = async (created: GeneratedScene['created'], photos: readonly Photo[], analysis: PhotoAnalysis): Promise<DetailResult & { looks: LooksAnswer['pieces'] }> => {
    const pieces = piecesToDetail(created, analysis)
    const looks: LooksAnswer['pieces'] = []
    let error: string | undefined
    for (let k = 0; k < pieces.length; k += LOOKS_BATCH) {
      const batch = pieces.slice(k, k + LOOKS_BATCH)
      setStep({ type: 'detailing', progress: `${batch.length > 1 ? `Pieces ${k + 1} to ${k + batch.length}` : `Piece ${k + 1}`} of ${pieces.length}` })
      const result = await runCall((signal) => detailFurniture({ photos: [...photos], pieces: batch }, signal))
      if (result.type !== 'done') {
        error = result.type === 'failed' ? result.error : undefined
        break
      }
      looks.push(...result.answer.pieces)
    }
    const models = withLooks(created.map(({ model }) => model), { pieces: looks })
    return { looks, simple: models.filter((m) => !m.look).length, error }
  }

  const generate: PhotoRoom['generate'] = async (draft, photos, analysis, measurements) => {
    if (!shape) return
    const { name, height } = RoomDraftSchema.parse(draft)
    const owned = currentOwned()
    const fields = measurementFields(analysis, owned)
    const previous: FormStep = fields.length > 0 ? { type: 'measurements', analysis, fields } : beforeMeasurements(analysis)
    setStep({ type: 'generating' })
    // The user may have pulled a corner past the top or the left of the room.
    const outline = atOrigin(shape.outline)
    const request = { room: { ...roomSize({ outline }), height }, photos: photos.map(toRequestPhoto), outline, analysis, measurements: [...measurements], owned: ownedItems(owned) }
    const generated = await run(previous, (signal) => generateRoom(request, signal))
    if (!generated) return
    const { created, models, rooms } = generatedScene({ name, height, outline }, generated, measurements, owned)
    const { looks, ...details } = detailed ? await detail(created, request.photos, analysis) : { looks: [], simple: 0 }
    const { models: catalog, importRooms } = useLayoutStore.getState()
    // Another tab may have changed a piece the user has while Claude was working: the room takes it as it is now.
    const current = withLooks(models, { pieces: looks }).map((model) => catalog.find((m) => m.id === model.id) ?? model)
    const error = importRooms({ version: 3, models: current, rooms })
    if (error) return setStep({ ...previous, error })
    onDone(useLayoutStore.getState().scene, details)
  }

  const confirmFurniture: PhotoRoom['confirmFurniture'] = async (draft, photos, analysis) => {
    const fields = measurementFields(analysis, currentOwned())
    if (fields.length === 0) return generate(draft, photos, analysis, [])
    setStep({ type: 'measurements', analysis, fields })
  }

  const analyze: PhotoRoom['analyze'] = async (draft, photos) => {
    const room = RoomDraftSchema.safeParse(draft)
    if (!room.success) return setStep({ type: 'photos', error: room.error.issues[0]?.message })
    setStep({ type: 'analyzing' })
    const { length, width, height } = room.data
    const request = { room: { length, width, height }, photos: photos.map(toRequestPhoto), catalog: catalogEntries(useLayoutStore.getState().models) }
    const analysis = await run({ type: 'photos' }, (signal) => analyzePhotos(request, signal))
    if (!analysis) return
    const estimate = estimatedOutline(analysis.shape, room.data)
    setShape({ estimate, outline: estimate ?? rectangleOutline(length, width) })
    setMatches(proposedMatches(analysis, useLayoutStore.getState().models))
    setStep({ type: 'shape', analysis })
  }

  return {
    step,
    shape,
    reshape: (outline) => setShape((current) => current && { ...current, outline }),
    matches,
    match: (itemKey, modelId) =>
      setMatches((current) => new Map(modelId === undefined ? [...current].filter(([key]) => key !== itemKey) : [...current, [itemKey, modelId]])),
    detailed,
    setDetailed,
    analyze,
    confirmShape: async (draft, photos, analysis) => {
      if (!hasMatching(analysis)) return confirmFurniture(draft, photos, analysis)
      setStep({ type: 'furniture', analysis })
    },
    confirmFurniture,
    generate,
    cancel,
    back: () =>
      setStep((current) => {
        if (current.type === 'measurements') return beforeMeasurements(current.analysis)
        return current.type === 'furniture' ? { type: 'shape', analysis: current.analysis } : { type: 'photos' }
      }),
  }
}
