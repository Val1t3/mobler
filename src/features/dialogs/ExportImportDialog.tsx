import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { serializeRooms } from '@/domain/import'
import { cn } from '@/lib/utils'
import { useLayoutStore } from '@/store/layout-store'
import { useUiStore } from '@/store/ui-store'
import { DIALOG_CLASS, INPUT_CLASS, MESSAGE_CLASS } from './dialog-styles'
import { FormField } from './FormField'
import { useReturnFocus } from './useReturnFocus'

type Message = { tone: 'error' | 'info'; text: string }

const FILE_NAME = 'mobler-rooms.json'

/** The catalog and every room as JSON, the one shown first. */
function exportRooms(): string {
  const { models, scene, otherRooms } = useLayoutStore.getState()
  return serializeRooms({ models: [...models], rooms: [scene, ...otherRooms.map((r) => r.scene)] })
}

/**
 * Every room as JSON, to copy or save; or a JSON pasted or loaded from a file, to import.
 * The import adds rooms, it replaces none. It goes through the store, which parses it tolerantly and refuses what it cannot repair.
 */
export function ExportImportDialog() {
  const closeDialog = useUiStore((s) => s.closeDialog)
  const returnFocus = useReturnFocus()
  // The rooms when the dialog opened: the text is the user's to edit from then on.
  const [exported] = useState(exportRooms)
  const [text, setText] = useState(exported)
  const [message, setMessage] = useState<Message>()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setMessage({ tone: 'info', text: 'Copied to the clipboard.' })
    } catch {
      setMessage({ tone: 'error', text: 'The browser refused to copy: select the text and press Ctrl+C.' })
    }
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = FILE_NAME
    link.click()
    URL.revokeObjectURL(url)
  }

  const load = async (file: File | undefined) => {
    if (!file) return
    const loaded = await file.text()
    setText(loaded)
    setMessage(loaded === exported ? { tone: 'info', text: 'This file holds the rooms you already have: there is nothing to import.' } : undefined)
  }

  const importText = () => {
    const error = useLayoutStore.getState().importRooms(text)
    if (error) return setMessage({ tone: 'error', text: error })
    closeDialog()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className={cn(DIALOG_CLASS, 'sm:max-w-[640px]')} showCloseButton={false} {...returnFocus}>
        <DialogTitle className="text-2xl">Export / import JSON</DialogTitle>
        <DialogDescription className="text-[13px]">
          The text below holds all your rooms and your furniture catalog. Copy or download it to keep it. To import, paste another JSON or load a file: its rooms and its furniture are added to yours.
        </DialogDescription>
        <Textarea
          aria-label="Rooms JSON"
          spellCheck={false}
          className="max-h-[50vh] min-h-[220px] bg-card font-mono text-[13px] leading-snug"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setMessage(undefined)
          }}
        />
        <p role="alert" className={cn(MESSAGE_CLASS, message?.tone === 'error' ? 'text-danger' : 'text-muted-foreground')}>
          {message?.text}
        </p>
        <FormField label="Or load a .json file">
          <Input className={INPUT_CLASS} type="file" accept=".json,application/json" onChange={(e) => void load(e.target.files?.[0])} />
        </FormField>
        <DialogFooter>
          <Button type="button" variant="outline" className="rounded-full" onClick={closeDialog}>
            Close
          </Button>
          <Button type="button" variant="outline" className="rounded-full" onClick={() => void copy()}>
            Copy
          </Button>
          <Button type="button" variant="outline" className="rounded-full" onClick={download}>
            Download
          </Button>
          {/* Importing the export as it is would only duplicate every room. */}
          <Button type="button" className="rounded-full" disabled={text === exported} onClick={importText}>
            Import this JSON
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
