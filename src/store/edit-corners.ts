import { OUTLINE_LIMITS } from '@/domain/geometry/outline'
import { formatMessage } from '@/lib/units'
import { useLayoutStore } from './layout-store'
import { useUiStore } from './ui-store'

/** Splits a side of the room in two and selects the new corner, ready to be dragged. */
export function addAndSelectCorner(side: number): void {
  const ui = useUiStore.getState()
  const corner = useLayoutStore.getState().addCorner(side)
  if (corner !== undefined) return ui.select({ kind: 'corner', index: corner })
  const { max } = OUTLINE_LIMITS.corners
  const full = useLayoutStore.getState().scene.room.outline.length >= max
  ui.showFlash(full ? `A room has at most ${max} walls.` : 'This wall is too short to be split.')
}

/** Removes a corner of the room and selects the side that replaces its two sides, or shows why it has to stay. Does nothing during a drag, like undo. */
export function removeCornerAndSelectSide(corner: number): void {
  if (useLayoutStore.getState().gestureStart) return
  const ui = useUiStore.getState()
  const error = useLayoutStore.getState().removeCorner(corner)
  if (error) return ui.showFlash(formatMessage(error, ui.units))
  const count = useLayoutStore.getState().scene.room.outline.length
  ui.select({ kind: 'side', index: (corner - 1 + count) % count })
}
