import { EdgesGeometry, Vector3, type BufferGeometry } from 'three'
import { LookSchema, type Look } from '@/domain/furniture-look'
import type { FurnitureModel } from '@/domain/furniture-model'
import { lookGeometry } from './look-geometry'

type Size = FurnitureModel['size']

const build = (parts: unknown[], size: Size) => lookGeometry({ look: LookSchema.parse(parts), size })

const block = (at: number[], size: number[], patch = {}) => ({ type: 'block', material: 'wood', at, size, ...patch })
/** Two flat plates that set the box of the piece, 100 × 100 × 100, so that the parts between them are not stretched. */
const frame = [block([0, 0, 0], [100, 100, 1], { material: 'glass' }), block([0, 0, 99], [100, 100, 1], { material: 'glass' })]
const cube: Size = [100, 100, 100]

/** The vertices of a group, or of the whole geometry, in cm: x and y as on the plan, z the height. */
function vertices(geometry: BufferGeometry, group?: number): Vector3[] {
  const position = geometry.getAttribute('position')
  const { start, count } = group === undefined ? { start: 0, count: position.count } : geometry.groups[group]
  return Array.from({ length: count }, (_, k) => {
    const v = new Vector3().fromBufferAttribute(position, start + k).multiplyScalar(100)
    return new Vector3(v.x, v.z, v.y)
  })
}

const range = (values: number[]) => [Math.min(...values), Math.max(...values)].map((v) => Math.round(v * 10) / 10 + 0)
const bounds = (points: Vector3[]) => ({ x: range(points.map((p) => p.x)), y: range(points.map((p) => p.y)), z: range(points.map((p) => p.z)) })

/** Volume in cm³, positive only if the faces are turned outwards. */
function volume(geometry: BufferGeometry, group: number): number {
  const p = vertices(geometry, group)
  let sum = 0
  // Swapping two axes turned the triangles the other way.
  for (let k = 0; k < p.length; k += 3) sum -= p[k].clone().dot(p[k + 1].clone().cross(p[k + 2])) / 6
  return sum
}

