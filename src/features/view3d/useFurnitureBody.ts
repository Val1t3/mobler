import { useMemo } from 'react'
import type { BufferGeometry } from 'three'
import type { Material } from '@/domain/furniture-look'
import type { FurnitureBody } from '@/domain/furniture-model'
import { safeColor } from '@/lib/color'
import { furnitureGeometry } from './geometry'
import { lookGeometry, type PartFinish } from './look-geometry'
import type { Finish } from './Solid'
import { useDisposable } from './useDisposable'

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

/** The detailed look of a piece, or else a block, a cylinder or a corner sofa, ready to be drawn; all in `tint` if there is one. */
export function useFurnitureBody(body: FurnitureBody, tint?: string): { geometry: BufferGeometry; finishes: Finish[] } {
  const { geometry, finishes } = useMemo(
    () => (body.look ? lookGeometry({ look: body.look, size: body.size }) : { geometry: furnitureGeometry(body), finishes: SIMPLE_FINISHES }),
    [body],
  )
  useDisposable(geometry)
  return { geometry, finishes: finishes.map(({ material, color }) => ({ ...MATERIAL_FINISHES[material], color: tint ?? safeColor(color ?? body.color) })) }
}
