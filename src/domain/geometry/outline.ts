import { lengthRangeTag, minLengthTag } from '../../lib/length-tags'
import { boundingBox, clamp, distance, round1, type Box, type Point, type Polygon } from './math'

/*
 * The outline of a room: a closed polygon of straight sides, clockwise on the plan, convex or
 * not (an L-shaped room). Side `k` goes from corner `k` to corner `k + 1`, and the inside of the
 * room is on its right.
 */

export type Outline = readonly Point[]

/** Limits of an outline: `size` along x and along y and `side` in cm, interior `angle` in degrees. */
export const OUTLINE_LIMITS = {
  corners: { min: 3, max: 40 },
  size: { min: 50, max: 3000 },
  side: { min: 10 },
  angle: { min: 15, max: 345 },
} as const

/** Thickness of the outer walls around the floor, in cm: drawn outside the room outline, on the plan and in 3D. */
export const OUTER_WALL_THICKNESS = 12

/** Slack for corners rounded to a millimeter, in cm and in degrees. */
const SIDE_ROUNDING = 0.1
const ANGLE_ROUNDING = 0.5

/** Two sides that do not follow each other stay at least this far apart, in cm. */
const MIN_GAP = 1

const DEGREES = 180 / Math.PI

const at = (outline: Outline, k: number): Point => outline[((k % outline.length) + outline.length) % outline.length]

/** The two ends of side `k`. */
export const sideEnds = (outline: Outline, k: number): [Point, Point] => [at(outline, k), at(outline, k + 1)]

const allSides = (outline: Outline): [Point, Point][] => outline.map((_, k) => sideEnds(outline, k))

const cross = (a: Point, b: Point): number => a[0] * b[1] - a[1] * b[0]
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]

/** Unit vector from `a` to `b`. */
function direction(a: Point, b: Point): Point {
  const length = distance(a, b) || 1
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
}

export const outlineBox = (outline: Outline): Box => boundingBox([...outline])

/** Area in cm², positive for a clockwise outline. */
export function signedArea(outline: Outline): number {
  return allSides(outline).reduce((sum, [a, b]) => sum + cross(a, b), 0) / 2
}

/** Angle in degrees between the two sides that meet at corner `k`, measured inside the room: more than 180 when the corner points into it. */
export function interiorAngle(outline: Outline, k: number): number {
  const before = minus(at(outline, k), at(outline, k - 1))
  const after = minus(at(outline, k + 1), at(outline, k))
  return 180 - Math.atan2(cross(before, after), before[0] * after[0] + before[1] * after[1]) * DEGREES
}

/** Unit vector across side `k`, pointing out of the room. */
export function outwardNormal(outline: Outline, k: number): Point {
  const [ux, uy] = direction(...sideEnds(outline, k))
  return [uy, -ux]
}

/** True for four corners with sides along x and y. */
export function isRectangle(outline: Outline): boolean {
  if (outline.length !== 4) return false
  const { x1, y1, x2, y2 } = outlineBox(outline)
  return Math.abs(Math.abs(signedArea(outline)) - (x2 - x1) * (y2 - y1)) < 1e-6
}

/** The point of a segment closest to `p`. */
function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const along = minus(b, a)
  const squared = along[0] ** 2 + along[1] ** 2
  const t = squared === 0 ? 0 : clamp(((p[0] - a[0]) * along[0] + (p[1] - a[1]) * along[1]) / squared, 0, 1)
  return [a[0] + along[0] * t, a[1] + along[1] * t]
}

/** The point of the outline closest to `p`. */
export function nearestOnOutline(outline: Outline, p: Point): Point {
  let best = at(outline, 0)
  let bestDistance = Infinity
  for (const [a, b] of allSides(outline)) {
    const q = closestOnSegment(p, a, b)
    const d = distance(p, q)
    if (d < bestDistance) [best, bestDistance] = [q, d]
  }
  return best
}

/** True if `p` is inside the outline; either answer is possible right on a side. */
export function isInside(outline: Outline, [x, y]: Point): boolean {
  let inside = false
  for (const [a, b] of allSides(outline)) {
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside
  }
  return inside
}

