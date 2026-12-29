import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { LengthInput } from '@/components/LengthInput'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { distance, round1, type Point } from '@/domain/geometry/math'
import { OUTLINE_LIMITS, interiorAngle, isRectangle, outlineProblem, sideEnds, withNewCorner, withSideAngle, withSideLength, withoutCorner, type Outline } from '@/domain/geometry/outline'
import { floorArea } from '@/domain/geometry/stats'
import { SideDraftSchema, rectangleOutline, roomSize, type SideDraft } from '@/domain/room'
import { parseNumberInput } from '@/lib/format'
import { sideName } from '@/lib/outline-text'
import { LENGTH_NOTES, UNIT_LABELS, formatArea, formatSize } from '@/lib/units'
import { useUnits } from '@/store/use-units'
import { INPUT_CLASS, SELECT_CLASS } from './dialog-styles'
import { FormError } from './FormError'
import { FormField } from './FormField'
import { OutlineEditor } from './OutlineEditor'

interface RoomShapeFormProps {
  outline: Outline
  onChange: (outline: Point[]) => void
  /** The shape Claude saw in the photos; undefined if it made no sense, and a rectangle is shown instead. */
  estimate: Outline | undefined
  /** What Claude says of that shape. */
  explanation: string
  /** Why the last generation failed, if it did. */
  error: string | undefined
  onBack: () => void
  onConfirm: () => void
}

/** What is typed in the fields of the selected wall, until it is applied. */
interface Typed {
  length?: number
  angle?: string
}

