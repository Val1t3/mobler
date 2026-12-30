import { useEffect, useRef, useState } from 'react'
import { generatedScene } from '@/domain/generated-scene'
import { atOrigin, type Outline } from '@/domain/geometry/outline'
import { estimatedOutline, measurementFields, type Measurement, type MeasurementField, type PhotoAnalysis } from '@/domain/photo-room'
import { RoomDraftSchema, rectangleOutline, roomSize, type RoomDraft } from '@/domain/room'
import type { Scene } from '@/domain/scene'
import { useLayoutStore } from '@/store/layout-store'
import { photoData, type PreparedPhoto } from './photo-files'
import { analyzePhotos, generateRoom } from './photo-room-api'

/** Where the user stands between their photos and the finished room. */
export type PhotoRoomStep =
  | { type: 'photos'; error?: string }
  | { type: 'analyzing' }
  | { type: 'shape'; analysis: PhotoAnalysis; error?: string }
  | { type: 'measurements'; analysis: PhotoAnalysis; fields: readonly MeasurementField[]; error?: string }
  | { type: 'generating' }

/** A step where the user fills in a form, and that can show why the call after it failed. */
type FormStep = Exclude<PhotoRoomStep, { type: 'analyzing' | 'generating' }>

/** The shape of the room: as Claude saw it (undefined if it made no sense), and as the user left it. */
export interface PhotoRoomShape {
  estimate: Outline | undefined
  outline: Outline
}

export interface PhotoRoom {
  step: PhotoRoomStep
  /** Undefined before the first analysis. */
  shape: PhotoRoomShape | undefined
  reshape: (outline: Outline) => void
  /** First call to Claude, then the user confirms the shape of the room. */
  analyze: (room: RoomDraft, photos: readonly PreparedPhoto[]) => Promise<void>
  /** The shape is right: asks for the measurements, or goes straight to the second call if there are none. */
  confirmShape: (room: RoomDraft, photos: readonly PreparedPhoto[], analysis: PhotoAnalysis) => Promise<void>
  /** Second call to Claude, then the room is added and shown. */
  generate: (room: RoomDraft, photos: readonly PreparedPhoto[], analysis: PhotoAnalysis, measurements: readonly Measurement[]) => Promise<void>
  /** Stops the call in progress and goes back to the step before it. */
  cancel: () => void
  /** Goes back from the measurements to the shape, and from the shape to the photos. */
  back: () => void
}

/**
 * The steps of a room built from photos. It is the draft of a form: nothing reaches the store before
 * the end. `onDone` is called once the new scene is in place.
 */
export function usePhotoRoom(onDone: (scene: Scene) => void): PhotoRoom {
  const [step, setStep] = useState<PhotoRoomStep>({ type: 'photos' })
  const [shape, setShape] = useState<PhotoRoomShape>()
  const callRef = useRef<AbortController | null>(null)
  useEffect(() => () => callRef.current?.abort(), [])

  /** Runs a call to Claude; `previous` is the step to come back to if it fails or is cancelled. */
  const run = async <T>(previous: FormStep, call: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> => {
    const controller = new AbortController()
    callRef.current = controller
    try {
      const answer = await call(controller.signal)
      if (!controller.signal.aborted) return answer
      setStep(previous)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setStep(controller.signal.aborted ? previous : { ...previous, error: message })
    }
    return undefined
  }

  const generate: PhotoRoom['generate'] = async (draft, photos, analysis, measurements) => {
    if (!shape) return
    const { name, height } = RoomDraftSchema.parse(draft)
    const fields = measurementFields(analysis)
    const previous: FormStep = fields.length > 0 ? { type: 'measurements', analysis, fields } : { type: 'shape', analysis }
    setStep({ type: 'generating' })
    // The user may have pulled a corner past the top or the left of the room.
    const outline = atOrigin(shape.outline)
    const request = { room: { ...roomSize({ outline }), height }, photos: photos.map(toRequestPhoto), outline, analysis, measurements: [...measurements] }
    const generated = await run(previous, (signal) => generateRoom(request, signal))
    if (!generated) return
    const error = useLayoutStore.getState().importRooms({ version: 3, ...generatedScene({ name, height, outline }, generated, measurements) })
    if (error) return setStep({ ...previous, error })
    onDone(useLayoutStore.getState().scene)
  }

  const analyze: PhotoRoom['analyze'] = async (draft, photos) => {
    const room = RoomDraftSchema.safeParse(draft)
    if (!room.success) return setStep({ type: 'photos', error: room.error.issues[0]?.message })
    setStep({ type: 'analyzing' })
    const { length, width, height } = room.data
    const request = { room: { length, width, height }, photos: photos.map(toRequestPhoto) }
    const analysis = await run({ type: 'photos' }, (signal) => analyzePhotos(request, signal))
    if (!analysis) return
    const estimate = estimatedOutline(analysis.shape, room.data)
    setShape({ estimate, outline: estimate ?? rectangleOutline(length, width) })
    setStep({ type: 'shape', analysis })
  }

  return {
    step,
    shape,
    reshape: (outline) => setShape((current) => current && { ...current, outline }),
    analyze,
    confirmShape: async (draft, photos, analysis) => {
      const fields = measurementFields(analysis)
      if (fields.length === 0) return generate(draft, photos, analysis, [])
      setStep({ type: 'measurements', analysis, fields })
    },
    generate,
    cancel: () => callRef.current?.abort(),
    back: () => setStep((current) => (current.type === 'measurements' ? { type: 'shape', analysis: current.analysis } : { type: 'photos' })),
  }
}

const toRequestPhoto = (photo: PreparedPhoto) => ({ mediaType: 'image/jpeg' as const, data: photoData(photo) })
