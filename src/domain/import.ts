import { z } from 'zod'
import { safeColor } from '@/lib/color'
import { createId } from '@/lib/ids'
import { CATEGORIES } from './catalog'
import { LOOK_LIMITS, PartSchema, type Look } from './furniture-look'
import { CategorySchema, FurnitureModelSchema, ShapeSchema, type Category, type FurnitureModel } from './furniture-model'
import { distance, normalizeDegrees, round1, type Point } from './geometry/math'
import { fitOpening, hostLength } from './geometry/openings'
import { outlineBox, outlineProblem, signedArea } from './geometry/outline'
import { fitWallInRoom } from './geometry/walls'
import { HingeSchema, MIN_OPENING_WIDTH, OPENING_DEFAULTS, OPENING_LIMITS, SwingSchema, isRoomSide, roomSide, sideIndex } from './opening'
import { ROOM_LIMITS, rectangleOutline } from './room'
import { RoomsFileSchema, type FurnishedRooms, type RoomsFile } from './rooms-file'
import { mergeCatalogs } from './shared-catalog'
import { HALF_WALL_HEIGHT, WALL_LIMITS, WallTypeSchema, type WallType } from './wall'
import { SceneSchema, type Scene } from './scene'

type Result<T> = ({ ok: true } & T) | { ok: false; error: string }

export type RoomsImportResult = Result<{ models: FurnitureModel[]; scenes: [Scene, ...Scene[]] }>

type SceneResult = Result<{ scene: Scene }>
type ModelsResult = Result<{ models: FurnitureModel[] }>

/*
 * Imports are tolerant: they accept files exported by mobler and the short field
 * names of the original prototype (`arm`, `side`, `pos`, `t`, `h`, `w`), coerce
 * numbers, fix colors and drop what cannot be repaired. Values are English only:
 * an unknown category becomes `other` and an unknown wall type `full`. An outline
 * that cannot be the one of a room becomes a rectangle from 0,0 with sides clamped to ROOM_LIMITS, an
 * interior wall is brought back inside it (shorter if it has to be), and a window or a door is
 * narrowed and moved to fit in its host wall. References
 * are repaired too: a repeated id gets a fresh one, and what points to nothing (an
 * instance of an unknown model, a window or a door on an unknown wall) is dropped. The result
 * is then validated by SceneSchema, so the store only ever holds a valid scene.
 */