/** "From photos", after the analysis: the user confirms the shape of the room that Claude saw, or corrects it. */
export function RoomShapeForm({ outline, onChange, estimate, explanation, error, onBack, onConfirm }: RoomShapeFormProps) {
  const units = useUnits()
  const [picked, setPicked] = useState(0)
  const [typed, setTyped] = useState<Typed>({})
  const [refused, setRefused] = useState<string>()
  /** The outline on screen when the button that confirms it was pressed. */
  const pressedOn = useRef<Outline>(null)
  const count = outline.length
  const selected = Math.min(picked, count - 1)
  const length = distance(...sideEnds(outline, selected))
  const angle = String(round1(interiorAngle(outline, selected)))
  const { length: roomLength, width: roomWidth } = roomSize({ outline })

  const select = (side: number) => {
    setPicked(side)
    setTyped({})
    setRefused(undefined)
  }
  /** Shows another outline, or why it cannot be the one of a room. */
  const apply = (next: Point[], side = selected) => {
    const problem = outlineProblem(next)
    if (problem) return setRefused(problem)
    // The same corners: the shape on screen is still the one the user saw.
    if (String(next) !== String(outline)) onChange(next)
    select(side)
  }
  /** Applies what was typed. True if there was nothing to apply. */
  const applyTyped = (): boolean => {
    const input: SideDraft = {
      ...(typed.length !== undefined && { length: typed.length }),
      // The angle shown is rounded: left as it was, it changes nothing.
      ...(typed.angle !== undefined && typed.angle.trim() !== angle && { angle: parseNumberInput(typed.angle) }),
    }
    if (Object.keys(input).length === 0) return true
    const draft = SideDraftSchema.safeParse(input)
    if (!draft.success) {
      setRefused(draft.error.issues[0]?.message)
      return false
    }
    const turned = draft.data.angle === undefined ? outline : withSideAngle(outline, selected, draft.data.angle)
    apply(draft.data.length === undefined ? [...turned] : withSideLength(turned, selected, draft.data.length))
    return false
  }
  // Enter applies the field, it does not confirm a shape the user has not seen yet.
  const applyOnEnter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    applyTyped()
  }
  /** A press on the drawing comes before the field loses the focus: what was typed belongs to the wall selected until now. */
  const pick = (side: number) => {
    applyTyped()
    select(side)
  }
  const removeEnd = () => {
    const corner = (selected + 1) % count
    // Without the first corner, the walls move down one rank.
    apply(withoutCorner(outline, corner), corner === 0 ? selected - 1 : selected)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // Pressing the button leaves the field, which applies its value: the shape it gives is to be looked at first.
    const seen = pressedOn.current ?? outline
    pressedOn.current = null
    if (seen !== outline) return setRefused('The shape has just changed: check it, then confirm it.')
    if (applyTyped()) onConfirm()
  }
  const shown = refused ?? error

  return (
    <form className="grid gap-3" onSubmit={submit} noValidate>
      <h3 className="m-0 text-lg">Shape of the room</h3>
      <DialogDescription className="text-[13px]">
        {estimate
          ? 'This is the shape Claude sees in your photos. Confirm it, or correct it: drag a corner, or pick a wall and type its dimensions.'
          : 'Claude could not tell the shape of the room, so this is a rectangle. Confirm it, or correct it: drag a corner, or pick a wall and type its dimensions.'}
      </DialogDescription>
      {estimate && explanation.trim() !== '' && <p className="m-0 text-[13px]">Claude: “{explanation.trim()}”</p>}
      <OutlineEditor outline={outline} selected={selected} onSelect={pick} onGrab={applyTyped} onChange={apply} />
      <p className="m-0 text-[13px] text-muted-foreground">
        {count} walls · {formatSize([roomLength, roomWidth], units)} overall · {formatArea(floorArea(outline), units)}. While dragging a corner, Shift: 45° angles, Alt: no snapping.
        {units === 'imperial' && ` ${LENGTH_NOTES.imperial}`}
      </p>
      <div className="grid gap-2 sm:grid-cols-[1.6fr_1fr_1fr]">
        <FormField label="Selected wall">
          <select className={SELECT_CLASS} value={selected} onChange={(e) => select(Number(e.target.value))}>
            {outline.map((_, k) => (
              <option key={k} value={k}>
                {sideName(outline, k).replace(/^\w/, (c) => c.toUpperCase())}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label={`Its length (${UNIT_LABELS[units]})`}>
          <LengthInput
            key={selected}
            className={INPUT_CLASS}
            min={OUTLINE_LIMITS.side.min}
            value={typed.length ?? round1(length)}
            onChange={(cm) => setTyped({ ...typed, length: cm })}
            onBlur={applyTyped}
            onKeyDown={applyOnEnter}
          />
        </FormField>
        <FormField label="Angle before it (°)">
          <Input
            type="number"
            min={OUTLINE_LIMITS.angle.min}
            max={OUTLINE_LIMITS.angle.max}
            className={INPUT_CLASS}
            value={typed.angle ?? angle}
            onChange={(e) => setTyped({ ...typed, angle: e.target.value })}
            onBlur={applyTyped}
            onKeyDown={applyOnEnter}
          />
        </FormField>
      </div>
      <div role="group" aria-label="Changes of the shape" className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="secondary" className="rounded-full" onClick={() => apply(withNewCorner(outline, selected))}>
          Add a corner
        </Button>
        <Button type="button" size="sm" variant="secondary" className="rounded-full" disabled={count <= OUTLINE_LIMITS.corners.min} onClick={removeEnd}>
          Remove the corner at its end
        </Button>
        <Button type="button" size="sm" variant="secondary" className="rounded-full" onClick={() => apply(rectangleOutline(roomLength, roomWidth), 0)}>
          Use a rectangle
        </Button>
        {estimate && !isRectangle(estimate) && (
          <Button type="button" size="sm" variant="secondary" className="rounded-full" onClick={() => apply([...estimate], 0)}>
            Back to Claude’s shape
          </Button>
        )}
      </div>
      <FormError message={shown} />
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" className="rounded-full" onPointerDown={() => (pressedOn.current = outline)} onKeyDown={() => (pressedOn.current = null)}>
          Confirm the shape
        </Button>
      </DialogFooter>
    </form>
  )
}
