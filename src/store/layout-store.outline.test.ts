import type { Point } from '@/domain/geometry/math'
import { interiorAngle } from '@/domain/geometry/outline'
import { hostPoint, hostSegment } from '@/domain/geometry/openings'
import { serializeRooms } from '@/domain/import'
import { rectangleOutline, roomSize } from '@/domain/room'
import { SceneSchema } from '@/domain/scene'
import { formatMessage } from '@/lib/units'
import { addAndSelectCorner, removeCornerAndSelectSide } from './edit-corners'
import { useLayoutStore } from './layout-store'
import { useUiStore } from './ui-store'

const initial = useLayoutStore.getState()
const initialUi = useUiStore.getState()
const store = () => useLayoutStore.getState()
const ui = () => useUiStore.getState()
const room = () => store().scene.room
const steps = () => store().history.past.length

const lShape: Point[] = [[0, 0], [200, 0], [200, 150], [400, 150], [400, 300], [0, 300]]

/** Where an opening is on the plan. */
function place(id: string): number[] {
  const opening = room().openings.find((o) => o.id === id)
  const segment = opening && hostSegment(room(), opening.host)
  return segment ? hostPoint(segment, opening.position, 0).map(Math.round) : []
}

beforeEach(() => {
  localStorage.clear()
  useLayoutStore.setState(initial, true)
  useUiStore.setState(initialUi, true)
  store().createRoom({ name: 'Test', length: 400, width: 300, height: 250 })
})

afterEach(() => {
  // Whatever the action, the saved scene must load again.
  expect(SceneSchema.safeParse(store().scene).error).toBeUndefined()
})

describe('moving corners and sides', () => {
  it('moves a corner in one undo step', () => {
    store().moveCorner(2, 350, 260)
    expect(room().outline[2]).toEqual([350, 260])
    expect(steps()).toBe(1)
    store().undo()
    expect(room().outline).toEqual(rectangleOutline(400, 300))
  })

  it('ignores a move that makes the walls cross, one that changes nothing and a missing corner', () => {
    store().moveCorner(2, -100, 100)
    store().moveCorner(2, 400, 300)
    store().moveCorner(9, 10, 10)
    store().moveCorner(0, Number.NaN, 10)
    store().moveSide(9, 10)
    store().moveSide(1, Number.NaN)
    expect(room().outline).toEqual(rectangleOutline(400, 300))
    expect(steps()).toBe(0)
  })

  it('counts the offset of a side from the start of the drag', () => {
    store().beginGesture()
    for (const offset of [10, 25, 40]) store().moveSide(1, offset)
    store().endGesture()
    expect(room().outline).toEqual(rectangleOutline(440, 300))
    expect(steps()).toBe(1)
  })

  it('keeps the openings in place on the plan, and gives everything back within one drag', () => {
    const top = store().addOpening('e0', 300) ?? ''
    const bottom = store().addOpening('e2', 100, { type: 'door' }) ?? ''
    store().addWall('full', [300, 100], [390, 100])
    const before = store().scene
    const [topPlace, bottomPlace] = [place(top), place(bottom)]
    store().beginGesture()
    store().moveSide(1, 100)
    expect([place(top), place(bottom)]).toEqual([topPlace, bottomPlace])
    store().moveSide(1, -250)
    expect(room().openings.find((o) => o.id === top)).toMatchObject({ position: 100 })
    expect(room().walls[0].b[0]).toBeLessThanOrEqual(150)
    store().moveSide(1, 0)
    store().endGesture()
    expect(store().scene).toEqual(before)
  })

  it('does not make a wall shorter than its narrowest window', () => {
    store().addOpening('e0', 100)
    store().addCorner(2)
    store().beginGesture()
    store().moveCorner(1, 12, 0)
    expect(room().outline[1]).toEqual([400, 0])
    store().endGesture()
  })
})

