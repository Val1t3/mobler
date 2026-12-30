import artifactExport from './__fixtures__/artifact-export.json'
import { CATEGORIES, demoRoom, emptyScene } from './catalog'
import type { FurnitureModel } from './furniture-model'
import { parseRooms, parseRoomsJson, readableRooms, serializeRooms } from './import'
import { ROOM_LIMITS, rectangleOutline } from './room'
import type { Scene } from './scene'

/** Reads the former format of a file, a single room with its own catalog, and gives them back the same way. */
function parseScene(input: unknown): { ok: true; scene: Scene & { models: FurnitureModel[] } } | { ok: false; error: string } {
  const result = parseRooms(input)
  return result.ok ? { ok: true, scene: { ...result.scenes[0], models: result.models } } : result
}

describe('parseRooms with a file exported by the prototype', () => {
  const result = parseScene(structuredClone(artifactExport))
  if (!result.ok) throw new Error(result.error)
  const { scene } = result

  it('keeps the room and the current layout', () => {
    expect(scene.room).toMatchObject({ id: 'living-room', name: 'Living room', height: 250 })
    expect(scene.currentLayout).toBe('current')
    expect(scene.layouts[0].instances).toHaveLength(3)
  })

  it('reads the categories, wall types and corner sofa fields, and maps an unknown category to other', () => {
    expect(scene.models.map((m) => m.category)).toEqual(['seating', 'seating', 'table', 'other'])
    expect(scene.models[1]).toMatchObject({ shape: 'angle', seatDepth: 95, returnSide: 'left', size: [260, 180, 85] })
    expect(scene.room.walls.map((w) => w.type)).toEqual(['full', 'half', 'curved'])
    expect(scene.room.walls[1]).toMatchObject({ thickness: 12, height: 105, bulge: 0 })
    expect(scene.room.walls[2].bulge).toBe(-40)
  })

  it('repairs what it can: colors, shapes, numbers, rotations', () => {
    expect(scene.models[1].color).toBe('#6f97c4')
    expect(scene.models[3]).toMatchObject({ shape: 'box', color: '#a0928a' })
    expect(scene.layouts[0].instances[1]).toMatchObject({ x: 350, rotation: 270 })
    expect(scene.layouts[0].instances[2].rotation).toBe(0)
  })

  it('maps window fields, fits them in their wall, and drops broken walls and windows', () => {
    expect(scene.room.walls.map((w) => w.id)).toEqual(['w1', 'w2', 'w3'])
    // o2 is 5000 cm wide on the 200 cm wall w1: narrowed to the wall, then centered on it.
    expect(scene.room.openings).toEqual([
      { id: 'o1', type: 'window', host: 'e0', position: 210, width: 120, height: 130, sill: 90 },
      { id: 'o2', type: 'window', host: 'w1', position: 100, width: 200, height: 120, sill: 0 },
    ])
  })

  it('drops the prototype fields mobler does not use', () => {
    expect(scene.models[0]).not.toHaveProperty('photo')
    expect(scene.models[0]).not.toHaveProperty('arm')
  })
})