/** How far `p` is out of the room, in cm: 0 inside. */
export function distanceOutside(outline: Outline, p: Point): number {
  return isInside(outline, p) ? 0 : distance(p, nearestOnOutline(outline, p))
}

/** Where the line from `p` along `v` meets the line from `a` to `b`: `t` along `v`, `s` along the segment (0–1). Undefined if they are parallel. */
function meet(p: Point, v: Point, a: Point, b: Point): { t: number; s: number } | undefined {
  const side = minus(b, a)
  const denominator = cross(v, side)
  if (Math.abs(denominator) < 1e-9) return undefined
  const toStart = minus(a, p)
  return { t: cross(toStart, side) / denominator, s: cross(toStart, v) / denominator }
}

/** Distance from `p` to the first wall met along the unit vector `v`, in cm. Undefined if there is none. */
export function distanceToWall(outline: Outline, p: Point, v: Point): number | undefined {
  const hits = allSides(outline).flatMap(([a, b]) => {
    const hit = meet(p, v, a, b)
    return hit && hit.t >= 0 && hit.s >= -1e-9 && hit.s <= 1 + 1e-9 ? [hit.t] : []
  })
  return hits.length > 0 ? Math.min(...hits) : undefined
}

/** The segment cut where it crosses the outline: each piece is entirely inside, or entirely outside. */
function pieces(outline: Outline, a: Point, b: Point): [from: Point, to: Point][] {
  const v = minus(b, a)
  const cuts = allSides(outline).flatMap(([p, q]) => {
    const hit = meet(a, v, p, q)
    return hit && hit.t > 0 && hit.t < 1 && hit.s >= 0 && hit.s <= 1 ? [hit.t] : []
  })
  const stops = [0, ...cuts.toSorted((s, t) => s - t), 1].map((t): Point => (t === 1 ? b : [a[0] + v[0] * t, a[1] + v[1] * t]))
  return stops.slice(1).map((to, k) => [stops[k], to])
}

/** Points checked along a piece of segment that is out of the room, between its ends. */
const DEPTH_STEPS = 8

/** The point of a piece that is the farthest out of the room, and the point of the outline closest to it. */
function deepestOfPiece(outline: Outline, [from, to]: [Point, Point]): Excursion | undefined {
  const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  if (isInside(outline, middle)) return undefined
  let deepest: Excursion | undefined
  for (let k = 0; k <= DEPTH_STEPS; k++) {
    const t = k / DEPTH_STEPS
    const point: Point = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
    const nearest = nearestOnOutline(outline, point)
    const depth = distance(point, nearest)
    if (depth > (deepest?.depth ?? 0)) deepest = { point, nearest, depth }
  }
  return deepest
}

/** The point of a line that is the farthest out of the room, in cm. */
export interface Excursion {
  point: Point
  /** The point of the outline closest to it. */
  nearest: Point
  depth: number
}

/** Where a line, given by its points, goes the farthest out of the room; undefined if it stays inside. */
export function deepestExcursion(outline: Outline, line: readonly Point[]): Excursion | undefined {
  let deepest: Excursion | undefined
  for (let k = 1; k < line.length; k++) {
    for (const piece of pieces(outline, line[k - 1], line[k])) {
      const found = deepestOfPiece(outline, piece)
      if (found && found.depth > (deepest?.depth ?? 0)) deepest = found
    }
  }
  return deepest
}

/** How far out of the room `reachFrom` still follows a segment, in cm: the rounding of a point on a slanted side. */
const REACH_TOLERANCE = 0.1

/** The farthest point one can go to in a straight line from `origin` towards `p` without leaving the room. */
export function reachFrom(outline: Outline, origin: Point, p: Point): Point {
  for (const piece of pieces(outline, origin, p)) {
    if ((deepestOfPiece(outline, piece)?.depth ?? 0) > REACH_TOLERANCE) return [round1(piece[0][0]), round1(piece[0][1])]
  }
  return p
}

/** Points tried along each axis to find the most open spot of a room. */
const CENTER_STEPS = 24

