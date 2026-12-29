import type { FurnitureModel } from '../furniture-model'
import type { Instance } from '../instance'
import { footprintArea } from './furniture'
import type { Box, Point } from './math'
import { distanceToWall, isInside, signedArea, type Outline } from './outline'

/** Floor area of the room, in cm². */
export function floorArea(outline: Outline): number {
  return Math.abs(signedArea(outline))
}

/** Volume of the room, in cm³. */
export function roomVolume(outline: Outline, height: number): number {
  return floorArea(outline) * height
}

/** Floor area not covered by furniture, in cm² (never negative). */
export function freeFloorArea(
  outline: Outline,
  instances: readonly Instance[],
  models: readonly FurnitureModel[],
): number {
  const byId = new Map(models.map((m) => [m.id, m]))
  const covered = instances.reduce((sum, i) => {
    const m = byId.get(i.modelId)
    return m ? sum + footprintArea(m) : sum
  }, 0)
  return Math.max(0, floorArea(outline) - covered)
}

/** Gaps between a piece of furniture and the walls it faces, in cm: negative past a wall, undefined if its center is out of the room. */
export type WallClearances = Record<'left' | 'right' | 'top' | 'bottom', number | undefined>

/** Distance from the middle of each side of the furniture's bounding box to the wall of the room it faces. */
export function wallClearances({ x1, y1, x2, y2 }: Box, outline: Outline): WallClearances {
  const center: Point = [(x1 + x2) / 2, (y1 + y2) / 2]
  const gap = (v: Point, half: number) => {
    const reach = isInside(outline, center) ? distanceToWall(outline, center, v) : undefined
    return reach === undefined ? undefined : reach - half
  }
  const [halfLength, halfWidth] = [(x2 - x1) / 2, (y2 - y1) / 2]
  return { left: gap([-1, 0], halfLength), right: gap([1, 0], halfLength), top: gap([0, -1], halfWidth), bottom: gap([0, 1], halfWidth) }
}

/** Below this clearance (cm), the plan and the inspector flag the gap as tight. */
export const TIGHT_CLEARANCE = 60

/** A dimension line from a piece of furniture to a wall of the room, in cm. */
export interface Clearance {
  from: Point
  to: Point
  /** Length of the gap, in cm. */
  value: number
  /** Below TIGHT_CLEARANCE: the plan shows it in the warning color. */
  tight: boolean
}

/**
 * Dimension lines from the middle of each side of the furniture's bounding box to the
 * facing wall of the room. Gaps under 1 cm (furniture against the wall) are left out.
 */
export function clearanceLines(box: Box, outline: Outline): Clearance[] {
  const cx = (box.x1 + box.x2) / 2
  const cy = (box.y1 + box.y2) / 2
  const { left = 0, right = 0, top = 0, bottom = 0 } = wallClearances(box, outline)
  const lines: [Point, Point, number][] = [
    [[box.x1 - left, cy], [box.x1, cy], left],
    [[box.x2, cy], [box.x2 + right, cy], right],
    [[cx, box.y1 - top], [cx, box.y1], top],
    [[cx, box.y2], [cx, box.y2 + bottom], bottom],
  ]
  return lines
    .filter(([, , value]) => value >= 1)
    .map(([from, to, value]) => ({ from, to, value, tight: value < TIGHT_CLEARANCE }))
}
