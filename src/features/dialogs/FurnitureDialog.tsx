import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { LengthInput } from '@/components/LengthInput'
import { CATEGORIES, NEW_FURNITURE_DRAFT, templateDraft } from '@/domain/catalog'
import { CATEGORY_IDS, FURNITURE_LIMITS, SHAPES, type FurnitureDraft, type FurnitureModel } from '@/domain/furniture-model'
import { defaultSeatDepth } from '@/domain/geometry/furniture'
import { safeColor } from '@/lib/color'
import { joinNames, pluralize } from '@/lib/format'
import { LENGTH_NOTES, UNIT_LABELS, formatMessage } from '@/lib/units'
import { cn } from '@/lib/utils'
import { useLayoutStore } from '@/store/layout-store'
import { selectIssues, selectModel, selectModelUses, type ModelUse } from '@/store/selectors'
import { useUiStore, type DialogRequest } from '@/store/ui-store'
import { useUnits } from '@/store/use-units'
import { ConfirmDialog } from './ConfirmDialog'
import { DIALOG_CLASS, INPUT_CLASS, MESSAGE_CLASS, SELECT_CLASS } from './dialog-styles'
import { FormField } from './FormField'
import { useReturnFocus } from './useReturnFocus'

type FurnitureRequest = Extract<DialogRequest, { type: 'new-furniture' | 'edit-furniture' }>

const SHAPE_LABELS: Record<(typeof SHAPES)[number], string> = {
  box: 'Box',
  cylinder: 'Cylinder (round table, pouf)',
  angle: 'Corner sofa (L-shaped)',
}

/** The lengths of the form, in cm; NaN while a field holds no valid length. */
interface FormLengths {
  width: number
  depth: number
  height: number
  seatDepth: number
}

/** The form as typed, read into a draft on submit. */
interface FormValues extends FormLengths {
  name: string
  category: string
  shape: string
  returnSide: string
  color: string
  link: string
}

function formValues(draft: FurnitureDraft): FormValues {
  const [width, depth, height] = draft.size
  return {
    name: draft.name,
    category: draft.category,
    shape: draft.shape ?? 'box',
    width,
    depth,
    height,
    seatDepth: draft.seatDepth ?? 90,
    returnSide: draft.returnSide ?? 'right',
    color: safeColor(draft.color ?? CATEGORIES[draft.category].color),
    link: draft.link ?? '',
  }
}

/**
 * The form's values as the store's input: the store validates them with FurnitureDraftSchema.
 * The corner sofa fields are hidden for the other shapes, so they are only sent for it; with a detailed look, all
 * those of the shape are.
 */
const toInput = (v: FormValues, detailed: boolean) => ({
  name: v.name,
  category: v.category,
  ...(detailed ? {} : { shape: v.shape }),
  size: [v.width, v.depth, v.height],
  ...(!detailed && v.shape === 'angle' ? { seatDepth: v.seatDepth, returnSide: v.returnSide } : {}),
  color: v.color,
  link: v.link,
})

/** Picking the corner sofa shape brings the seat depth within the piece, as the inspector does. */
function withShape(v: FormValues, shape: string): FormValues {
  if (shape !== 'angle' || v.shape === 'angle') return { ...v, shape }
  const fitting = defaultSeatDepth([v.width, v.depth])
  return { ...v, shape, seatDepth: Math.min(v.seatDepth || fitting, fitting) }
}

function initialDraft(request: FurnitureRequest, model: FurnitureModel | undefined): FurnitureDraft {
  if (request.type === 'edit-furniture' && model) return model
  if (request.type === 'new-furniture' && request.template !== undefined) return templateDraft(request.template) ?? NEW_FURNITURE_DRAFT
  return NEW_FURNITURE_DRAFT
}

const otherRoomNames = (uses: readonly ModelUse[]): string[] => uses.filter((use) => !use.current).map((use) => use.roomName)

/** What deleting a model does, with a warning if it empties other rooms than the one shown. */
function deleteMessage(name: string, uses: readonly ModelUse[]): string {
  const copies = uses.reduce((n, use) => n + use.copies, 0)
  const placed = pluralize(copies, 'placed copy', 'placed copies')
  const others = otherRoomNames(uses)
  if (others.length > 0) {
    return `“${name}” is already used in other rooms: ${joinNames(others)}. Delete it from the catalog and remove its ${placed} from every room? This cannot be undone.`
  }
  return `Delete “${name}” from the catalog${copies > 0 ? ` and remove its ${placed}` : ''}? This cannot be undone.`
}

/**
 * The furniture form: a new piece (blank, or adjusted from a template before it is added),
 * or the edit of a catalog model, which changes every copy placed, in all the rooms. Deleting a model asks first.
 */
