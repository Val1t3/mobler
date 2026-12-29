import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { distance, round1 } from '@/domain/geometry/math'
import { OUTLINE_LIMITS, interiorAngle, sideEnds } from '@/domain/geometry/outline'
import type { SideDraft } from '@/domain/room'
import { parseNumberInput } from '@/lib/format'
import { sideName } from '@/lib/outline-text'
import { LENGTH_NOTES, UNIT_LABELS, formatLength, formatMessage } from '@/lib/units'
import { addAndSelectCorner } from '@/store/edit-corners'
import { useLayoutStore } from '@/store/layout-store'
import { selectRoom } from '@/store/selectors'
import { useUiStore } from '@/store/ui-store'
import { useUnits } from '@/store/use-units'
import { Field } from './Field'
import { ACTION_CLASS, NOTE_CLASS } from './inspector-styles'
import { InspectorMessage } from './InspectorMessage'
import { LengthField } from './LengthField'

const { side, angle } = OUTLINE_LIMITS

/** The inspector of the selected side of the room: its length, and its angle with the side before it. */
export function SideInspector({ index }: { index: number }) {
  const { outline, height } = useLayoutStore(selectRoom)
  const units = useUnits()
  const [error, setError] = useState<string>()
  if (!outline[index]) return null

  const edit = (input: SideDraft) => {
    const refused = useLayoutStore.getState().updateSide(index, input)
    setError(refused)
    // The room may no longer fit where the user panned or zoomed to.
    if (!refused) useUiStore.getState().requestFit()
  }
  const length = distance(...sideEnds(outline, index))
  const shownAngle = String(round1(interiorAngle(outline, index)))

  return (
    <>
      <h2 className="mb-0.5 text-[25px] leading-tight">Room wall</h2>
      <p className="m-0 text-sm text-muted-foreground first-letter:uppercase">
        {sideName(outline, index)} · {formatLength(length, units, { whole: true })} long · {formatLength(height, units)} high
      </p>
      <div role="group" aria-label="Wall actions" className="my-3 flex flex-wrap gap-1.5">
        <Button variant="secondary" className={ACTION_CLASS} onClick={() => addAndSelectCorner(index)}>
          Add a corner
        </Button>
      </div>
      <div className="grid gap-2.5">
        <LengthField label={`Length (${UNIT_LABELS[units]})`} min={side.min} value={round1(length)} onCommit={(cm) => edit({ length: cm })} />
        <Field
          label="Angle with the previous wall (°)"
          type="number"
          step={1}
          min={angle.min}
          max={angle.max}
          value={shownAngle}
          onCommit={(text) => {
            // The angle is rounded: left as it was shown, it is not saved again.
            if (text.trim() !== shownAngle) edit({ angle: parseNumberInput(text) })
          }}
        />
        <p className={NOTE_CLASS}>
          Going clockwise around the room. Both fields move the corner at the end of the wall, and the next wall follows. The angle is measured inside the room: 90° for a square
          corner, more than 180° for one that points into the room.
          {units === 'imperial' && ` ${LENGTH_NOTES.imperial}`}
        </p>
        <p className={NOTE_CLASS}>On the plan, drag the wall to move it, or one of the handles to move a corner.</p>
      </div>
      <InspectorMessage message={formatMessage(error, units)} />
    </>
  )
}
