import type { FurnitureModel } from '../furniture-model'
import type { Instance } from '../instance'
import { parts } from './furniture'
import { distance, type Point, type Polygon } from './math'
import { distanceOutside, sideEnds, signedArea, type Outline } from './outline'

/**
 * Separating axis test for two convex polygons. Shapes that only touch, or overlap
 * by less than half a centimeter, do not count: furniture can stand side by side.
 */
export function polygonsOverlap(a: Polygon, b: Polygon): boolean {
  for (const poly of [a, b]) {
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k]
      const q = poly[(k + 1) % poly.length]
      const nx = q[1] - p[1]
      const ny = p[0] - q[0]
      const eps = 0.5 * Math.hypot(nx, ny)
      let aMin = Infinity
      let aMax = -Infinity
      let bMin = Infinity
      let bMax = -Infinity
      for (const v of a) {
        const t = v[0] * nx + v[1] * ny
        aMin = Math.min(aMin, t)
        aMax = Math.max(aMax, t)
      }
      for (const v of b) {
        const t = v[0] * nx + v[1] * ny
        bMin = Math.min(bMin, t)
        bMax = Math.max(bMax, t)
      }
      if (aMax <= bMin + eps || bMax <= aMin + eps) return false
    }
  }
  return true
}

/** True if any part of `a` overlaps any part of `b`. */
export function anyOverlap(a: Polygon[], b: Polygon[]): boolean {
  return a.some((p) => b.some((q) => polygonsOverlap(p, q)))
}

/** Overlap that does not count, in cm. */
const TOLERANCE = 0.5

/** True if a segment goes through a convex polygon, more than half a centimeter inside it. */
function crossesPolygon(a: Point, b: Point, polygon: Polygon): boolean {
  const turn = Math.sign(signedArea(polygon))
  let [from, to] = [0, 1]
  for (let k = 0; k < polygon.length; k++) {
    const p = polygon[k]
    const q = polygon[(k + 1) % polygon.length]
    const length = distance(p, q) || 1
    /** How far a point is inside the polygon, past this side. */
    const inside = ([x, y]: Point) => (turn * ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]))) / length - TOLERANCE
    const [start, end] = [inside(a), inside(b)]
    if (start <= 0 && end <= 0) return false
    const crossing = start / (start - end)
    if (start < 0) from = Math.max(from, crossing)
    if (end < 0) to = Math.min(to, crossing)
  }
  return from < to
}

/**
 * True if a convex polygon goes out of the room (with half a centimeter of tolerance): one of its
 * corners is outside, or a wall goes through it, as when it stands across a corner that points into the room.
 */
export function isOutsideRoom(polygon: Polygon, outline: Outline): boolean {
  return polygon.some((p) => distanceOutside(outline, p) > TOLERANCE) || outline.some((_, k) => crossesPolygon(...sideEnds(outline, k), polygon))
}

/** What is wrong with a piece of furniture: out of the room, overlapping furniture, overlapping a wall, in the way of a door. */
export interface Issue {
  out: boolean
  hit: boolean
  wall: boolean
  door: boolean
}

export interface IssueInput {
  instances: readonly Instance[]
  models: readonly FurnitureModel[]
  outline: Outline
  /** Convex polygons the furniture must not overlap, such as interior wall segments. */
  obstacles?: Polygon[]
  /** Convex polygons of floor that the doors sweep: furniture there keeps them from opening. */
  doorways?: Polygon[]
}

/** Problems of every placed instance; instances without problems are absent from the map. */
export function computeIssues({ instances, models, outline, obstacles = [], doorways = [] }: IssueInput): Map<string, Issue> {
  const byId = new Map(models.map((m) => [m.id, m]))
  const placed = instances.flatMap((i) => {
    const m = byId.get(i.modelId)
    return m ? [{ i, parts: parts(i, m) }] : []
  })
  const issues = new Map<string, Issue>()
  const issueOf = (id: string) => {
    let issue = issues.get(id)
    if (!issue) issues.set(id, (issue = { out: false, hit: false, wall: false, door: false }))
    return issue
  }
  for (const p of placed) {
    const out = p.parts.some((part) => isOutsideRoom(part, outline))
    const wall = anyOverlap(p.parts, obstacles)
    const door = anyOverlap(p.parts, doorways)
    if (out || wall || door) Object.assign(issueOf(p.i.id), { out, wall, door })
  }
  for (let a = 0; a < placed.length; a++) {
    for (let b = a + 1; b < placed.length; b++) {
      if (anyOverlap(placed[a].parts, placed[b].parts)) {
        issueOf(placed[a].i.id).hit = true
        issueOf(placed[b].i.id).hit = true
      }
    }
  }
  return issues
}

/** Number of placed pieces of furniture that overlap the obstacles, such as the segments of one wall or the floor a door sweeps. */
export function countOverlapping(obstacles: Polygon[], instances: readonly Instance[], models: readonly FurnitureModel[]): number {
  const byId = new Map(models.map((m) => [m.id, m]))
  return instances.filter((i) => {
    const m = byId.get(i.modelId)
    return m !== undefined && anyOverlap(parts(i, m), obstacles)
  }).length
}

/** True if a piece of furniture could be dropped here without any problem (for the drag ghost). */
export function isValidPlacement(
  candidate: Polygon[],
  others: Polygon[][],
  outline: Outline,
  obstacles: Polygon[] = [],
): boolean {
  return !candidate.some((part) => isOutsideRoom(part, outline)) && !others.some((o) => anyOverlap(candidate, o)) && !anyOverlap(candidate, obstacles)
}

/**
 * True if a piece of furniture could stand at `placement` without any problem: inside the
 * room, clear of the placed furniture, of the obstacles and of the doors (for the drag ghost of the catalog).
 */
export function isFreeSpot(
  placement: Pick<Instance, 'x' | 'y' | 'rotation'>,
  model: Pick<FurnitureModel, 'size' | 'shape' | 'seatDepth' | 'returnSide'>,
  { instances, models, outline, obstacles = [], doorways = [] }: IssueInput,
): boolean {
  const byId = new Map(models.map((m) => [m.id, m]))
  const others = instances.flatMap((i) => {
    const m = byId.get(i.modelId)
    return m ? [parts(i, m)] : []
  })
  return isValidPlacement(parts(placement, model), others, outline, [...obstacles, ...doorways])
}
