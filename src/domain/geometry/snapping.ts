import type { FurnitureModel } from '../furniture-model'
import type { Instance } from '../instance'
import { corners, furnitureBox } from './furniture'
import { distance, normalizeDegrees, round1, type Point, type Polygon } from './math'
import { outwardNormal, sideEnds, type Outline } from './outline'

/** Distance under which furniture sticks to a wall of the room, in cm. */
export const WALL_SNAP_DISTANCE = 8

/** Two walls closer to parallel than this (the sine of 15°) do not make a corner to stick to. */
const MIN_CORNER = 0.26

/** A wall within reach of a piece of furniture. */
interface NearWall {
  /** Unit vector across the wall, out of the room. */
  normal: Point
  /** How far the piece has to go along `normal` to touch the wall, in cm; negative if it is past it. */
  gap: number
}

/** The walls of the room that a piece with these corners almost touches, the closest first. */
function nearWalls(piece: Polygon, outline: Outline): NearWall[] {
  return outline
    .flatMap((_, k) => {
      const [a, b] = sideEnds(outline, k)
      const [nx, ny] = outwardNormal(outline, k)
      const gap = -Math.max(...piece.map(([x, y]) => (x - a[0]) * nx + (y - a[1]) * ny))
      const along = piece.map(([x, y]) => (y - a[1]) * nx - (x - a[0]) * ny)
      const beside = Math.max(...along) > -WALL_SNAP_DISTANCE && Math.min(...along) < distance(a, b) + WALL_SNAP_DISTANCE
      return beside && Math.abs(gap) < WALL_SNAP_DISTANCE ? [{ normal: [nx, ny] satisfies Point, gap }] : []
    })
    .toSorted((p, q) => Math.abs(p.gap) - Math.abs(q.gap))
}

/**
 * Snaps a piece of furniture: it sticks to the walls of the room closer than 8 cm, slanted ones
 * included, and into the corner of two of them. Otherwise the top-left corner of its bounding box
 * goes to the grid; along a horizontal or vertical wall, it still does. Returns the new center.
 */
export function snapInstance(
  instance: Pick<Instance, 'x' | 'y' | 'rotation'>,
  model: Pick<FurnitureModel, 'size'>,
  outline: Outline,
  grid: number,
): { x: number; y: number } {
  const b = furnitureBox(instance, model)
  const onGrid: Point = [Math.round(b.x1 / grid) * grid - b.x1, Math.round(b.y1 / grid) * grid - b.y1]
  const moved = ([x, y]: Point) => ({ x: round1(instance.x + x), y: round1(instance.y + y) })
  const [first, ...others] = nearWalls(corners(instance, model), outline)
  if (!first) return moved(onGrid)
  const [nx, ny] = first.normal
  for (const { normal, gap } of others) {
    const sine = nx * normal[1] - ny * normal[0]
    // The move that closes both gaps at once.
    if (Math.abs(sine) > MIN_CORNER) return moved([(first.gap * normal[1] - gap * ny) / sine, (gap * nx - first.gap * normal[0]) / sine])
  }
  if (Math.abs(ny) < 1e-9) return moved([first.gap * nx, onGrid[1]])
  if (Math.abs(nx) < 1e-9) return moved([onGrid[0], first.gap * ny])
  return moved([first.gap * nx, first.gap * ny])
}

export interface PointSnapOptions {
  grid: number
  /** Points that attract the cursor first, such as the ends of other walls. */
  anchors?: Point[]
  /** Attraction radius of the anchors, in cm. */
  radius?: number
  /** Alt held: no snapping at all. */
  free?: boolean
}

/** Snaps a point to the nearest anchor within `radius`, else to the grid. */
export function snapPoint(p: Point, { grid, anchors = [], radius = 0, free = false }: PointSnapOptions): Point {
  if (free) return [round1(p[0]), round1(p[1])]
  let best: Point | null = null
  let bestDistance = radius
  for (const q of anchors) {
    const d = distance(q, p)
    if (d < bestDistance) {
      bestDistance = d
      best = q
    }
  }
  if (best) return [best[0], best[1]]
  return [round1(Math.round(p[0] / grid) * grid), round1(Math.round(p[1] / grid) * grid)]
}

/** `snapped`, lined up on each axis with one of `neighbors` when `p` is within `radius` cm of it: the walls between them are then square. */
export function alignPoint(snapped: Point, p: Point, neighbors: readonly Point[], radius: number): Point {
  const along = (axis: 0 | 1) => neighbors.find((n) => Math.abs(n[axis] - p[axis]) < radius)?.[axis] ?? snapped[axis]
  return [along(0), along(1)]
}

/** Constrains `p` to a 45° direction from `origin`, with a length rounded to the grid (Shift while drawing). */
export function constrain45(origin: Point, p: Point, grid: number): Point {
  const step = Math.PI / 4
  const angle = Math.round(Math.atan2(p[1] - origin[1], p[0] - origin[0]) / step) * step
  const length = Math.round(distance(origin, p) / grid) * grid
  return [round1(origin[0] + Math.cos(angle) * length), round1(origin[1] + Math.sin(angle) * length)]
}

/** Rotation step of the handle in degrees: 15° by default, 90° with Shift, 1° with Alt. */
export function rotationStep({ shift = false, alt = false }: { shift?: boolean; alt?: boolean }): number {
  if (shift) return 90
  return alt ? 1 : 15
}

/** Directions of the slanted walls of the room, in degrees: a piece of furniture can be turned along them. */
export function slantedDirections(outline: Outline): number[] {
  return outline.flatMap((_, k) => {
    const [nx, ny] = outwardNormal(outline, k)
    return Math.min(Math.abs(nx), Math.abs(ny)) < 1e-9 ? [] : [(Math.atan2(ny, nx) * 180) / Math.PI]
  })
}

/**
 * Rotation in degrees that turns a piece of furniture centered on `center` so its back
 * (local -y, where the rotation handle sits) points at `pointer`, rounded to `step`, or along or
 * across one of `directions` (degrees) if that is closer.
 */
export function rotationTowards(center: { x: number; y: number }, pointer: Point, step: number, directions: readonly number[] = []): number {
  const degrees = (Math.atan2(pointer[1] - center.y, pointer[0] - center.x) * 180) / Math.PI + 90
  const candidates = [Math.round(degrees / step) * step, ...directions.map((d) => d + Math.round((degrees - d) / 90) * 90)]
  const closest = candidates.reduce((best, c) => (Math.abs(c - degrees) < Math.abs(best - degrees) ? c : best))
  return normalizeDegrees(Math.round(closest * 100) / 100)
}
