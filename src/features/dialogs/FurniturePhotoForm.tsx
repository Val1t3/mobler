import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LengthInput } from '@/components/LengthInput'
import { FURNITURE_LIMITS, SIZE_MESSAGE } from '@/domain/furniture-model'
import { FURNITURE_PHOTO_LIMITS, type FurnitureRequest } from '@/domain/photo-furniture'
import { LENGTH_NOTES, UNIT_LABELS } from '@/lib/units'
import { useUnits } from '@/store/use-units'
import { INPUT_CLASS } from './dialog-styles'
import { FormError } from './FormError'
import { FormField } from './FormField'
import { isLength, type PieceLengths } from './furniture-form'
import { isFilled } from './is-filled'
import type { PreparedPhoto } from './photo-files'
import { PhotoDropzone } from './PhotoDropzone'
import { usePhotoPicker, type PhotosUpdate } from './usePhotoPicker'

const LENGTHS = [
  ['width', 'Width'],
  ['depth', 'Depth'],
  ['height', 'Height'],
] as const

interface FurniturePhotoFormProps {
  photos: readonly PreparedPhoto[]
  onPhotosChange: PhotosUpdate
  /** What the user calls the piece, since a photo may show several. */
  subject: string
  onSubjectChange: (subject: string) => void
  /** In cm; NaN for an empty field. */
  size: PieceLengths
  onSizeChange: (size: Partial<PieceLengths>) => void
  /** The piece is new: Claude estimates the lengths left empty. */
  estimates: boolean
  /** Why the last call failed, if it did. */
  error: string | undefined
  onBack: () => void
  /** `size` holds null for the lengths to estimate. */
  onSubmit: (size: FurnitureRequest['size']) => void
}

/** "From photos": the photos of a piece of furniture, and its dimensions. */
export function FurniturePhotoForm({ photos, onPhotosChange, subject, onSubjectChange, size, onSizeChange, estimates, error, onBack, onSubmit }: FurniturePhotoFormProps) {
  const units = useUnits()
  const { min, max } = FURNITURE_LIMITS.size
  const picker = usePhotoPicker(photos, onPhotosChange, FURNITURE_PHOTO_LIMITS.photos)
  const [refused, setRefused] = useState<string>()

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const { elements } = e.currentTarget
    setRefused(undefined)
    if (photos.length === 0) return picker.setError('Add at least one photo of the furniture.')
    picker.setError(undefined)
    const known = LENGTHS.map(([key]) => (estimates && !isFilled(elements.namedItem(key)) ? null : size[key]))
    if (known.some((cm) => cm !== null && !isLength(cm))) return setRefused(SIZE_MESSAGE)
    const [width, depth, height] = known
    onSubmit([width, depth, height])
  }

  return (
    <form className="grid gap-2.5" onSubmit={submit} noValidate>
      <PhotoDropzone
        label="Photos of the furniture"
        max={FURNITURE_PHOTO_LIMITS.photos}
        photos={photos}
        busy={picker.reading}
        onAdd={picker.add}
        onRemove={picker.remove}
      />
      <FormField label="Which piece is it? (optional)">
        <Input
          className={INPUT_CLASS}
          value={subject}
          maxLength={FURNITURE_PHOTO_LIMITS.subject}
          placeholder="The desk by the window"
          onChange={(e) => onSubjectChange(e.target.value)}
        />
      </FormField>
      <div className="grid grid-cols-3 gap-2">
        {LENGTHS.map(([key, label]) => (
          <FormField key={key} label={`${label} (${UNIT_LABELS[units]})`}>
            <LengthInput name={key} className={INPUT_CLASS} min={min} max={max} value={size[key]} onChange={(cm) => onSizeChange({ [key]: cm })} />
          </FormField>
        ))}
      </div>
      <DialogDescription className="text-[13px]">
        {estimates && 'Leave a dimension empty to let Claude estimate it. '}
        One photo is enough; a second one from another side shows more. The photos are sent to Anthropic through your Claude account, without their location.
        {units === 'imperial' && ` ${LENGTH_NOTES.imperial}`}
      </DialogDescription>
      <FormError message={picker.error ?? refused ?? error} />
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" className="rounded-full" disabled={picker.reading}>
          Create the 3D look
        </Button>
      </DialogFooter>
    </form>
  )
}
