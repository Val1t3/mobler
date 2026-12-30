import { createId } from '@/lib/ids'
import { sameFurniture, type FurnitureModel } from './furniture-model'
import type { FurnishedRooms } from './rooms-file'
import type { Scene } from './scene'

/** The scene with the furniture of every layout pointing to other models; the same object if none changes. */
function withModelIds(scene: Scene, newIds: ReadonlyMap<string, string>): Scene {
  const isMoved = (modelId: string) => (newIds.get(modelId) ?? modelId) !== modelId
  if (!scene.layouts.some((l) => l.instances.some((i) => isMoved(i.modelId)))) return scene
  return {
    ...scene,
    layouts: scene.layouts.map((l) => ({ ...l, instances: l.instances.map((i) => ({ ...i, modelId: newIds.get(i.modelId) ?? i.modelId })) })),
  }
}

/**
 * Adds rooms that come with their own catalog to the shared one. A model that is already there, whatever its
 * id, is not added again: the rooms use the existing one. A different model whose id is taken gets a fresh id.
 * Two identical models that come together stay apart, since each can be edited on its own.
 */
export function mergeCatalogs(catalog: readonly FurnitureModel[], added: FurnishedRooms): FurnishedRooms {
  const models = [...catalog]
  const newIds = new Map<string, string>()
  const used = new Set<string>()
  for (const model of added.models) {
    const twins = models.filter((m) => !used.has(m.id) && sameFurniture(m, model))
    const twin = twins.find((m) => m.id === model.id) ?? twins[0]
    const id = twin?.id ?? (models.some((m) => m.id === model.id) ? createId('m') : model.id)
    if (!twin) models.push({ ...model, id })
    used.add(id)
    newIds.set(model.id, id)
  }
  return { models, rooms: added.rooms.map((scene) => withModelIds(scene, newIds)) }
}
