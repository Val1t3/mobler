import { minLengthTag } from '../../lib/length-tags'
import { MIN_OPENING_WIDTH, isRoomSide, roomSide, sideIndex, type Opening } from '../opening'
import type { Room } from '../room'
import { distance, type Point } from './math'
import { fitOpening, hostLength, hostPoint, hostSegment, positionAlong, roundCenter } from './openings'
import { withNewCorner, withoutCorner, type Outline } from './outline'
import { fitWallInRoom } from './walls'

/** The side of the new outline that takes a window or a door of the outer walls; undefined to drop it. */
export type Rehost = (opening: Opening) => string | undefined

const sameHost: Rehost = (opening) => opening.host

/** The opening set in `host`, a wall of `room`, as close as it can be to where it was on the plan. */
function resettle(opening: Opening, from: Room, room: Room, host: string): Opening | undefined {
  const before = hostSegment(from, opening.host)
  const segment = hostSegment(room, host)
  if (!before || !segment) return undefined
  // A side that did not move keeps its openings untouched.
  if (distance(before.a, segment.a) + distance(before.b, segment.b) === 0) return opening.host === host ? opening : { ...opening, host }
  const position = roundCenter(positionAlong(segment, hostPoint(before, opening.position, 0)))
  return fitOpening({ ...opening, host, position }, segment.length)
}

/**
 * The room with another outline. Its windows and doors stay where they are on the plan, as much as
 * their wall allows, and its interior walls are brought back inside. An interior wall that has no
 * place left goes away with its openings.
 */
export function withOutline(room: Room, outline: Outline, rehost: Rehost = sameHost): Room {
  const reshaped: Room = {
    ...room,
    outline: [...outline],
    walls: room.walls.map((w) => fitWallInRoom(w, outline)).filter((w) => w !== undefined),
  }
  const openings = room.openings.flatMap((o) => {
    if (isRoomSide(o.host)) {
      const host = rehost(o)
      return (host && resettle(o, room, reshaped, host)) || []
    }
    const length = hostLength(reshaped, o.host)
    return length === undefined ? [] : [fitOpening(o, length)]
  })
  return { ...reshaped, openings }
}

/** Why the windows and doors of the outer walls do not allow this shape, as a message for the user. */
export function hostProblem(room: Pick<Room, 'outline' | 'walls' | 'openings'>): string | undefined {
  const tooShort = room.openings.some((o) => (hostLength(room, o.host) ?? 0) < MIN_OPENING_WIDTH)
  return tooShort ? `A wall with windows or doors must be at least ${minLengthTag(MIN_OPENING_WIDTH)} long.` : undefined
}

/** The room with a new corner in the middle of side `k`, whose openings go to the half that holds their center. */
export function withCornerAdded(room: Room, k: number): Room {
  const half = (hostLength(room, roomSide(k)) ?? 0) / 2
  return withOutline(room, withNewCorner(room.outline, k), ({ host, position }) => {
    const side = sideIndex(host)
    return roomSide(side > k || (side === k && position > half) ? side + 1 : side)
  })
}

/** The room without corner `k`: the openings of its two sides go to the one that replaces them. */
export function withCornerRemoved(room: Room, k: number): Room {
  const count = room.outline.length - 1
  return withOutline(room, withoutCorner(room.outline, k), ({ host }) => {
    const side = sideIndex(host)
    return roomSide(side < k ? side : (side - 1 + count) % count)
  })
}

/** How far a window or a door can be from a wall just drawn and still go to it: in cm, and as the cosine of the angle between them (30°). */
const REDRAW_REACH = 20
const REDRAW_ALIGNMENT = Math.cos(Math.PI / 6)

/** The room with an outline drawn from scratch: each opening goes to the wall that was drawn where it stands, if there is one. */
export function withDrawnOutline(room: Room, outline: Outline): Room {
  const drawn = { outline: [...outline], walls: [] }
  const sides = outline.flatMap((_, k) => hostSegment(drawn, roomSide(k)) ?? [])
  return withOutline(room, outline, (opening) => {
    const before = hostSegment(room, opening.host)
    if (!before) return undefined
    const center: Point = hostPoint(before, opening.position, 0)
    let best: string | undefined
    let bestDistance = REDRAW_REACH
    for (const [k, segment] of sides.entries()) {
      const [ux, uy] = segment.direction
      const along = positionAlong(segment, center)
      const across = (center[1] - segment.a[1]) * ux - (center[0] - segment.a[0]) * uy
      const away = Math.hypot(across, Math.max(0, -along, along - segment.length))
      const aligned = ux * before.direction[0] + uy * before.direction[1] > REDRAW_ALIGNMENT
      if (aligned && segment.length >= MIN_OPENING_WIDTH && away <= bestDistance) [best, bestDistance] = [roomSide(k), away]
    }
    return best
  })
}
