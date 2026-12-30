import { effectiveBulge, wallMiddle } from '@/domain/geometry/walls'
import { distance, type Point } from '@/domain/geometry/math'
import { hostPoint, type HostSegment } from '@/domain/geometry/openings'
import { interiorAngle } from '@/domain/geometry/outline'
import type { Opening } from '@/domain/opening'
import type { Wall } from '@/domain/wall'
import { textRotation, type PlanLabel } from '@/lib/outline-text'
import { formatLength, formatLengthValue, type Units } from '@/lib/units'

/** Average width of one character of the label, in screen pixels (12 px bold Nunito). */
const CHAR_WIDTH = 7.5

/**
 * The name to write on a piece of furniture that is `widthPx` screen pixels wide: cut with
 * an ellipsis when it does not fit, or empty when not even four characters fit.
 */
export function fitLabel(name: string, widthPx: number): string {
  const chars = Math.floor((widthPx - 8) / CHAR_WIDTH)
  if (name.length <= chars) return name
  return chars > 3 ? `${name.slice(0, chars - 1)}…` : ''
}

/** Distance from the wall to the dimensions of a window or door, in screen pixels. */
export const OPENING_LABEL_OFFSET = 14

/**
 * The dimensions of a window or a door, written along its wall `offset` cm from it, on its right:
 * inside the room, for an outer wall. A door that opens there has them past the floor it sweeps.
 */
export function openingLabel(opening: Opening, segment: HostSegment, offset: number, units: Units): PlanLabel {
  const swept = opening.type === 'door' && opening.swing === 'right' ? opening.width : 0
  const [x, y] = hostPoint(segment, opening.position, segment.faces[1] + swept + offset)
  const width = formatLength(opening.width, units, { whole: true })
  const text = opening.type === 'door' ? width : `${width} · sill ${formatLengthValue(opening.sill, units, { whole: true })}`
  return { text, x, y, rotation: textRotation(...segment.direction) }
}

/** Text and position of the dimension of a wall: beside its middle, `offset` cm from it. */
export function wallLabel(wall: Wall, offset: number, units: Units): PlanLabel {
  const bulge = effectiveBulge(wall)
  const [mx, my] = wallMiddle(wall)
  const [dx, dy] = [wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]]
  const length = Math.hypot(dx, dy) || 1
  // On the outside of the curve.
  const away = (bulge < 0 ? -1 : 1) * (wall.thickness / 2 + offset)
  return {
    text: `${formatLength(length, units, { whole: true })}${bulge ? ` · bulge ${formatLengthValue(Math.abs(bulge), units, { whole: true })}` : ''}`,
    x: mx - (dy / length) * away,
    y: my + (dx / length) * away,
    rotation: textRotation(dx, dy),
  }
}

/** The length of the wall from point `k` to the next one of an outline being drawn, with its angle to the wall before it; undefined while it has none. */
export function draftLabel(line: readonly Point[], k: number, offset: number, units: Units): PlanLabel | undefined {
  const [a, b] = [line[k], line[k + 1]]
  const length = distance(a, b)
  if (length < 1) return undefined
  // Nobody knows yet which side is the inside: the angle is the smaller one.
  const inside = k > 0 ? interiorAngle(line.slice(k - 1, k + 2), 1) : undefined
  const angle = inside === undefined ? '' : ` · ${Math.round(Math.min(inside, 360 - inside))}°`
  const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  return {
    text: formatLength(length, units) + angle,
    x: (a[0] + b[0]) / 2 + dy * offset,
    y: (a[1] + b[1]) / 2 - dx * offset,
    rotation: textRotation(dx, dy),
  }
}
