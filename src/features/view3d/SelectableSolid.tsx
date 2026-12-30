import type { ThreeEvent } from '@react-three/fiber'
import type { ComponentProps } from 'react'
import { Mesh, type Intersection, type Raycaster } from 'three'
import { useUiStore, type Selection } from '@/store/ui-store'
import { Solid } from './Solid'

/** A press that moves more than this, in screen pixels, turns the camera instead of selecting. */
const CLICK_TOLERANCE = 3

/** three.js also hits hidden objects: the windows and doors of a wall that is cut down must let the clicks through. */
function raycastIfShown(this: Mesh, raycaster: Raycaster, hits: Intersection[]): void {
  let shown = this.visible
  this.traverseAncestors((ancestor) => {
    if (!ancestor.visible) shown = false
  })
  if (shown) Mesh.prototype.raycast.call(this, raycaster, hits)
}

interface SelectableSolidProps extends Omit<ComponentProps<typeof Solid>, 'name' | 'raycast' | 'onClick'> {
  /** What a click selects. */
  kind: Extract<Selection, { id: string }>['kind']
  id: string
}

/** A solid of the scene: a click selects it. */
export function SelectableSolid({ kind, id, ...solid }: SelectableSolidProps) {
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    // Only the closest solid under the pointer.
    e.stopPropagation()
    // Shift pans the camera.
    if (e.delta > CLICK_TOLERANCE || e.shiftKey) return
    useUiStore.getState().select({ kind, id })
  }

  return <Solid {...solid} name={`${kind}:${id}`} raycast={raycastIfShown} onClick={onClick} />
}
