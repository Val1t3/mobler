import { CATEGORIES } from '@/domain/catalog'
import type { Look } from '@/domain/furniture-look'
import { FURNITURE_LIMITS, FurnitureModelSchema, type FurnitureDraft, type FurnitureModel } from '@/domain/furniture-model'
import { defaultSeatDepth, seatDepthOf } from '@/domain/geometry/furniture'
import type { DescribedFurniture } from '@/domain/photo-furniture'
import { safeColor } from '@/lib/color'

/** The lengths of the form, in cm; NaN while a field holds no valid length. */
export interface FormLengths {
  width: number
  depth: number
  height: number
  seatDepth: number
}

/** The furniture form as typed, read into a draft on submit. */
export interface FormValues extends FormLengths {
  name: string
  category: string
  shape: string
  returnSide: string
  color: string
  link: string
}

export function formValues(draft: FurnitureDraft): FormValues {
  const [width, depth, height] = draft.size
  return {
    name: draft.name,
    category: draft.category,
    shape: draft.shape ?? 'box',
    width,
    depth,
    height,
    seatDepth: draft.seatDepth ?? 90,
    returnSide: draft.returnSide ?? 'right',
    color: safeColor(draft.color ?? CATEGORIES[draft.category].color),
    link: draft.link ?? '',
  }
}

type Size = FurnitureModel['size']

export const isLength = (cm: number): boolean => cm >= FURNITURE_LIMITS.size.min && cm <= FURNITURE_LIMITS.size.max

/** The size typed in the form; undefined while one of its fields is not a length within the limits. */
export function sizeOf({ width, depth, height }: FormValues): Size | undefined {
  const size: Size = [width, depth, height]
  return size.every(isLength) ? size : undefined
}

/** The seat depth brought within the size of the piece, as the store does when it has no field. */
function fittedSeatDepth(v: FormValues): number {
  const size = sizeOf(v)
  return size ? seatDepthOf({ size, seatDepth: v.seatDepth }) : v.seatDepth
}

/**
 * The form's values as the store's input: the store validates them with FurnitureDraftSchema.
 * The corner sofa fields are hidden for the other shapes, so they are only sent for it.
 */
export const toInput = (v: FormValues, look: Look | null) => ({
  name: v.name,
  category: v.category,
  shape: v.shape,
  size: [v.width, v.depth, v.height],
  // The seat has no field while there is a look: it follows the size.
  ...(v.shape === 'angle' ? { seatDepth: look ? fittedSeatDepth(v) : v.seatDepth, returnSide: v.returnSide } : {}),
  color: v.color,
  link: v.link,
  look,
})

const OutlineSchema = FurnitureModelSchema.pick({ shape: true, seatDepth: true, returnSide: true })

/** The outline picked in the form, which a detailed look has to match; null if it is not valid. */
export const outlineOf = (v: FormValues) => OutlineSchema.safeParse({ ...v, seatDepth: fittedSeatDepth(v) }).data ?? null

/** The values a look was made for: they come back with it. */
export const lookValues = ({ color, shape, seatDepth, returnSide }: FormValues): Partial<FormValues> => ({ color, shape, seatDepth, returnSide })

/** The same, for a piece that Claude is about to describe as a whole again. */
export const describedValues = (v: FormValues): Partial<FormValues> => ({ ...lookValues(v), category: v.category, ...lengthsOf(v) })

export type PieceLengths = Omit<FormLengths, 'seatDepth'>

export const lengthsOf = ({ width, depth, height }: PieceLengths): PieceLengths => ({ width, depth, height })

/** The lengths the user knows: those typed with the photos, then those changed in the form since it was `filled` in. */
export function knownLengths(known: PieceLengths, v: PieceLengths, filled: PieceLengths): PieceLengths {
  const pick = (key: keyof PieceLengths) => (Object.is(v[key], filled[key]) ? known[key] : v[key])
  return { width: pick('width'), depth: pick('depth'), height: pick('height') }
}

/** Picking the corner sofa shape brings the seat depth within the piece, as the inspector does. */
export function withShape(v: FormValues, shape: string): FormValues {
  if (shape !== 'angle' || v.shape === 'angle') return { ...v, shape }
  const fitting = defaultSeatDepth([v.width, v.depth])
  return { ...v, shape, seatDepth: Math.min(v.seatDepth || fitting, fitting) }
}

/** A new piece filled in from what Claude saw; a name already typed is kept. */
export function withDescription(v: FormValues, { name, category, shape, size: [width, depth, height], seatDepth: seat, returnSide, color }: DescribedFurniture): FormValues {
  return { ...v, name: v.name.trim() || name, category, shape, width, depth, height, seatDepth: seat, returnSide, color }
}