/**
 * Where to put something "in the middle of the room": the center of its bounding box or, when that
 * one is outside or close to a wall (an L-shaped room), the spot the farthest from every wall.
 */
export function roomCenter(outline: Outline): { x: number; y: number } {
  const { x1, y1, x2, y2 } = outlineBox(outline)
  const openness = (p: Point) => (isInside(outline, p) ? distance(p, nearestOnOutline(outline, p)) : 0)
  let best: Point = [(x1 + x2) / 2, (y1 + y2) / 2]
  let bestOpenness = openness(best)
  if (bestOpenness < Math.min(x2 - x1, y2 - y1) / 4) {
    for (let i = 1; i < CENTER_STEPS; i++) {
      for (let j = 1; j < CENTER_STEPS; j++) {
        const p: Point = [x1 + ((x2 - x1) * i) / CENTER_STEPS, y1 + ((y2 - y1) * j) / CENTER_STEPS]
        const found = openness(p)
        if (found > bestOpenness) [best, bestOpenness] = [p, found]
      }
    }
  }
  return { x: best[0], y: best[1] }
}

/** Longest point of an outer corner past the end of a wall, in wall thicknesses: a sharper corner is cut. */
const MAX_MITER = 4

/**
 * How far the outer face of the wall on side `k` goes past each end of its inner face, in cm, so
 * that it joins its neighbors: negative where the corner points into the room.
 */
export function sideMiters(outline: Outline, k: number): { start: number; end: number } {
  const half = distance(...sideEnds(outline, k)) / 2
  const miter = (corner: number) =>
    clamp(OUTER_WALL_THICKNESS / Math.tan(interiorAngle(outline, corner) / 2 / DEGREES), -half, MAX_MITER * OUTER_WALL_THICKNESS)
  return { start: miter(k), end: miter(k + 1) }
}

/** The outer wall of side `k` seen from above: its inner face from `a` to `b`, then its outer face back. */
export function sideBody(outline: Outline, k: number): Polygon {
  const [a, b] = sideEnds(outline, k)
  const [ux, uy] = direction(a, b)
  const [nx, ny] = outwardNormal(outline, k)
  const { start, end } = sideMiters(outline, k)
  const t = OUTER_WALL_THICKNESS
  return [a, b, [b[0] + nx * t + ux * end, b[1] + ny * t + uy * end], [a[0] + nx * t - ux * start, a[1] + ny * t - uy * start]]
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const hit = meet(a, minus(b, a), c, d)
  return hit !== undefined && hit.t >= 0 && hit.t <= 1 && hit.s >= 0 && hit.s <= 1
}

/** True if two sides that do not follow each other cross or touch. */
function hasTouchingSides(outline: Outline): boolean {
  const sides = allSides(outline)
  return sides.some(([a, b], k) =>
    sides.slice(k + 2).some(([c, d], n) => {
      if (k === 0 && n === sides.length - 3) return false
      if (segmentsCross(a, b, c, d)) return true
      const gaps = [distance(a, closestOnSegment(a, c, d)), distance(b, closestOnSegment(b, c, d)), distance(c, closestOnSegment(c, a, b)), distance(d, closestOnSegment(d, a, b))]
      return Math.min(...gaps) < MIN_GAP
    }),
  )
}

/** Why an outline cannot be the one of a room, as a message for the user (its lengths as tags, see lib/length-tags). Undefined if it can. */
export function outlineProblem(outline: Outline): string | undefined {
  const { corners, size, side, angle } = OUTLINE_LIMITS
  if (outline.length < corners.min || outline.length > corners.max) return `A room has ${corners.min} to ${corners.max} walls.`
  const { x1, y1, x2, y2 } = outlineBox(outline)
  if ([x2 - x1, y2 - y1].map(round1).some((v) => !(v >= size.min && v <= size.max))) {
    return `The length and the width of the room must be between ${lengthRangeTag(size.min, size.max)}.`
  }
  if (allSides(outline).some(([a, b]) => distance(a, b) < side.min - SIDE_ROUNDING)) return `A wall of the room must be at least ${minLengthTag(side.min)} long.`
  if (hasTouchingSides(outline)) return 'The walls of the room cannot cross or touch each other.'
  if (signedArea(outline) <= 0) return 'The walls must go around the floor of the room: this shape has none.'
  const angles = outline.map((_, k) => interiorAngle(outline, k))
  if (angles.some((a) => a < angle.min - ANGLE_ROUNDING || a > angle.max + ANGLE_ROUNDING)) {
    return `The angle between two walls must be between ${angle.min}° and ${angle.max}°.`
  }
  return undefined
}

