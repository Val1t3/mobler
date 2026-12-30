import { Group, Layer, Line } from 'react-konva'
import { distance } from '@/domain/geometry/math'
import { isRectangle, outlineBox, outwardNormal, sideEnds, type Outline } from '@/domain/geometry/outline'
import { sideLabel } from '@/lib/outline-text'
import type { Units } from '@/lib/units'
import { CenteredText } from './CenteredText'
import { GridPattern } from './GridPattern'
import type { PlanColors } from './usePlanColors'

/** A wall shorter than this on screen, in pixels, has no space for its dimension. */
const MIN_LABEL_PX = 44

interface RoomLayerProps {
  outline: Outline
  /** Rank of the selected side of the room, whose length is always shown. */
  selectedSide: number | undefined
  /** Hides the lengths of the walls, while others are drawn over them. */
  hideLengths: boolean
  gridSize: number
  units: Units
  scale: number
  fontSize: number
  colors: PlanColors
}

/** Whether to write the length of a side: the top and left ones of a rectangle, and those of any other room that have the space for it. */
function isLabeled(outline: Outline, k: number, scale: number): boolean {
  if (!isRectangle(outline)) return distance(...sideEnds(outline, k)) * scale >= MIN_LABEL_PX
  const [nx, ny] = outwardNormal(outline, k)
  return nx + ny < 0
}

/** The floor of the room seen from above, its grid, and the lengths of its walls. */
export function RoomLayer({ outline, selectedSide, hideLengths, gridSize, units, scale, fontSize, colors }: RoomLayerProps) {
  return (
    <Layer listening={false}>
      <Line id="room-floor" points={outline.flat()} closed fill={colors.floor} />
      <Group
        clipFunc={(ctx) => {
          ctx.beginPath()
          for (const [x, y] of outline) ctx.lineTo(x, y)
          ctx.closePath()
        }}
      >
        <GridPattern box={outlineBox(outline)} gridSize={gridSize} units={units} scale={scale} color={colors.grid} majorColor={colors.gridMajor} />
      </Group>
      {outline.map(
        (_, k) =>
          !hideLengths &&
          (k === selectedSide || isLabeled(outline, k, scale)) && (
            <CenteredText
              key={k}
              name="room-dimension"
              {...sideLabel(outline, k, fontSize, units)}
              fontSize={fontSize}
              fill={k === selectedSide ? colors.foreground : colors.muted}
            />
          ),
      )}
    </Layer>
  )
}
