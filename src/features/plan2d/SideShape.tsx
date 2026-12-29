import { memo } from 'react'
import { Line } from 'react-konva'
import type { Polygon } from '@/domain/geometry/math'
import type { PlanColors } from './usePlanColors'

/** Prefix of the Konva id of a side of the room: `side:<its rank in the outline>`. */
export const SIDE_ID_PREFIX = 'side:'

/** Width that takes the pointer along the outline, in screen pixels. */
const HIT_WIDTH = 6

interface SideShapeProps {
  index: number
  /** The outer wall seen from above. */
  body: Polygon
  selected: boolean
  colors: PlanColors
}

/** An outer wall of the room, seen from above. */
export const SideShape = memo(function SideShape({ index, body, selected, colors }: SideShapeProps) {
  return (
    <Line
      id={SIDE_ID_PREFIX + index}
      name="side"
      points={body.flat()}
      closed
      fill={colors.wall}
      // In the color of the wall, it hides the seam between two walls.
      stroke={selected ? colors.primary : colors.wall}
      strokeWidth={selected ? 2.5 : 1}
      lineJoin="round"
      strokeScaleEnabled={false}
      hitStrokeWidth={HIT_WIDTH}
    />
  )
})
