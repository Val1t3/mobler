import { z } from 'zod'
import { FurnitureModelSchema } from './furniture-model'
import { SceneSchema } from './scene'

/**
 * The exported JSON: the furniture catalog, and every room of the user, which share it. The first one is
 * the room shown. The formats before that, where each room held its own catalog (`version: 2`) and where the
 * file was a single room (`version: 1`), can still be imported: see `parseRooms`.
 */
export const RoomsFileSchema = z
  .object({
    version: z.literal(3),
    models: z.array(FurnitureModelSchema).refine((models) => new Set(models.map((m) => m.id)).size === models.length, 'Two pieces of furniture have the same id.'),
    rooms: z
      .array(SceneSchema)
      .min(1, 'The file holds no room.')
      .refine((rooms) => new Set(rooms.map((s) => s.room.id)).size === rooms.length, 'Two rooms have the same id.'),
  })
  .superRefine(({ models, rooms }, ctx) => {
    const modelIds = new Set(models.map((m) => m.id))
    rooms.forEach(({ layouts }, r) =>
      layouts.forEach(({ instances }, l) =>
        instances.forEach(({ modelId }, i) => {
          if (modelIds.has(modelId)) return
          ctx.addIssue({ code: 'custom', message: `Unknown model "${modelId}"`, path: ['rooms', r, 'layouts', l, 'instances', i, 'modelId'] })
        }),
      ),
    )
  })

export type RoomsFile = z.infer<typeof RoomsFileSchema>

/** Rooms with the catalog they share. */
export type FurnishedRooms = Pick<RoomsFile, 'models' | 'rooms'>
