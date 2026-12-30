import { MODEL_FIELDS, sameField, sameShape, type FurnitureModel } from '@/domain/furniture-model'
import { seatDepthOf } from '@/domain/geometry/furniture'
import type { Scene } from '@/domain/scene'
import type { History } from './history'

/*
 * The undo steps of a room. The catalog is shared by all the rooms, so a step does not hold a copy of it, only the
 * models it changed: undoing in one room leaves alone what was done to the catalog from the others.
 */

/** What a step does to a model of the catalog: `from` is undefined if it adds it, `to` if it takes it away. */
export interface ModelChange {
  readonly id: string
  readonly from: FurnitureModel | undefined
  readonly to: FurnitureModel | undefined
}

/** Where a step leads: the scene it brings back, and what it does to the catalog. */
export interface SceneStep {
  readonly scene: Scene
  readonly changes: readonly ModelChange[]
}

/** The step that comes back to `scene` once `changes` have been made. */
export const stepBack = (scene: Scene, changes: readonly ModelChange[] = []): SceneStep => ({
  scene,
  changes: changes.map(({ id, from, to }) => ({ id, from: to, to: from })),
})

/** Sets the fields that differ between `from` and `to`, except those that hold another value than `from` by now. */
function patched(model: FurnitureModel, from: FurnitureModel, to: FurnitureModel): FurnitureModel {
  const changed = MODEL_FIELDS.filter((key) => !sameField(from, to, key) && sameField(model, from, key))
  const next: FurnitureModel = { ...model, ...Object.fromEntries(changed.map((key) => [key, to[key]])) }
  // A look goes with the shape it was made for, and another room may have changed one or the other since.
  if (changed.includes('look')) {
    if (next.look && !sameShape(next, to)) next.look = sameShape(next, model) ? model.look : null
  } else if (!sameField(model, from, 'look') && !sameShape(next, model)) next.look = null
  // The size may come from one room and the corner sofa from another: its seat has to fit.
  return next.shape === 'angle' ? { ...next, seatDepth: seatDepthOf(next) } : next
}

/** The catalog after `changes`. A model that `isUsed` elsewhere is never taken away. */
export function withChanges(
  models: readonly FurnitureModel[],
  changes: readonly ModelChange[],
  isUsed: (modelId: string) => boolean = () => false,
): readonly FurnitureModel[] {
  return changes.reduce((current, { id, from, to }) => {
    if (!to) return isUsed(id) ? current : current.filter((m) => m.id !== id)
    if (!from) return current.some((m) => m.id === id) ? current : [...current, to]
    return current.map((m) => (m.id === id ? patched(m, from, to) : m))
  }, models)
}

/**
 * The changes as they were really made, from the catalog before and after them: another room may have edited the models
 * since, so some fields were left alone and others had to follow. This is what the opposite step has to put back.
 */
export const asMade = (changes: readonly ModelChange[], before: readonly FurnitureModel[], after: readonly FurnitureModel[]): ModelChange[] =>
  changes.map(({ id, from, to }) => {
    const find = (models: readonly FurnitureModel[]) => models.find((m) => m.id === id)
    return { id, from: from && (find(before) ?? from), to: from && to ? (find(after) ?? to) : to }
  })

const isPlaced = (scene: Scene, modelId: string): boolean => scene.layouts.some((l) => l.instances.some((i) => i.modelId === modelId))

/** True if a room holds a model, or would after some of its undo or redo steps. */
export const usesModel = ({ scene, history }: { scene: Scene; history: History<SceneStep> }, modelId: string): boolean =>
  [scene, ...[...history.past, ...history.future].map((step) => step.scene)].some((s) => isPlaced(s, modelId))

/** The scene without the instances of a model; the same object if it has none. */
const withoutInstances = (scene: Scene, modelId: string): Scene =>
  isPlaced(scene, modelId)
    ? { ...scene, layouts: scene.layouts.map((l) => ({ ...l, instances: l.instances.filter((i) => i.modelId !== modelId) })) }
    : scene

/**
 * A room without a model, as if it had never been there: neither its scene nor its undo and redo steps hold it any
 * more, and the steps that only concerned it are gone.
 */
export function withoutModel<T extends { scene: Scene; history: History<SceneStep> }>(room: T, modelId: string): T {
  const scene = withoutInstances(room.scene, modelId)
  const clean = (steps: readonly SceneStep[]): SceneStep[] => {
    const kept: SceneStep[] = []
    // From the present outwards: a step that leads to the scene next to it does nothing any more.
    let next = scene
    for (const step of steps.toReversed()) {
      const cleaned = { scene: withoutInstances(step.scene, modelId), changes: step.changes.filter((c) => c.id !== modelId) }
      if (cleaned.changes.length === 0 && JSON.stringify(cleaned.scene) === JSON.stringify(next)) continue
      kept.push(cleaned)
      next = cleaned.scene
    }
    return kept.toReversed()
  }
  return { ...room, scene, history: { past: clean(room.history.past), future: clean(room.history.future) } }
}
