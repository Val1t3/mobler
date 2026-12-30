import type { z } from 'zod'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { TEMPLATES, createModel, demoRoom, emptyScene } from '@/domain/catalog'
import { FurnitureDraftSchema, FurnitureModelSchema, SHAPE_FIELDS, sameFurniture, sameShape, type FurnitureModel } from '@/domain/furniture-model'
import { defaultSeatDepth, seatDepthOf } from '@/domain/geometry/furniture'
import { snapInstance } from '@/domain/geometry/snapping'
import { clamp, distance, normalizeDegrees, round1, type Point } from '@/domain/geometry/math'
import { createOpening, fitOpening, freePositionBeside, hostLength, resizeOpening, roundCenter, slideOpening, type OpeningEnd } from '@/domain/geometry/openings'
import {
  OUTLINE_LIMITS,
  isRectangle,
  outlineBox,
  outlineProblem,
  roomCenter,
  withCorner,
  withSideAngle,
  withSideLength,
  withSideMoved,
  withoutCorner,
  type Outline,
} from '@/domain/geometry/outline'
import { hostProblem, withCornerAdded, withCornerRemoved, withDrawnOutline, withOutline } from '@/domain/geometry/reshape'
import { bulgeInRoom, drawWall, fitWallInRoom, isWallInRoom, moveWallTo, roomiestBulge, wallLength, withWallLength, withWallType } from '@/domain/geometry/walls'
import { parseRooms, parseRoomsJson, readableRooms, withUniqueRoomIds } from '@/domain/import'
import { PlacementDraftSchema, type Instance } from '@/domain/instance'
import { MIN_OPENING_WIDTH, OpeningDraftSchema, roomSide, type Opening, type OpeningType } from '@/domain/opening'
import { DrawnOutlineSchema, RoomDraftSchema, SideDraftSchema, roomSize, type Room } from '@/domain/room'
import { currentLayoutOf, type Scene } from '@/domain/scene'
import { mergeCatalogs } from '@/domain/shared-catalog'
import { WALL_LENGTH_MESSAGE, WALL_LIMITS, WallDraftSchema, type Wall, type WallType } from '@/domain/wall'
import { createId } from '@/lib/ids'
import { lengthRangeTag, maxLengthTag, minLengthTag } from '@/lib/length-tags'
import { emptyHistory, record, redo, undo, type History } from './history'
import { asMade, stepBack, usesModel, withChanges, withoutModel, type ModelChange, type SceneStep } from './scene-step'

/** localStorage key of the saved rooms and their catalog. Bump the suffix if the saved format ever changes incompatibly. */
export const SCENE_STORAGE_KEY = 'mobler-scene-v3'

/**
 * Where the app saved its rooms when each one had its own catalog, then its only scene before it held several
 * rooms, the latest first. Read when nothing is saved under the new key, never written: an older version of
 * the app on the same origin cannot erase the rooms of this one, nor the reverse.
 */
export const FORMER_STORAGE_KEYS = ['mobler-scene-v2', 'mobler-scene-v1'] as const

/** Offset of a duplicated piece of furniture or wall from the original, in cm on both axes. */
export const DUPLICATE_OFFSET = 20

/** What to place: a model of the catalog, or a template (index in TEMPLATES) that becomes a new model. */
export type PlacementSource = { modelId: string } | { template: number }

export interface PlaceOptions {
  /** Center of the new piece, in cm; the center of the room by default. */
  x?: number
  y?: number
  /** Grid size in cm to snap the new piece to (it also sticks to the room walls); no snapping if absent. */
  grid?: number
}

export type AddModelResult = { ok: true; modelId: string; instanceId?: string } | { ok: false; error: string }

/** A room that is not shown: its scene, and the undo steps it gets back when it is opened. */
export interface StoredRoom {
  readonly scene: Scene
  readonly history: History<SceneStep>
}

export interface LayoutState {
  /** The furniture catalog, shared by all the rooms. */
  models: readonly FurnitureModel[]
  /** The scene shown: single source of truth for the room and its layouts. */
  scene: Scene
  /** The other rooms, the last one shown first. The room shown is never in this list. */
  otherRooms: readonly StoredRoom[]
  /** Undo and redo steps of the scene, which stay with its room. Not persisted. */
  history: History<SceneStep>
  /** The scene when the current gesture began, null outside a gesture: updates then skip their undo snapshot. */
  gestureStart: Scene | null

  /** Places a piece of furniture in the current layout. Returns the new instance id, if the source exists. */
  placeFurniture: (source: PlacementSource, options?: PlaceOptions) => string | undefined
  /** Moves an instance's center to x, y (cm), snapped to `grid` if given. */
  moveInstance: (id: string, x: number, y: number, options?: { grid?: number }) => void
  /** Places an instance from the inspector: center x, y (cm) and rotation (degrees), each optional. Returns an error message if the input is invalid. */
  positionInstance: (id: string, input: unknown) => string | undefined
  /** Turns an instance by `degrees` (clockwise on the plan). */
  rotateInstance: (id: string, degrees: number) => void
  /** Copies an instance next to the original. Returns the copy's id. */
  duplicateInstance: (id: string) => string | undefined
  removeInstance: (id: string) => void
  /** Gives an instance its own copy of its model, so editing it no longer changes the others. Returns the new model id. */
  detachInstance: (id: string) => string | undefined