describe('parseRooms errors', () => {
  it.each([
    ['no layouts', { room: { outline: [[0, 0], [1, 0], [1, 1]] }, models: [], layouts: [] }],
    ['an outline with two points', { room: { outline: [[0, 0], [1, 0]] }, models: [], layouts: [{ instances: [] }] }],
    ['a layout without instances', { room: { outline: [[0, 0], [1, 0], [1, 1]] }, models: [], layouts: [{}] }],
  ])('rejects %s', (_, input) => {
    expect(parseScene(input)).toEqual({ ok: false, error: 'room.outline or layouts is missing.' })
  })

  it('rejects a model without its three dimensions', () => {
    const input = { ...structuredClone(artifactExport), models: [{ id: 'm', name: 'X', size: [10, 10] }] }
    expect(parseScene(input)).toEqual({ ok: false, error: 'A piece of furniture has no size [width, depth, height].' })
  })

  it('replaces a color that is not a string with the category color', () => {
    const input = structuredClone(artifactExport)
    const models: Record<string, unknown>[] = input.models
    models[0] = { ...models[0], color: 42 }
    const result = parseScene(input)
    if (!result.ok) throw new Error(result.error)
    expect(result.scene.models[0].color).toBe(CATEGORIES.seating.color)
  })

  it('falls back to the defaults for values that are not English', () => {
    const input = structuredClone(artifactExport)
    const models: Record<string, unknown>[] = input.models
    const walls: Record<string, unknown>[] = input.room.walls
    models[1] = { ...models[1], category: 'assise', side: 'g' }
    walls[1] = { ...walls[1], type: 'demi' }
    const result = parseScene(input)
    if (!result.ok) throw new Error(result.error)
    expect(result.scene.models[1]).toMatchObject({ category: 'other', returnSide: 'right' })
    expect(result.scene.room.walls[1].type).toBe('full')
  })

  it('reports the path of a value the schema refuses', () => {
    const input = structuredClone(artifactExport)
    input.room.height = 90
    const result = parseScene(input)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/^Invalid value at room\.height/)
  })
})

describe('parseRooms repairs references', () => {
  const box = (id: string) => ({ id, name: id, size: [50, 50, 50] })
  const base = () => ({
    room: {
      outline: [[0, 0], [400, 0], [400, 300], [0, 300]],
      walls: [
        { id: 'w1', type: 'full', a: [100, 0], b: [100, 200] },
        { id: 'w2', type: 'half', a: [200, 0], b: [200, 200] },
      ],
      openings: [{ id: 'o1', host: 'e0', position: 100 }],
    },
    models: [box('m1'), box('m2')],
    layouts: [{ id: 'l1', instances: [{ id: 'i1', modelId: 'm1', x: 10, y: 10 }] }],
    currentLayout: 'l1',
  })

  function parse(input: unknown) {
    const result = parseScene(input)
    if (!result.ok) throw new Error(result.error)
    return result.scene
  }

  it('gives a fresh id to a repeated instance id and keeps the first one', () => {
    const input = base()
    input.layouts[0].instances.push({ id: 'i1', modelId: 'm2', x: 0, y: 0 })
    const [first, second] = parse(input).layouts[0].instances
    expect(first).toMatchObject({ id: 'i1', modelId: 'm1' })
    expect(second.modelId).toBe('m2')
    expect(second.id).not.toBe('i1')
  })

  it('keeps the same instance id in two different layouts', () => {
    const input = base()
    input.layouts.push({ id: 'l2', instances: [{ id: 'i1', modelId: 'm1', x: 0, y: 0 }] })
    expect(parse(input).layouts.map((l) => l.instances[0].id)).toEqual(['i1', 'i1'])
  })

  it('gives a fresh id to repeated model, layout, wall and window ids', () => {
    const input = base()
    input.models.push({ ...box('m1'), name: 'Another one' })
    input.layouts.push({ id: 'l1', instances: [] })
    input.room.walls.push({ id: 'w1', type: 'full', a: [0, 100], b: [100, 100] })
    input.room.openings.push({ id: 'o1', host: 'e1', position: 50 })
    const scene = parse(input)
    const ids = (items: { id: string }[]) => new Set(items.map((x) => x.id)).size
    expect(ids(scene.models)).toBe(3)
    expect(ids(scene.layouts)).toBe(2)
    expect(ids(scene.room.walls)).toBe(3)
    expect(ids(scene.room.openings)).toBe(2)
    expect(scene.models[0].id).toBe('m1')
    expect(scene.currentLayout).toBe('l1')
  })

  it('drops a wall without length', () => {
    const input = structuredClone(artifactExport)
    input.room.walls[0].b = [...input.room.walls[0].a]
    input.room.walls[0].id = 'dot'
    expect(parse(input).room.walls.map((w) => w.id)).not.toContain('dot')
  })

  it('renames a wall whose id is a room side', () => {
    const input = base()
    input.room.walls[0].id = 'e1'
    expect(parse(input).room.walls[0].id).not.toBe('e1')
  })

  it('drops an instance of an unknown model', () => {
    const input = base()
    input.layouts[0].instances.push({ id: 'i2', modelId: 'deleted', x: 0, y: 0 })
    expect(parse(input).layouts[0].instances.map((i) => i.id)).toEqual(['i1'])
  })

  it('falls back to the first layout when currentLayout names no layout', () => {
    expect(parse({ ...base(), currentLayout: 'missing' }).currentLayout).toBe('l1')
  })

  it('drops a window on an unknown wall or on a wall that is not full', () => {
    const input = base()
    input.room.openings.push(
      { id: 'o2', host: 'w1', position: 50 },
      { id: 'o3', host: 'w2', position: 50 },
      { id: 'o4', host: 'missing', position: 50 },
    )
    expect(parse(input).room.openings.map((o) => o.id)).toEqual(['o1', 'o2'])
  })
})

