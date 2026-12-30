import { rectangleOutline } from '../room'
import type { Wall } from '../wall'
import { computeIssues, fitInRoom, isOutsideRoom } from './collision'
import { distance, type Point } from './math'
import {
  OUTLINE_LIMITS,
  clockwise,
  deepestExcursion,
  distanceOutside,
  distanceToWall,
  interiorAngle,
  isInside,
  isRectangle,
  outlineBox,
  outlineProblem,
  outwardNormal,
  reachFrom,
  roomCenter,
  sideBody,
  sideMiters,
  signedArea,
  snapSideOffset,
  withCorner,
  withNewCorner,
  withSideAngle,
  withSideLength,
  withSideMoved,
  withoutCorner,
} from './outline'
import { alignPoint, rotationTowards, slantedDirections, snapInstance } from './snapping'
import { clearanceLines, floorArea, wallClearances } from './stats'
import { drawWall, fitWallInRoom, isWallInRoom, pointInRoom } from './walls'

const rectangle = rectangleOutline(400, 300)
const triangle: Point[] = [[0, 0], [300, 0], [150, 200]]
/** A rectangle with its bottom right corner cut. */
const pentagon: Point[] = [[0, 0], [400, 0], [400, 200], [300, 300], [0, 300]]
/** An L: the top right quarter is missing, and corner 2 points into the room. */
const lShape: Point[] = [[0, 0], [200, 0], [200, 150], [400, 150], [400, 300], [0, 300]]
const shapes: [string, Point[], number][] = [
  ['rectangle', rectangle, 120000],
  ['triangle', triangle, 30000],
  ['pentagon', pentagon, 115000],
  ['L', lShape, 90000],
]

describe('measures', () => {
  it.each(shapes)('gives the area and a valid outline: %s', (_, outline, area) => {
    expect(signedArea(outline)).toBe(area)
    expect(floorArea(outline)).toBe(area)
    expect(outlineProblem(outline)).toBeUndefined()
    const angles = outline.map((_corner, k) => interiorAngle(outline, k))
    expect(angles.reduce((sum, a) => sum + a, 0)).toBeCloseTo(180 * (outline.length - 2))
  })

  it('measures angles inside the room, more than 180° for a corner that points into it', () => {
    expect(lShape.map((_, k) => interiorAngle(lShape, k))).toEqual([90, 90, 270, 90, 90, 90])
    expect(interiorAngle(pentagon, 2)).toBeCloseTo(135)
  })

  it('tells a rectangle, wherever it stands and whatever its first corner, from other shapes', () => {
    expect(isRectangle([[50, 10], [50, 90], [-40, 90], [-40, 10]])).toBe(true)
    expect(isRectangle([[0, 0], [400, 0], [380, 300], [0, 300]])).toBe(false)
    expect(shapes.map(([, outline]) => isRectangle(outline))).toEqual([true, false, false, false])
  })

  it('faces out of the room', () => {
    expect(lShape.map((_, k) => outwardNormal(lShape, k).map((v) => v + 0))).toEqual([[0, -1], [1, 0], [0, -1], [1, 0], [0, 1], [-1, 0]])
  })
})

describe('outlineProblem', () => {
  it.each<[string, Point[], RegExp]>([
    ['two corners', [[0, 0], [100, 0]], /3 to 40 walls/],
    ['too many corners', Array.from({ length: OUTLINE_LIMITS.corners.max + 1 }, (_, k): Point => [k * 20, k % 2]), /3 to 40 walls/],
    ['a room too small', rectangleOutline(400, 40), /length and the width/],
    ['a room too large', rectangleOutline(3001, 300), /length and the width/],
    ['a position that is not a number', [[0, 0], [Number.NaN, 0], [100, 100]], /length and the width/],
    ['a tiny wall', [[0, 0], [400, 0], [400, 5], [390, 300], [0, 300]], /at least/],
    ['walls that cross', [[0, 0], [400, 0], [100, 300], [300, 300]], /cross or touch/],
    ['a wall that touches a corner', [[0, 0], [400, 0], [400, 300], [200, 0.5], [0, 300]], /cross or touch/],
    ['a counterclockwise outline', rectangle.toReversed(), /go around the floor/],
    ['a corner too sharp', [[0, 0], [400, 0], [400, 60]], /between 15° and 345°/],
  ])('refuses %s', (_, outline, message) => {
    expect(outlineProblem(outline)).toMatch(message)
  })

  it('takes the smallest room wherever it stands, whatever the rounding of its corners', () => {
    expect(110.1 - 60.1).toBeLessThan(50)
    expect(outlineProblem([[60.1, 0], [110.1, 0], [110.1, 300], [60.1, 300]])).toBeUndefined()
  })

  it('turns an outline clockwise', () => {
    expect(outlineProblem(clockwise(lShape.toReversed()))).toBeUndefined()
    expect(clockwise(lShape)).toEqual(lShape)
  })
})

