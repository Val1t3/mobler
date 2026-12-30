import { createModel, emptyScene } from '@/domain/catalog'
import type { FurnitureModel } from '@/domain/furniture-model'
import type { Scene } from '@/domain/scene'
import { asMade, stepBack, usesModel, withChanges, withoutModel, type SceneStep } from './scene-step'

const chair = createModel({ name: 'Chair', category: 'seating', size: [45, 50, 90] })
const table = createModel({ name: 'Table', category: 'table', size: [120, 80, 75] })

const base = emptyScene({ name: 'Room', length: 400, width: 300, height: 250 })
/** The same room with one copy of each of these models. */
const holding = (...models: FurnitureModel[]): Scene => ({
  ...base,
  layouts: [{ id: 'current', name: 'Current', instances: models.map((m) => ({ id: `i-${m.id}`, modelId: m.id, x: 0, y: 0, rotation: 0 })) }],
})
const history = (past: SceneStep[], future: SceneStep[] = []) => ({ past, future })

describe('withChanges', () => {
  it('adds a model, unless it is there, and takes it away, unless it is used', () => {
    const add = { id: table.id, from: undefined, to: table }
    const remove = { id: table.id, from: table, to: undefined }
    expect(withChanges([chair], [add])).toEqual([chair, table])
    const edited = { ...table, name: 'Desk' }
    expect(withChanges([edited], [add])).toEqual([edited])
    expect(withChanges([chair, table], [remove])).toEqual([chair])
    expect(withChanges([chair, table], [remove], (id) => id === table.id)).toEqual([chair, table])
  })

  it('changes only the fields that still hold the value it knows, and ignores a missing model', () => {
    const change = { id: chair.id, from: chair, to: { ...chair, name: 'Stool', color: '#000000' } }
    expect(withChanges([{ ...chair, color: '#ffffff' }], [change])).toEqual([{ ...chair, name: 'Stool', color: '#ffffff' }])
    expect(withChanges([table], [change])).toEqual([table])
  })

  it('brings a detailed look back, unless the shape was changed from another room since', () => {
    const detailed: FurnitureModel = { ...table, look: [{ type: 'ellipsoid', name: '', material: 'wood', at: [0, 0, 0], size: [120, 80, 75] }] }
    const back = { id: table.id, from: table, to: detailed }
    expect(withChanges([{ ...table, name: 'Desk' }], [back])).toEqual([{ ...detailed, name: 'Desk' }])
    expect(withChanges([{ ...table, shape: 'cylinder' }], [back])).toEqual([{ ...table, shape: 'cylinder' }])
    // The seat depth left by a try of the corner sofa shape does not count for a box.
    expect(withChanges([{ ...table, seatDepth: 40 }], [back])).toEqual([{ ...detailed, seatDepth: 40 }])
  })

  it('leaves no look when neither the old nor the new one matches the shape', () => {
    const part = { type: 'ellipsoid', material: 'wood' } as const
    const look = (name: string): FurnitureModel['look'] => [{ ...part, at: [0, 0, 0], size: [120, 80, 75], name }]
    const from: FurnitureModel = { ...table, shape: 'angle', seatDepth: 40, look: look('old') }
    const to: FurnitureModel = { ...from, returnSide: 'left', look: look('new') }
    // Another room has changed the seat depth since.
    const current = { ...from, seatDepth: 30 }
    expect(withChanges([current], [{ id: table.id, from, to }])).toEqual([{ ...current, returnSide: 'left', look: null }])
  })

  it('drops a look added from another room when the shape it was made for goes away', () => {
    const round: FurnitureModel = { ...table, shape: 'cylinder' }
    const detailed: FurnitureModel = { ...round, look: [{ type: 'ellipsoid', name: '', material: 'wood', at: [0, 0, 0], size: [120, 80, 75] }] }
    expect(withChanges([detailed], [{ id: table.id, from: round, to: table }])).toEqual([table])
    expect(withChanges([detailed], [{ id: table.id, from: round, to: { ...round, name: 'Desk' } }])).toEqual([{ ...detailed, name: 'Desk' }])
  })

  it('keeps the seat of a corner sofa within its size', () => {
    const large: FurnitureModel = { ...table, size: [300, 200, 75] }
    const sofa: FurnitureModel = { ...large, shape: 'angle', seatDepth: 90 }
    expect(withChanges([sofa], [{ id: table.id, from: large, to: table }])).toEqual([{ ...sofa, size: table.size, seatDepth: 80 }])
  })
})

describe('asMade', () => {
  it('takes a model away as it is now', () => {
    const edited = { ...chair, name: 'Stool' }
    const remove = { id: chair.id, from: chair, to: undefined }
    expect(asMade([remove], [edited, table], [table])).toEqual([{ ...remove, from: edited }])
    expect(asMade([remove], [], [])).toEqual([remove])
  })

  it('tells what an edit really changed, so that the opposite one puts back all of it, and nothing else', () => {
    const [from, to]: FurnitureModel[] = [{ ...table, size: [300, 200, 75] }, table]
    const edit = { id: table.id, from, to }
    // Renamed and made a corner sofa from another room: its seat has to follow the size.
    const before: FurnitureModel[] = [{ ...from, name: 'Sofa', shape: 'angle', seatDepth: 90 }]
    const after = withChanges(before, [edit])
    expect(after[0]).toMatchObject({ name: 'Sofa', size: table.size, seatDepth: 80 })
    const [made] = asMade([edit], before, after)
    expect(withChanges(after, [{ id: table.id, from: made.to, to: made.from }])).toEqual(before)
  })

  it('leaves alone a model that is added, or that is gone', () => {
    const add = { id: table.id, from: undefined, to: table }
    const edit = { id: chair.id, from: chair, to: { ...chair, name: 'Stool' } }
    expect(asMade([add, edit], [], [table])).toEqual([add, edit])
  })
})

describe('usesModel', () => {
  it('looks at the scene, the undo steps and the redo steps', () => {
    const step = stepBack(holding(chair))
    expect(usesModel({ scene: holding(chair), history: history([]) }, chair.id)).toBe(true)
    expect(usesModel({ scene: base, history: history([step]) }, chair.id)).toBe(true)
    expect(usesModel({ scene: base, history: history([], [step]) }, chair.id)).toBe(true)
    expect(usesModel({ scene: base, history: history([step], [step]) }, table.id)).toBe(false)
  })
})

describe('withoutModel', () => {
  const add = (m: FurnitureModel) => ({ id: m.id, from: undefined, to: m })

  it('drops the steps that only concerned the model, before and after the present', () => {
    const room = {
      scene: holding(table, chair),
      history: history([stepBack(holding(), [add(table)]), stepBack(holding(table), [add(chair)])], [stepBack(holding(table))]),
    }
    expect(withoutModel(room, chair.id)).toEqual({ scene: holding(table), history: history([stepBack(holding(), [add(table)])]) })
  })

  it('keeps what a step does to other furniture', () => {
    const room = { scene: holding(table, chair), history: history([stepBack(holding(), [add(table), add(chair)])]) }
    expect(withoutModel(room, chair.id)).toEqual({ scene: holding(table), history: history([stepBack(holding(), [add(table)])]) })
  })
})
