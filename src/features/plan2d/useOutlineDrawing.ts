import { useState } from 'react'
import { distance, type Point } from '@/domain/geometry/math'
import { OUTLINE_LIMITS } from '@/domain/geometry/outline'
import { alignPoint, constrain45, snapPoint } from '@/domain/geometry/snapping'
import { useLayoutStore } from '@/store/layout-store'
import { useUiStore } from '@/store/ui-store'

/** Distance under which a corner sticks to another one, and lines up with it, in screen pixels. */
const CORNER_RADIUS = 12
const ALIGN_RADIUS = 6

/**
 * Where a corner of the room goes for a pointer at `p`: at a 45° angle from the first of `neighbors`
 * with Shift, freely with Alt, else onto one of `anchors`, in line with a neighbor, or on the grid.
 */
export function aimCorner(evt: PointerEvent, p: Point, scale: number, { neighbors, anchors = [] }: { neighbors: readonly Point[]; anchors?: Point[] }): Point {
  const grid = useUiStore.getState().gridSize
  const [origin] = neighbors
  if (evt.shiftKey && origin) return constrain45(origin, p, grid)
  const radius = CORNER_RADIUS / scale
  if (evt.altKey || anchors.some((a) => distance(a, p) < radius)) return snapPoint(p, { grid, anchors, radius, free: evt.altKey })
  return alignPoint(snapPoint(p, { grid }), p, neighbors, ALIGN_RADIUS / scale)
}

/** Where a press would put the next corner of the outline, and whether it would close it. */
interface Aim {
  point: Point
  closing: boolean
}

function aimNext(evt: PointerEvent, p: Point, scale: number): Aim {
  const { outlineDraft: corners } = useUiStore.getState()
  const [first] = corners
  const last = corners.at(-1)
  if (first && corners.length >= OUTLINE_LIMITS.corners.min && distance(first, p) < CORNER_RADIUS / scale) return { point: first, closing: true }
  const neighbors = [last, first].filter((c) => c !== undefined)
  // The corners of the current outline help to draw over it.
  const anchors = useLayoutStore.getState().scene.room.outline
  return { point: aimCorner(evt, p, scale, { neighbors, anchors: [...anchors] }), closing: false }
}

export interface OutlineDrawing {
  aim: Aim | null
  /** The pointer moved to `p` (world cm). */
  hover: (evt: PointerEvent, p: Point, scale: number) => void
  /** A press at `p`: places a corner, or closes the outline on its first one. */
  press: (evt: PointerEvent, p: Point, scale: number) => void
  leave: () => void
}

/**
 * Drawing the outline of the room, one press per corner. The corners placed are in `ui-store`, where
 * the keyboard removes the last one or closes the outline; what the pointer aims at stays here.
 */
export function useOutlineDrawing(): OutlineDrawing {
  const [aim, setAim] = useState<Aim | null>(null)
  return {
    aim,
    hover: (evt, p, scale) => setAim(aimNext(evt, p, scale)),
    press: (evt, p, scale) => {
      const ui = useUiStore.getState()
      const { point, closing } = aimNext(evt, p, scale)
      setAim(closing ? null : { point, closing })
      if (closing) return ui.closeOutline()
      const last = ui.outlineDraft.at(-1)
      // The second press of a double click would make a wall of no length.
      if (!last || distance(last, point) >= OUTLINE_LIMITS.side.min) ui.addOutlinePoint(point)
    },
    leave: () => setAim(null),
  }
}
