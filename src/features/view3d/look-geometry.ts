import { Box3, BoxGeometry, CylinderGeometry, Matrix4, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Look, Part } from '@/domain/furniture-look'
import type { FurnitureModel } from '@/domain/furniture-model'
import { CM, toScene } from './geometry'

/*
 * Pure builder of the detailed furniture (see domain/furniture-look), like geometry.ts: parts in centimeters in,
 * one geometry in meters out. In 3D, x stays x, the y of a part becomes z and its z the height.
 */

const DEG_TO_RAD = Math.PI / 180

const ROUND_SEGMENTS = 24

/** Steps of a rounded edge: enough for SelectableSolid not to draw a line at each of them. */
const RADIUS_SEGMENTS = 3

/** Smallest rounding worth its triangles, in cm. */
const MIN_RADIUS = 0.2

const UP = new Vector3(0, 1, 0)

const vector = ([x, y, z]: readonly [number, number, number]) => new Vector3(...toScene(x, y, z))

type Bar = Extract<Part, { type: 'bar' }>

/** Lays a geometry built along the vertical axis along `direction`, with two faces of a square section kept level or upright. */
function turnAlong(geometry: BufferGeometry, direction: Vector3): BufferGeometry {
  // Both ends are the same: a bar that goes down is one that goes up.
  const along = direction.y < 0 ? direction.clone().negate() : direction
  // Close to the vertical, a leg faces the front whichever way it leans.
  if (along.y > Math.SQRT1_2) return geometry.applyQuaternion(new Quaternion().setFromUnitVectors(UP, along))
  const side = new Vector3().crossVectors(along, UP).normalize()
  return geometry.applyMatrix4(new Matrix4().makeBasis(side, along, new Vector3().crossVectors(side, along)))
}

function barGeometry({ from, to, thickness, round }: Bar): BufferGeometry {
  const [a, b] = [vector(from), vector(to)]
  const width = thickness * CM
  const length = a.distanceTo(b)
  const geometry = round ? new CylinderGeometry(width / 2, width / 2, length, ROUND_SEGMENTS) : new BoxGeometry(width, length, width)
  const center = a.clone().add(b).divideScalar(2)
  return turnAlong(geometry, b.sub(a).normalize()).translate(center.x, center.y, center.z)
}

function boxedGeometry(part: Exclude<Part, Bar>): BufferGeometry {
  const size = vector(part.size)
  if (part.type === 'block') {
    const radius = Math.min(part.radius, Math.min(...part.size) * 0.499)
    const geometry =
      radius < MIN_RADIUS ? new BoxGeometry(size.x, size.y, size.z) : new RoundedBoxGeometry(size.x, size.y, size.z, RADIUS_SEGMENTS, radius * CM)
    return geometry.rotateX(-part.tilt * DEG_TO_RAD)
  }
  if (part.type === 'ellipsoid') return new SphereGeometry(0.5, ROUND_SEGMENTS, ROUND_SEGMENTS / 2).scale(size.x, size.y, size.z)
  const widest = Math.max(1, part.taper)
  const geometry = new CylinderGeometry((0.5 * part.taper) / widest, 0.5 / widest, 1, ROUND_SEGMENTS)
  if (part.axis === 'x') geometry.rotateZ(-Math.PI / 2)
  if (part.axis === 'y') geometry.rotateX(Math.PI / 2)
  return geometry.scale(size.x, size.y, size.z)
}

/** A part in meters, where it stands in the box of the piece. */
function partGeometry(part: Part): BufferGeometry {
  if (part.type === 'bar') return barGeometry(part)
  const corner = vector(part.at)
  const center = vector(part.size).divideScalar(2).add(corner)
  return boxedGeometry(part).translate(center.x, center.y, center.z)
}

/** Merges geometries and frees them; with `groups`, each one keeps its own material. */
function merge(geometries: BufferGeometry[], groups: boolean): BufferGeometry {
  const merged = mergeGeometries(geometries, groups)
  for (const geometry of geometries) geometry.dispose()
  return merged
}

/** What a part is made of; without a color, it takes the one of the model. */
export type PartFinish = Pick<Part, 'material' | 'color'>

/**
 * The detailed body of a piece of furniture, in meters, like furnitureGeometry: centered on its x/y, standing on the
 * floor. The assembly is stretched to fill exactly the size of the model. Its group `k` is made of `finishes[k]`.
 */
export function lookGeometry({ look, size }: { look: Look; size: FurnitureModel['size'] }): { geometry: BufferGeometry; finishes: PartFinish[] } {
  const byFinish = new Map<string, Part[]>()
  for (const part of look) {
    const key = `${part.material} ${part.color ?? ''}`
    byFinish.set(key, [...(byFinish.get(key) ?? []), part])
  }
  const finishes = [...byFinish.values()].map(([{ material, color }]) => ({ material, color }))
  const geometry = merge(
    [...byFinish.values()].map((parts) =>
      merge(
        parts.map((part) => {
          const built = partGeometry(part)
          // Rounded blocks have no index, and only geometries of the same kind can be merged.
          if (!built.index) return built
          const flat = built.toNonIndexed()
          built.dispose()
          return flat
        }),
        false,
      ),
    ),
    true,
  )
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox ?? new Box3()
  const extent = max.clone().sub(min)
  const target = vector(size)
  geometry.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2)
  geometry.scale(target.x / extent.x, target.y / extent.y, target.z / extent.z)
  return { geometry, finishes }
}
