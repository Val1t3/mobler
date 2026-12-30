import { useId, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter } from '@/components/ui/dialog'
import type { PhotoItem } from '@/domain/photo-room'
import { formatSize } from '@/lib/units'
import { useLayoutStore } from '@/store/layout-store'
import { useUnits } from '@/store/use-units'
import { SELECT_CLASS } from './dialog-styles'
import { FormError } from './FormError'
import { FormField } from './FormField'

interface MatchingFormProps {
  /** The furniture Claude saw. */
  items: readonly PhotoItem[]
  /** The catalog model of each piece the user already has, by item key. */
  matches: ReadonlyMap<string, string>
  /** `modelId` is undefined for a new piece. */
  onChange: (itemKey: string, modelId: string | undefined) => void
  /** Why the last generation failed, if it did. */
  error: string | undefined
  onBack: () => void
  onConfirm: () => void
}

/** "From photos", after the shape: which pieces are already in the catalog. Claude proposes, the user decides. */
export function MatchingForm({ items, matches, onChange, error, onBack, onConfirm }: MatchingFormProps) {
  const units = useUnits()
  const models = useLayoutStore((s) => s.models)
  // Not from the item keys: Claude picks them, and a space would split aria-describedby.
  const descriptionId = useId()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    onConfirm()
  }

  return (
    <form className="grid gap-3" onSubmit={submit}>
      <h3 className="m-0 text-lg">Furniture you already have</h3>
      <DialogDescription className="text-[13px]">
        Claude looked for these pieces in your catalog: check its choices. A piece you already have keeps its dimensions and its look, the others are added to the catalog.
      </DialogDescription>
      {items.map(({ key, name, description }, k) => (
        <div key={key} className="grid gap-1">
          <FormField label={name}>
            <select className={SELECT_CLASS} aria-describedby={`${descriptionId}-${k}`} value={matches.get(key) ?? ''} onChange={(e) => onChange(key, e.target.value || undefined)}>
              <option value="">New furniture</option>
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {`${model.name} (${formatSize(model.size, units)})`}
                </option>
              ))}
            </select>
          </FormField>
          <span id={`${descriptionId}-${k}`} className="text-[13px] text-muted-foreground">
            {description}
          </span>
        </div>
      ))}
      <FormError message={error} />
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" className="rounded-full">
          Confirm the furniture
        </Button>
      </DialogFooter>
    </form>
  )
}
