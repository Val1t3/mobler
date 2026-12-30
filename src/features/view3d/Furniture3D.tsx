import { memo, useMemo } from 'react'
import type { Material } from '@/domain/furniture-look'
import type { FurnitureModel } from '@/domain/furniture-model'
import type { Instance } from '@/domain/instance'
import { safeColor } from '@/lib/color'
import { furnitureGeometry, toScene, toSceneRotation } from './geometry'
import { lookGeometry, type PartFinish } from './look-geometry'
import { SelectableSolid, type Finish } from './SelectableSolid'
import { useDisposable } from './useDisposable'
import type { SceneColors } from './useSceneColors'

interface Furniture3DProps {
  instance: Instance
  model: FurnitureModel
  selected: boolean
  conflict: boolean
  colors: SceneColors
}

const MATERIAL_FINISHES: Record<Material, Omit<Finish, 'color'>> = {
  wood: { roughness: 0.75 },
  fabric: { roughness: 0.95 },
  // Without surroundings to reflect, a full metal would be black.
  metal: { roughness: 0.35, metalness: 0.5 },
  glass: { roughness: 0.05, opacity: 0.35 },
  plastic: { roughness: 0.5 },
}

/** What a simple shape is made of. */
const SIMPLE_FINISHES: PartFinish[] = [{ material: 'wood', color: undefined }]

/** A piece of furniture: its detailed look, or else a block, a cylinder or a corner sofa. Red when it is in conflict. */
export const Furniture3D = memo(function Furniture3D({ instance, model, selected, conflict, colors }: Furniture3DProps) {
  const { geometry, finishes } = useMemo(
    () => (model.look ? lookGeometry({ look: model.look, size: model.size }) : { geometry: furnitureGeometry(model), finishes: SIMPLE_FINISHES }),
    [model],
  )
  useDisposable(geometry)
  return (
    <SelectableSolid
      kind="furniture"
      id={instance.id}
      geometry={geometry}
      position={toScene(instance.x, instance.y)}
      rotation={toSceneRotation(instance.rotation)}
      finishes={finishes.map(({ material, color }) => ({ ...MATERIAL_FINISHES[material], color: conflict ? colors.conflict : safeColor(color ?? model.color) }))}
      selected={selected}
      colors={colors}
    />
  )
})
