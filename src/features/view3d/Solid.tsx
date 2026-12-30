import { useMemo, type ComponentProps } from 'react'
import { EdgesGeometry, type BufferGeometry } from 'three'
import { useDisposable } from './useDisposable'
import type { SceneColors } from './useSceneColors'

/** Edges are drawn where two faces meet at more than this angle, in degrees: not around a cylinder or along an arc. */
const EDGE_ANGLE = 25

/** Lines are hit within one meter by default: only the body takes clicks. */
const ignoreRaycast = () => null

/** What a solid, or a part of it, is made of. */
export interface Finish {
  color: string
  roughness: number
  metalness?: number
  /** Below 1, light goes through it. */
  opacity?: number
}

interface SolidProps extends Pick<ComponentProps<'mesh'>, 'name' | 'position' | 'rotation' | 'raycast' | 'onClick'> {
  /** The body, in meters; the caller frees it. */
  geometry: BufferGeometry
  /** One finish for the whole body, or one per group of the geometry. If light goes through all of them, it casts no shadow. */
  finishes: readonly Finish[]
  selected?: boolean
  colors: Pick<SceneColors, 'selected' | 'edge'>
}

/** A solid with its edges, tinted when selected. */
export function Solid({ geometry, finishes, selected = false, colors, ...props }: SolidProps) {
  const edges = useMemo(() => new EdgesGeometry(geometry, EDGE_ANGLE), [geometry])
  useDisposable(edges)
  const opaque = finishes.some(({ opacity = 1 }) => opacity === 1)

  return (
    <mesh
      // three.js takes either one material or a list of them, and does not see one become transparent: the mesh then starts over.
      key={finishes.map(({ opacity = 1 }) => (opacity < 1 ? 't' : 'o')).join('')}
      {...props}
      geometry={geometry}
      castShadow={opaque}
      receiveShadow={opaque}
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