describe('inside and outside', () => {
  it('finds the points in the hollow of an L out of the room', () => {
    expect(isInside(lShape, [100, 100])).toBe(true)
    expect(isInside(lShape, [300, 100])).toBe(false)
    expect(distanceOutside(lShape, [300, 100])).toBe(50)
    expect(distanceOutside(lShape, [200, 100])).toBe(0)
  })

  it('finds where a line between two points of the room leaves it', () => {
    expect(deepestExcursion(lShape, [[100, 50], [100, 250]])).toBeUndefined()
    expect(deepestExcursion(lShape, [[100, 50], [390, 200]])?.depth).toBeGreaterThan(10)
  })

  it('stops at the first wall on the way, even if the target is inside', () => {
    // It only brushes the corner that points into the room.
    expect(reachFrom(lShape, [100, 100], [300, 200])).toEqual([300, 200])
    expect(reachFrom(lShape, [150, 100], [350, 200])).toEqual([200, 125])
    expect(reachFrom(lShape, [100, 200], [300, 200])).toEqual([300, 200])
    // Along a wall.
    expect(reachFrom(lShape, [200, 0], [200, 150])).toEqual([200, 150])
  })

  it('measures the distance to the first wall in a direction', () => {
    expect(distanceToWall(lShape, [100, 100], [1, 0])).toBe(100)
    expect(distanceToWall(lShape, [100, 200], [1, 0])).toBe(300)
    expect(distanceToWall(lShape, [500, 100], [1, 0])).toBeUndefined()
  })

  it('puts the middle of the room in the open, not in the hollow of an L nor against its corner', () => {
    expect(roomCenter(rectangle)).toEqual({ x: 200, y: 150 })
    const { x, y } = roomCenter(lShape)
    expect(isInside(lShape, [x, y])).toBe(true)
    expect(distanceToWall(lShape, [x, y], [Math.SQRT1_2, -Math.SQRT1_2])).toBeGreaterThan(60)
  })
})

describe('outer walls', () => {
  it('join at the corners: longer outside, shorter where a corner points into the room', () => {
    expect(sideMiters(lShape, 1).start).toBeCloseTo(12)
    expect(sideMiters(lShape, 1).end).toBeCloseTo(-12)
    expect(sideBody(rectangle, 0).map((p) => p.map(Math.round))).toEqual([[0, 0], [400, 0], [412, -12], [-12, -12]])
  })

  it.each(shapes)('share their outer corners: %s', (_, outline) => {
    for (const k of outline.keys()) {
      const [end, start] = [sideBody(outline, k)[2], sideBody(outline, (k + 1) % outline.length)[3]]
      expect(distance(end, start)).toBeLessThan(1e-6)
    }
  })
})

