import { Fragment } from 'react'
import { Circle, Line } from 'react-konva'
import type { Point } from '@/domain/geometry/math'
import type { Units } from '@/lib/units'
import { CenteredText } from './CenteredText'
import { draftLabel } from './label'
import type { PlanColors } from './usePlanColors'

/** Radius of a corner already placed, and distance from a wall to its label, in screen pixels. */
const CORNER_RADIUS = 5
const LABEL_OFFSET = 14

interface OutlineDraftProps {
  /** The corners placed so far. */
  corners: readonly Point[]
  /** Where the next corner would go; null while the pointer is off the plan. */
  aim: Point | null
  /** A press would close the outline on its first corner. */
  closing: boolean
  units: Units
  /** Screen pixels per cm. */
  scale: number
  fontSize: number
  colors: PlanColors
}

/** The outline of the room being drawn: its walls, with their lengths and angles, and its corners. */
export function OutlineDraft({ corners, aim, closing, units, scale, fontSize, colors }: OutlineDraftProps) {
  const line = aim ? [...corners, aim] : corners
  return (
    <>
      <Line id="outline-draft" points={line.flat()} closed={closing} fill={colors.floor} opacity={0.85} stroke={colors.primary} strokeWidth={2.5} strokeScaleEnabled={false} />
      {line.slice(1).map((_, k) => {
        const label = draftLabel(line, k, LABEL_OFFSET / scale, units)
        return (
          <Fragment key={k}>
            {label && <CenteredText {...label} fontSize={fontSize * 0.95} fill={colors.foreground} halo={{ color: colors.floor, width: 4 }} />}
          </Fragment>
        )
      })}
      {line.map(([x, y], k) => (
        <Circle
          key={k}
          x={x}
          y={y}
          // The first corner, which closes the outline, is easier to aim at.
          radius={(k === 0 && corners.length > 2 ? CORNER_RADIUS * 1.6 : CORNER_RADIUS) / scale}
          fill={closing && k === 0 ? colors.primary : colors.background}
          stroke={colors.primary}
          strokeWidth={2.5}
          strokeScaleEnabled={false}
        />
      ))}
    </>
  )
}
