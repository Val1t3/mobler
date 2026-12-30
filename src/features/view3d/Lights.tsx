import { useState } from 'react'
import { Object3D } from 'three'
import { outlineBox } from '@/domain/geometry/outline'
import type { Room } from '@/domain/room'
import { CM, toScene } from './geometry'
import type { SceneColors } from './useSceneColors'

interface LightsProps {
  room: Pick<Room, 'outline' | 'height'>
  colors: SceneColors
}

/** Soft ambient light, and a warm sun that casts the shadows, framed on the room. */
export function Lights({ room, colors }: LightsProps) {
  // A light aims at an object of the scene, not at a point.
  const [target] = useState(() => new Object3D())
  const { x1, y1, x2, y2 } = outlineBox(room.outline)
  const [length, width] = [x2 - x1, y2 - y1]
  const sideCm = Math.max(length, width)
  // The shadow camera is set in meters.
  const side = sideCm * CM
  return (
    <>
      <hemisphereLight args={[colors.sky, colors.ground, 2.2]} />
      <primitive object={target} position={toScene(x1 + length / 2, y1 + width / 2)} />
      <directionalLight
        target={target}
        color={colors.sun}
        intensity={2}
        // In a large room the sun stands higher, or its shadows would stretch across the floor.
        position={toScene(x1 + length * 0.8, y1 + width * 0.3 - 100, room.height + Math.max(400, sideCm * 0.6))}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
      >
        <orthographicCamera attach="shadow-camera" args={[-side, side, side, -side, 0.5, side * 3 + 10]} />
      </directionalLight>
    </>
  )
}