describe('edits', () => {
  it('moves a corner, and only it', () => {
    expect(withCorner(rectangle, 2, [350.04, 250])).toEqual([[0, 0], [400, 0], [350, 250], [0, 300]])
  })

  it('moves a side outwards, its neighbors keeping their direction', () => {
    expect(withSideMoved(rectangle, 1, 50)).toEqual(rectangleOutline(450, 300))
    expect(withSideMoved(rectangle, 0, 50)).toEqual([[0, -50], [400, -50], [400, 300], [0, 300]])
    // The slanted neighbor gets longer along itself.
    expect(withSideMoved(pentagon, 1, 20)).toEqual([[0, 0], [420, 0], [420, 180], [300, 300], [0, 300]])
  })

  it('moves a side straight across where its neighbor goes the same way', () => {
    const split = withNewCorner(rectangle, 0)
    expect(split[1]).toEqual([200, 0])
    expect(withSideMoved(split, 1, 40)).toEqual([[0, 0], [200, -40], [400, -40], [400, 300], [0, 300]])
  })

  it('lands on the grid for a side along an axis, and moves by whole squares otherwise', () => {
    const odd = rectangleOutline(403, 300)
    expect(snapSideOffset(odd, 1, 11, 10)).toBe(7)
    expect(snapSideOffset(odd, 0, 11, 10)).toBe(10)
    expect(snapSideOffset(pentagon, 2, 11, 10)).toBe(10)
  })

  it('adds and removes a corner', () => {
    expect(withoutCorner(withNewCorner(lShape, 5), 6)).toEqual(lShape)
    expect(withNewCorner(lShape, 5).at(-1)).toEqual([0, 150])
  })

  it('sets the length and the angle of a side by moving its end', () => {
    expect(withSideLength(rectangle, 0, 350)).toEqual([[0, 0], [350, 0], [400, 300], [0, 300]])
    const turned = withSideAngle(rectangle, 1, 135)
    expect(interiorAngle(turned, 1)).toBeCloseTo(135, 1)
    expect(distance(turned[1], turned[2])).toBeCloseTo(300, 0)
    // The last side ends at the first corner.
    expect(withSideLength(rectangle, 3, 250)).toEqual([[0, 50], [400, 0], [400, 300], [0, 300]])
  })
})