  /** Adds a model from the furniture form, and places one instance if `place` is set. */
  addModel: (input: unknown, options?: PlaceOptions & { place?: boolean }) => AddModelResult
  /**
   * Edits a model, and so every instance of it in all the rooms; fields absent from `input` keep their value.
   * A piece that becomes a corner sofa gets a seat depth that fits it, unless `input` sets one. Another shape
   * drops the detailed look, which no longer matches it, unless `input` sets one too. While a piece keeps its look,
   * the seat depth follows a smaller size, since its field is not shown.
   * Returns an error message if the input is invalid.
   */
  updateModel: (id: string, input: unknown) => string | undefined
  /** Removes a model from the catalog with all its instances, in every room and in their undo steps: it cannot be undone. */
  deleteModel: (id: string) => void

  /** Adds an empty room, and shows it. Not an undo step. Returns an error message if the input is invalid. */
  createRoom: (input: unknown) => string | undefined
  /** Shows another room, with its own undo steps. Ignored if there is no such room, or if it is already shown. */
  openRoom: (id: string) => void
  /** Renames any room, shown or not, as an undo step of that room. Returns an error message if the name is invalid. */
  renameRoom: (id: string, name: unknown) => string | undefined
  /** Deletes a room for good; if it is the one shown, the last one shown before it takes its place. The only room stays. */
  deleteRoom: (id: string) => void
  /**
   * Changes the room's name or dimensions; interior walls, windows and doors are moved back inside it.
   * Only a rectangular room takes a length and a width. Returns an error message if the input is invalid.
   */
  updateRoom: (input: unknown) => string | undefined
  /**
   * Moves a corner of the room to x, y (cm). Like every change of outline, it keeps the windows and doors
   * where they are on the plan as much as it can, and the interior walls inside. Ignored if the walls would cross.
   */
  moveCorner: (corner: number, x: number, y: number) => void
  /**
   * Moves side `side` of the room by `offset` cm outwards; its neighbors keep their direction. Ignored if the walls
   * would cross. During a gesture, the offset counts from where the side was when it began.
   */
  moveSide: (side: number, offset: number) => void
  /**
   * Sets the length of a side of the room, or its interior angle with the side before it, by moving the
   * corner at its end. Returns an error message if the input is invalid.
   */
  updateSide: (side: number, input: unknown) => string | undefined
  /** Splits a side of the room in two. Returns the rank of the new corner, or undefined if the side is too short or the room has too many. */
  addCorner: (side: number) => number | undefined
  /** Makes one side of the two that meet at a corner. Returns an error message if the room cannot do without it. */
  removeCorner: (corner: number) => string | undefined
  /**
   * Gives the room the outline drawn on the plan, corner by corner, in either direction. The openings
   * that are not near one of the new walls go away. Returns an error message if it cannot be the outline of a room.
   */
  drawOutline: (corners: unknown) => string | undefined
  /** Builds an interior wall from `a` to `b` (cm), kept inside the room. Returns its id, or undefined if it is too short or too long. */
  addWall: (type: WallType, a: Point, b: Point) => string | undefined
  /** Moves a whole wall so that it starts at x, y (cm), or as close as the room allows. */
  moveWall: (id: string, x: number, y: number) => void
  /**
   * Edits a wall; fields absent from `input` keep their value, and a new type brings its default
   * height and bulge. A wall cannot leave the room: an arc is flattened if the ends bring it out,
   * and a wall that gets thicker or changes type is moved back inside. The windows and doors of a wall that gets shorter are moved back inside it.
   * Returns an error message if the input is invalid.
   */
  updateWall: (id: string, input: unknown) => string | undefined
  /** Curves a curved wall to its other side, moving it if the arc would leave the room. */
  flipWall: (id: string) => void
  /** Copies a wall next to the original, without its windows and doors. Returns the copy's id, or undefined if the wall fills the room. */
  duplicateWall: (id: string) => string | undefined
  /** Removes a wall with its windows and doors. */
  deleteWall: (id: string) => void
  /**
   * Sets a window, or a door, in a wall (a side of the room or an interior full wall), centered `position`
   * cm from its start, snapped to `grid` if given. Returns its id, or undefined if there is no such wall or it is too short.
   */
  addOpening: (host: string, position: number, options?: { type?: OpeningType; grid?: number }) => string | undefined
  /** Slides a window or a door along its wall, its center aiming at `position` (cm from the start of the wall), snapped to `grid` if given. */
  moveOpening: (id: string, position: number, options?: { grid?: number }) => void
  /** Drags one end of a window or a door to `at` (cm from the start of the wall), snapped to `grid` if given; the other end stays. */
  resizeOpening: (id: string, end: OpeningEnd, at: number, options?: { grid?: number }) => void
  /**
   * Edits a window or a door; fields absent from `input` keep their value, and those of the other
   * type are ignored. One made wider is moved back inside its wall. Returns an error message if the input is invalid.
   */
  updateOpening: (id: string, input: unknown) => string | undefined
  /** Copies a window or a door beside the original. Returns the copy's id, or undefined if the wall has no free space for it. */
  duplicateOpening: (id: string) => string | undefined
  deleteOpening: (id: string) => void
  /**
   * Adds the rooms of an exported file, or a single scene (JSON text or parsed data), with the furniture
   * that the catalog does not hold yet, and shows the first one. Not an undo step. Returns an error message if it cannot be read.
   */
  importRooms: (input: unknown) => string | undefined