describe('parseRooms repairs the room outline and the windows', () => {
  const input = (outline: unknown[], openings: unknown[] = []) => ({
    room: { outline, openings, walls: [{ id: 'w1', type: 'full', a: [100, 50], b: [100, 60] }] },
    models: [],
    layouts: [{ id: 'l1', instances: [] }],
  })

  function parse(value: unknown) {
    const result = parseScene(value)
    if (!result.ok) throw new Error(result.error)
    return result.scene
  }

  it('keeps an outline of any shape', () => {
    for (const outline of [[[100, 0], [500, 0], [500, 400], [100, 400]], [[0, 0], [300, 0], [150, 200]]]) {
      expect(parse(input(outline)).room.outline).toEqual(outline)
    }
  })

  it('rebuilds a rectangle from 0,0 out of an outline that crosses itself', () => {
    expect(parse(input([[0, 0], [300, 200], [300, 0], [0, 200]])).room.outline).toEqual(rectangleOutline(300, 200))
  })

  it('turns a counterclockwise outline around, its openings staying in place', () => {
    const { room } = parse(
      input([[0, 0], [0, 300], [400, 300], [400, 0]], [
        { id: 'left', host: 'e0', position: 100 },
        { id: 'top', type: 'door', host: 'e3', position: 100, hinge: 'start' },
      ]),
    )
    expect(room.outline).toEqual([[400, 0], [400, 300], [0, 300], [0, 0]])
    // From 0,300 up to 0,0, then from 0,0 to 400,0.
    expect(room.openings).toMatchObject([{ host: 'e2', position: 200 }, { host: 'e3', position: 300, hinge: 'end' }])
  })

  it('drops the repeated corners, the openings keeping their side', () => {
    const { room } = parse(
      input([[0, 0], [400, 0], [400, 0], [400, 300], [0, 300], [0, 0]], [
        { id: 'top', host: 'e0', position: 100 },
        { id: 'right', host: 'e2', position: 100 },
        { id: 'w', host: 'w1', position: 5 },
      ]),
    )
    expect(room.outline).toEqual([[400, 0], [400, 300], [0, 300], [0, 0]])
    expect(room.openings).toMatchObject([{ id: 'top', host: 'e3' }, { id: 'right', host: 'e0' }])
  })

  it('clamps the sides of the room to ROOM_LIMITS', () => {
    expect(parse(input([[0, 0], [5000, 0], [5000, 10], [0, 10]])).room.outline).toEqual(
      rectangleOutline(ROOM_LIMITS.side.max, ROOM_LIMITS.side.min),
    )
    expect(parse(input(['x', 'y', 'z'])).room.outline).toEqual(rectangleOutline(ROOM_LIMITS.side.min, ROOM_LIMITS.side.min))
  })

  it('moves a window back inside its wall', () => {
    const outline = rectangleOutline(420, 300)
    const scene = parse(
      input(outline, [
        { id: 'o1', host: 'e0', position: 900, width: 120 },
        { id: 'o2', host: 'e1', position: -50, width: 100 },
      ]),
    )
    expect(scene.room.openings.map((o) => [o.position, o.width])).toEqual([
      [360, 120],
      [50, 100],
    ])
  })

  it('keeps a door, repairs its fields, and reads an opening without a type as a window', () => {
    const { room } = parse(
      input(rectangleOutline(400, 300), [
        { id: 'd1', type: 'door', host: 'e0', position: 100, width: 90, height: 210, sill: 0, hinge: 'end', swing: 'left' },
        { id: 'd2', type: 'door', host: 'e1', position: 100, sill: 50, hinge: 'top', swing: 3 },
        { id: 'o1', host: 'e2', position: 100 },
      ]),
    )
    expect(room.openings).toEqual([
      { id: 'd1', type: 'door', host: 'e0', position: 100, width: 90, height: 210, sill: 0, hinge: 'end', swing: 'left' },
      { id: 'd2', type: 'door', host: 'e1', position: 100, width: 83, height: 204, sill: 0, hinge: 'start', swing: 'right' },
      { id: 'o1', type: 'window', host: 'e2', position: 100, width: 100, height: 120, sill: 90 },
    ])
  })

  it('drops a window on a wall shorter than the narrowest window', () => {
    expect(parse(input(rectangleOutline(400, 300), [{ id: 'o1', host: 'w1', position: 5 }])).room.openings).toEqual([])
  })
})

