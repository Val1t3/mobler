import { Camera, Undo2 } from 'lucide-react'
import { useMemo, useState, type ComponentType } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { Look } from '@/domain/furniture-look'
import type { FurnitureBody, FurnitureModel } from '@/domain/furniture-model'
import { FURNITURE_PHOTO_LIMITS } from '@/domain/photo-furniture'
import { safeColor } from '@/lib/color'
import { INPUT_CLASS } from './dialog-styles'
import { FormField } from './FormField'

/** Draws a piece in 3D. It comes from the 3D view, which the app loads on demand. */
export type FurniturePreview = ComponentType<{ body: FurnitureBody }>

interface LookSectionProps {
  look: Look | null
  /** The size typed in the form; undefined while it is not valid. */
  size: FurnitureModel['size'] | undefined
  color: string
  Preview: FurniturePreview
  onPhotos: () => void
  /** The change the user is asking for, kept by the dialog in case the call fails. */
  instruction: string
  onInstructionChange: (instruction: string) => void
  onCorrect: () => void
  onRemove: () => void
  /** Brings back the look replaced last, if there is one. */
  onUndo: (() => void) | undefined
}

/** The detailed 3D look in the furniture form: created from photos, then corrected in writing. */
export function LookSection({ look, size, color, Preview, onPhotos, instruction, onInstructionChange, onCorrect, onRemove, onUndo }: LookSectionProps) {
  // The last valid size stays on screen while another one is typed.
  const [shownSize, setShownSize] = useState(size)
  if (size && size.join() !== shownSize?.join()) setShownSize(size)
  const body = useMemo<FurnitureBody | undefined>(
    () => (look && shownSize ? { look, size: shownSize, color: safeColor(color), shape: 'box', seatDepth: 90, returnSide: 'right' } : undefined),
    [look, shownSize, color],
  )
  const undo = onUndo && (
    <Button type="button" variant="ghost" className="rounded-full" onClick={onUndo}>
      <Undo2 aria-hidden />
      Undo the last change
    </Button>
  )

  if (!look) {
    return (
      <section aria-label="3D look" className="flex flex-wrap items-center gap-2 rounded-2xl bg-secondary px-3 py-2.5 text-[13px]">
        <span className="min-w-[180px] flex-1">Claude can model this piece in 3D from your photos.</span>
        {undo}
        <Button type="button" variant="outline" className="rounded-full" onClick={onPhotos}>
          <Camera aria-hidden />
          From photos
        </Button>
      </section>
    )
  }

  return (
    <section aria-label="3D look" className="grid gap-2">
      {body && <Preview body={body} />}
      <FormField label="Ask Claude for a change">
        <Textarea
          className={INPUT_CLASS}
          rows={2}
          value={instruction}
          maxLength={FURNITURE_PHOTO_LIMITS.instruction}
          placeholder="The legs are thinner, and there are three drawers"
          onChange={(e) => onInstructionChange(e.target.value)}
        />
      </FormField>
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" variant="secondary" className="rounded-full" disabled={instruction.trim() === ''} onClick={onCorrect}>
          Apply the change
        </Button>
        <Button type="button" variant="outline" className="rounded-full" onClick={onPhotos}>
          <Camera aria-hidden />
          Start again from photos
        </Button>
        <Button type="button" variant="ghost" className="rounded-full" onClick={onRemove}>
          Back to a simple shape
        </Button>
        {undo}
      </div>
    </section>
  )
}