  /** Steps back. Ignored during a gesture, so that a drag stays one undo step. */
  undo: () => void
  /** Steps forward again after an undo. Ignored during a gesture. */
  redo: () => void
  /** Call on the first move of a drag: the whole gesture becomes one undo step. */
  beginGesture: () => void
  /** Call when the drag ends: saves the undo step, unless the scene ended up unchanged. */
  endGesture: () => void
}

const firstMessage = (error: z.ZodError): string => error.issues[0]?.message ?? 'Invalid value.'

/** The scene with the current layout's instances replaced by `update(instances)`. */
function withInstances(scene: Scene, update: (instances: Instance[]) => Instance[]): Scene {
  const current = currentLayoutOf(scene)
  return {
    ...scene,
    layouts: scene.layouts.map((l) => (l.id === current.id ? { ...l, instances: update(l.instances) } : l)),
  }
}

const findInstance = (scene: Scene, id: string): Instance | undefined =>
  currentLayoutOf(scene).instances.find((i) => i.id === id)

/** A new instance of `model`, at the given center or the center of the room, snapped if a grid is given. */
function newInstance(room: Room, model: FurnitureModel, { x, y, grid }: PlaceOptions = {}): Instance {
  const middle = roomCenter(room.outline)
  const at = {
    x: round1(x !== undefined && Number.isFinite(x) ? x : middle.x),
    y: round1(y !== undefined && Number.isFinite(y) ? y : middle.y),
    rotation: 0,
  }
  const center = grid ? snapInstance(at, model, room.outline, grid) : at
  return { id: createId('i'), modelId: model.id, x: center.x, y: center.y, rotation: 0 }
}

const added = (model: FurnitureModel): ModelChange => ({ id: model.id, from: undefined, to: model })

/** A new catalog model made from TEMPLATES[index], if there is one. */
const templateModel = (index: number): FurnitureModel | undefined => {
  const template = TEMPLATES[index]
  return template && createModel(template)
}

const sameOutline = (a: Outline, b: Outline): boolean => a.length === b.length && a.every((p, k) => samePoint(p, b[k]))

const findWall = (scene: Scene, id: string): Wall | undefined => scene.room.walls.find((w) => w.id === id)

const samePoint = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]

/** True if two versions of a wall hold the same values. */
const sameWall = (a: Wall, b: Wall): boolean =>
  a.type === b.type &&
  a.thickness === b.thickness &&
  a.height === b.height &&
  a.bulge === b.bulge &&
  samePoint(a.a, b.a) &&
  samePoint(a.b, b.b)

const findOpening = (scene: Scene, id: string): Opening | undefined => scene.room.openings.find((o) => o.id === id)

/** True if two versions of a window or a door hold the same values. */
const sameOpening = (a: Opening, b: Opening): boolean =>
  a.position === b.position &&
  a.width === b.width &&
  a.height === b.height &&
  a.sill === b.sill &&
  (a.type !== 'door' || b.type !== 'door' || (a.hinge === b.hinge && a.swing === b.swing))

/** The inspector shows lengths rounded to a millimeter: a typed one may be off by this much, in cm. */
const DISPLAY_ROUNDING = 0.05

const isWallLength = (length: number): boolean => length >= WALL_LIMITS.length.min && length <= WALL_LIMITS.length.max

const COPY_SUFFIX = ' (copy)'
/** Name of a detached copy, cut so that it stays within the schema's 60 characters. */
const copyName = (name: string) => name.slice(0, 60 - COPY_SUFFIX.length) + COPY_SUFFIX

type SavedRooms = { models: readonly FurnitureModel[]; scene: Scene; otherScenes: Scene[] }

const jsonStorage = createJSONStorage<SavedRooms>(() => localStorage)

/**
 * Tells sceneStorage whether a gesture is running. The store creator plugs in the real check:
 * persist may write while create() runs, before useLayoutStore exists.
 */
let isGesturing = (): boolean => false

/**
 * Saves the rooms, except during a gesture: a drag updates the scene on every frame, and
 * serializing it each time is wasted work. endGesture changes the state, which saves it once.
 */
const sceneStorage: typeof jsonStorage = jsonStorage && {
  ...jsonStorage,
  getItem: (name) => {
    const key = [name, ...FORMER_STORAGE_KEYS].find((k) => localStorage.getItem(k) !== null)
    return key === undefined ? null : jsonStorage.getItem(key)
  },
  setItem: (name, value) => (isGesturing() ? undefined : jsonStorage.setItem(name, value)),
}