describe('files with several rooms', () => {
  const kitchen = () => emptyScene({ name: 'Kitchen', length: 300, width: 200, height: 250 })
  const ids = (scenes: { room: { id: string } }[]) => scenes.map((s) => s.room.id)

  it('round-trips the rooms, in order', () => {
    const { models, scene } = demoRoom()
    const scenes = [scene, kitchen()]
    expect(parseRoomsJson(serializeRooms({ models, rooms: scenes }))).toEqual({ ok: true, models, scenes })
  })

  it('reads a file that holds a single scene, as exported before', () => {
    const { models, scene } = demoRoom()
    expect(parseRoomsJson(JSON.stringify({ version: 1, ...scene, models }))).toEqual({ ok: true, models, scenes: [scene] })
  })

  it('reads rooms that each hold their own catalog, and shares it: the same furniture is there once', () => {
    const { models, scene } = demoRoom()
    const [sofa, ...others] = models
    const attic = { ...scene, room: { ...scene.room, id: 'attic' }, models: [{ ...sofa, id: 'twin' }, { ...others[0], name: 'Old table' }] }
    attic.layouts = [{ id: 'l', name: 'L', instances: [{ id: 'i', modelId: 'twin', x: 0, y: 0, rotation: 0 }, { id: 'j', modelId: others[0].id, x: 0, y: 0, rotation: 0 }] }]
    attic.currentLayout = 'l'
    const result = parseRooms({ version: 2, rooms: [{ ...scene, models }, attic] })
    if (!result.ok) throw new Error(result.error)
    expect(result.models).toHaveLength(6)
    expect(result.models[5]).toMatchObject({ name: 'Old table' })
    expect(result.scenes[1].layouts[0].instances.map((i) => i.modelId)).toEqual([sofa.id, result.models[5].id])
  })

  it('refuses a file whose catalog cannot be read, and drops the furniture that is not in it', () => {
    const { models, scene } = demoRoom()
    expect(parseRooms({ version: 3, models: [{ ...models[0], size: [1] }], rooms: [scene] })).toEqual({
      ok: false,
      error: 'A piece of furniture has no size [width, depth, height].',
    })
    const result = parseRooms({ version: 3, models: models.slice(1), rooms: [scene] })
    expect(result.ok && result.scenes[0].layouts[0].instances).toHaveLength(4)
  })

  it('gives a fresh id to a repeated room', () => {
    const { models, scene } = demoRoom()
    const result = parseRooms({ version: 3, models, rooms: [scene, scene] })
    if (!result.ok) throw new Error(result.error)
    expect(result.scenes[0]).toEqual(scene)
    expect(new Set(ids(result.scenes)).size).toBe(2)
  })

  it.each([
    [{ version: 2, rooms: [] }, 'The file holds no room.'],
    [{ version: 2, rooms: 'none' }, 'The file holds no room.'],
    [{ version: 2, rooms: [{}] }, 'room.outline, models or layouts is missing.'],
    [{ version: 2, rooms: [{ ...kitchen(), models: [] }, { room: 1 }] }, 'Room 2: room.outline, models or layouts is missing.'],
    [{ version: 3, models: [], rooms: [kitchen(), { room: 1 }] }, 'Room 2: room.outline or layouts is missing.'],
    [null, 'room.outline, models or layouts is missing.'],
  ])('refuses the whole file when a room cannot be read (%#)', (input, error) => {
    expect(parseRooms(input)).toEqual({ ok: false, error })
  })

  it('keeps the readable rooms of a damaged saved list', () => {
    const room = kitchen()
    const { models } = demoRoom()
    expect(readableRooms([{ room: 1 }, room, null], [models[0], { size: [] }, null, models[1]])).toEqual({ models: models.slice(0, 2), rooms: [room] })
    expect(readableRooms([{ room: 1 }, { ...room, models }, null])).toEqual({ models, rooms: [room] })
    expect(readableRooms([undefined])).toEqual({ models: [], rooms: [] })
  })

  it('keeps the detailed look of a piece, without the parts that cannot be read', () => {
    const [sofa, table] = demoRoom().models
    const seat = { type: 'block', material: 'fabric', at: [0, 0, 20], size: [100, 50, 20] }
    const models = [{ ...sofa, look: [seat, { ...seat, size: [0, 1, 1] }, { type: 'pyramid' }, null] }, { ...table, look: [{ type: 'pyramid' }] }]
    const result = parseRooms({ version: 3, models, rooms: [kitchen()] })
    expect(result.ok && result.models.map((m) => m.look)).toEqual([[{ ...seat, name: '', radius: 0, tilt: 0 }], null])
    // Written and read again as it is.
    const again = result.ok && parseRoomsJson(serializeRooms({ models: result.models, rooms: result.scenes }))
    expect(again).toEqual(result)
  })

  it('repairs the details of a part instead of losing it', () => {
    const [sofa] = demoRoom().models
    const leg = { type: 'bar', material: 'wood', from: [0, 0, 0], to: [0, 0, 40], thickness: 4 }
    const look = [{ ...leg, name: 'x'.repeat(61), color: 'red', round: null }, { ...leg, name: 'leg', color: '#112233', round: true }, { ...leg, thickness: 0 }]
    const result = parseRooms({ version: 3, models: [{ ...sofa, look }], rooms: [kitchen()] })
    expect(result.ok && result.models[0].look).toEqual([{ ...leg, name: '', round: false }, { ...leg, name: 'leg', color: '#112233', round: true }])
  })

  it('limits the number of parts of a look', () => {
    const [sofa] = demoRoom().models
    const look = Array.from({ length: 60 }, () => ({ type: 'ellipsoid', material: 'wood', at: [0, 0, 0], size: [1, 1, 1] }))
    const result = parseRooms({ version: 3, models: [{ ...sofa, look }], rooms: [kitchen()] })
    expect(result.ok && result.models[0].look).toHaveLength(40)
  })

  it('reports invalid JSON', () => {
    const result = parseRoomsJson('{ nope')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/^Invalid JSON: /)
  })

  it('falls back to the first layout and default names', () => {
    const result = parseScene({
      room: { outline: [[0, 0], [200, 0], [200, 200], [0, 200]], name: '  ' },
      models: [],
      layouts: [{ id: 'x y!', instances: [] }],
    })
    expect(result.ok && result.scene).toMatchObject({ currentLayout: 'xy', room: { name: 'Room', height: 250 } })
  })
})
