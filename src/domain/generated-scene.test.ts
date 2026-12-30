import { CATEGORIES } from './catalog'
import { generatedScene } from './generated-scene'
import { computeIssues } from './geometry/collision'
import { furnitureBox } from './geometry/furniture'
import type { Point } from './geometry/math'
import { parseRooms } from './import'
import type { GeneratedRoom, Measurement } from './photo-room'
import { rectangleOutline, roomSize } from './room'

const room = { name: 'Office', height: 250, outline: rectangleOutline(400, 300) }
/** The top right quarter of the room is missing. */
const lShape: Point[] = [[0, 0], [200, 0], [200, 150], [400, 150], [400, 300], [0, 300]]
const empty: GeneratedRoom = { furniture: [], windows: [], doors: [], walls: [] }

const desk: GeneratedRoom['furniture'][number] = {
  key: 'desk',
  name: 'Desk',
  category: 'table',
  shape: 'box',
  width: 120,
  depth: 60,
  height: 75,
  color: '#aa8855',
  placements: [{ x: 200, y: 30, rotation: 0 }],
}
const window = { key: 'window', wall: 1, x: 100, y: 0, width: 120, height: 130, sill: 90 } as const
const door = { key: 'door', wall: 1, x: 100, y: 0, width: 80, height: 204, hinge: 'start', opensInward: true } as const

/** The scene and its furniture as the store gets it: repaired and validated by the import. */
function build(generated: Partial<GeneratedRoom>, measurements: Measurement[] = [], outline = room.outline) {
  const result = parseRooms({ version: 3, ...generatedScene({ ...room, outline }, { ...empty, ...generated }, measurements) })
  if (!result.ok) throw new Error(result.error)
  return { ...result.scenes[0], models: result.models }
}

