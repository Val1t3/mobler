import type { ThreeEvent } from '@react-three/fiber'
import { useMemo } from 'react'
import { EdgesGeometry, Mesh, type BufferGeometry, type Intersection, type Raycaster } from 'three'
import { useUiStore, type Selection } from '@/store/ui-store'
import { useDisposable } from './useDisposable'
import type { SceneColors } from './useSceneColors'

/** Edges are drawn where two faces meet at more than this angle, in degrees: not around a cylinder or along an arc. */
const EDGE_ANGLE = 25

/** A press that moves more than this, in screen pixels, turns the camera instead of selecting. */
const CLICK_TOLERANCE = 3

/** Lines are hit within one meter by default: only the body takes clicks. */
const ignoreRaycast = () => null

/** three.js also hits hidden objects: the windows and doors of a wall that is cut down must let the clicks through. */
function raycastIfShown(this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
  let shown = this.visible
  this.traverseAncestors((ancestor) => {
    if (!ancestor.visible) shown = false
  })
  if (shown) Mesh.prototype.raycast.call(this, raycaster, hits)
}

/** What a solid, or a part of it, is made of. */
export interface Finish {
  color: string
  roughness: number
  metalness?: number
  /** Below 1, light goes through it. */
  opacity?: number
}

interface SelectableSolidProps {
  /** What a click selects. */
  kind: Extract<Selection, { id: string }>['kind']
  id: string
  /** The body, in meters; the caller frees it. */
  geometry: BufferGeometry
  /** One finish for the whole body, or one per group of the geometry. If light goes through all of them, it casts no shadow. */
  finishes: readonly Finish[]
  selected: boolean
  colors: SceneColors
  position?: [x: number, y: number, z: number]
  rotation?: [x: number, y: number, z: number]
}

/** A solid of the scene with its edges, tinted when selected; a click selects it. */
export function SelectableSolid({ kind, id, geometry, finishes, selected, colors, position, rotation }: SelectableSolidProps) {
  const edges = useMemo(() => new EdgesGeometry(geometry, EDGE_ANGLE), [geometry])
  useDisposable(edges)
  const opaque = finishes.some(({ opacity = 1 }) => opacity === 1)

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    // Only the closest solid under the pointer.
    e.stopPropagation()
    // Shift pans the camera.
    if (e.delta > CLICK_TOLERANCE || e.shiftKey) return
    useUiStore.getState().select({ kind, id })
  }

  return (
    <mesh
      // three.js takes either one material or a list of them, and does not see one become transparent: the mesh then starts over.
      key={finishes.map(({ opacity = 1 }) => (opacity < 1 ? 't' : 'o')).join('')}
      name={`${kind}:${id}`}
      geometry={geometry}
      position={position}
      rotation={rotation}
      castShadow={opaque}
      receiveShadow={opaque}
      raycast={raycastIfShown}
      onClick={onClick}
    >
      {finishes.map(({ color, roughness, metalness = 0, opacity = 1 }, k) => (
        <meshStandardMaterial
          key={k}
          attach={finishes.length > 1 ? `material-${k}` : 'material'}
          color={color}
          roughness={roughness}
          metalness={metalness}
          transparent={opacity < 1}
          opacity={opacity}
          emissive={colors.selected}
          emissiveIntensity={selected ? 0.35 : 0}
        />
      ))}
      <lineSegments geometry={edges} raycast={ignoreRaycast}>
        <lineBasicMaterial color={selected ? colors.selected : colors.edge} transparent opacity={selected ? 1 : 0.3} />
      </lineSegments>
    </mesh>
  )
}