/*
 * Edits. Each one returns a new outline, rounded to a millimeter, that may be invalid: the caller checks it with outlineProblem.
 */

const rounded = ([x, y]: Point): Point => [round1(x), round1(y)]

/** The outline with corner `k` moved to `p`. */
export const withCorner = (outline: Outline, k: number, p: Point): Point[] => outline.with(k % outline.length, rounded(p))

/** A neighbor closer than this to the direction of the side (the sine of 20°) does not guide it: the corner moves straight across. */
const MIN_GUIDE = 0.34

/** The outline with side `k` moved by `offset` cm out of the room: its neighbors keep their direction, and get longer or shorter. */
export function withSideMoved(outline: Outline, k: number, offset: number): Point[] {
  const normal = outwardNormal(outline, k)
  const slide = (corner: Point, neighbor: Point): Point => {
    const along = direction(neighbor, corner)
    const across = along[0] * normal[0] + along[1] * normal[1]
    const [v, length] = Math.abs(across) < MIN_GUIDE ? [normal, offset] : [along, offset / across]
    return [corner[0] + v[0] * length, corner[1] + v[1] * length]
  }
  const [a, b] = sideEnds(outline, k)
  return withCorner(withCorner(outline, k, slide(a, at(outline, k - 1))), k + 1, slide(b, at(outline, k + 2)))
}

/** The outline moved so that its bounding box starts at 0,0. */
export function atOrigin(outline: Outline): Point[] {
  const { x1, y1 } = outlineBox(outline)
  return outline.map((p) => rounded([p[0] - x1, p[1] - y1]))
}

/** `offset` rounded so that a side along x or y lands on a line of the grid; a slanted side moves by whole squares. */
export function snapSideOffset(outline: Outline, k: number, offset: number, grid: number): number {
  const [nx, ny] = outwardNormal(outline, k)
  const [x, y] = at(outline, k)
  const start = Math.max(Math.abs(nx), Math.abs(ny)) > 1 - 1e-9 ? x * nx + y * ny : 0
  return Math.round((start + offset) / grid) * grid - start
}

/** The outline with a new corner in the middle of side `k`: it becomes corner `k + 1`. */
export function withNewCorner(outline: Outline, k: number): Point[] {
  const [a, b] = sideEnds(outline, k)
  return outline.toSpliced(k + 1, 0, rounded([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]))
}

/** The outline without corner `k`: its two sides become one. */
export const withoutCorner = (outline: Outline, k: number): Point[] => outline.toSpliced(k, 1)

/** The outline with side `k` made `length` cm long by moving the corner at its end. */
export function withSideLength(outline: Outline, k: number, length: number): Point[] {
  const [a, b] = sideEnds(outline, k)
  const [ux, uy] = direction(a, b)
  return withCorner(outline, k + 1, [a[0] + ux * length, a[1] + uy * length])
}

/** The outline with side `k` turned around its start, to make an interior angle of `degrees` with the side before it. */
export function withSideAngle(outline: Outline, k: number, degrees: number): Point[] {
  const [a, b] = sideEnds(outline, k)
  const [ux, uy] = direction(at(outline, k - 1), a)
  const turn = (180 - degrees) / DEGREES
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const length = distance(a, b)
  return withCorner(outline, k + 1, [a[0] + (ux * c - uy * s) * length, a[1] + (ux * s + uy * c) * length])
}

/** The outline with the same sides, clockwise whichever way it was drawn. */
export const clockwise = (outline: Outline): Point[] => (signedArea(outline) < 0 ? outline.toReversed() : [...outline])
