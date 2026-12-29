import type { DialogRequest } from '@/store/ui-store'
import { RoomDialog } from './RoomDialog'
import { RoomsDialog } from './RoomsDialog'
import { useReturnFocus } from './useReturnFocus'

/**
 * "My rooms" and "New room". The first one leads to the second, so they share the control that gets
 * the focus back: the button clicked in "My rooms" is gone when "New room" closes.
 */
export function RoomDialogs({ type }: { type: Extract<DialogRequest['type'], 'room' | 'rooms'> }) {
  const returnFocus = useReturnFocus()
  return type === 'rooms' ? <RoomsDialog returnFocus={returnFocus} /> : <RoomDialog returnFocus={returnFocus} />
}
