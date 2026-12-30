import { z } from 'zod'

/*
 * The detailed look of a piece of furniture in 3D: simple parts put together, as in The Sims. It is only a look: the
 * plan, the collisions and the snapping keep using the shape and the size of the model.
 *
 * Coordinates are in cm in the box of the piece: x from its left to its right for someone who faces its front, y from
 * its back to its front, z from the floor up. The assembly is always stretched to the size of the model, so resizing
 * the piece never touches its parts, and its origin does not matter.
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

const triple = ({ min, max }: { min: number; max: number }) => {
  const value = z.number().min(min).max(max)
  return z.tuple([value, value, value])
}
const position = triple(LOOK_LIMITS.position)

const common = {
  /** What the part is, e.g. "front left leg". */
  name: z.string().max(60).default(''),
  material: MaterialSchema,
  /** Without a color, the part takes the one of the model. */
  color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
}

/** The box around a part: its corner with the smallest coordinates, and its extent along x, y and z. */
const box = { at: position, size: triple(LOOK_LIMITS.size) }

export const PartSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('block'),
    ...common,
    ...box,
    /** Rounding of its edges, in cm. */
    radius: z.number().min(0).max(LOOK_LIMITS.size.max).default(0),
    /** Turn around the x axis through its center, in degrees; its top goes to the back when positive. */
    tilt: z.number().min(LOOK_LIMITS.tilt.min).max(LOOK_LIMITS.tilt.max).default(0),
  }),
  z.object({
    type: z.literal('cylinder'),
    ...common,
    ...box,
    axis: z.enum(['x', 'y', 'z']).default('z'),
    /** Diameter of its end with the largest coordinate over the other: 1 is straight, 0 a cone. */
    taper: z.number().min(LOOK_LIMITS.taper.min).max(LOOK_LIMITS.taper.max).default(1),
  }),
  z
    .object({
      type: z.literal('bar'),
      ...common,
      from: position,
      to: position,
      thickness: z.number().min(LOOK_LIMITS.size.min).max(LOOK_LIMITS.size.max),
      /** Round section, instead of a square one. */
      round: z.boolean().default(false),
    })
    .refine(({ from, to }) => Math.hypot(...from.map((v, n) => to[n] - v)) >= LOOK_LIMITS.size.min, 'A bar needs two distinct ends.'),
  z.object({ type: z.literal('ellipsoid'), ...common, ...box }),
])

export type Part = z.infer<typeof PartSchema>

export const LookSchema = z.array(PartSchema).min(LOOK_LIMITS.parts.min).max(LOOK_LIMITS.parts.max)

export type Look = z.infer<typeof LookSchema>