type Raw = Record<string, unknown>

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The value if it is an array, else an empty array. */
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** A finite number from a number or numeric string, else the fallback. */
function num(value: unknown, fallback: number): number {
  if (value === null || value === '' || typeof value === 'boolean') return fallback
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const clampNum = (value: unknown, fallback: number, min: number, max: number) =>
  Math.min(max, Math.max(min, num(value, fallback)))

/** Keeps ids safe to use in DOM attributes and Konva selectors. */
function cleanId(value: unknown, prefix: string): string {
  const id = String(value ?? '').replace(/[^\w-]/g, '')
  return id || createId(prefix)
}

const point = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length >= 2 ? [num(v[0], 0), num(v[1], 0)] : null

function normalizeCategory(value: unknown): Category {
  return CategorySchema.safeParse(String(value ?? '')).data ?? 'other'
}

/**
 * The parts that can be read; without any, the piece keeps its simple shape. A part is only left out for its type, its
 * material or where it stands: a wrong detail takes its default instead, and a wrong color the one of the model.
 */
function normalizeLook(raw: unknown): Look | null {
  const parts = list(raw).flatMap((part) => {
    if (!isObject(part)) return []
    const wrong = PartSchema.safeParse(part).error?.issues.map(({ path }) => path[0]) ?? []
    const details = ['name', 'color', 'radius', 'tilt', 'axis', 'taper', 'round'].filter((key) => wrong.includes(key))
    return PartSchema.safeParse({ ...part, ...Object.fromEntries(details.map((key) => [key, undefined])) }).data ?? []
  })
  return parts.length > 0 ? parts.slice(0, LOOK_LIMITS.parts.max) : null
}

function normalizeModel(raw: Raw) {
  const category = normalizeCategory(raw.category)
  const shape = ShapeSchema.safeParse(raw.shape).data ?? 'box'
  const side = raw.returnSide ?? raw.side
  return {
    id: cleanId(raw.id, 'm'),
    name: String(raw.name ?? '').trim() || 'Furniture',
    category,
    shape,
    // A missing size gives an empty array, which the schema refuses.
    size: list(raw.size).slice(0, 3).map((v) => num(v, 0)),
    seatDepth: num(raw.seatDepth ?? raw.arm, 90),
    returnSide: side === 'left' ? 'left' : 'right',
    // An invalid color falls back to the category color rather than to gray.
    color: typeof raw.color === 'string' && safeColor(raw.color) === raw.color ? raw.color : CATEGORIES[category].color,
    link: typeof raw.link === 'string' ? raw.link : '',
    look: normalizeLook(raw.look),
  }
}

function normalizeWall(raw: Raw) {
  const a = point(raw.a)
  const b = point(raw.b)
  // A wall without length cannot be drawn or selected: drop it.
  if (!a || !b || distance(a, b) < 1) return null
  const type: WallType = WallTypeSchema.safeParse(raw.type).data ?? 'full'
  return {
    id: cleanId(raw.id, 'w'),
    type,
    a,
    b,
    thickness: clampNum(raw.thickness ?? raw.t, 10, WALL_LIMITS.thickness.min, WALL_LIMITS.thickness.max),
    height: clampNum(raw.height ?? raw.h, HALF_WALL_HEIGHT, WALL_LIMITS.height.min, WALL_LIMITS.height.max),
    bulge: type === 'curved' ? num(raw.bulge, 0) : 0,
  }
}

function normalizeOpening(raw: Raw) {
  if (typeof raw.host !== 'string') return null
  const type = raw.type === 'door' ? 'door' : 'window'
  const size = OPENING_DEFAULTS[type]
  const opening = {
    id: cleanId(raw.id, 'o'),
    host: raw.host.replace(/[^\w-]/g, ''),
    position: num(raw.position ?? raw.pos, 50),
    width: clampNum(raw.width ?? raw.w, size.width, OPENING_LIMITS.width.min, OPENING_LIMITS.width.max),
    height: clampNum(raw.height ?? raw.h, size.height, OPENING_LIMITS.height.min, OPENING_LIMITS.height.max),
  }
  if (type === 'window') return { ...opening, type, sill: clampNum(raw.sill, size.sill, OPENING_LIMITS.sill.min, OPENING_LIMITS.sill.max) }
  return {
    ...opening,
    type,
    sill: size.sill,
    hinge: HingeSchema.safeParse(raw.hinge).data ?? 'start',
    swing: SwingSchema.safeParse(raw.swing).data ?? 'right',
  }
}

type RawOpening = NonNullable<ReturnType<typeof normalizeOpening>>

/** The outline of an imported room, and what its openings become: their host is a rank in the outline as it was in the file. */
interface ImportedOutline {
  outline: Point[]
  rehost: (opening: RawOpening) => RawOpening
}

/** The outline as it is, clockwise and without repeated corners; the rectangle that reaches its farthest corner from 0,0 if it cannot be the one of a room. */
function normalizeOutline(raw: unknown): ImportedOutline {
  const points = list(raw).map(point).filter((p) => p !== null)
  const corners = points.map(([x, y]): Point => [round1(x), round1(y)])
  const isKept = corners.map((p, k) => distance(p, corners.at(k - 1) ?? p) > 0)
  const kept = corners.filter((_, k) => isKept[k])
  const reversed = signedArea(kept) < 0
  const outline = reversed ? kept.toReversed() : kept
  if (outlineProblem(outline)) {
    const { x2, y2 } = points.length > 0 ? outlineBox(points) : { x2: 0, y2: 0 }
    const { min, max } = ROOM_LIMITS.side
    return { outline: rectangleOutline(clampNum(x2, min, min, max), clampNum(y2, min, min, max)), rehost: (o) => o }
  }
  const rehost = (o: RawOpening): RawOpening => {
    const rank = sideIndex(o.host)
    if (rank < 0 || rank >= corners.length) return o
    // The side that starts at the last kept corner up to this one.
    const count = isKept.slice(0, rank + 1).filter(Boolean).length
    const k = (count - 1 + kept.length) % kept.length
    if (!reversed) return { ...o, host: roomSide(k) }
    const length = distance(kept[k], kept[(k + 1) % kept.length])
    const turned = { host: roomSide((2 * kept.length - 2 - k) % kept.length), position: length - o.position }
    return 'hinge' in o ? { ...o, ...turned, hinge: o.hinge === 'start' ? 'end' : 'start' } : { ...o, ...turned }
  }
  return { outline, rehost }
}

/**
 * Gives a fresh id to every id already seen, keeping the first occurrence.
 * Ids for which `isReserved` holds are treated as already seen.
 */
function dedupeIds<T extends { id: string }>(items: T[], prefix: string, isReserved: (id: string) => boolean = () => false): T[] {
  const seen = new Set<string>()
  return items.map((item) => {
    let id = item.id
    while (seen.has(id) || isReserved(id)) id = createId(prefix)
    seen.add(id)
    return id === item.id ? item : { ...item, id }
  })
}

/** Normalizes then validates a catalog. One piece of furniture that cannot be repaired refuses it all. */
function parseModels(input: readonly unknown[]): ModelsResult {
  const raw = input.filter(isObject)
  if (raw.some((m) => !Array.isArray(m.size) || m.size.length < 3)) {
    return { ok: false, error: 'A piece of furniture has no size [width, depth, height].' }
  }
  const result = z.object({ models: z.array(FurnitureModelSchema) }).safeParse({ models: dedupeIds(raw.map(normalizeModel), 'm') })
  return result.success ? { ok: true, models: result.data.models } : { ok: false, error: describeError(result.error) }
}

/** Normalizes then validates a room and its layouts, furnished from `models`. */
function parseScene(input: unknown, models: readonly FurnitureModel[]): SceneResult {
  if (
    !isObject(input) ||
    !isObject(input.room) ||
    !Array.isArray(input.room.outline) ||
    input.room.outline.length < 3 ||
    !Array.isArray(input.layouts) ||
    input.layouts.length === 0 ||
    !input.layouts.every((l) => isObject(l) && Array.isArray(l.instances))
  ) {
    return { ok: false, error: 'room.outline or layouts is missing.' }
  }
  const room = input.room
  const modelIds = new Set(models.map((m) => m.id))
  const layouts = dedupeIds(
    input.layouts.filter(isObject).map((l) => ({
      id: cleanId(l.id, 'l'),
      name: String(l.name ?? '').trim() || 'Layout',
      instances: list(l.instances).filter(isObject).map((i) => ({
        id: cleanId(i.id, 'i'),
        modelId: cleanId(i.modelId, 'm'),
        x: num(i.x, 0),
        y: num(i.y, 0),
        rotation: normalizeDegrees(num(i.rotation, 0)),
      })),
    })),
    'l',
  ).map((l) => ({
    ...l,
    // An instance of an unknown model cannot be drawn or selected: drop it.
    instances: dedupeIds(
      l.instances.filter((i) => modelIds.has(i.modelId)),
      'i',
    ),
  }))
  // The room sides are reserved, so that a wall id never shadows one of them as a window host.
  const normalizedWalls = dedupeIds(
    list(room.walls)
      .filter(isObject)
      .map(normalizeWall)
      .filter((w) => w !== null),
    'w',
    isRoomSide,
  )
  const { outline, rehost } = normalizeOutline(room.outline)
  const walls = normalizedWalls.map((w) => fitWallInRoom(w, outline)).filter((w) => w !== undefined)
  const openings = dedupeIds(
    list(room.openings)
      .filter(isObject)
      .map(normalizeOpening)
      .filter((o) => o !== null)
      .map(rehost),
    'o',
  ).flatMap((o) => {
    const length = hostLength({ outline, walls }, o.host)
    // An unknown host, or a wall too short for the narrowest opening: drop it.
    return length === undefined || length < MIN_OPENING_WIDTH ? [] : [fitOpening(o, length)]
  })
  const requestedLayout = typeof input.currentLayout === 'string' ? cleanId(input.currentLayout, 'l') : ''
  const candidate = {
    room: {
      id: cleanId(room.id, 'r'),
      name: String(room.name ?? '').trim().slice(0, 60) || 'Room',
      outline,
      height: num(room.height, 250) || 250,
      walls,
      openings,
    },
    layouts,
    currentLayout: layouts.some((l) => l.id === requestedLayout) ? requestedLayout : layouts[0].id,
  }
  const result = SceneSchema.safeParse(candidate)
  if (!result.success) return { ok: false, error: describeError(result.error) }
  return { ok: true, scene: result.data }
}

/** The scenes with a fresh id for every room whose id is already taken, by a scene before it or in `reserved`. */
export function withUniqueRoomIds(scenes: readonly Scene[], reserved: readonly string[] = []): Scene[] {
  const rooms = dedupeIds(
    scenes.map((s) => s.room),
    'r',
    (id) => reserved.includes(id),
  )
  return scenes.map((scene, k) => (rooms[k] === scene.room ? scene : { ...scene, room: rooms[k] }))
}

/** A room saved or exported with its own catalog, before all the rooms shared one. */
function parseFurnishedScene(input: unknown): Result<{ models: FurnitureModel[]; scene: Scene }> {
  if (!isObject(input) || !Array.isArray(input.models)) return { ok: false, error: 'room.outline, models or layouts is missing.' }
  const catalog = parseModels(input.models)
  if (!catalog.ok) return catalog
  const result = parseScene(input, catalog.models)
  return result.ok ? { ...result, models: catalog.models } : result
}

/** Puts rooms that each have their own catalog around a single one. */
const withSharedCatalog = (rooms: readonly { models: FurnitureModel[]; scene: Scene }[]): FurnishedRooms =>
  rooms.reduce<FurnishedRooms>(
    (all, { models, scene }) => {
      const merged = mergeCatalogs(all.models, { models, rooms: [scene] })
      return { models: merged.models, rooms: [...all.rooms, ...merged.rooms] }
    },
    { models: [], rooms: [] },
  )

/** The rooms once all of them are read, or why the first one that is not cannot be, with its rank. */
function allOrError<T>(results: readonly Result<T>[]): Result<{ rooms: T[] }> {
  const rooms: T[] = []
  for (const [k, result] of results.entries()) {
    if (!result.ok) return results.length === 1 ? result : { ok: false, error: `Room ${k + 1}: ${result.error}` }
    rooms.push(result)
  }
  return { ok: true, rooms }
}

/** The catalog and the rooms of a file, in any of its formats. */
function parseFurnishedRooms(input: unknown): Result<FurnishedRooms> {
  if (isObject(input) && 'rooms' in input && 'models' in input) {
    const catalog = parseModels(list(input.models))
    if (!catalog.ok) return catalog
    const { models } = catalog
    const result = allOrError(list(input.rooms).map((room) => parseScene(room, models)))
    return result.ok ? { ok: true, models, rooms: result.rooms.map((r) => r.scene) } : result
  }
  const result = allOrError((isObject(input) && 'rooms' in input ? list(input.rooms) : [input]).map(parseFurnishedScene))
  return result.ok ? { ok: true, ...withSharedCatalog(result.rooms) } : result
}

/**
 * Parses an exported file (see RoomsFileSchema), or one of its former formats: rooms that each hold their own
 * catalog, or a single one. One room or piece of furniture that cannot be repaired refuses the whole file.
 */
export function parseRooms(input: unknown): RoomsImportResult {
  const result = parseFurnishedRooms(input)
  if (!result.ok) return result
  const file = RoomsFileSchema.safeParse({ version: 3, models: result.models, rooms: withUniqueRoomIds(result.rooms) })
  if (!file.success) return { ok: false, error: file.error.issues[0].message }
  const [first, ...others] = file.data.rooms
  return { ok: true, models: file.data.models, scenes: [first, ...others] }
}

/**
 * The saved catalog and rooms that can be read; the others are left out, so that a damaged one does not
 * lose them all. Without `models`, each room holds its own catalog, as they were saved before they shared one.
 */
export function readableRooms(rooms: readonly unknown[], models?: unknown): FurnishedRooms {
  const readable = <T>(results: readonly Result<T>[]) => results.flatMap((result) => (result.ok ? [result] : []))
  if (models === undefined) {
    const furnished = withSharedCatalog(readable(rooms.map(parseFurnishedScene)))
    return { ...furnished, rooms: withUniqueRoomIds(furnished.rooms) }
  }
  const catalog = dedupeIds(readable(list(models).map((m) => parseModels([m]))).flatMap((r) => r.models), 'm')
  return { models: catalog, rooms: withUniqueRoomIds(readable(rooms.map((room) => parseScene(room, catalog))).map((r) => r.scene)) }
}

/** Parses the text of a JSON file, then the rooms it describes. */
export function parseRoomsJson(text: string): RoomsImportResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { ok: false, error: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` }
  }
  return parseRooms(data)
}

/** The catalog and the rooms, the one shown first, as indented JSON, ready to copy or save to a file. */
export function serializeRooms({ models, rooms }: FurnishedRooms): string {
  const file: RoomsFile = { version: 3, models, rooms }
  return JSON.stringify(file, null, 2)
}

function describeError(error: z.ZodError): string {
  const issue = error.issues[0]
  const path = issue.path.join('.')
  return path ? `Invalid value at ${path}: ${issue.message}` : issue.message
}
