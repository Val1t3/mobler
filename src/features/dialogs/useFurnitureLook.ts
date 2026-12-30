import { useState } from 'react'
import type { Look } from '@/domain/furniture-look'
import { describedFurniture, type DescribedFurniture, type FurnitureRequest } from '@/domain/photo-furniture'
import { describeFurniture } from './claude-api'
import type { FormValues } from './furniture-form'
import { toRequestPhoto, type PreparedPhoto } from './photo-files'
import { useClaudeCall } from './useClaudeCall'

/** What the dialog shows: the furniture form, the photos to send, or Claude at work. */
export type FurnitureStep = 'form' | 'photos' | 'working'

/** A look, or none for the simple shape, with the values of the form that go with it. */
interface ReplacedLook {
  look: Look | null
  values: Partial<FormValues>
}

export interface FurnitureLook {
  step: FurnitureStep
  goTo: (step: Exclude<FurnitureStep, 'working'>) => void
  /** Why the last call or the last form was refused, if it was. */
  error: string | undefined
  setError: (error: string | undefined) => void
  photos: readonly PreparedPhoto[]
  setPhotos: (update: (photos: readonly PreparedPhoto[]) => readonly PreparedPhoto[]) => void
  look: Look | null
  /**
   * Asks Claude, with the photos added so far. The piece it described, whose look replaces the current one; undefined if it failed.
   * `values` come back with the current look if this is undone.
   */
  ask: (request: Omit<FurnitureRequest, 'photos'>, values: Partial<FormValues>) => Promise<DescribedFurniture | undefined>
  cancel: () => void
  /** Goes back to the simple shape of the piece. */
  removeLook: (values: Partial<FormValues>) => void
  /** Brings back the look replaced or removed last, and returns the values that go with it; undefined if there is none. */
  undo: (() => Partial<FormValues>) | undefined
}

/** The detailed look of the piece in the form. It is part of the draft: nothing reaches the store before "Save". */
export function useFurnitureLook(initial: Look | null): FurnitureLook {
  const [step, setStep] = useState<FurnitureStep>('form')
  const [error, setError] = useState<string>()
  const [photos, setPhotos] = useState<readonly PreparedPhoto[]>([])
  const [look, setLook] = useState(initial)
  /** The looks replaced since the form was opened: each one was paid for. */
  const [replaced, setReplaced] = useState<readonly ReplacedLook[]>([])
  const { run, cancel } = useClaudeCall()

  const replaceLook = (next: Look | null, values: Partial<FormValues>) => {
    setReplaced((current) => [...current, { look, values }])
    setLook(next)
  }
  const last = replaced.at(-1)

  return {
    step,
    goTo: (next) => {
      setError(undefined)
      setStep(next)
    },
    error,
    setError,
    photos,
    setPhotos,
    look,
    ask: async (request, values) => {
      const from = step
      setError(undefined)
      setStep('working')
      const result = await run((signal) => describeFurniture({ ...request, photos: photos.map(toRequestPhoto) }, signal))
      const described = result.type === 'done' ? describedFurniture(result.answer, request) : undefined
      if (!described) {
        if (result.type !== 'cancelled') setError(result.type === 'failed' ? result.error : 'Claude described no part that mobler can show. Try again.')
        setStep(from)
        return undefined
      }
      replaceLook(described.look, values)
      setStep('form')
      return described
    },
    cancel,
    removeLook: (values) => replaceLook(null, values),
    undo: last && (() => {
      setReplaced((current) => current.slice(0, -1))
      setLook(last.look)
      return last.values
    }),
  }
}