export function FurnitureDialog({ request }: { request: FurnitureRequest }) {
  const closeDialog = useUiStore((s) => s.closeDialog)
  const returnFocus = useReturnFocus()
  const units = useUnits()
  const unit = UNIT_LABELS[units]
  const editedId = request.type === 'edit-furniture' ? request.modelId : undefined
  const model = useLayoutStore(selectModel(editedId))
  const uses = useLayoutStore((s) => (editedId === undefined ? undefined : selectModelUses(s).get(editedId))) ?? []
  const otherRooms = otherRoomNames(uses)
  const [values, setValues] = useState(() => formValues(initialDraft(request, model)))
  /** A detailed look replaces the shape, which can no longer be picked. */
  const detailed = Boolean(model?.look)
  const [place, setPlace] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string>()
  const editing = editedId !== undefined
  if (editing && !model) return null

  const set = (key: Exclude<keyof FormValues, keyof FormLengths>) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }))
  const setLength = (key: keyof FormLengths) => (cm: number) => setValues((v) => ({ ...v, [key]: cm }))
  const { min, max } = FURNITURE_LIMITS.size

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const layout = useLayoutStore.getState()
    const ui = useUiStore.getState()
    if (editedId) {
      const message = layout.updateModel(editedId, toInput(values, detailed))
      if (message) return setError(message)
      return ui.closeDialog()
    }
    const result = layout.addModel(toInput(values, detailed), { place, grid: ui.gridSize })
    if (!result.ok) return setError(result.error)
    ui.setCatalogTab('mine')
    ui.closeDialog()
    if (result.instanceId) {
      ui.select({ kind: 'furniture', id: result.instanceId })
      if (selectIssues(useLayoutStore.getState()).get(result.instanceId)?.out) {
        ui.showFlash('This furniture is bigger than the room: it is flagged in red.')
      }
    }
  }

  return (
    <>
      <Dialog open={!confirming} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className={DIALOG_CLASS} showCloseButton={false} {...returnFocus}>
          <DialogTitle className="text-2xl">{model ? `Edit “${model.name}”` : 'New furniture'}</DialogTitle>
          <form className="grid gap-2.5" onSubmit={submit} noValidate>
            <FormField label="Name">
              <Input className={INPUT_CLASS} value={values.name} maxLength={60} onChange={set('name')} />
            </FormField>
            <div className={cn('grid gap-2', !detailed && 'grid-cols-2')}>
              <FormField label="Category">
                <select className={SELECT_CLASS} value={values.category} onChange={set('category')}>
                  {CATEGORY_IDS.map((id) => (
                    <option key={id} value={id}>
                      {CATEGORIES[id].label}
                    </option>
                  ))}
                </select>
              </FormField>
              {!detailed && (
                <FormField label="Shape">
                  <select className={SELECT_CLASS} value={values.shape} onChange={(e) => setValues((v) => withShape(v, e.target.value))}>
                    {SHAPES.map((shape) => (
                      <option key={shape} value={shape}>
                        {SHAPE_LABELS[shape]}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </div>
            {!detailed && values.shape === 'angle' && (
              <div className="grid grid-cols-2 gap-2">
                <FormField label={`Seat depth (${unit})`}>
                  <LengthInput
                    className={INPUT_CLASS}
                    min={FURNITURE_LIMITS.seatDepth.min}
                    max={max}
                    value={values.seatDepth}
                    onChange={setLength('seatDepth')}
                  />
                </FormField>
                <FormField label="Corner return (seen on the plan)">
                  <select className={SELECT_CLASS} value={values.returnSide} onChange={set('returnSide')}>
                    <option value="right">On the right</option>
                    <option value="left">On the left</option>
                  </select>
                </FormField>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <FormField label={`Width (${unit})`}>
                <LengthInput className={INPUT_CLASS} min={min} max={max} value={values.width} onChange={setLength('width')} />
              </FormField>
              <FormField label={`Depth (${unit})`}>
                <LengthInput className={INPUT_CLASS} min={min} max={max} value={values.depth} onChange={setLength('depth')} />
              </FormField>
              <FormField label={`Height (${unit})`}>
                <LengthInput className={INPUT_CLASS} min={min} max={max} value={values.height} onChange={setLength('height')} />
              </FormField>
            </div>
            <DialogDescription className="text-[13px]">
              Measure at the widest point. The front is the “depth” side, marked with a line on the plan.
              {units === 'imperial' && ` ${LENGTH_NOTES.imperial}`}
            </DialogDescription>
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Color">
                <Input className={`${INPUT_CLASS} p-1`} type="color" value={values.color} onChange={set('color')} />
              </FormField>
              <FormField label="Product link (optional)">
                <Input className={INPUT_CLASS} type="url" placeholder="https://" value={values.link} onChange={set('link')} />
              </FormField>
            </div>
            {otherRooms.length > 0 && (
              <p className="m-0 text-[13px]">Also used in {joinNames(otherRooms)}: your changes apply there too.</p>
            )}
            {!editing && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={place} onCheckedChange={(checked) => setPlace(checked === true)} />
                Place it in the middle of the room
              </label>
            )}
            <p role="alert" className={`${MESSAGE_CLASS} text-danger`}>
              {formatMessage(error, units)}
            </p>
            <DialogFooter className="sm:justify-start">
              {editing && (
                <Button type="button" variant="ghost" className="rounded-full text-danger hover:text-danger" onClick={() => setConfirming(true)}>
                  Delete from the catalog
                </Button>
              )}
              <span className="flex-1" />
              <Button type="button" variant="outline" className="rounded-full" onClick={closeDialog}>
                Cancel
              </Button>
              <Button type="submit" className="rounded-full">
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {editedId && (
        <ConfirmDialog
          open={confirming}
          title="Delete this furniture?"
          message={deleteMessage(model?.name ?? '', uses)}
          confirmLabel="Delete"
          onConfirm={() => {
            useUiStore.getState().closeDialog()
            useLayoutStore.getState().deleteModel(editedId)
          }}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
