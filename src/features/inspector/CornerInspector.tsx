import { Button } from '@/components/ui/button'
import { round1 } from '@/domain/geometry/math'
import { OUTLINE_LIMITS, interiorAngle } from '@/domain/geometry/outline'
import { removeCornerAndSelectSide } from '@/store/edit-corners'
import { useLayoutStore } from '@/store/layout-store'
import { selectRoom } from '@/store/selectors'
import { DESTRUCTIVE_ACTION_CLASS, NOTE_CLASS } from './inspector-styles'

/** The inspector of the selected corner of the room. */
export function CornerInspector({ index }: { index: number }) {
  const { outline } = useLayoutStore(selectRoom)
  if (!outline[index]) return null
  return (
    <>
      <h2 className="mb-0.5 text-[25px] leading-tight">Room corner</h2>
      <p className="m-0 text-sm text-muted-foreground">
        Corner {index + 1} of {outline.length} · {round1(interiorAngle(outline, index))}°
      </p>
      {outline.length > OUTLINE_LIMITS.corners.min && (
        <div role="group" aria-label="Corner actions" className="my-3 flex flex-wrap gap-1.5">
          <Button variant="secondary" className={DESTRUCTIVE_ACTION_CLASS} onClick={() => removeCornerAndSelectSide(index)}>
            Remove corner
          </Button>
        </div>
      )}
      <p className={NOTE_CLASS}>Drag the corner on the plan to change the shape of the room · Shift: 45° angles · Alt: no snapping. Click a wall to type its length and its angle.</p>
    </>
  )
}
