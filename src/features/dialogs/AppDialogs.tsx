import { useUiStore } from '@/store/ui-store'
import { ExportImportDialog } from './ExportImportDialog'
import { FurnitureDialog } from './FurnitureDialog'
import type { FurniturePreview } from './LookSection'
import { RoomDialogs } from './RoomDialogs'

/** Renders the dialog requested in ui-store, if any: each one opens with a fresh form. The app hands over `FurniturePreview`, from the 3D view. */
export function AppDialogs({ FurniturePreview }: { FurniturePreview: FurniturePreview }) {
  const dialog = useUiStore((s) => s.dialog)
  switch (dialog?.type) {
    case undefined:
      return null
    case 'room':
    case 'rooms':
      return <RoomDialogs type={dialog.type} />
    case 'export':
      return <ExportImportDialog />
    case 'new-furniture':
    case 'edit-furniture':
      return <FurnitureDialog key={JSON.stringify(dialog)} request={dialog} Preview={FurniturePreview} />
    default: {
      const unknown: never = dialog
      return unknown
    }
  }
}
