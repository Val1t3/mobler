import { FALLBACK_COLOR, safeColor } from '@/lib/color'
import { createId } from '@/lib/ids'
import { CATEGORIES, emptyScene } from './catalog'
import { FURNITURE_LIMITS, FurnitureModelSchema, type FurnitureModel } from './furniture-model'
import { fitInRoom } from './geometry/collision'
import { clamp, round1, type Point } from './geometry/math'
import { hostSegment, nearestHost, positionAlong } from './geometry/openings'
import { MIN_OPENING_WIDTH, OPENING_LIMITS, roomSide, type Opening } from './opening'
import { measurementId, type Dimension, type GeneratedRoom, type Measurement, type OwnedFurniture } from './photo-room'
import { roomSize, type Room } from './room'
import type { FurnishedRooms } from './rooms-file'
import { HALF_WALL_HEIGHT, WALL_LIMITS, type Wall } from './wall'

type GeneratedFurniture = GeneratedRoom['furniture'][number]
type GeneratedOpening = GeneratedRoom['windows'][number] | GeneratedRoom['doors'][number]
type RoomShell = Pick<Room, 'name' | 'height' | 'outline'>

/** The value the user measured for an item, if any. */
type Measured = (key: string, dimension: Dimension) => number | undefined

export interface GeneratedScene extends FurnishedRooms {
  created: { itemKey: string; model: FurnitureModel }[]
}

const within = (value: number, { min, max }: { min: number; max: number }) => round1(clamp(value, min, max))

function toModel(piece: GeneratedFurniture, measured: Measured): FurnitureModel {
  const size = (dimension: 'width' | 'depth' | 'height') =>
    within(measured(piece.key, dimension) ?? piece[dimension], FURNITURE_LIMITS.size)
  const [width, depth] = [size('width'), size('depth')]
  const color = safeColor(piece.color)
  return FurnitureModelSchema.parse({
    id: createId('m'),
    name: piece.name.trim() || 'Furniture',
    category: piece.category,
    shape: piece.shape,
    size: [width, depth, size('height')],
    ...(piece.seatDepth !== undefined && {
      seatDepth: clamp(piece.seatDepth, FURNITURE_LIMITS.seatDepth.min, Math.max(FURNITURE_LIMITS.seatDepth.min, Math.min(width, depth))),
    }),
    returnSide: piece.returnSide,
    color: color === FALLBACK_COLOR ? CATEGORIES[piece.category].color : color,
  })
}

/** What a window and a door share. An estimated height is lowered under the ceiling; a measured one is kept, and reported if it is too high. */
function openingBase(opening: GeneratedOpening, sill: number, measured: Measured, room: RoomShell) {
  const at: Point = [opening.x, opening.y]
  const { outline } = room
  const shell = { outline, walls: [] }
  const named = hostSegment(shell, roomSide(opening.wall - 1))
  // A wall that does not exist, or too short for any opening: the closest one.
  const wall = named && named.length >= MIN_OPENING_WIDTH ? undefined : nearestHost(shell, at, Infinity)
  const host = wall?.host ?? roomSide(opening.wall - 1)
  const segment = wall ? hostSegment(shell, host) : named
  return {
    id: createId('o'),
    host,
    position: segment ? round1(positionAlong(segment, at)) : 0,
    width: within(measured(opening.key, 'width') ?? opening.width, OPENING_LIMITS.width),
    height: within(measured(opening.key, 'height') ?? Math.min(opening.height, room.height - sill), OPENING_LIMITS.height),
  }
}

function toWindow(window: GeneratedRoom['windows'][number], measured: Measured, room: RoomShell): Opening {
  const sill = within(measured(window.key, 'sill') ?? window.sill, OPENING_LIMITS.sill)
  return { ...openingBase(window, sill, measured, room), type: 'window', sill }
}

function toDoor(door: GeneratedRoom['doors'][number], measured: Measured, room: RoomShell): Opening {
  return {
    ...openingBase(door, 0, measured, room),
    type: 'door',
    sill: 0,
    hinge: door.hinge,
    // Going clockwise around the room, its inside is on the right.
    swing: door.opensInward ? 'right' : 'left',
  }
}

const toWall = ({ x1, y1, x2, y2, thickness, type }: GeneratedRoom['walls'][number]): Wall => ({
  id: createId('w'),
  type,
  a: [round1(x1), round1(y1)],
  b: [round1(x2), round1(y2)],
  thickness: within(thickness, WALL_LIMITS.thickness),
  height: HALF_WALL_HEIGHT,
  bulge: 0,
})

/**
 * A room generated from photos, and its furniture: the models the user already has (`owned`, by item key), as they are,
 * and new ones, listed in `created` with the item they come from. The shape of the room and the measurements
 * are the user's: they replace whatever Claude answered. The scene is not valid yet (a wall may
 * leave the room, a window its wall): it enters the store through `importRooms`, whose parser
 * (`parseScene`) repairs these.
 */
export function generatedScene(room: RoomShell, generated: GeneratedRoom, measurements: readonly Measurement[], owned: OwnedFurniture = new Map()): GeneratedScene {
  const values = new Map(measurements.map((m) => [measurementId(m), m.value]))
  const measured: Measured = (itemKey, dimension) => values.get(measurementId({ itemKey, dimension }))
  const scene = emptyScene({ ...room, ...roomSize(room) })
  const furniture = generated.furniture.map((piece) => ({ piece, model: owned.get(piece.key) ?? toModel(piece, measured) }))
  const furnished = {
    ...scene,
    room: {
      ...scene.room,
      outline: room.outline,
      walls: generated.walls.map(toWall),
      openings: [...generated.windows.map((w) => toWindow(w, measured, room)), ...generated.doors.map((d) => toDoor(d, measured, room))],
    },
    layouts: scene.layouts.map((layout) => ({
      ...layout,
      instances: furniture.flatMap(({ piece, model }) => piece.placements.map((p) => ({ ...fitInRoom({ ...p, x: round1(p.x), y: round1(p.y) }, model, room.outline), id: createId('i'), modelId: model.id }))),
    })),
  }
  return {
    // An owned model comes with the room, which has to be complete: the import finds it in the catalog.
    models: [...new Set(furniture.map(({ model }) => model))],
    rooms: [furnished],
    created: furniture.flatMap(({ piece, model }) => (owned.has(piece.key) ? [] : [{ itemKey: piece.key, model }])),
  }
}