describe('updateSide', () => {
  it('sets the length and the angle', () => {
    expect(store().updateSide(0, { length: 350 })).toBeUndefined()
    expect(room().outline[1]).toEqual([350, 0])
    expect(store().updateSide(1, { angle: 100 })).toBeUndefined()
    expect(interiorAngle(room().outline, 1)).toBeCloseTo(100, 1)
    expect(steps()).toBe(2)
  })

  it.each([
    [{ length: 5 }, 'The length must be between 10 and 4300 cm.'],
    [{ angle: 5 }, 'The angle must be between 15° and 345°.'],
    [{ angle: Number.NaN }, 'The angle must be between 15° and 345°.'],
    [{ length: 4000 }, 'The length and the width of the room must be between 50 and 3000 cm.'],
    [{ angle: 330 }, 'The walls of the room cannot cross or touch each other.'],
  ])('refuses %o with a message', (input, message) => {
    expect(formatMessage(store().updateSide(1, input), 'metric')).toBe(message)
    expect(steps()).toBe(0)
  })

  it('says when the wall is gone', () => {
    expect(store().updateSide(7, { length: 100 })).toBe('This wall no longer exists.')
  })
})

describe('adding and removing corners', () => {
  it('makes a five-walled room, its openings on the half where they stand', () => {
    const left = store().addOpening('e0', 60) ?? ''
    const right = store().addOpening('e0', 330) ?? ''
    const side = store().addOpening('e1', 150) ?? ''
    const places = [left, right, side].map(place)
    expect(store().addCorner(0)).toBe(1)
    expect(room().outline).toHaveLength(5)
    expect(room().openings.map((o) => o.host)).toEqual(['e0', 'e1', 'e2'])
    expect([left, right, side].map(place)).toEqual(places)

    expect(store().removeCorner(1)).toBeUndefined()
    expect(room().outline).toEqual(rectangleOutline(400, 300))
    expect(room().openings.map((o) => o.host)).toEqual(['e0', 'e0', 'e1'])
    expect([left, right, side].map(place)).toEqual(places)
    store().undo()
    store().undo()
    expect(room().openings.map((o) => o.host)).toEqual(['e0', 'e0', 'e1'])
  })

  it('removes the first corner, whose sides are the last one and the first one', () => {
    store().addCorner(3)
    const window = store().addOpening('e1', 150) ?? ''
    const before = place(window)
    store().drawOutline([[200, 0], [400, 0], [400, 300], [0, 300], [0, 0]])
    expect(room().openings[0].host).toBe('e1')
    expect(store().removeCorner(0)).toBeUndefined()
    expect(room().outline).toEqual([[400, 0], [400, 300], [0, 300], [0, 0]])
    expect(room().openings[0].host).toBe('e0')
    expect(place(window)).toEqual(before)
  })

  it('makes an L out of a rectangle: two corners more, and the one between them pulled inside', () => {
    store().addCorner(0)
    store().addCorner(2)
    store().moveCorner(2, 200, 150)
    expect(room().outline).toEqual(lShape)
  })

  it('refuses to split a short wall, and to go below three walls', () => {
    store().updateSide(0, { length: 380 })
    expect(store().addCorner(9)).toBeUndefined()
    expect(store().removeCorner(9)).toBe('This corner no longer exists.')
    expect(store().removeCorner(2)).toBeUndefined()
    expect(store().removeCorner(0)).toBe('A room has at least 3 walls.')
    store().drawOutline([[0, 0], [300, 0], [300, 15], [200, 200], [0, 200]])
    expect(store().addCorner(1)).toBeUndefined()
  })

  it('selects what it made, or says why it could not', () => {
    addAndSelectCorner(0)
    expect(ui().selection).toEqual({ kind: 'corner', index: 1 })
    removeCornerAndSelectSide(1)
    expect(ui().selection).toEqual({ kind: 'side', index: 0 })
    addAndSelectCorner(9)
    expect(ui().flash?.message).toBe('This wall is too short to be split.')
    store().removeCorner(0)
    removeCornerAndSelectSide(0)
    expect(ui().flash?.message).toBe('A room has at least 3 walls.')
  })

  it('drops the selection of a corner or a side when an undo renumbers them', () => {
    addAndSelectCorner(0)
    store().undo()
    // There is still a corner 1, but it is another one: Delete must not remove it.
    expect(ui().selection).toBeNull()
    store().addCorner(3)
    removeCornerAndSelectSide(0)
    store().undo()
    expect(ui().selection).toBeNull()
  })

  it('keeps the corner being dragged', () => {
    addAndSelectCorner(0)
    store().beginGesture()
    store().moveCorner(1, 200, -40)
    removeCornerAndSelectSide(1)
    expect(room().outline).toHaveLength(5)
    expect(ui().selection).toEqual({ kind: 'corner', index: 1 })
    store().endGesture()
  })

  it('tells a room full of corners from a wall too short', () => {
    // Splitting each side in turn, over and over, keeps them all long enough.
    for (let side = 0; room().outline.length < 40; side = (side + 2) % room().outline.length) store().addCorner(side)
    expect(room().outline).toHaveLength(40)
    addAndSelectCorner(0)
    expect(ui().flash?.message).toBe('A room has at most 40 walls.')
  })

  it('drops the selection of a side that an undo takes away', () => {
    store().addCorner(3)
    ui().select({ kind: 'side', index: 4 })
    store().undo()
    expect(ui().selection).toBeNull()
  })
})

