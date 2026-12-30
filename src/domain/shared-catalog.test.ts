import { createModel, demoRoom } from './catalog'
import { RoomsFileSchema } from './rooms-file'
import type { Scene } from './scene'
import { mergeCatalogs } from './shared-catalog'

const chair = createModel({ name: 'Chair', category: 'seating', size: [45, 50, 90] })
const table = createModel({ name: 'Table', category: 'table', size: [120, 80, 75] })

/** A room with one copy of each of these models. */
const roomWith = (...modelIds: string[]): Scene => ({
  ...demoRoom().scene,
  layouts: [{ id: 'current', name: 'Current', instances: modelIds.map((modelId, k) => ({ id: `i${k}`, modelId, x: 0, y: 0, rotation: 0 })) }],
})
const modelIdsOf = (scene: Scene) => scene.layouts[0].instances.map((i) => i.modelId)

describe('mergeCatalogs', () => {
  it('uses the furniture already there, whatever its id, and adds the rest', () => {
    const merged = mergeCatalogs([chair], { models: [{ ...chair, id: 'twin' }, table], rooms: [roomWith('twin', table.id)] })
    expect(merged.models).toEqual([chair, table])
    expect(modelIdsOf(merged.rooms[0])).toEqual([chair.id, table.id])
  })

  it('gives a fresh id to a different piece whose id is taken', () => {
    const { models, rooms } = mergeCatalogs([chair], { models: [{ ...table, id: chair.id }], rooms: [roomWith(chair.id)] })
    expect(models).toHaveLength(2)
    expect(models[1]).toMatchObject({ name: 'Table' })
    expect(models[1].id).not.toBe(chair.id)
    expect(modelIdsOf(rooms[0])).toEqual([models[1].id])
  })

  it('keeps apart two identical pieces of the catalog that is merged again, and leaves the rooms untouched', () => {
    const catalog = [chair, { ...chair, id: 'second' }]
    const room = roomWith(chair.id, 'second')
    const merged = mergeCatalogs(catalog, { models: catalog, rooms: [room] })
    expect(merged.models).toEqual(catalog)
    expect(merged.rooms[0]).toBe(room)
  })

  it.each([
    ['an empty catalog', []],
    ['a catalog that has one', [chair]],
    ['a catalog that has both', [chair, { ...chair, id: 'other' }]],
  ])('keeps apart two identical pieces of a room added to %s, and adds nothing the second time', (_, catalog) => {
    const added = { models: [{ ...chair, id: 'first' }, { ...chair, id: 'second' }], rooms: [roomWith('first', 'second')] }
    const merged = mergeCatalogs(catalog, added)
    expect(merged.models).toHaveLength(2)
    expect(modelIdsOf(merged.rooms[0])).toEqual(merged.models.map((m) => m.id))
    expect(mergeCatalogs(merged.models, added)).toEqual(merged)
  })
})

describe('RoomsFileSchema', () => {
  const { models, scene } = demoRoom()

  it('accepts a catalog and the rooms that share it', () => {
    expect(RoomsFileSchema.safeParse({ version: 3, models, rooms: [scene] }).success).toBe(true)
  })

  it.each([
    ['a repeated model', { models: [...models, models[0]] }, ['models']],
    ['a repeated room', { rooms: [scene, scene] }, ['rooms']],
    ['an instance of an unknown model', { models: models.slice(1) }, ['rooms', 0, 'layouts', 0, 'instances', 0, 'modelId']],
  ])('rejects %s', (_, change, path) => {
    const result = RoomsFileSchema.safeParse({ version: 3, models, rooms: [scene], ...change })
    expect(result.error?.issues[0].path).toEqual(path)
  })
})