/** The room to keep on screen while the rooms saved by another tab are read; undefined when the app starts. */
let keptRoomId: string | undefined

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set, get) => {
      isGesturing = () => get().gestureStart !== null

      /**
       * Makes `next` the scene, and `changes` to the catalog. Outside a gesture, the way back becomes an undo step.
       * Undefined (nothing to change) leaves everything untouched.
       */
      const commit = (next: Scene | undefined, changes: readonly ModelChange[] = []): void => {
        if (!next) return
        // A gesture keeps track of the scene only: a change of the catalog is a step of its own.
        if (changes.length > 0) get().endGesture()
        const { scene, models, history, gestureStart } = get()
        set({ scene: next, models: withChanges(models, changes), history: gestureStart ? history : record(history, stepBack(scene, changes)) })
      }

      /** Goes one step back or forward. A model that another room uses stays in the catalog. */
      const step = (move: typeof undo<SceneStep>): void => {
        const { history, scene, models, otherRooms, gestureStart } = get()
        const isUsed = (modelId: string) => otherRooms.some((room) => usesModel(room, modelId))
        const after = (changes: readonly ModelChange[]) => withChanges(models, changes, isUsed)
        const moved = gestureStart ? undefined : move(history, ({ changes }) => stepBack(scene, asMade(changes, models, after(changes))))
        if (!moved) return
        set({ scene: moved.present.scene, models: after(moved.present.changes), history: moved.history })
      }

      const findModel = (id: string): FurnitureModel | undefined => get().models.find((m) => m.id === id)

      /** Applies `update` to one instance of the current layout, if it exists and `update` changes it. */
      const updateInstance = (id: string, update: (instance: Instance, scene: Scene) => Instance | undefined): void => {
        const { scene } = get()
        const instance = findInstance(scene, id)
        const updated = instance && update(instance, scene)
        if (!updated) return
        commit(withInstances(scene, (instances) => instances.map((i) => (i.id === id ? updated : i))))
      }

      /** Replaces a wall by its new version, if it changed, and keeps its windows and doors inside it. */
      const commitWall = (previous: Wall, wall: Wall): void => {
        if (sameWall(previous, wall)) return
        const { scene, gestureStart } = get()
        // During a drag, the openings are fitted from where they were when it began: a wall made
        // shorter then longer again in one gesture gives them their size back.
        const initial = new Map(gestureStart?.room.openings.map((o) => [o.id, o]))
        const openings = scene.room.openings.map((o) => (o.host === wall.id ? fitOpening(initial.get(o.id) ?? o, wallLength(wall)) : o))
        commit({ ...scene, room: { ...scene.room, openings, walls: scene.room.walls.map((w) => (w === previous ? wall : w)) } })
      }

      /**
       * Gives the room the shape that `reshape` makes of it, unless it is invalid: returns why, as a message.
       * During a gesture, it starts from the room as it was when it began, so that what a drag brought
       * inside or made smaller comes back with the walls.
       */
      const commitShape = (reshape: (room: Room) => Room): string | undefined => {
        const { scene, gestureStart } = get()
        const room = reshape((gestureStart ?? scene).room)
        const problem = hostProblem(room)
        if (problem) return problem
        if (!sameOutline(room.outline, scene.room.outline)) commit({ ...scene, room })
        return undefined
      }

      /** Same as commitShape, from the new outline alone: the sides stay the same ones. */
      const commitOutline = (change: (outline: Outline) => Outline): string | undefined => {
        const { scene, gestureStart } = get()
        const outline = change((gestureStart ?? scene).room.outline)
        return outlineProblem(outline) ?? commitShape((room) => withOutline(room, outline))
      }

      /** Applies `update` to a window or a door, given the length of its wall, if it exists and `update` changes it. */
      const changeOpening = (id: string, update: (opening: Opening, length: number) => Opening): void => {
        const { scene } = get()
        const opening = findOpening(scene, id)
        const length = opening && hostLength(scene.room, opening.host)
        if (!opening || length === undefined) return
        const next = update(opening, length)
        if (sameOpening(opening, next)) return
        commit({ ...scene, room: { ...scene.room, openings: scene.room.openings.map((o) => (o === opening ? next : o)) } })
      }

      /** Adds rooms and shows the first one; the room shown until then becomes the first of the others. */
      const addRooms = (first: Scene, ...rest: Scene[]): void => {
        get().endGesture()
        const stored = rest.map((scene) => ({ scene, history: emptyHistory<SceneStep>() }))
        set(({ scene, history, otherRooms }) => ({
          scene: first,
          history: emptyHistory(),
          otherRooms: [{ scene, history }, ...stored, ...otherRooms],
        }))
      }

      return {
        ...demoRoom(),
        otherRooms: [],
        history: emptyHistory(),
        gestureStart: null,

        placeFurniture: (source, options) => {
          const { scene, models } = get()
          const model = 'template' in source ? templateModel(source.template) : findModel(source.modelId)
          if (!model) return undefined
          const instance = newInstance(scene.room, model, options)
          commit(
            withInstances(scene, (instances) => [...instances, instance]),
            models.includes(model) ? [] : [added(model)],
          )
          return instance.id
        },

        moveInstance: (id, x, y, { grid } = {}) => {
          if (!Number.isFinite(x) || !Number.isFinite(y)) return
          updateInstance(id, (instance, scene) => {
            const model = findModel(instance.modelId)
            if (!model) return undefined
            const moved = { ...instance, x: round1(x), y: round1(y) }
            const center = grid ? snapInstance(moved, model, scene.room.outline, grid) : moved
            return center.x === instance.x && center.y === instance.y ? undefined : { ...instance, ...center }
          })
        },

        positionInstance: (id, input) => {
          const draft = PlacementDraftSchema.safeParse(input)
          if (!draft.success) return firstMessage(draft.error)
          if (!findInstance(get().scene, id)) return 'This furniture is no longer in the room.'
          const { x, y, rotation } = draft.data
          updateInstance(id, (instance) => {
            const placed = {
              ...instance,
              x: x === undefined ? instance.x : round1(x),
              y: y === undefined ? instance.y : round1(y),
              rotation: rotation === undefined ? instance.rotation : normalizeDegrees(rotation),
            }
            const unchanged = placed.x === instance.x && placed.y === instance.y && placed.rotation === instance.rotation
            return unchanged ? undefined : placed
          })
          return undefined
        },

        rotateInstance: (id, degrees) => {
          if (!Number.isFinite(degrees)) return
          updateInstance(id, (instance) => {
            const rotation = normalizeDegrees(instance.rotation + degrees)
            return rotation === instance.rotation ? undefined : { ...instance, rotation }
          })
        },

        duplicateInstance: (id) => {
          const { scene } = get()
          const instance = findInstance(scene, id)
          if (!instance) return undefined
          const copy = { ...instance, id: createId('i'), x: instance.x + DUPLICATE_OFFSET, y: instance.y + DUPLICATE_OFFSET }
          commit(withInstances(scene, (instances) => [...instances, copy]))
          return copy.id
        },

        removeInstance: (id) => {
          const { scene } = get()
          if (findInstance(scene, id)) commit(withInstances(scene, (instances) => instances.filter((i) => i.id !== id)))
        },

        detachInstance: (id) => {
          const { scene } = get()
          const instance = findInstance(scene, id)
          const model = instance && findModel(instance.modelId)
          if (!model) return undefined
          const copy = { ...model, id: createId('m'), name: copyName(model.name) }
          commit(
            withInstances(scene, (instances) => instances.map((i) => (i.id === id ? { ...i, modelId: copy.id } : i))),
            [added(copy)],
          )
          return copy.id
        },

        addModel: (input, { place = false, ...options } = {}) => {
          const draft = FurnitureDraftSchema.safeParse(input)
          if (!draft.success) return { ok: false, error: firstMessage(draft.error) }
          const { scene } = get()
          const model = createModel(draft.data)
          const instance = place ? newInstance(scene.room, model, options) : undefined
          commit(instance ? withInstances(scene, (instances) => [...instances, instance]) : scene, [added(model)])
          return { ok: true, modelId: model.id, instanceId: instance?.id }
        },

        updateModel: (id, input) => {
          const model = findModel(id)
          if (!model) return 'This furniture no longer exists.'
          const { id: _, ...current } = model
          if (typeof input !== 'object' || input === null) return 'Invalid furniture.'
          const merged = { ...current, ...input }
          if ('shape' in input && input.shape === 'angle' && model.shape !== 'angle' && !('seatDepth' in input)) {
            merged.seatDepth = Math.min(model.seatDepth, defaultSeatDepth(Array.isArray(merged.size) ? merged.size : model.size))
          }
          const picksShape = SHAPE_FIELDS.some((key) => key in input)
          if (merged.look && !picksShape && model.shape === 'angle' && Array.isArray(merged.size)) {
            merged.seatDepth = seatDepthOf({ size: merged.size, seatDepth: model.seatDepth })
          }
          const draft = FurnitureDraftSchema.safeParse(merged)
          if (!draft.success) return firstMessage(draft.error)
          // The draft schema carries the form's messages; the model schema stays the reference of what is stored.
          const updated = FurnitureModelSchema.safeParse({ ...model, ...draft.data, color: draft.data.color ?? model.color })
          if (!updated.success) return firstMessage(updated.error)
          const to = picksShape && !sameShape(updated.data, model) && !('look' in input) ? { ...updated.data, look: null } : updated.data
          if (sameFurniture(to, model)) return undefined
          commit(get().scene, [{ id, from: model, to }])
          return undefined
        },

        deleteModel: (id) => {
          if (!findModel(id)) return
          get().endGesture()
          set(({ models, scene, history, otherRooms }) => ({
            models: models.filter((m) => m.id !== id),
            ...withoutModel({ scene, history }, id),
            otherRooms: otherRooms.map((room) => withoutModel(room, id)),
          }))
        },

        createRoom: (input) => {
          const draft = RoomDraftSchema.safeParse(input)
          if (!draft.success) return firstMessage(draft.error)
          addRooms(emptyScene(draft.data))
          return undefined
        },

        openRoom: (id) => {
          const opened = get().otherRooms.find((r) => r.scene.room.id === id)
          if (!opened) return
          get().endGesture()
          set(({ scene, history, otherRooms }) => ({ ...opened, otherRooms: [{ scene, history }, ...otherRooms.filter((r) => r !== opened)] }))
        },

        renameRoom: (id, input) => {
          if (id === get().scene.room.id) return get().updateRoom({ name: input })
          const draft = RoomDraftSchema.pick({ name: true }).safeParse({ name: input })
          if (!draft.success) return firstMessage(draft.error)
          const { name } = draft.data
          const { otherRooms } = get()
          const stored = otherRooms.find((r) => r.scene.room.id === id)
          if (!stored) return 'This room no longer exists.'
          const { scene, history } = stored
          if (name === scene.room.name) return undefined
          const renamed = { scene: { ...scene, room: { ...scene.room, name } }, history: record(history, stepBack(scene)) }
          set({ otherRooms: otherRooms.map((r) => (r === stored ? renamed : r)) })
          return undefined
        },

        deleteRoom: (id) => {
          const { scene, otherRooms } = get()
          if (id !== scene.room.id) {
            if (otherRooms.some((r) => r.scene.room.id === id)) set({ otherRooms: otherRooms.filter((r) => r.scene.room.id !== id) })
            return
          }
          const [next, ...rest] = otherRooms
          if (next) set({ ...next, otherRooms: rest, gestureStart: null })
        },

        updateRoom: (input) => {
          const draft = RoomDraftSchema.partial().safeParse(input)
          if (!draft.success) return firstMessage(draft.error)
          const { scene } = get()
          const current = roomSize(scene.room)
          const { name = scene.room.name, length = current.length, width = current.width, height = scene.room.height } = draft.data
          if (name === scene.room.name && length === current.length && width === current.width && height === scene.room.height) {
            return undefined
          }
          const resized = length !== current.length || width !== current.width
          if (resized && !isRectangle(scene.room.outline)) return 'Only a rectangular room has a length and a width: change its walls one by one.'
          const { x1, y1 } = outlineBox(scene.room.outline)
          // The corners keep their order, so that each window stays on its side.
          const outline = resized
            ? scene.room.outline.map(([x, y]): Point => [x === x1 ? x1 : round1(x1 + length), y === y1 ? y1 : round1(y1 + width)])
            : scene.room.outline
          commit({ ...scene, room: withOutline({ ...scene.room, name, height }, outline) })
          return undefined
        },

        moveCorner: (corner, x, y) => {
          if (!get().scene.room.outline[corner] || !Number.isFinite(x) || !Number.isFinite(y)) return
          commitOutline((outline) => withCorner(outline, corner, [x, y]))
        },

        moveSide: (side, offset) => {
          if (!get().scene.room.outline[side] || !Number.isFinite(offset)) return
          commitOutline((outline) => withSideMoved(outline, side, offset))
        },

        updateSide: (side, input) => {
          const draft = SideDraftSchema.safeParse(input)
          if (!draft.success) return firstMessage(draft.error)
          if (!get().scene.room.outline[side]) return 'This wall no longer exists.'
          const { length, angle } = draft.data
          return commitOutline((outline) => {
            const sized = length === undefined ? outline : withSideLength(outline, side, length)
            return angle === undefined ? sized : withSideAngle(sized, side, angle)
          })
        },

        addCorner: (side) => {
          const { room } = get().scene
          const length = hostLength(room, roomSide(side))
          if (length === undefined || length < 2 * OUTLINE_LIMITS.side.min || room.outline.length >= OUTLINE_LIMITS.corners.max) return undefined
          return commitShape((current) => withCornerAdded(current, side)) === undefined ? side + 1 : undefined
        },

        removeCorner: (corner) => {
          const { outline } = get().scene.room
          if (!outline[corner]) return 'This corner no longer exists.'
          if (outline.length <= OUTLINE_LIMITS.corners.min) return `A room has at least ${OUTLINE_LIMITS.corners.min} walls.`
          return outlineProblem(withoutCorner(outline, corner)) ?? commitShape((room) => withCornerRemoved(room, corner))
        },

        drawOutline: (corners) => {
          const drawn = DrawnOutlineSchema.safeParse(corners)
          if (!drawn.success) return firstMessage(drawn.error)
          return commitShape((room) => withDrawnOutline(room, drawn.data))
        },

        addWall: (type, a, b) => {
          const { scene } = get()
          const ends = { a: [round1(a[0]), round1(a[1])], b: [round1(b[0]), round1(b[1])] } satisfies Pick<Wall, 'a' | 'b'>
          if (!isWallLength(wallLength(ends))) return undefined
          const wall = drawWall(type, ends.a, ends.b, scene.room)
          if (!isWallInRoom(wall, scene.room.outline)) return undefined
          commit({ ...scene, room: { ...scene.room, walls: [...scene.room.walls, wall] } })
          return wall.id
        },

        moveWall: (id, x, y) => {
          const { scene } = get()
          const wall = findWall(scene, id)
          if (!wall || !Number.isFinite(x) || !Number.isFinite(y)) return
          const moved = fitWallInRoom(moveWallTo(wall, [x, y]), scene.room.outline)
          if (moved) commitWall(wall, moved)
        },

        updateWall: (id, input) => {
          const parsed = WallDraftSchema.safeParse(input)
          if (!parsed.success) return firstMessage(parsed.error)
          const { scene, gestureStart } = get()
          const { room } = scene
          const wall = findWall(scene, id)
          if (!wall) return 'This wall no longer exists.'
          const { type = wall.type, a = wall.a, b = wall.b, length, bulge, ...rest } = parsed.data
          const hasOpenings = room.openings.some((o) => o.host === id)
          if (type !== 'full' && hasOpenings) return 'Remove the windows and doors of this wall first: only full walls can hold them.'

          const ends = { ...wall, a: [round1(a[0]), round1(a[1])], b: [round1(b[0]), round1(b[1])] } satisfies Wall
          const sized = length === undefined ? ends : withWallLength(ends, length)
          const newLength = wallLength(sized)
          // An imported wall may be out of the limits: its other fields can still be edited.
          if (newLength !== wallLength(wall)) {
            // `length` was checked by the draft; rounding the end can take it a hair out of the limits.
            if (length === undefined && !isWallLength(newLength)) return WALL_LENGTH_MESSAGE
            if (hasOpenings && newLength < MIN_OPENING_WIDTH) return `A wall with windows or doors must be at least ${minLengthTag(MIN_OPENING_WIDTH)} long.`
          }

          const typed = { ...withWallType(sized, type, room.height), ...rest }
          const limit = Math.round(newLength)
          if (bulge !== undefined && Math.abs(bulge) > Math.max(limit, newLength)) return `The bulge must be between ${lengthRangeTag(-limit, limit)}.`
          // Like the openings (see commitWall), a curve flattened by a shorter wall comes back within the same drag.
          const before = gestureStart ? findWall(gestureStart, id) : undefined
          const kept = before?.type === 'curved' ? before.bulge : typed.bulge
          const edited = { ...typed, bulge: type === 'curved' ? round1(clamp(bulge ?? kept, -newLength, newLength)) : 0 }
          const { outline } = room
          // A bulge that was typed is refused below if it goes too far; the current one just follows the ends.
          const reshaped = parsed.data.a !== undefined || parsed.data.b !== undefined || length !== undefined
          let fitted = edited
          if (bulge === undefined && type !== wall.type) fitted = { ...edited, bulge: roomiestBulge(edited, outline) }
          else if (bulge === undefined && reshaped) fitted = { ...edited, bulge: bulgeInRoom(edited, outline) }
          // A wall that only gets thicker against an outer wall moves away from it, and keeps its shape.
          if (bulge === undefined && !reshaped) fitted = fitWallInRoom(fitted, outline) ?? fitted
          if (!isWallInRoom(fitted, outline)) return 'The wall must stay inside the room.'
          commitWall(wall, fitted)
          return undefined
        },

        flipWall: (id) => {
          const { scene } = get()
          const wall = findWall(scene, id)
          // A straight wall has no other side (and -0 is not a change).
          const flipped = wall && wall.bulge !== 0 ? fitWallInRoom({ ...wall, bulge: -wall.bulge }, scene.room.outline) : undefined
          if (wall && flipped) commitWall(wall, flipped)
        },

        duplicateWall: (id) => {
          const { scene } = get()
          const wall = findWall(scene, id)
          if (!wall) return undefined
          const beside = (offset: number) =>
            fitWallInRoom(moveWallTo(wall, [wall.a[0] + offset, wall.a[1] + offset]), scene.room.outline) ?? wall
          const shift = (copy: Wall) => distance(copy.a, wall.a)
          const [after, before] = [beside(DUPLICATE_OFFSET), beside(-DUPLICATE_OFFSET)]
          // Near the bottom right corner there is more room on the other side.
          const copy = { ...(shift(before) > shift(after) ? before : after), id: createId('w') }
          // A copy exactly over the original would go unnoticed.
          if (shift(copy) === 0) return undefined
          commit({ ...scene, room: { ...scene.room, walls: [...scene.room.walls, copy] } })
          return copy.id
        },

        deleteWall: (id) => {
          const { scene } = get()
          if (!findWall(scene, id)) return
          const walls = scene.room.walls.filter((w) => w.id !== id)
          const openings = scene.room.openings.filter((o) => o.host !== id)
          commit({ ...scene, room: { ...scene.room, walls, openings } })
        },

        addOpening: (host, position, options) => {
          const { scene } = get()
          const opening = Number.isFinite(position) ? createOpening(scene.room, host, position, options) : undefined
          if (!opening) return undefined
          commit({ ...scene, room: { ...scene.room, openings: [...scene.room.openings, opening] } })
          return opening.id
        },

        moveOpening: (id, position, { grid } = {}) => {
          if (Number.isFinite(position)) changeOpening(id, (opening, length) => slideOpening(opening, length, position, grid))
        },

        resizeOpening: (id, end, at, { grid } = {}) => {
          if (Number.isFinite(at)) changeOpening(id, (opening, length) => resizeOpening(opening, length, end, at, grid))
        },

        updateOpening: (id, input) => {
          const draft = OpeningDraftSchema.safeParse(input)
          if (!draft.success) return firstMessage(draft.error)
          const { scene } = get()
          const opening = findOpening(scene, id)
          const length = opening && hostLength(scene.room, opening.host)
          if (!opening || length === undefined) return 'This opening no longer exists.'
          const { position, width, height, sill, hinge, swing } = draft.data
          if (width !== undefined && width > length + DISPLAY_ROUNDING) return `The ${opening.type} cannot be wider than its wall (${maxLengthTag(round1(length))}).`
          const own =
            opening.type === 'door'
              ? { ...opening, hinge: hinge ?? opening.hinge, swing: swing ?? opening.swing }
              : { ...opening, sill: sill === undefined ? opening.sill : round1(sill) }
          const edited = {
            ...own,
            position: position === undefined ? opening.position : roundCenter(position),
            width: width === undefined ? opening.width : round1(width),
            height: height === undefined ? opening.height : round1(height),
          }
          const half = edited.width / 2
          if (position !== undefined && (position < half - DISPLAY_ROUNDING || position > length - half + DISPLAY_ROUNDING)) {
            return `The center must be between ${lengthRangeTag(round1(half), round1(length - half))}, so that the ${opening.type} stays in its wall.`
          }
          changeOpening(id, () => fitOpening(edited, length))
          return undefined
        },

        duplicateOpening: (id) => {
          const { scene } = get()
          const opening = findOpening(scene, id)
          const position = opening && freePositionBeside(opening, scene.room)
          if (!opening || position === undefined) return undefined
          const copy = { ...opening, id: createId('o'), position }
          commit({ ...scene, room: { ...scene.room, openings: [...scene.room.openings, copy] } })
          return copy.id
        },

        deleteOpening: (id) => {
          const { scene } = get()
          if (!findOpening(scene, id)) return
          commit({ ...scene, room: { ...scene.room, openings: scene.room.openings.filter((o) => o.id !== id) } })
        },

        importRooms: (input) => {
          const result = typeof input === 'string' ? parseRoomsJson(input) : parseRooms(input)
          if (!result.ok) return result.error
          const { scene, otherRooms } = get()
          const { models, rooms } = mergeCatalogs(get().models, { models: result.models, rooms: result.scenes })
          const [first, ...rest] = withUniqueRoomIds(rooms, [scene, ...otherRooms.map((r) => r.scene)].map((s) => s.room.id))
          set({ models })
          addRooms(first, ...rest)
          return undefined
        },

        undo: () => step(undo),
        redo: () => step(redo),

        beginGesture: () => {
          if (!get().gestureStart) set((s) => ({ gestureStart: s.scene }))
        },

        endGesture: () => {
          const { gestureStart, scene, history } = get()
          if (!gestureStart) return
          // Compared by value, once per gesture: a drag that comes back to its start leaves no empty step.
          const unchanged = scene === gestureStart || JSON.stringify(scene) === JSON.stringify(gestureStart)
          set({ gestureStart: null, history: unchanged ? history : record(history, stepBack(gestureStart)) })
        },
      }
    },
    {
      name: SCENE_STORAGE_KEY,
      version: 1,
      storage: sceneStorage,
      partialize: (state) => ({ models: state.models, scene: state.scene, otherScenes: state.otherRooms.map((r) => r.scene) }),
      // Saved data comes from outside the app: it goes through the tolerant parser,
      // which leaves out the rooms it cannot repair, and the demo scene stays if none is left. Corrupted JSON never reaches merge: persist
      // catches the parse error and keeps the initial state.
      merge: (persisted, current) => {
        if (typeof persisted !== 'object' || persisted === null || !('scene' in persisted)) return current
        const others = 'otherScenes' in persisted && Array.isArray(persisted.otherScenes) ? persisted.otherScenes : []
        const { models, rooms } = readableRooms([persisted.scene, ...others], 'models' in persisted ? persisted.models : undefined)
        const scene = rooms.find((s) => s.room.id === keptRoomId) ?? rooms[0]
        if (!scene) {
          if (models.length === 0) return current
          // No room can be read, but the catalog can: it joins the rooms already here.
          const merged = mergeCatalogs(models, { models: [...current.models], rooms: [current.scene, ...current.otherRooms.map((r) => r.scene)] })
          const [shown, ...rest] = merged.rooms
          const kept = rest.map((s) => ({ scene: s, history: emptyHistory<SceneStep>() }))
          return { ...current, models: merged.models, scene: shown, otherRooms: kept, history: emptyHistory(), gestureStart: null }
        }
        const otherRooms = rooms.filter((s) => s !== scene).map((s) => ({ scene: s, history: emptyHistory<SceneStep>() }))
        // The undo steps are dropped: after a change in another tab, they would bring back a scene from before it.
        return { ...current, models, scene, otherRooms, history: emptyHistory(), gestureStart: null }
      },
    },
  ),
)

// Each tab saves every room: without the changes of the other tabs, it would erase the rooms added there.
window.addEventListener('storage', (e) => {
  if (e.key !== SCENE_STORAGE_KEY || e.newValue === null) return
  keptRoomId = useLayoutStore.getState().scene.room.id
  // localStorage is synchronous, and so is this: keptRoomId is read before it is cleared.
  void useLayoutStore.persist.rehydrate()
  keptRoomId = undefined
})
