import { useState } from 'react'
import { preparePhoto, type PreparedPhoto } from './photo-files'

export type PhotosUpdate = (update: (photos: readonly PreparedPhoto[]) => readonly PreparedPhoto[]) => void

export interface PhotoPicker {
  /** Photos are being read. */
  reading: boolean
  /** What went wrong with the last photos, or what `setError` said. */
  error: string | undefined
  setError: (error: string | undefined) => void
  add: (files: File[]) => void
  remove: (id: string) => void
}

/** Reads the photos the user adds to a form, `max` at most. */
export function usePhotoPicker(photos: readonly PreparedPhoto[], onChange: PhotosUpdate, max: number): PhotoPicker {
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string>()

  const add = async (files: File[]) => {
    if (reading || files.length === 0) return
    const room = max - photos.length
    setReading(true)
    const results = await Promise.allSettled(files.slice(0, room).map(preparePhoto))
    // Cut again here: the user may have left the form and added others while these were read.
    onChange((current) => [...current, ...results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))].slice(0, max))
    const failed = results.find((r) => r.status === 'rejected')
    const failure = failed && (failed.reason instanceof Error ? failed.reason.message : String(failed.reason))
    setError(failure ?? (files.length > room ? `Only ${max} photos can be used: the last ones were left out.` : undefined))
    setReading(false)
  }

  return { reading, error, setError, add: (files) => void add(files), remove: (id) => onChange((current) => current.filter((p) => p.id !== id)) }
}
