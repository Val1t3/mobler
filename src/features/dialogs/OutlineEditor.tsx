import { useRef, useState, type PointerEvent } from 'react'
import { distance, type Point } from '@/domain/geometry/math'
import { outlineBox, outlineProblem, sideBody, sideEnds, withCorner, type Outline } from '@/domain/geometry/outline'
import { alignPoint, constrain45, snapPoint } from '@/domain/geometry/snapping'
import { sideLabel } from '@/lib/outline-text'
import { CM_PER_INCH, type Units } from '@/lib/units'
import { cn } from '@/lib/utils'
import { useUnits } from '@/store/use-units'

/** Grid that a dragged corner sticks to, in cm. */
const GRID: Readonly<Record<Units, number>> = { metric: 10, imperial: 3 * CM_PER_INCH }

/** Shape of the drawing, width over height. */
const ASPECT = 1.8

/** Sizes on screen, in pixels: the text, the radius of a handle, and how far a corner lines up with its neighbors. */
const FONT_SIZE = 12
const HANDLE_RADIUS = 7
const ALIGN_RADIUS = 6
/** A press that moves less than this, in screen pixels, does not move the corner. */
const DRAG_THRESHOLD = 4
/** A wall shorter than this on screen, in pixels, shows its length only when selected. */
const MIN_LABELED = 64

/** Width of the drawing before it is measured. */
const DEFAULT_WIDTH = 480

/** The part of the plan that is shown, in cm. */
interface View {
  x: number
  y: number
  width: number
  height: number
}

/** The whole room, with space around it for the walls, their lengths and a corner pulled outwards. */
function viewOf(outline: Outline): View {
  const { x1, y1, x2, y2 } = outlineBox(outline)
  const pad = Math.max(x2 - x1, y2 - y1) * 0.12 + 30
  const width = Math.max(x2 - x1 + 2 * pad, (y2 - y1 + 2 * pad) * ASPECT)
  const height = width / ASPECT
  return { x: (x1 + x2 - width) / 2, y: (y1 + y2 - height) / 2, width, height }
}

/** A corner held by the pointer. */
interface Drag {
  corner: number
  pointerId: number
  /** The press, in screen pixels. */
  from: Point
  moved: boolean
  view: View
}

interface OutlineEditorProps {
  outline: Outline
  /** Rank of the selected wall. */
  selected: number
  onSelect: (side: number) => void
  /** Called when a corner is pressed, before it moves. */
  onGrab: () => void
  /** Called with a valid outline only, all along a drag. */
  onChange: (outline: Point[]) => void
}

/**
 * The shape of a room, drawn with the lengths of its walls: a click selects a wall, a corner can be
 * dragged. It is for the pointer only: the form around it offers the same changes to the keyboard.
 */
export function OutlineEditor({ outline, selected, onSelect, onGrab, onChange }: OutlineEditorProps) {
  const units = useUnits()
  const svgRef = useRef<SVGSVGElement>(null)
  const [screenWidth, setScreenWidth] = useState(DEFAULT_WIDTH)
  // The view stays still while a corner is dragged, whatever the size of the room becomes.
  const [drag, setDrag] = useState<Drag | null>(null)
  const view = drag?.view ?? viewOf(outline)
  /** Cm per screen pixel. */
  const pixel = view.width / screenWidth

  const measure = () => {
    const width = svgRef.current?.clientWidth
    if (width && width !== screenWidth) setScreenWidth(width)
  }

  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerId !== drag?.pointerId) return
    if (!drag.moved) {
      if (distance(drag.from, [e.clientX, e.clientY]) < DRAG_THRESHOLD) return
      setDrag({ ...drag, moved: true })
    }
    const box = e.currentTarget.getBoundingClientRect()
    const p: Point = [view.x + ((e.clientX - box.left) / box.width) * view.width, view.y + ((e.clientY - box.top) / box.height) * view.height]
    const [previous] = sideEnds(outline, drag.corner - 1)
    const [, next] = sideEnds(outline, drag.corner)
    const grid = GRID[units]
    const free = snapPoint(p, { grid, free: e.altKey })
    const aligned = e.altKey ? free : alignPoint(free, p, [previous, next], ALIGN_RADIUS * pixel)
    const moved = withCorner(outline, drag.corner, e.shiftKey ? constrain45(previous, p, grid) : aligned)
    if (!outlineProblem(moved)) onChange(moved)
  }
  const drop = (e: PointerEvent) => {
    if (e.pointerId === drag?.pointerId) setDrag(null)
  }

  return (
    <svg
      ref={(el) => {
        svgRef.current = el
        measure()
      }}
      aria-hidden
      data-testid="outline-editor"
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      className="block w-full rounded-2xl bg-plan select-none"
      style={{ aspectRatio: ASPECT }}
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
    >
      <polygon points={outline.join(' ')} className="fill-floor" />
      {outline.map((_, k) => (
        <polygon key={k} data-side={k} points={sideBody(outline, k).join(' ')} className="cursor-pointer fill-wall stroke-wall" strokeWidth={pixel} onPointerDown={() => onSelect(k)} />
      ))}
      <polygon points={(outline[selected] ? sideBody(outline, selected) : []).join(' ')} className="pointer-events-none fill-none stroke-primary" strokeWidth={3 * pixel} strokeLinejoin="round" />
      {outline.map((_, k) => {
        if (k !== selected && distance(...sideEnds(outline, k)) < MIN_LABELED * pixel) return null
        const { text, x, y, rotation } = sideLabel(outline, k, FONT_SIZE * pixel, units)
        return (
          <text
            key={k}
            transform={`translate(${x} ${y}) rotate(${rotation})`}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={FONT_SIZE * pixel}
            className={cn('pointer-events-none font-bold', k === selected ? 'fill-foreground' : 'fill-muted-foreground')}
          >
            {text}
          </text>
        )
      })}
      {outline.map(([x, y], k) => (
        <circle
          key={k}
          data-corner={k}
          cx={x}
          cy={y}
          r={HANDLE_RADIUS * pixel}
          strokeWidth={2.5 * pixel}
          className="cursor-move touch-none fill-card stroke-primary"
          onPointerDown={(e) => {
            if (e.button !== 0 || drag) return
            // A finger does not take the focus away from the field being typed in.
            onGrab()
            svgRef.current?.setPointerCapture(e.pointerId)
            setDrag({ corner: k, pointerId: e.pointerId, from: [e.clientX, e.clientY], moved: false, view })
          }}
        />
      ))}
    </svg>
  )
}
