import { planSide } from '@/domain/geometry/openings'
import { isRectangle, outwardNormal, type Outline } from '@/domain/geometry/outline'

/** What to call a side of the room: by where it is on the plan for a rectangle, and by its rank too for any other shape, where several can face the same way. */
export function sideName(outline: Outline, k: number): string {
  const where = planSide(outwardNormal(outline, k))
  return isRectangle(outline) ? `the ${where} wall` : `wall ${k + 1} of ${outline.length}, on the ${where} side`
}
