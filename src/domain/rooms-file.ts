import { z } from 'zod'
import { SceneSchema } from './scene'

/**
 * The exported JSON: every room of the user, each with its own catalog and layouts. The first one is
 * the room shown. A file holding a single scene (`version: 1`) is the format before that: see `parseRooms`.
 */
export const RoomsFileSchema = z.object({
  version: z.literal(2),
  rooms: z
    .array(SceneSchema)
    .min(1, 'The file holds no room.')
    .refine((rooms) => new Set(rooms.map((s) => s.room.id)).size === rooms.length, 'Two rooms have the same id.'),
})

export type RoomsFile = z.infer<typeof RoomsFileSchema>
