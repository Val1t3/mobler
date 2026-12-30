import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { NEW_FURNITURE_DRAFT, templateDraft } from '@/domain/catalog'
import { SIZE_MESSAGE, type FurnitureDraft, type FurnitureModel } from '@/domain/furniture-model'
import type { FurnitureRequest } from '@/domain/photo-furniture'
import { joinNames, pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useLayoutStore } from '@/store/layout-store'
import { selectIssues, selectModel, selectModelUses, type ModelUse } from '@/store/selectors'
import { useUiStore, type DialogRequest } from '@/store/ui-store'
import { ConfirmDialog } from './ConfirmDialog'
import { DIALOG_CLASS } from './dialog-styles'
import { FormError } from './FormError'
import { describedValues, formValues, knownLengths, lengthsOf, lookValues, outlineOf, sizeOf, toInput, withDescription, type PieceLengths } from './furniture-form'
import { FurnitureFields } from './FurnitureFields'
import { FurniturePhotoForm } from './FurniturePhotoForm'
import { GenerationProgress } from './GenerationProgress'
import { LookSection, type FurniturePreview } from './LookSection'
import { useFurnitureLook } from './useFurnitureLook'
import { useReturnFocus } from './useReturnFocus'

type FurnitureDialogRequest = Extract<DialogRequest, { type: 'new-furniture' | 'edit-furniture' }>

