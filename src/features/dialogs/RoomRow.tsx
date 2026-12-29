import { useRef, type KeyboardEvent } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WithTooltip } from '@/components/WithTooltip'
import { pluralize } from '@/lib/format'
import { formatSize } from '@/lib/units'
import { cn } from '@/lib/utils'
import type { RoomSummary } from '@/store/selectors'
import { useUnits } from '@/store/use-units'
import { INPUT_CLASS } from './dialog-styles'

interface RoomRowProps {
  room: RoomSummary
  renaming: boolean
  /** False for the last room, which has to stay. */
  canDelete: boolean
  onOpen: () => void
  onStartRename: () => void
  /** Ends the renaming, with the name typed, or undefined if it was given up. */
  onEndRename: (name: string | undefined) => void
  onDelete: () => void
}

/** A room of "My rooms": click it to open it; its name turns into a field to rename it. */
export function RoomRow({ room, renaming, canDelete, onOpen, onStartRename, onEndRename, onDelete }: RoomRowProps) {
  const units = useUnits()
  const renameRef = useRef<HTMLButtonElement>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    // Escape puts the name back, so that the blur below changes nothing.
    if (e.key === 'Escape') e.currentTarget.value = room.name
    // Leaving the field ends the renaming, and the focus stays in the row.
    renameRef.current?.focus()
  }

  return (
    <li className={cn('flex items-center gap-1 rounded-2xl border-2 bg-card p-1.5', room.current ? 'border-primary' : 'border-input')}>
      {renaming ? (
        <Input
          autoFocus
          aria-label="Room name"
          maxLength={60}
          className={cn(INPUT_CLASS, 'flex-1')}
          defaultValue={room.name}
          onFocus={(e) => e.target.select()}
          onKeyDown={onKeyDown}
          onBlur={(e) => onEndRename(e.target.value === room.name ? undefined : e.target.value)}
        />
      ) : (
        <button
          type="button"
          aria-current={room.current || undefined}
          className="grid min-w-0 flex-1 cursor-pointer rounded-xl px-2.5 py-1 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
          onClick={onOpen}
        >
          <span className="truncate font-display text-lg leading-tight">{room.name}</span>
          <span className="text-[13px]">
            {formatSize([room.length, room.width], units)} · {pluralize(room.pieces, 'piece')}
            {room.current && ' · shown now'}
          </span>
        </button>
      )}
      <WithTooltip tooltip="Rename">
        <Button
          ref={renameRef}
          variant="ghost"
          size="icon"
          className="flex-none rounded-full"
          aria-label={`Rename ${room.name}`}
          // While renaming, the click ends it. The press must not do so first: the click would start it again.
          onMouseDown={(e) => renaming && e.preventDefault()}
          onClick={() => (renaming ? renameRef.current?.focus() : onStartRename())}
        >
          <Pencil aria-hidden="true" />
        </Button>
      </WithTooltip>
      <WithTooltip tooltip="Delete">
        <Button
          variant="ghost"
          size="icon"
          className="flex-none rounded-full"
          aria-label={`Delete ${room.name}`}
          disabled={!canDelete}
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </WithTooltip>
    </li>
  )
}
