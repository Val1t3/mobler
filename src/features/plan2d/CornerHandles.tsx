import { Circle } from 'react-konva'
import type { Outline } from '@/domain/geometry/outline'
import { cornerHandleName } from './corner-handles'
import type { PlanColors } from './usePlanColors'

/** Radius of a handle, in screen pixels. */
const HANDLE_RADIUS = 7

interface CornerHandlesProps {
  outline: Outline
  /** Rank of the selected corner, if any. */
  selected: number | undefined
  /** Screen pixels per cm. */
  scale: number
  colors: PlanColors
}

/** A handle on every corner of the room, to reshape it. */
export function CornerHandles({ outline, selected, scale, colors }: CornerHandlesProps) {
  return outline.map(([x, y], k) => (
    <Circle
      // A corner has no identity of its own: its rank in the outline is its id.
      key={cornerHandleName(k)}
      name={cornerHandleName(k)}
      x={x}
      y={y}
      radius={HANDLE_RADIUS / scale}
      fill={k === selected ? colors.primary : colors.background}
      stroke={colors.primary}
      strokeWidth={2.5}
      strokeScaleEnabled={false}
    />
  ))
}