describe('drawOutline', () => {
  it('takes a shape drawn either way around', () => {
    expect(store().drawOutline(lShape.toReversed())).toBeUndefined()
    expect(room().outline.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])).toEqual(lShape.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]))
    expect(steps()).toBe(1)
  })

  it('keeps the openings that stand where a wall was drawn, and drops the others', () => {
    const kept = store().addOpening('e3', 150) ?? ''
    store().addOpening('e0', 330)
    const before = place(kept)
    store().drawOutline(lShape)
    expect(room().openings.map((o) => [o.id, o.host])).toEqual([[kept, 'e5']])
    expect(place(kept)).toEqual(before)
  })

  it('refuses what is not the outline of a room', () => {
    expect(store().drawOutline([[0, 0], [100, 0]])).toMatch(/3 to 40 walls/)
    expect(store().drawOutline([[0, 0], [400, 300], [400, 0], [0, 300]])).toMatch(/cross/)
    expect(store().drawOutline('L')).toBeTypeOf('string')
    expect(steps()).toBe(0)
  })
})

describe('the rest of the scene', () => {
  it('resizes a rectangle where it stands, and refuses a length for another shape', () => {
    store().moveSide(3, 50)
    expect(store().updateRoom({ length: 500 })).toBeUndefined()
    expect(room().outline).toEqual([[-50, 0], [450, 0], [450, 300], [-50, 300]])
    store().drawOutline(lShape)
    expect(store().updateRoom({ length: 500 })).toMatch(/Only a rectangular room/)
    expect(store().updateRoom({ height: 280, name: 'L' })).toBeUndefined()
    expect(room()).toMatchObject({ height: 280, name: 'L', outline: lShape })
  })

  it('keeps the openings where they are when a length is typed, as when the wall is dragged', () => {
    const bottom = store().addOpening('e2', 100) ?? ''
    const before = place(bottom)
    store().updateRoom({ length: 500 })
    expect(place(bottom)).toEqual(before)
  })

  it('exports and imports an L-shaped room as it is', () => {
    store().drawOutline(lShape)
    store().addOpening('e2', 100, { type: 'door' })
    const { outline, openings } = room()
    expect(store().importRooms(serializeRooms({ models: [...store().models], rooms: [store().scene] }))).toBeUndefined()
    expect(room()).toMatchObject({ outline, openings })
    expect(roomSize(room())).toEqual({ length: 400, width: 300 })
  })
})