describe('furniture in a room of any shape', () => {
  const size: [number, number, number] = [100, 50, 80]
  const model = { id: 'm', name: 'Box', category: 'other', shape: 'box', size, seatDepth: 90, returnSide: 'right', color: '#000000', link: '', look: null } as const

  it('is out of the room when a corner of the room goes into it, even with its own corners inside', () => {
    // Across the corner of a room shaped like an arrow: every corner of the piece is inside.
    const arrow: Point[] = [[0, 0], [200, 100], [400, 0], [400, 300], [0, 300]]
    const across: Point[] = [[100, 90], [300, 90], [300, 140], [100, 140]]
    expect(across.every((p) => isInside(arrow, p))).toBe(true)
    expect(isOutsideRoom(across, arrow)).toBe(true)
    expect(isOutsideRoom(across.map(([x, y]): Point => [x, y + 10]), arrow)).toBe(false)
  })

  it('lets a corner sofa turn around a corner that points into the room', () => {
    const sofa = { ...model, shape: 'angle', size: [300, 250, 80] satisfies [number, number, number], seatDepth: 90 } as const
    // Turned half a turn, its empty corner is at the top right, over the hollow.
    const instances = [{ id: 'i', modelId: 'm', x: 250, y: 175, rotation: 180 }]
    const wide: Point[] = [[0, 0], [190, 0], [190, 210], [400, 210], [400, 300], [0, 300]]
    expect(computeIssues({ instances, models: [sofa], outline: wide }).size).toBe(0)
    expect(computeIssues({ instances, models: [{ ...sofa, shape: 'box' }], outline: wide }).get('i')?.out).toBe(true)
  })

  it.each(shapes)('comes back into the room from anywhere, and stays where it is inside: %s', (_, outline) => {
    const small = { ...model, size: [60, 40, 80] satisfies [number, number, number] }
    const { x1, y1, x2, y2 } = outlineBox(outline)
    for (let x = x1 - 50; x <= x2 + 50; x += 25) {
      for (let y = y1 - 50; y <= y2 + 50; y += 25) {
        for (const rotation of [0, 45, 90]) {
          const placement = { x, y, rotation }
          const isOut = (at: typeof placement) => computeIssues({ instances: [{ id: 'i', modelId: 'm', ...at }], models: [small], outline }).size > 0
          const fitted = fitInRoom(placement, small, outline)
          expect(isOut(fitted), `${x}, ${y}, ${rotation}°`).toBe(false)
          if (!isOut(placement)) expect(distance([fitted.x, fitted.y], [x, y])).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('sticks to a slanted wall along it, and to the inside of an L', () => {
    // Its back against the cut corner, 5 cm away from it.
    const along = Math.SQRT1_2 * (25 + 5)
    const snapped = snapInstance({ x: 350 - along, y: 250 - along, rotation: 135 }, model, pentagon, 10)
    expect(snapped.x).toBeCloseTo(350 - Math.SQRT1_2 * 25, 0)
    expect(snapped.y).toBeCloseTo(250 - Math.SQRT1_2 * 25, 0)
    expect(snapInstance({ x: 303, y: 180, rotation: 0 }, model, lShape, 10)).toEqual({ x: 300, y: 175 })
    // The same height, but not under that wall.
    expect(snapInstance({ x: 83, y: 182, rotation: 0 }, model, lShape, 10)).toEqual({ x: 80, y: 185 })
  })

  it('turns along the slanted walls too', () => {
    const outline: Point[] = [[0, 0], [400, 0], [400, 300], [100, 300], [0, 200]]
    const skewed: Point[] = [[0, 0], [400, 60], [400, 300], [0, 300]]
    expect(slantedDirections(rectangle)).toEqual([])
    expect(slantedDirections(outline)).toHaveLength(1)
    const [direction] = slantedDirections(skewed)
    const pointer: Point = [100 + Math.sin((8 * Math.PI) / 180) * 100, 100 - Math.cos((8 * Math.PI) / 180) * 100]
    expect(rotationTowards({ x: 100, y: 100 }, pointer, 15, [direction])).toBeCloseTo(8.53, 1)
    expect(rotationTowards({ x: 100, y: 100 }, pointer, 15)).toBe(15)
  })

  it('measures its distance to the walls it faces', () => {
    const box = { x1: 50, y1: 50, x2: 150, y2: 100 }
    expect(wallClearances(box, lShape)).toEqual({ left: 50, right: 50, top: 50, bottom: 200 })
    expect(clearanceLines(box, lShape)[1]).toEqual({ from: [150, 75], to: [200, 75], value: 50, tight: true })
    const outside = { x1: 250, y1: 50, x2: 350, y2: 100 }
    expect(wallClearances(outside, lShape)).toEqual({ left: undefined, right: undefined, top: undefined, bottom: undefined })
    expect(clearanceLines(outside, lShape)).toEqual([])
  })
})

describe('interior walls in a room of any shape', () => {
  const wall: Wall = { id: 'w', type: 'full', a: [100, 50], b: [100, 250], thickness: 10, height: 110, bulge: 0 }

  it('cannot go through the hollow of an L, even with both ends inside', () => {
    const across: Wall = { ...wall, a: [150, 50], b: [390, 250] }
    expect(isWallInRoom(wall, lShape)).toBe(true)
    expect(isWallInRoom(across, lShape)).toBe(false)
    const fitted = fitWallInRoom(across, lShape)
    expect(fitted && isWallInRoom(fitted, lShape)).toBe(true)
  })

  it.each(shapes)('come back into the room from anywhere: %s', (_, outline) => {
    const { x1, y1, x2, y2 } = outlineBox(outline)
    for (const [x, y] of [[x1 - 80, y1 - 80], [x2 + 80, y1], [x2, y2 + 80], [x1, y2]]) {
      const fitted = fitWallInRoom({ ...wall, a: [x, y], b: [x + 60, y + 90] }, outline)
      expect(fitted && isWallInRoom(fitted, outline)).toBe(true)
    }
  })

  it('has no place in a room too narrow for its thickness', () => {
    // A thick wall may only sink into the outer walls by their own thickness.
    const strip: Point[] = [[0, 0], [400, 0], [400, 12], [12, 12], [12, 400], [0, 400]]
    expect(fitWallInRoom({ ...wall, thickness: 60 }, strip)).toBeUndefined()
  })

  it('are drawn inside, and their ends brought back to the closest wall', () => {
    expect(pointInRoom([210, 60], lShape)).toEqual([200, 60])
    expect(isWallInRoom(drawWall('curved', [100, 200], [390, 200], { outline: lShape, height: 250 }), lShape)).toBe(true)
  })
})

describe('alignPoint', () => {
  it('lines a corner up with its neighbors, on each axis', () => {
    expect(alignPoint([400, 300], [402, 297], [[403, 0], [0, 200]], 5)).toEqual([403, 300])
    expect(alignPoint([400, 200], [402, 203], [[403, 0], [0, 201]], 5)).toEqual([403, 201])
    expect(alignPoint([400, 300], [410, 297], [[403, 0]], 5)).toEqual([400, 300])
  })
})
