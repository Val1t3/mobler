import { distance } from '@/domain/geometry/math'
import { planSide } from '@/domain/geometry/openings'
import { OUTER_WALL_THICKNESS, isRectangle, outwardNormal, sideEnds, type Outline } from '@/domain/geometry/outline'
import { formatLength, type Units } from './units'

/*
 * How the sides of a room are named and measured on screen, wherever its outline is drawn: the
 * plan, the inspector and the dialogs.
 */

/** A text on the plan, centered on x, y (world cm). */
export interface PlanLabel {
  text: string
  x: number
  y: number
  rotation: number
}

/** Rotation in degrees of a text written along `dx, dy`, never upside down. */
export function textRotation(dx: number, dy: number): number {
  const rotation = (Math.atan2(dy, dx) * 180) / Math.PI
  if (rotation > 90) return rotation - 180
  return rotation <= -90 ? rotation + 180 : rotation
}

/** The length of a side of the room, written outside, `offset` cm from its outer face. */
export function sideLabel(outline: Outline, k: number, offset: number, units: Units): PlanLabel {
  const [a, b] = sideEnds(outline, k)
  const [nx, ny] = outwardNormal(outline, k)
  const away = OUTER_WALL_THICKNESS + offset
  const rotation = textRotation(b[0] - a[0], b[1] - a[1])
  return {
    text: formatLength(distance(a, b), units),
    x: (a[0] + b[0]) / 2 + nx * away,
    y: (a[1] + b[1]) / 2 + ny * away,
    // Vertical dimensions are read from the bottom up, as on any plan.
    rotation: rotation === 90 ? -90 : rotation,
  }
}

/** What to call a side of the room: by where it is on the plan for a rectangle, and by its rank too for any other shape, where several can face the same way. */
export function sideName(outline: Outline, k: number): string {
  const where = planSide(outwardNormal(outline, k))
  return isRectangle(outline) ? `the ${where} wall` : `wall ${k + 1} of ${outline.length}, on the ${where} side`
}
