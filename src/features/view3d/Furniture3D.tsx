import { memo } from 'react'
import type { FurnitureModel } from '@/domain/furniture-model'
import type { Instance } from '@/domain/instance'
import { toScene, toSceneRotation } from './geometry'
import { SelectableSolid } from './SelectableSolid'
import { useFurnitureBody } from './useFurnitureBody'
import type { SceneColors } from './useSceneColors'

interface Furniture3DProps {
  instance: Instance
  model: FurnitureModel
  selected: boolean
  conflict: boolean
  colors: SceneColors
}

/** A piece of furniture: its detailed look, or else a block, a cylinder or a corner sofa. Red when it is in conflict. */
export const Furniture3D = memo(function Furniture3D({ instance, model, selected, conflict, colors }: Furniture3DProps) {
  const body = useFurnitureBody(model, conflict ? colors.conflict : undefined)
  return (
    <SelectableSolid
      kind="furniture"
      id={instance.id}
      {...body}
      position={toScene(instance.x, instance.y)}
      rotation={toSceneRotation(instance.rotation)}
      selected={selected}
      colors={colors}
    />
  )
})