function initialDraft(request: FurnitureDialogRequest, model: FurnitureModel | undefined): FurnitureDraft {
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

const NO_SIZE: PieceLengths = { width: Number.NaN, depth: Number.NaN, height: Number.NaN }

/**
 * The furniture form: a new piece (blank, or adjusted from a template before it is added),
 * or the edit of a catalog model, which changes every copy placed, in all the rooms. Deleting a model asks first.
 * Claude can give the piece a detailed 3D look from photos: it fills in a blank form, and leaves the rest of another one alone.
 */
export function FurnitureDialog({ request, Preview }: { request: FurnitureDialogRequest; Preview: FurniturePreview }) {
  const closeDialog = useUiStore((s) => s.closeDialog)
  const returnFocus = useReturnFocus()
  const editedId = request.type === 'edit-furniture' ? request.modelId : undefined
  const model = useLayoutStore(selectModel(editedId))
  const uses = useLayoutStore((s) => (editedId === undefined ? undefined : selectModelUses(s).get(editedId))) ?? []
  const otherRooms = otherRoomNames(uses)
  const [values, setValues] = useState(() => formValues(initialDraft(request, model)))
  const [place, setPlace] = useState(true)
  const [confirming, setConfirming] = useState<'delete' | 'discard'>()
  // Not compared with the store later: another tab that saves replaces every model there.
  const [initialLook] = useState(model?.look ?? null)
  const draft = useFurnitureLook(initialLook)
  const { step, look, photos, error, setError } = draft
  /** What the user calls the piece in their photos: its name, until they say more. */
  const [subject, setSubject] = useState<string>()
  /** The lengths typed with the photos of a blank piece; the other pieces use those of the form. */
  const [known, setKnown] = useState(NO_SIZE)
  /** The lengths the form was filled in with, by default or by Claude: any other one was typed. */
  const [filled, setFilled] = useState(() => lengthsOf(values))
  const [instruction, setInstruction] = useState('')
  const editing = editedId !== undefined
  if (editing && !model) return null
  /** Nothing is known of the piece yet: Claude fills in the whole form. */
  const blank = !editing && request.type === 'new-furniture' && request.template === undefined

  const ask = async (size: FurnitureRequest['size'], correction: FurnitureRequest['correction']) => {
    const whole = blank && !correction
    const outline = whole ? null : outlineOf(values)
    const described = await draft.ask({ subject: subject ?? values.name, size, outline, correction }, whole ? describedValues(values) : lookValues(values))
    if (!described) return
    if (correction) setInstruction('')
    if (!whole) return setValues((v) => ({ ...v, color: described.color }))
    const next = withDescription(values, described)
    setValues(next)
    setFilled(lengthsOf(next))
  }

  const undo = () => {
    const next = { ...values, ...draft.undo?.() }
    setValues(next)
    // Lengths that come back were not typed.
    if (next.width !== values.width || next.depth !== values.depth || next.height !== values.height) setFilled(lengthsOf(next))
  }

  const openPhotos = () => {
    setKnown(knownLengths(known, values, filled))
    draft.goTo('photos')
  }

  const correct = () => {
    const size = sizeOf(values)
    if (!size) return setError(SIZE_MESSAGE)
    if (look) void ask(size, { look, color: values.color, instruction: instruction.trim() })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const layout = useLayoutStore.getState()
    const ui = useUiStore.getState()
    if (editedId) {
      const message = layout.updateModel(editedId, toInput(values, look))
      if (message) return setError(message)
      return ui.closeDialog()
    }
    const result = layout.addModel(toInput(values, look), { place, grid: ui.gridSize })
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

  /** Closes the form, but asks first if a look would be lost: it cost a call to Claude. */
  const close = () => (look && look !== initialLook ? setConfirming('discard') : closeDialog())

  /** Escape first stops Claude, then leaves the photos, and only then closes the form. */
  const leave = () => {
    if (step === 'working') draft.cancel()
    else if (step === 'photos') draft.goTo('form')
    else close()
  }

  return (
    <>
      <Dialog open={!confirming} onOpenChange={(open) => !open && leave()}>
        <DialogContent
          className={cn(DIALOG_CLASS, (look || step !== 'form') && 'sm:max-w-[560px]')}
          showCloseButton={false}
          // A click beside the dialog must not throw away the photos, nor a look that is not saved.
          onInteractOutside={(e) => (step !== 'form' || photos.length > 0 || look !== initialLook) && e.preventDefault()}
          {...returnFocus}
        >
          <DialogTitle className="text-2xl">{model ? `Edit “${model.name}”` : 'New furniture'}</DialogTitle>
          {step === 'working' && <GenerationProgress step="modeling" onCancel={draft.cancel} />}
          {step === 'photos' && (
            <FurniturePhotoForm
              photos={photos}
              onPhotosChange={draft.setPhotos}
              subject={subject ?? values.name}
              onSubjectChange={setSubject}
              size={blank ? known : values}
              onSizeChange={(size) => (blank ? setKnown((v) => ({ ...v, ...size })) : setValues((v) => ({ ...v, ...size })))}
              estimates={blank}
              error={error}
              onBack={() => draft.goTo('form')}
              onSubmit={(size) => void ask(size, null)}
            />
          )}
          {step === 'form' && (
            <form className="grid gap-2.5" onSubmit={submit} noValidate>
              <LookSection
                look={look}
                size={sizeOf(values)}
                color={values.color}
                Preview={Preview}
                onPhotos={openPhotos}
                instruction={instruction}
                onInstructionChange={setInstruction}
                onCorrect={correct}
                onRemove={() => draft.removeLook(lookValues(values))}
                onUndo={draft.undo && undo}
              />
              <FurnitureFields values={values} onChange={setValues} detailed={look !== null} />
              {otherRooms.length > 0 && (
                <p className="m-0 text-[13px]">Also used in {joinNames(otherRooms)}: your changes apply there too.</p>
              )}
              {!editing && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={place} onCheckedChange={(checked) => setPlace(checked === true)} />
                  Place it in the middle of the room
                </label>
              )}
              <FormError message={error} />
              <DialogFooter className="sm:justify-start">
                {editing && (
                  <Button type="button" variant="ghost" className="rounded-full text-danger hover:text-danger" onClick={() => setConfirming('delete')}>
                    Delete from the catalog
                  </Button>
                )}
                <span className="flex-1" />
                <Button type="button" variant="outline" className="rounded-full" onClick={close}>
                  Cancel
                </Button>
                <Button type="submit" className="rounded-full">
                  Save
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      {editedId && (
        <ConfirmDialog
          open={confirming === 'delete'}
          title="Delete this furniture?"
          message={deleteMessage(model?.name ?? '', uses)}
          confirmLabel="Delete"
          onConfirm={() => {
            useUiStore.getState().closeDialog()
            useLayoutStore.getState().deleteModel(editedId)
          }}
          onCancel={() => setConfirming(undefined)}
        />
      )}
      <ConfirmDialog
        open={confirming === 'discard'}
        title="Close without saving?"
        message="The 3D look that Claude made is not saved: it would be lost."
        confirmLabel="Close without saving"
        onConfirm={closeDialog}
        onCancel={() => setConfirming(undefined)}
      />
    </>
  )
}
