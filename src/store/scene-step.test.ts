import { createModel, emptyScene } from '@/domain/catalog'
import type { FurnitureModel } from '@/domain/furniture-model'
import type { Scene } from '@/domain/scene'
import { stepBack, usesModel, withChanges, withCurrentModels, withoutModel, type SceneStep } from './scene-step'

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

  it('keeps the seat of a corner sofa within its size', () => {
    const large: FurnitureModel = { ...table, size: [300, 200, 75] }
    const sofa: FurnitureModel = { ...large, shape: 'angle', seatDepth: 90 }
    expect(withChanges([sofa], [{ id: table.id, from: large, to: table }])).toEqual([{ ...sofa, size: table.size, seatDepth: 80 }])
  })
})

describe('withCurrentModels', () => {
  it('takes a model away as it is now, and leaves the other changes alone', () => {
    const edited = { ...chair, name: 'Stool' }
    const [remove, edit] = [{ id: chair.id, from: chair, to: undefined }, { id: table.id, from: table, to: { ...table, name: 'Desk' } }]
    expect(withCurrentModels([remove, edit], [edited, table])).toEqual([{ ...remove, from: edited }, edit])
    expect(withCurrentModels([remove], [])).toEqual([remove])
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
