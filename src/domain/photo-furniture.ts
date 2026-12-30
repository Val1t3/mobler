import { z } from 'zod'
import { FALLBACK_COLOR, safeColor } from '@/lib/color'
import { LOOK_LIMITS, LookSchema, PartShapeSchema, readableLook, type Look } from './furniture-look'
import { CategorySchema, FURNITURE_LIMITS, FurnitureModelSchema, type FurnitureModel } from './furniture-model'
import { defaultSeatDepth, seatDepthOf } from './geometry/furniture'
import { clamp, round1 } from './geometry/math'
import { PhotoSchema, PhotosSchema } from './photo-room'

/*
 * What the browser and the local relay (server/claude-room) exchange to give a piece of furniture its detailed look, from
 * photos or from a request of the user, or to detail the new furniture of a room. Every length is in cm. The descriptions are read by Claude, as part of the JSON
 * schema of its answer.
 */

export const FURNITURE_PHOTO_LIMITS = { photos: 4, subject: 200, instruction: 500 } as const

const OutlineSchema = FurnitureModelSchema.pick({ shape: true, seatDepth: true, returnSide: true })

const knownLength = z.number().min(FURNITURE_LIMITS.size.min).max(FURNITURE_LIMITS.size.max).nullable()

export const FurnitureRequestSchema = z
  .object({
    /** Optional when a look is there to be corrected. */
    photos: z.array(PhotoSchema).max(FURNITURE_PHOTO_LIMITS.photos),
    /** Which piece it is, since a photo may show several. */
    subject: z.string().trim().max(FURNITURE_PHOTO_LIMITS.subject),
    /** Width, depth and height, exact; null for those Claude has to estimate. */
    size: z.tuple([knownLength, knownLength, knownLength]),
    /** The outline the piece has on the plan, which its look has to match; null if Claude has to find it. */
    outline: OutlineSchema.nullable(),
    /** What the user wants to change in the look the piece has. */
    correction: z
      .object({
        look: LookSchema,
        color: FurnitureModelSchema.shape.color,
        instruction: z.string().trim().min(1).max(FURNITURE_PHOTO_LIMITS.instruction),
      })
      .nullable(),
  })
  .refine(({ photos, correction }) => photos.length > 0 || correction !== null)

export type FurnitureRequest = z.infer<typeof FurnitureRequestSchema>

const cm = z.number().describe('In cm')

export const FurnitureAnswerSchema = z.object({
  name: z.string().max(60).describe('Short name for the catalog, such as "Oak desk"'),
  category: CategorySchema,
  shape: FurnitureModelSchema.shape.shape.unwrap().describe('Outline seen from above: box (rectangle), cylinder (round or oval) or angle (L-shaped corner sofa)'),
  seatDepth: z.number().optional().describe('Corner sofa only: depth of the seat, in cm'),
  returnSide: z.enum(['left', 'right']).optional().describe('Corner sofa only: side of the return, for someone facing the front'),
  color: z.string().describe('Main color, as #rrggbb'),
  width: cm,
  depth: cm,
  height: cm,
  parts: z.array(PartShapeSchema).min(LOOK_LIMITS.parts.min).max(LOOK_LIMITS.parts.max),
})

export type FurnitureAnswer = z.infer<typeof FurnitureAnswerSchema>

/** A piece as Claude described it, ready to fill the form. */
export type DescribedFurniture = Omit<FurnitureModel, 'id' | 'link' | 'look'> & { look: Look }

/**
 * The piece that Claude described, brought within the limits of the furniture. The lengths and the outline of the
 * request are imposed, whatever it answered. Undefined if none of its parts can be shown.
 */
export function describedFurniture(answer: FurnitureAnswer, { size: known, outline }: Pick<FurnitureRequest, 'size' | 'outline'>): DescribedFurniture | undefined {
  const look = readableLook(answer.parts)
  if (!look) return undefined
  const { min, max } = FURNITURE_LIMITS.size
  const seen = [answer.width, answer.depth, answer.height] as const
  const lengthAt = (n: 0 | 1 | 2) => known[n] ?? clamp(round1(seen[n]), min, max)
  const size: FurnitureModel['size'] = [lengthAt(0), lengthAt(1), lengthAt(2)]
  const { shape, seatDepth, returnSide } = outline ?? {
    shape: answer.shape,
    seatDepth: round1(answer.seatDepth ?? defaultSeatDepth(size)),
    returnSide: answer.returnSide ?? 'right',
  }
  return {
    name: answer.name.trim(),
    category: answer.category,
    shape,
    size,
    seatDepth: shape === 'angle' ? seatDepthOf({ size, seatDepth }) : seatDepth,
    returnSide,
    color: safeColor(answer.color),
    look,
  }
}

/** Pieces detailed in one call: more of them could take longer than the relay waits. */
export const LOOKS_BATCH = 8
/** Parts asked for each of them, fewer than for a piece on its own. */
export const BATCH_PARTS = 12

const PieceSchema = OutlineSchema.extend({
  id: z.string().min(1),
  name: FurnitureModelSchema.shape.name,
  /** What it looks like and where it stands, from the analysis of the photos. */
  description: z.string().max(1100),
  size: FurnitureModelSchema.shape.size,
})
export type PieceToDetail = z.infer<typeof PieceSchema>

/** The photos of a room, and some of its furniture to be detailed, whose sizes are final. */
export const LooksRequestSchema = z.object({ photos: PhotosSchema, pieces: z.array(PieceSchema).min(1).max(LOOKS_BATCH) })
export type LooksRequest = z.infer<typeof LooksRequestSchema>

export const LooksAnswerSchema = z.object({
  pieces: z
    .array(
      z.object({
        id: z.string().describe('Id of the piece, as given'),
        color: z.string().describe('Main color, as #rrggbb'),
        parts: z.array(PartShapeSchema).max(LOOK_LIMITS.parts.max),
      }),
    )
    .max(LOOKS_BATCH),
})
export type LooksAnswer = z.infer<typeof LooksAnswerSchema>

/** The models with the looks Claude gave them. One that it left out, or none of whose parts can be shown, stays as it is. */
export function withLooks(models: readonly FurnitureModel[], { pieces }: LooksAnswer): FurnitureModel[] {
  return models.map((model) => {
    const piece = pieces.find((p) => p.id === model.id)
    const look = piece && readableLook(piece.parts)
    if (!look) return model
    const color = safeColor(piece.color)
    return { ...model, look, color: color === FALLBACK_COLOR ? model.color : color }
  })
}
