import type { FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { PHOTO_LIMITS } from '@/domain/photo-room'
import type { RoomDraft } from '@/domain/room'
import { LENGTH_NOTES } from '@/lib/units'
import { useUnits } from '@/store/use-units'
import { FormError } from './FormError'
import type { PreparedPhoto } from './photo-files'
import { PhotoDropzone } from './PhotoDropzone'
import { RoomFields } from './RoomFields'
import { usePhotoPicker, type PhotosUpdate } from './usePhotoPicker'

interface PhotoRoomFormProps {
  values: RoomDraft
  onChange: (values: RoomDraft) => void
  photos: readonly PreparedPhoto[]
  onPhotosChange: PhotosUpdate
  /** The new furniture gets a detailed 3D look, with more calls to Claude. */
  detailed: boolean
  onDetailedChange: (detailed: boolean) => void
  /** Why the last analysis failed, if it did. */
  error: string | undefined
  onBack: () => void
  onSubmit: () => void
}

const { max } = PHOTO_LIMITS.count

/** "From photos", first form: the photos and the dimensions of the room. */
export function PhotoRoomForm({ values, onChange, photos, onPhotosChange, detailed, onDetailedChange, error, onBack, onSubmit }: PhotoRoomFormProps) {
  const units = useUnits()
  const picker = usePhotoPicker(photos, onPhotosChange, max)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (photos.length === 0) return picker.setError('Add at least one photo of the room.')
    picker.setError(undefined)
    onSubmit()
  }

  return (
    <form className="grid gap-2.5" onSubmit={submit} noValidate>
      <PhotoDropzone label="Photos of the room" max={max} photos={photos} busy={picker.reading} onAdd={picker.add} onRemove={picker.remove} />
      <RoomFields values={values} onChange={onChange} />
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={detailed} onCheckedChange={(checked) => onDetailedChange(checked === true)} />
        Detail the new furniture in 3D (takes longer)
      </label>
      <DialogDescription className="text-[13px]">
        Take photos from the corners, so that every wall is visible. If the room is not a rectangle, enter its longest dimensions: Claude finds its shape, and you confirm it. The photos, without their location, and the list of your furniture are sent to Anthropic through your Claude account.
        {units === 'imperial' && ` ${LENGTH_NOTES.imperial}`}
      </DialogDescription>
      <FormError message={picker.error ?? error} />
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" className="rounded-full" disabled={picker.reading}>
          Analyze the photos
        </Button>
      </DialogFooter>
    </form>
  )
}
