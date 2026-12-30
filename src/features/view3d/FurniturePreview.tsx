import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { RotateCcw, RotateCw } from 'lucide-react'
import { useState } from 'react'
import { WithTooltip } from '@/components/WithTooltip'
import { Button } from '@/components/ui/button'
import type { FurnitureBody } from '@/domain/furniture-model'
import { CAMERA_LIMITS, previewPlacement, toSceneRotation } from './geometry'
import { Solid } from './Solid'
import { useFurnitureBody } from './useFurnitureBody'
import { useSceneColors, type SceneColors } from './useSceneColors'
import { isWebglAvailable } from './webgl'

/** Turn of the buttons, in degrees. */
const TURN = 45

/** Seen from the front, a little from the left and from above; far enough for a ball of radius 1 to fit. */
const CAMERA = { position: [-1.75, 1.6, 3.1], fov: 32, near: 0.1, far: 20 } as const

function PreviewSolid({ body, turn, colors }: { body: FurnitureBody; turn: number; colors: SceneColors }) {
  const { scale, position } = previewPlacement(body.size)
  return (
    <group rotation={toSceneRotation(turn)}>
      <group scale={scale} position={position}>
        <Solid {...useFurnitureBody(body)} colors={colors} />
      </group>
    </group>
  )
}

/** One piece of furniture in 3D, outside any room: drag it, or use the buttons, to see its other sides. */
export function FurniturePreview({ body }: { body: FurnitureBody }) {
  const colors = useSceneColors()
  const [available] = useState(isWebglAvailable)
  const [turn, setTurn] = useState(0)
  if (!available) return <p className="p-4">The 3D preview needs WebGL, which is not available in this browser.</p>
  return (
    <div data-testid="furniture-preview" className="absolute inset-0">
      <Canvas role="img" aria-label="3D preview of the furniture" className="touch-none select-none" frameloop="demand" flat shadows="percentage" dpr={[1, 2]} camera={CAMERA}>
        <hemisphereLight args={[colors.sky, colors.ground, 2.2]} />
        <directionalLight color={colors.sun} intensity={2} position={[-2, 4, 3]} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005} shadow-normalBias={0.01}>
          <orthographicCamera attach="shadow-camera" args={[-1.2, 1.2, 1.2, -1.2, 0.5, 10]} />
        </directionalLight>
        <PreviewSolid body={body} turn={turn} colors={colors} />
        {/* The wheel scrolls the dialog. */}
        <OrbitControls enableDamping={false} enableZoom={false} enablePan={false} minPolarAngle={CAMERA_LIMITS.polar.min} maxPolarAngle={CAMERA_LIMITS.polar.max} />
      </Canvas>
      <div className="absolute right-2 bottom-2 flex gap-1.5">
        {(
          [
            ['Turn the piece left', RotateCcw, -TURN],
            ['Turn the piece right', RotateCw, TURN],
          ] as const
        ).map(([label, Icon, degrees]) => (
          <WithTooltip key={label} tooltip={label}>
            <Button type="button" size="icon" variant="secondary" className="rounded-full" aria-label={label} onClick={() => setTurn((t) => t + degrees)}>
              <Icon aria-hidden />
            </Button>
          </WithTooltip>
        ))}
      </div>
    </div>
  )
}
