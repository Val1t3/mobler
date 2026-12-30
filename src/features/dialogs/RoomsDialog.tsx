import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { useLayoutStore } from '@/store/layout-store'
import { selectRoomList, type RoomSummary } from '@/store/selectors'
import { useUiStore } from '@/store/ui-store'
import { ConfirmDialog } from './ConfirmDialog'
import { DIALOG_CLASS } from './dialog-styles'
import { FormError } from './FormError'
import { RoomRow } from './RoomRow'
import type { ReturnFocusHandlers } from './useReturnFocus'

/** "My rooms": every room of the user, to open, rename or delete. */
export function RoomsDialog({ returnFocus }: { returnFocus: ReturnFocusHandlers }) {
  const rooms = useLayoutStore(selectRoomList)
  const closeDialog = useUiStore((s) => s.closeDialog)
  const openDialog = useUiStore((s) => s.openDialog)
  const [renamingId, setRenamingId] = useState<string>()
  const [deleting, setDeleting] = useState<RoomSummary>()
  const [error, setError] = useState<string>()

  const open = (room: RoomSummary) => {
    useLayoutStore.getState().openRoom(room.id)
    closeDialog()
  }

  const endRename = (id: string, name: string | undefined) => {
    setRenamingId(undefined)
    setError(name === undefined ? undefined : useLayoutStore.getState().renameRoom(id, name))
  }

  const confirmDelete = (room: RoomSummary) => {
    useLayoutStore.getState().deleteRoom(room.id)
    setDeleting(undefined)
  }

  return (
    <>
      <Dialog open={!deleting} onOpenChange={(next) => !next && closeDialog()}>
        <DialogContent
          className={DIALOG_CLASS}
          showCloseButton={false}
          // Escape first gives the renaming up (see RoomRow), and only then closes the dialog.
          onEscapeKeyDown={(e) => renamingId !== undefined && e.preventDefault()}
          {...returnFocus}
        >
          <DialogTitle className="text-2xl">My rooms</DialogTitle>
          <DialogDescription className="text-[13px]">
            Click a room to open it. They all share the same furniture catalog.
            {rooms.length === 1 && ' Your only room cannot be deleted.'}
          </DialogDescription>
          <ul aria-label="Rooms" className="m-0 grid list-none gap-2 p-0">
            {rooms.map((room) => (
              <RoomRow
                key={room.id}
                room={room}
                renaming={room.id === renamingId}
                canDelete={rooms.length > 1}
                onOpen={() => open(room)}
                onStartRename={() => setRenamingId(room.id)}
                onEndRename={(name) => endRename(room.id, name)}
                onDelete={() => setDeleting(room)}
              />
            ))}
          </ul>
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-full" onClick={closeDialog}>
              Close
            </Button>
            <Button type="button" className="rounded-full" onClick={() => openDialog({ type: 'room' })}>
              New room
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== undefined}
        title="Delete this room?"
        message={deleting ? `“${deleting.name}” and its layout will be deleted. Its furniture stays in the catalog. This cannot be undone.` : ''}
        confirmLabel="Delete"
        onConfirm={() => deleting && confirmDelete(deleting)}
        onCancel={() => setDeleting(undefined)}
      />
    </>
  )
}
