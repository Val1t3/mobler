import { z } from 'zod'
import { lengthRangeTag } from '../lib/length-tags'
import { PointSchema, round1, type Point } from './geometry/math'
import { OUTLINE_LIMITS, clockwise, outlineBox, outlineProblem, type Outline } from './geometry/outline'
import { OpeningSchema } from './opening'
import { WallSchema } from './wall'

export const ROOM_LIMITS = {
  /** Length and width, from one end of the room to the other. */
  side: OUTLINE_LIMITS.size,
  height: { min: 150, max: 600 },
} as const

/**
 * A room: its floor outline, ceiling height, interior walls, windows and doors.
 * The outline is a polygon of any shape, clockwise on the plan (see geometry/outline).
 */
export const RoomSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
  outline: z.array(PointSchema).superRefine((outline, ctx) => {
    const message = outlineProblem(outline)
    if (message) ctx.addIssue({ code: 'custom', message })
  }),
  height: z.number().min(ROOM_LIMITS.height.min).max(ROOM_LIMITS.height.max),
  walls: z.array(WallSchema).default([]),
  openings: z.array(OpeningSchema).default([]),
})

export type Room = z.infer<typeof RoomSchema>

/** Outline of a rectangular room of `length` × `width` cm, clockwise from the top-left corner. */
export function rectangleOutline(length: number, width: number): Point[] {
  return [
    [0, 0],
    [length, 0],
    [length, width],
    [0, width],
  ]
}

/** Length (along x) and width (along y) of the room, in cm: those of its bounding box. */
export function roomSize({ outline }: { outline: Outline }): { length: number; width: number } {
  const { x1, y1, x2, y2 } = outlineBox(outline)
  return { length: x2 - x1, width: y2 - y1 }
}

const SIDE_MESSAGE = `Length and width must be between ${lengthRangeTag(ROOM_LIMITS.side.min, ROOM_LIMITS.side.max)}.`
const HEIGHT_MESSAGE = `The ceiling height must be between ${lengthRangeTag(ROOM_LIMITS.height.min, ROOM_LIMITS.height.max)}.`

const side = z.number({ error: SIDE_MESSAGE }).min(ROOM_LIMITS.side.min, SIDE_MESSAGE).max(ROOM_LIMITS.side.max, SIDE_MESSAGE)

/**
 * What the room form sends, in cm: `length` along x, `width` along y, ceiling `height`.
 * The messages are shown to the user, their lengths as tags (see lib/length-tags). An empty name becomes "My room".
 */
export const RoomDraftSchema = z.object({
  name: z
    .string()
    .trim()
    .max(60, 'The name is limited to 60 characters.')
    .transform((name) => name || 'My room'),
  length: side,
  width: side,
  height: z
    .number({ error: HEIGHT_MESSAGE })
    .min(ROOM_LIMITS.height.min, HEIGHT_MESSAGE)
    .max(ROOM_LIMITS.height.max, HEIGHT_MESSAGE),
})

/** The longest side: the diagonal of the largest room, rounded up. */
const MAX_SIDE = 4300
const LENGTH_MESSAGE = `The length must be between ${lengthRangeTag(OUTLINE_LIMITS.side.min, MAX_SIDE)}.`
const ANGLE_MESSAGE = `The angle must be between ${OUTLINE_LIMITS.angle.min}° and ${OUTLINE_LIMITS.angle.max}°.`

/** What the inspector sends to edit a side of the room, each field optional: its `length` in cm, and its interior `angle` in degrees with the side before it. */
export const SideDraftSchema = z
  .object({
    length: z.number({ error: LENGTH_MESSAGE }).min(OUTLINE_LIMITS.side.min, LENGTH_MESSAGE).max(MAX_SIDE, LENGTH_MESSAGE),
    angle: z.number({ error: ANGLE_MESSAGE }).min(OUTLINE_LIMITS.angle.min, ANGLE_MESSAGE).max(OUTLINE_LIMITS.angle.max, ANGLE_MESSAGE),
  })
  .partial()

export type SideDraft = z.input<typeof SideDraftSchema>

/** The corners of an outline drawn on the plan, in cm, in either direction: made clockwise and rounded to a millimeter. */
export const DrawnOutlineSchema = z
  .array(PointSchema)
  .transform((corners) => clockwise(corners.map(([x, y]): Point => [round1(x), round1(y)])))
  .superRefine((outline, ctx) => {
    const message = outlineProblem(outline)
    if (message) ctx.addIssue({ code: 'custom', message })
  })

export type RoomDraft = z.input<typeof RoomDraftSchema>