describe('lookGeometry', () => {
  const parts: Look = LookSchema.parse([
    block([0, 0, 40], [45, 50, 6], { material: 'fabric', radius: 2.5 }),
    block([3, 2, 60], [39, 3, 26], { tilt: 10 }),
    { type: 'bar', material: 'wood', from: [2, 2, 0], to: [6, 6, 40], thickness: 3, round: true },
    { type: 'cylinder', material: 'metal', at: [20, 20, 0], size: [5, 5, 40], taper: 0.5 },
    { type: 'ellipsoid', material: 'fabric', at: [10, 10, 46], size: [20, 20, 8] },
  ])

  it.each<Size>([[45, 50, 90], [120, 30, 45], [1, 1000, 1]])('fills the size of the model, centered and standing on the floor: %s × %s × %s', (w, d, h) => {
    expect(bounds(vertices(lookGeometry({ look: parts, size: [w, d, h] }).geometry))).toEqual({ x: [-w / 2, w / 2], y: [-d / 2, d / 2], z: [0, h] })
  })

  it('does not depend on where the origin of the parts is', () => {
    const { geometry } = build([block([500, -300, 70], [10, 20, 30])], [10, 20, 30])
    expect(bounds(vertices(geometry))).toEqual({ x: [-5, 5], y: [-10, 10], z: [0, 30] })
  })

  it('groups the parts of the same finish, which tells the parts with a color from those of the model', () => {
    const { geometry, finishes } = build([block([0, 0, 0], [1, 1, 1]), block([5, 0, 0], [1, 1, 1], { color: '#112233' }), block([9, 0, 0], [1, 1, 1])], [10, 1, 1])
    expect(finishes).toEqual([{ material: 'wood', color: undefined }, { material: 'wood', color: '#112233' }])
    expect(geometry.groups).toEqual([{ start: 0, count: 72, materialIndex: 0 }, { start: 72, count: 36, materialIndex: 1 }])
  })

  it('puts x on the right, y to the front and z up', () => {
    const { geometry } = build([...frame, block([80, 10, 30], [10, 20, 40])], cube)
    expect(bounds(vertices(geometry, 1))).toEqual({ x: [30, 40], y: [-40, -20], z: [30, 70] })
  })

  it('leans the top of a block to the back', () => {
    const { geometry } = build([...frame, block([40, 48, 30], [20, 4, 40], { tilt: 20 })], cube)
    const points = vertices(geometry, 1)
    const highest = points.reduce((a, b) => (b.z > a.z ? b : a))
    const lowest = points.reduce((a, b) => (b.z < a.z ? b : a))
    expect(highest.y).toBeLessThan(-4)
    expect(lowest.y).toBeGreaterThan(4)
  })

  it.each([
    ['x', { x: [-20, 20], y: [-5, 5], z: [45, 55] }],
    ['y', { x: [-5, 5], y: [-20, 20], z: [45, 55] }],
    ['z', { x: [-5, 5], y: [-5, 5], z: [30, 70] }],
  ] as const)('lays a cylinder along %s, its tapered end on the far side', (axis, expected) => {
    const n = ['x', 'y', 'z'].indexOf(axis)
    const size = [10, 10, 10].map((v, k) => (k === n ? 40 : v))
    const { geometry } = build([...frame, { type: 'cylinder', material: 'wood', at: size.map((v) => 50 - v / 2), size, axis, taper: 0 }], cube)
    const points = vertices(geometry, 1)
    expect(bounds(points)).toEqual(expected)
    const far = Math.max(...points.map((p) => p[axis]))
    const tip = points.filter((p) => p[axis] > far - 0.01)
    expect(Math.max(...tip.map((p) => p.distanceTo(tip[0])))).toBeCloseTo(0)
  })

  it.each([
    ['level, askew on the plan', [20, 20, 50], [80, 80, 50]],
    ['level, along x', [20, 50, 50], [80, 50, 50]],
    ['upright', [50, 50, 20], [50, 50, 80]],
    ['pointing down', [50, 50, 80], [50, 50, 20]],
  ])('keeps the section of a square bar flat: %s', (_, from, to) => {
    const { geometry } = build([...frame, { type: 'bar', material: 'wood', from, to, thickness: 4 }], cube)
    const { x, y, z } = bounds(vertices(geometry, 1))
    if (from[2] === to[2]) expect(z).toEqual([48, 52])
    else expect([x, y, z]).toEqual([[-2, 2], [-2, 2], [20, 80]])
  })

  it('turns the faces of every part outwards', () => {
    for (const [part, expected] of [
      [block([40, 40, 40], [20, 10, 30], { tilt: 30 }), 6000],
      [{ type: 'bar', material: 'wood', from: [20, 20, 20], to: [60, 50, 40], thickness: 4 }, 16 * Math.hypot(40, 30, 20)],
      [{ type: 'bar', material: 'wood', from: [20, 20, 80], to: [30, 30, 20], thickness: 4 }, 16 * Math.hypot(10, 10, 60)],
    ] as const) {
      expect(volume(build([...frame, part], cube).geometry, 1)).toBeCloseTo(expected, 1)
    }
    for (const part of [block([40, 40, 40], [20, 20, 20], { radius: 50 }), { ...block([40, 40, 40], [20, 20, 20]), type: 'ellipsoid' }]) {
      const v = volume(build([...frame, part], cube).geometry, 1)
      expect(v).toBeGreaterThan(3500)
      expect(v).toBeLessThan(4500)
    }
  })

  it('draws no edge along the rounding of a block', () => {
    const { geometry } = build([block([0, 0, 0], [50, 40, 30], { radius: 5 })], [50, 40, 30])
    expect(new EdgesGeometry(geometry, 25).getAttribute('position').count).toBe(0)
  })
})
