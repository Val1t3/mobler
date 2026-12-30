import { z } from 'zod'

/*
 * The detailed look of a piece of furniture in 3D: simple parts put together, as in The Sims. It is only a look: the
 * plan, the collisions and the snapping keep using the shape and the size of the model.
 *
 * Coordinates are in cm in the box of the piece: x from its left to its right for someone who faces its front, y from
 * its back to its front, z from the floor up. The assembly is always stretched to the size of the model, so resizing
 * the piece never touches its parts, and its origin does not matter.
 *
 * The descriptions are read by Claude, as part of the JSON schema of its answer (see photo-furniture.ts).
 */

export const LOOK_LIMITS = {
  parts: { min: 1, max: 40 },
  position: { min: -2000, max: 2000 },
  size: { min: 0.1, max: 2000 },
  /** Lean of a block, in degrees. */
  tilt: { min: -90, max: 90 },
  /** Diameter of one end of a cylinder over the other. */
  taper: { min: 0, max: 5 },
} as const

export const MATERIALS = ['wood', 'fabric', 'metal', 'glass', 'plastic'] as const
export const MaterialSchema = z.enum(MATERIALS)
export type Material = z.infer<typeof MaterialSchema>

const triple = ({ min, max }: { min: number; max: number }, description: string) => {
  const value = z.number().min(min).max(max)
  return z.tuple([value, value, value]).describe(`[x, y, z] in cm: ${description}`)
}

const common = {
  name: z.string().max(60).default('').describe('What the part is, such as "front left leg"'),
  material: MaterialSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('As #rrggbb. Left out for the parts in the main color of the piece, which the user can change'),
}

const box = {
  at: triple(LOOK_LIMITS.position, 'corner of the box around the part with the smallest coordinates'),
  size: triple(LOOK_LIMITS.size, 'extent of the part along each axis'),
}

/** The shape of a part, without the checks that a JSON schema cannot tell. */
export const PartShapeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('block'),
    ...common,
    ...box,
    radius: z.number().min(0).max(LOOK_LIMITS.size.max).default(0).describe('Rounding of the edges, in cm; 0 is sharp'),
    tilt: z
      .number()
      .min(LOOK_LIMITS.tilt.min)
      .max(LOOK_LIMITS.tilt.max)
      .default(0)
      .describe('Turn around the x axis through its center, in degrees: its top goes to the back when positive. at and size are those of the upright block'),
  }),
  z.object({
    type: z.literal('cylinder'),
    ...common,
    ...box,
    axis: z.enum(['x', 'y', 'z']).default('z'),
    taper: z
      .number()
      .min(LOOK_LIMITS.taper.min)
      .max(LOOK_LIMITS.taper.max)
      .default(1)
      .describe('Diameter of its end with the largest coordinate over the one of its other end: 1 is straight, 0 a cone'),
  }),
  z.object({
    type: z.literal('bar'),
    ...common,
    from: triple(LOOK_LIMITS.position, 'center of one end'),
    to: triple(LOOK_LIMITS.position, 'center of the other end'),
    thickness: z.number().min(LOOK_LIMITS.size.min).max(LOOK_LIMITS.size.max).describe('In cm'),
    round: z.boolean().default(false).describe('Round section, instead of a square one'),
  }),
  z.object({ type: z.literal('ellipsoid'), ...common, ...box }),
])

const hasLength = (part: z.infer<typeof PartShapeSchema>): boolean =>
  part.type !== 'bar' || Math.hypot(...part.from.map((v, n) => part.to[n] - v)) >= LOOK_LIMITS.size.min

export const PartSchema = PartShapeSchema.refine(hasLength, 'A bar needs two distinct ends.')

export type Part = z.infer<typeof PartSchema>

export const LookSchema = z.array(PartSchema).min(LOOK_LIMITS.parts.min).max(LOOK_LIMITS.parts.max)

export type Look = z.infer<typeof LookSchema>

/** The details that a part can do without. */
const DETAILS = ['name', 'color', 'radius', 'tilt', 'axis', 'taper', 'round']

/**
 * The look made of the parts that can be read; null without any. A part is only left out for its type, its material or
 * where it stands: a wrong detail takes its default instead, and a wrong color the one of the model.
 */
export function readableLook(parts: readonly unknown[]): Look | null {
  const read = parts.flatMap((part) => {
    if (typeof part !== 'object' || part === null) return []
    const wrong = PartSchema.safeParse(part).error?.issues.map(({ path }) => path[0]) ?? []
    const details = DETAILS.filter((key) => wrong.includes(key))
    return PartSchema.safeParse({ ...part, ...Object.fromEntries(details.map((key) => [key, undefined])) }).data ?? []
  })
  return read.length > 0 ? read.slice(0, LOOK_LIMITS.parts.max) : null
}