describe('generatedScene', () => {
  it('builds the room with the dimensions of the user', () => {
    const scene = build({})
    expect(scene.room).toMatchObject({ name: 'Office', height: 250 })
    expect(roomSize(scene.room)).toEqual({ length: 400, width: 300 })
    expect(scene.models).toEqual([])
  })

  it('shares one model between identical pieces', () => {
    const placements = [0, 90, 180, 270].map((rotation, k) => ({ x: 100 + k * 50, y: 150, rotation }))
    const scene = build({ furniture: [{ ...desk, placements }] })
    expect(scene.models).toHaveLength(1)
    expect(scene.layouts[0].instances).toMatchObject(placements.map((p) => ({ ...p, modelId: scene.models[0].id })))
  })

  it('puts the measurements of the user before the estimates', () => {
    const scene = build({ furniture: [desk], windows: [window], doors: [{ ...door, wall: 4, x: 0 }] }, [
      { itemKey: 'desk', dimension: 'width', value: 143.5 },
      { itemKey: 'window', dimension: 'sill', value: 84 },
      { itemKey: 'door', dimension: 'width', value: 73 },
      { itemKey: 'ghost', dimension: 'width', value: 10 },
    ])
    expect(scene.models[0].size).toEqual([143.5, 60, 75])
    expect(scene.room.openings).toMatchObject([{ width: 120, sill: 84 }, { width: 73 }])
  })

  it.each([
    [1, 100, 0, 'e0', 100],
    [2, 400, 100, 'e1', 100],
    [3, 100, 300, 'e2', 300],
    [4, 0, 100, 'e3', 200],
  ] as const)('sets windows and doors in wall %i of a rectangle', (wall, x, y, host, position) => {
    expect(build({ windows: [{ ...window, wall, x, y }] }).room.openings).toMatchObject([{ type: 'window', host, position }])
    expect(build({ doors: [{ ...door, wall, x, y }] }).room.openings).toMatchObject([{ type: 'door', host, position, hinge: 'start', swing: 'right', sill: 0 }])
  })

  it('builds the shape confirmed by the user, with a door in the recess of an L and a window in a slanted wall', () => {
    const inL = build({ doors: [{ ...door, wall: 3, x: 300, y: 152 }] }, [], lShape)
    expect(inL.room.outline).toEqual(lShape)
    expect(inL.room.openings).toMatchObject([{ host: 'e2', position: 100 }])
    const pentagon: Point[] = [[0, 0], [400, 0], [400, 150], [250, 300], [0, 300]]
    const [slanted] = build({ windows: [{ ...window, wall: 3, x: 325, y: 225 }] }, [], pentagon).room.openings
    expect(slanted.host).toBe('e2')
    expect(slanted.position).toBeCloseTo(106.1)
  })

  it('takes the closest wall when the number is not one of the room', () => {
    const windows = [{ ...window, wall: 9, x: 300, y: 145 }, { ...window, wall: 0, x: 3, y: 200 }]
    expect(build({ windows }, [], lShape).room.openings).toMatchObject([{ host: 'e2', position: 100 }, { host: 'e5', position: 100 }])
  })

  it('takes the closest wall when the one given is too short for a door', () => {
    const step: Point[] = [[0, 0], [200, 0], [200, 15], [400, 15], [400, 300], [0, 300]]
    expect(build({ doors: [{ ...door, wall: 2, x: 300, y: 15 }] }, [], step).room.openings).toMatchObject([{ host: 'e2', position: 100 }])
  })

  it('brings the furniture out of the hollow of an L', () => {
    const scene = build({ furniture: [{ ...desk, placements: [{ x: 280, y: 120, rotation: 0 }, { x: 200, y: 60, rotation: 0 }, { x: 100, y: 30, rotation: 0 }] }] }, [], lShape)
    const { instances } = scene.layouts[0]
    const issues = [...computeIssues({ instances, models: scene.models, outline: lShape }).values()]
    expect(issues.filter((issue) => issue.out)).toEqual([])
    expect(instances[2]).toMatchObject({ x: 100, y: 30 })
  })

  it('opens a door out of the room, with its hinges at the far end', () => {
    expect(build({ doors: [{ ...door, hinge: 'end', opensInward: false }] }).room.openings).toMatchObject([{ hinge: 'end', swing: 'left' }])
  })

  it('keeps an estimated window under the ceiling and inside its wall, but not a measured height', () => {
    const tall = { ...window, x: 10, height: 220 }
    expect(build({ windows: [tall] }).room.openings).toMatchObject([{ position: 60, height: 160 }])
    expect(build({ windows: [tall] }, [{ itemKey: 'window', dimension: 'height', value: 200 }]).room.openings).toMatchObject([{ height: 200 }])
  })

  it('brings the furniture back inside the room, and centers what is larger', () => {
    const scene = build({
      furniture: [
        { ...desk, placements: [{ x: 395, y: -20, rotation: 90 }] },
        { ...desk, width: 500, placements: [{ x: 0, y: 150, rotation: 0 }] },
      ],
    })
    const [outside, large] = scene.layouts[0].instances
    const box = furnitureBox(outside, scene.models[0])
    expect(box.x2).toBeCloseTo(400)
    expect(box.y1).toBeCloseTo(0)
    expect(large).toMatchObject({ x: 200, y: 150 })
  })

  it('rounds the positions to a millimeter', () => {
    const scene = build({ furniture: [{ ...desk, placements: [{ x: 100.3337, y: 200.6661, rotation: 0 }] }] })
    expect(scene.layouts[0].instances[0]).toMatchObject({ x: 100.3, y: 200.7 })
  })

  it('keeps the values that the scene would refuse within their limits', () => {
    const scene = build({
      furniture: [{ ...desk, name: '  ', shape: 'angle', width: 0, depth: 5000, seatDepth: 400, color: 'brown', placements: [{ x: 0, y: 0, rotation: -90 }] }],
      walls: [
        { x1: 200, y1: -50, x2: 200, y2: 150, thickness: 0, type: 'full' },
        { x1: 50, y1: 50, x2: 50, y2: 50, thickness: 10, type: 'half' },
      ],
    })
    expect(scene.models[0]).toMatchObject({ name: 'Furniture', size: [1, 1000, 75], color: CATEGORIES.table.color })
    expect(scene.layouts[0].instances[0].rotation).toBe(270)
    expect(scene.room.walls).toHaveLength(1)
    expect(scene.room.walls[0].thickness).toBe(2)
  })

  it('places the furniture the user already has as it is, and tells the new pieces apart', () => {
    const [owned] = build({ furniture: [desk] }).models
    const kept = { ...owned, size: [140, 70, 74] as [number, number, number], name: 'My desk' }
    const measurements: Measurement[] = [{ itemKey: 'desk', dimension: 'width', value: 100 }]
    const furniture = [desk, { ...desk, name: 'Second desk' }, { ...desk, key: 'chair', name: 'Chair' }]
    const { models, rooms, created } = generatedScene(room, { ...empty, furniture }, measurements, new Map([['desk', kept]]))
    expect(models).toMatchObject([kept, { name: 'Chair' }])
    expect(created).toEqual([{ itemKey: 'chair', model: models[1] }])
    expect(rooms[0].layouts[0].instances.map((i) => i.modelId)).toEqual([kept.id, kept.id, models[1].id])
  })
})
