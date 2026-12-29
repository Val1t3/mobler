import type { Selection } from '@/store/ui-store'

/** What a key press asks for. Rotations are in degrees, nudges in steps (1 cm or 1/2 inch, or a grid square when `large`). */
export type Command =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'escape' }
  | { type: 'duplicate' }
  | { type: 'remove' }
  | { type: 'rotate'; degrees: number }
  /** While the outline of the room is being drawn: gives up its last corner, or closes it. */
  | { type: 'remove-outline-corner' }
  | { type: 'close-outline' }
  | { type: 'nudge'; dx: number; dy: number; large: boolean }

/** The parts of a KeyboardEvent the keymap reads. */
export interface KeyPress {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export interface KeyContext {
  /** What the editing keys act on, if anything; only furniture can be rotated. */
  selected?: Selection['kind']
  /** The outline of the room is being drawn: it has corners already. */
  drawing?: boolean
  /** The focus is on a button or a link: Enter activates it. */
  onControl?: boolean
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** Small rotation steps, in degrees: `,` and `;` sit side by side on most layouts. */
const ROTATIONS: Record<string, number> = { ',': -15, ';': 15 }

/**
 * The shortcuts of the plan, as a pure function: Ctrl (or ⌘) + Z / Shift + Z / Y to undo and
 * redo, Escape, and for the selected furniture, wall, window or door: arrows to nudge (a grid square with
 * Shift), Ctrl + D to duplicate, Delete to remove; for furniture, `,` `;` R to rotate by 15°
 * (Shift + R: 90°). A side or a corner of the room moves too, and Delete removes a corner. While the outline
 * of the room is being drawn, Backspace gives up its last corner and Enter closes it.
 * Undefined when the key does nothing, so the browser keeps its default behavior.
 */
export function resolveShortcut(press: KeyPress, { selected, drawing = false, onControl = false }: KeyContext): Command | undefined {
  const { key, shiftKey } = press
  const command = press.ctrlKey || press.metaKey
  const letter = key.toLowerCase()
  if (drawing && (key === 'Backspace' || (command && letter === 'z' && !shiftKey))) return { type: 'remove-outline-corner' }
  if (drawing && key === 'Enter' && !onControl) return { type: 'close-outline' }
  if (command && letter === 'z') return shiftKey ? { type: 'redo' } : { type: 'undo' }
  if (command && letter === 'y') return { type: 'redo' }
  if (key === 'Escape') return { type: 'escape' }
  if (!selected) return undefined
  const isRoom = selected === 'side' || selected === 'corner'
  if (command) return letter === 'd' && !isRoom ? { type: 'duplicate' } : undefined
  // A side of the room goes away with one of its corners, not by itself.
  if ((key === 'Delete' || key === 'Backspace') && selected !== 'side') return { type: 'remove' }
  const arrow = ARROWS[key]
  if (arrow) return { type: 'nudge', dx: arrow[0], dy: arrow[1], large: shiftKey }
  if (selected !== 'furniture') return undefined
  if (key in ROTATIONS) return { type: 'rotate', degrees: ROTATIONS[key] }
  if (letter === 'r') return { type: 'rotate', degrees: shiftKey ? 90 : 15 }
  return undefined
}
