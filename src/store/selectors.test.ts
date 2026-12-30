import { TEMPLATE_PREVIEWS } from '@/domain/catalog'
import type { FurnitureModel } from '@/domain/furniture-model'
import type { Scene } from '@/domain/scene'
import type { Wall } from '@/domain/wall'
import {
  selectCanRedo,
  selectCanUndo,
  selectConflictCount,
  selectCurrentLayout,
  selectFreeFloorArea,
  selectInstance,
  selectInstanceCounts,
  selectInstances,
  selectIssues,
  selectModel,
  selectModels,
  selectModelUses,
  selectPlacementPreview,
  selectRoom,
  selectWall,
  selectWallObstacles,
  selectWallOverlaps,
  selectionExists,
} from './selectors'
import { stepBack } from './scene-step'

const models: FurnitureModel[] = [{ id: 'box', name: 'Box', category: 'other', shape: 'box', size: [100, 50, 80], seatDepth: 90, returnSide: 'right', color: '#123456', link: '', look: null }]

const scene: Scene = {
  room: {
    id: 'r',
    name: 'Room',
    outline: [[0, 0], [400, 0], [400, 300], [0, 300]],
    height: 250,
    walls: [{ id: 'w', type: 'full', a: [0, 250], b: [100, 250], thickness: 10, height: 110, bulge: 0 }],
    openings: [{ id: 'o', type: 'window', host: 'e0', position: 100, width: 80, height: 120, sill: 90 }],
  },
  layouts: [
    { id: 'other', name: 'Other', instances: [] },
    {
      id: 'l',
      name: 'Current',
      instances: [
        { id: 'a', modelId: 'box', x: 100, y: 100, rotation: 0 },
        { id: 'b', modelId: 'box', x: 120, y: 100, rotation: 0 },
        { id: 'c', modelId: 'box', x: 300, y: 200, rotation: 0 },
      ],
    },
  ],
  currentLayout: 'l',
}
const state = { models, scene }

describe('selectors', () => {
  it('previews what a placement source would put on the plan', () => {
    expect(selectPlacementPreview({ modelId: 'box' })(state)).toBe(models[0])
    expect(selectPlacementPreview({ modelId: 'missing' })(state)).toBeUndefined()
    expect(selectPlacementPreview({ template: 2 })(state)).toBe(TEMPLATE_PREVIEWS[2])
    expect(selectPlacementPreview({ template: 99 })(state)).toBeUndefined()
    expect(selectPlacementPreview(undefined)(state)).toBeUndefined()
  })

  it('reads the room, the catalog and the current layout', () => {
    expect(selectRoom(state)).toBe(scene.room)
    expect(selectModels(state)).toBe(models)
    expect(selectCurrentLayout(state).id).toBe('l')
    expect(selectInstances(state).map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })

  it('finds an instance and a model by id', () => {
    expect(selectInstance('b')(state)?.x).toBe(120)
    expect(selectInstance('missing')(state)).toBeUndefined()
    expect(selectInstance(undefined)(state)).toBeUndefined()
    expect(selectModel('box')(state)?.name).toBe('Box')
    expect(selectModel(undefined)(state)).toBeUndefined()
  })

  it('tells whether there is something to undo or redo', () => {
    expect(selectCanUndo({ history: { past: [stepBack(scene)], future: [] } })).toBe(true)
    expect(selectCanRedo({ history: { past: [stepBack(scene)], future: [] } })).toBe(false)
  })

  it('reports the conflicts of the current layout, memoized on the scene', () => {
    const issues = selectIssues(state)
    expect([...issues.keys()]).toEqual(['a', 'b'])
    expect(selectIssues({ models, scene })).toBe(issues)
    expect(selectConflictCount(state)).toBe(2)
    const moved = { ...scene, layouts: [scene.layouts[0], { ...scene.layouts[1], instances: scene.layouts[1].instances.slice(1) }] }
    expect(selectIssues({ models, scene: moved }).size).toBe(0)
  })

  it('counts the instances of each model, memoized on the layout', () => {
    const counts = selectInstanceCounts(state)
    expect(counts.get('box')).toBe(3)
    expect(selectInstanceCounts(state)).toBe(counts)
  })

  it('tells the rooms that hold a model, every layout counted, memoized on the rooms', () => {
    const placed = (id: string) => [{ id, modelId: 'box', x: 0, y: 0, rotation: 0 }]
    const attic: Scene = { ...scene, room: { ...scene.room, id: 'attic', name: 'Attic' }, layouts: [{ ...scene.layouts[1], instances: placed('y') }] }
    const empty: Scene = { ...attic, layouts: [scene.layouts[0]] }
    const rooms = {
      scene: { ...scene, layouts: [{ ...scene.layouts[0], instances: placed('z') }, scene.layouts[1]] },
      otherRooms: [empty, attic].map((s) => ({ scene: s, history: { past: [], future: [] } })),
    }
    expect(selectModelUses(rooms).get('box')).toEqual([
      { roomId: 'r', roomName: 'Room', copies: 4, current: true },
      { roomId: 'attic', roomName: 'Attic', copies: 1, current: false },
    ])
    expect(selectModelUses(rooms).get('missing')).toBeUndefined()
    expect(selectModelUses(rooms)).toBe(selectModelUses({ ...rooms }))
  })

  it('computes the free floor area', () => {
    expect(selectFreeFloorArea(state)).toBe(400 * 300 - 3 * 100 * 50)
  })

  it('tells whether the selected item still exists', () => {
    expect(selectionExists(scene, { kind: 'furniture', id: 'a' })).toBe(true)
    expect(selectionExists(scene, { kind: 'furniture', id: 'gone' })).toBe(false)
    expect(selectionExists(scene, { kind: 'wall', id: 'w' })).toBe(true)
    expect(selectionExists(scene, { kind: 'opening', id: 'o' })).toBe(true)
    expect(selectionExists(scene, { kind: 'opening', id: 'w' })).toBe(false)
  })

  it('reports the furniture that overlaps an interior wall', () => {
    const wall: Wall = { id: 'w2', type: 'half', a: [300, 100], b: [300, 190], thickness: 10, height: 110, bulge: 0 }
    const walled = { models, scene: { ...scene, room: { ...scene.room, walls: [...scene.room.walls, wall] } } }
    expect(selectIssues(walled).get('c')).toEqual({ out: false, hit: false, wall: true, door: false })
    expect(selectWallOverlaps('w2')(walled)).toBe(1)
    expect(selectWallOverlaps('w')(walled)).toBe(0)
    expect(selectWallOverlaps('missing')(walled)).toBe(0)
    expect(selectWall('w2')(walled)).toBe(wall)
    expect(selectWall(undefined)(walled)).toBeUndefined()
    expect(selectWallObstacles(walled)).toHaveLength(2)
    // Memoized on the walls.
    expect(selectWallObstacles(walled)).toBe(selectWallObstacles({ scene: { ...walled.scene } }))
  })
})
