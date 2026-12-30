import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TEMPLATES } from '@/domain/catalog'
import type { Look } from '@/domain/furniture-look'
import { roomSize } from '@/domain/room'
import { currentLayoutOf } from '@/domain/scene'
import { useLayoutStore } from '@/store/layout-store'
import { useUiStore, type DialogRequest } from '@/store/ui-store'
import { AppDialogs } from './AppDialogs'
import { PreviewStub } from './PreviewStub'

const initialLayout = useLayoutStore.getState()
const initialUi = useUiStore.getState()
const layout = () => useLayoutStore.getState()
const ui = () => useUiStore.getState()
const scene = () => layout().scene
const instances = () => currentLayoutOf(scene()).instances

beforeEach(() => {
  localStorage.clear()
  useLayoutStore.setState(initialLayout, true)
  useUiStore.setState(initialUi, true)
})

function open(request: DialogRequest) {
  act(() => ui().openDialog(request))
  return render(<AppDialogs FurniturePreview={PreviewStub} />)
}

async function replace(label: string, value: string) {
  const field = screen.getByLabelText(label)
  await userEvent.clear(field)
  if (value) await userEvent.type(field, value)
}

describe('AppDialogs', () => {
  it('renders nothing without a request', () => {
    render(<AppDialogs FurniturePreview={PreviewStub} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('gives the focus back to the control that opened the dialog, a cancelled deletion included', async () => {
    render(
      <>
        <button type="button" onClick={() => ui().openDialog({ type: 'edit-furniture', modelId: layout().models[0].id })}>
          Open
        </button>
        <AppDialogs FurniturePreview={PreviewStub} />
      </>,
    )
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)
    await userEvent.click(screen.getByRole('button', { name: 'Delete from the catalog' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('dialog')).toContainElement(document.activeElement as HTMLElement | null)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('gives the focus back to the name of the room after "My rooms", then "New room"', async () => {
    render(
      <>
        <button type="button" onClick={() => ui().openDialog({ type: 'rooms' })}>
          Living room
        </button>
        <AppDialogs FurniturePreview={PreviewStub} />
      </>,
    )
    const opener = screen.getByRole('button', { name: 'Living room' })
    await userEvent.click(opener)
    await userEvent.click(screen.getByRole('button', { name: 'New room' }))
    const dialog = await screen.findByRole('dialog', { name: 'New room' })
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement | null))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(opener).toHaveFocus())
  })

  describe('new room', () => {
    async function openEmptyRoom() {
      open({ type: 'room' })
      await userEvent.click(screen.getByRole('button', { name: 'Start from scratch' }))
    }

    it('shows the new room, with the shared catalog, and fits the view', async () => {
      act(() => ui().select({ kind: 'furniture', id: instances()[0].id }))
      await openEmptyRoom()
      await replace('Name', 'Bedroom')
      await replace('Length (cm)', '380')
      await userEvent.click(screen.getByRole('button', { name: 'Create the room' }))
      expect(scene().room.name).toBe('Bedroom')
      expect(roomSize(scene().room)).toEqual({ length: 380, width: 360 })
      expect(instances()).toHaveLength(0)
      expect(layout().models).toHaveLength(5)
      expect(ui()).toMatchObject({ dialog: null, selection: null, fitRequest: 1 })
    })

    it('reads feet and inches, and keeps the exact centimeters of the lengths left alone', async () => {
      act(() => ui().setUnits('imperial'))
      await openEmptyRoom()
      expect(screen.getByLabelText('Width (ft in)')).toHaveValue('11\' 9 3/4"')
      await replace('Length (ft in)', "12'")
      // Typed, then put back as it was shown.
      await replace('Height (ft in)', '100')
      await replace('Height (ft in)', '8\' 2 1/2"')
      await userEvent.click(screen.getByRole('button', { name: 'Create the room' }))
      expect(roomSize(scene().room)).toEqual({ length: 365.8, width: 360 })
      expect(scene().room.height).toBe(250)
    })

    it('gives the limits in feet and inches, inside the ones in centimeters', async () => {
      act(() => ui().setUnits('imperial'))
      await openEmptyRoom()
      await replace('Width (ft in)', 'wide')
      await userEvent.click(screen.getByRole('button', { name: 'Create the room' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Length and width must be between 1\' 7 3/4" and 98\' 5".')
    })

    it('explains why a dimension is refused and stays open', async () => {
      await openEmptyRoom()
      await replace('Width (cm)', '')
      await userEvent.click(screen.getByRole('button', { name: 'Create the room' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Length and width must be between 50 and 3000 cm.')
      expect(ui().dialog).toEqual({ type: 'room' })
      expect(layout().history.past).toHaveLength(0)
    })

    it('closes on Cancel without changing anything', async () => {
      open({ type: 'room' })
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(ui().dialog).toBeNull()
      expect(scene().room.name).toBe('Living room')
    })
  })

  describe('furniture form', () => {
    it('creates a piece, places it in the middle of the room and selects it', async () => {
      act(() => ui().setCatalogTab('templates'))
      open({ type: 'new-furniture' })
      expect(screen.getByRole('heading', { name: 'New furniture' })).toBeInTheDocument()
      await userEvent.type(screen.getByLabelText('Name'), 'Bench')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      const bench = layout().models.find((m) => m.name === 'Bench')
      const placed = instances().at(-1)
      expect(bench).toMatchObject({ category: 'other', size: [100, 50, 80] })
      // Middle of the 420 × 360 room, its top-left corner snapped to the 10 cm grid.
      expect(placed).toMatchObject({ modelId: bench?.id, x: 210, y: 185 })
      expect(ui()).toMatchObject({ dialog: null, catalogTab: 'mine', selection: { kind: 'furniture', id: placed?.id } })
    })

    it('edits a piece with a detailed look, which it keeps, without offering another shape', async () => {
      const [model, ...others] = layout().models
      const look: Look = [{ type: 'ellipsoid', name: '', material: 'wood', at: [0, 0, 0], size: [10, 10, 10] }]
      useLayoutStore.setState({ models: [{ ...model, look }, ...others] })
      open({ type: 'edit-furniture', modelId: model.id })
      expect(screen.queryByLabelText('Shape')).not.toBeInTheDocument()
      await replace('Width (cm)', '150')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models[0].size[0]).toBe(150)
      expect(layout().models[0].look).toEqual(look)
    })

    it('makes a corner sofa with a detailed look smaller than its hidden seat depth', async () => {
      const sofa = layout().models.find((m) => m.shape === 'angle')
      if (!sofa) throw new Error('No corner sofa')
      const look: Look = [{ type: 'ellipsoid', name: '', material: 'wood', at: [0, 0, 0], size: [10, 10, 10] }]
      useLayoutStore.setState({ models: [{ ...sofa, look }] })
      open({ type: 'edit-furniture', modelId: sofa.id })
      expect(screen.queryByLabelText('Seat depth (cm)')).not.toBeInTheDocument()
      await replace('Depth (cm)', '60')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models[0]).toMatchObject({ size: [260, 60, 85], seatDepth: 60, look })
    })

    it('adds a piece to the catalog only, when asked not to place it', async () => {
      open({ type: 'new-furniture' })
      await userEvent.type(screen.getByLabelText('Name'), 'Bench')
      await userEvent.click(screen.getByRole('checkbox', { name: 'Place it in the middle of the room' }))
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models).toHaveLength(6)
      expect(instances()).toHaveLength(5)
    })

    it('warns when the new piece is bigger than the room', async () => {
      open({ type: 'new-furniture' })
      await userEvent.type(screen.getByLabelText('Name'), 'Huge')
      await replace('Width (cm)', '900')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(ui().flash?.message).toBe('This furniture is bigger than the room: it is flagged in red.')
    })

    it('starts from a template, with the corner sofa fields', async () => {
      const corner = TEMPLATES.findIndex((t) => t.shape === 'angle')
      open({ type: 'new-furniture', template: corner })
      expect(screen.getByLabelText('Name')).toHaveValue('Corner sofa')
      expect(screen.getByLabelText('Seat depth (cm)')).toHaveValue(95)
      await userEvent.selectOptions(screen.getByLabelText('Corner return (seen on the plan)'), 'On the left')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models.at(-1)).toMatchObject({ name: 'Corner sofa', shape: 'angle', seatDepth: 95, returnSide: 'left' })
    })

    it('fits the seat depth when the corner sofa shape is picked, and ignores it for other shapes', async () => {
      open({ type: 'new-furniture' })
      await userEvent.type(screen.getByLabelText('Name'), 'Nook')
      await userEvent.selectOptions(screen.getByLabelText('Shape'), 'Corner sofa (L-shaped)')
      expect(screen.getByLabelText('Seat depth (cm)')).toHaveValue(25)
      await replace('Seat depth (cm)', '')
      await userEvent.selectOptions(screen.getByLabelText('Shape'), 'Box')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models.at(-1)).toMatchObject({ name: 'Nook', shape: 'box' })
    })

    it('shows the seat depth fitted to the piece in feet and inches', async () => {
      act(() => ui().setUnits('imperial'))
      open({ type: 'new-furniture' })
      await userEvent.type(screen.getByLabelText('Name'), 'Nook')
      await userEvent.selectOptions(screen.getByLabelText('Shape'), 'Corner sofa (L-shaped)')
      expect(screen.getByLabelText('Seat depth (ft in)')).toHaveValue('9 3/4"')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models.at(-1)).toMatchObject({ size: [100, 50, 80], seatDepth: 25 })
    })

    it('shows the first validation message', async () => {
      open({ type: 'new-furniture' })
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Give the furniture a name.')
      expect(layout().models).toHaveLength(5)
    })

    it('edits a model', async () => {
      const model = layout().models[0]
      open({ type: 'edit-furniture', modelId: model.id })
      expect(screen.getByRole('heading', { name: `Edit “${model.name}”` })).toBeInTheDocument()
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
      await replace('Depth (cm)', '95')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(layout().models[0]).toMatchObject({ id: model.id, size: [210, 95, 80] })
      expect(ui().dialog).toBeNull()
    })

    it('deletes a model with its copies after confirmation, or goes back to the form', async () => {
      const model = layout().models[0]
      open({ type: 'edit-furniture', modelId: model.id })
      await userEvent.click(screen.getByRole('button', { name: 'Delete from the catalog' }))
      const confirm = await screen.findByRole('alertdialog')
      expect(confirm).toHaveTextContent(`Delete “${model.name}” from the catalog and remove its 1 placed copy? This cannot be undone.`)
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(await screen.findByRole('dialog')).toBeInTheDocument()
      expect(layout().models).toHaveLength(5)

      await userEvent.click(screen.getByRole('button', { name: 'Delete from the catalog' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
      expect(layout().models.some((m) => m.id === model.id)).toBe(false)
      expect(instances()).toHaveLength(4)
      expect(ui().dialog).toBeNull()
    })
  })

  describe('furniture shared with other rooms', () => {
    beforeEach(() => {
      const { modelId } = instances()[0]
      for (const name of ['Attic', 'Kitchen']) {
        layout().createRoom({ name, length: 300, width: 200, height: 250 })
        layout().placeFurniture({ modelId })
      }
    })

    it('says that an edit changes the other rooms', () => {
      open({ type: 'edit-furniture', modelId: layout().models[0].id })
      expect(screen.getByText('Also used in Attic and Living room: your changes apply there too.')).toBeInTheDocument()
    })

    it('warns that the model is used in other rooms, then deletes it from all of them', async () => {
      const { id, name } = layout().models[0]
      open({ type: 'edit-furniture', modelId: id })
      await userEvent.click(screen.getByRole('button', { name: 'Delete from the catalog' }))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(
        `“${name}” is already used in other rooms: Attic and Living room. Delete it from the catalog and remove its 3 placed copies from every room? This cannot be undone.`,
      )
      await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
      expect(layout().models).toHaveLength(4)
      expect(instances()).toHaveLength(0)
      expect(layout().otherRooms.map((r) => currentLayoutOf(r.scene).instances.length)).toEqual([0, 4])
    })
  })

  describe('my rooms', () => {
    const rooms = () => screen.getAllByRole('listitem').map((li) => within(li).getAllByRole('button')[0].textContent)
    const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))

    beforeEach(() => {
      layout().createRoom({ name: 'Kitchen', length: 300, width: 200, height: 250 })
      useUiStore.setState({ fitRequest: 0 })
    })

    it('lists the rooms with their size, and opens one', async () => {
      open({ type: 'rooms' })
      expect(rooms()).toEqual(['Kitchen300 × 200 cm · 0 pieces · shown now', 'Living room420 × 360 cm · 5 pieces'])
      await click(/^Living room/)
      expect(scene().room.name).toBe('Living room')
      expect(ui()).toMatchObject({ dialog: null, selection: null, fitRequest: 1 })
    })

    it('renames a room with Enter or by leaving the field, and gives up on Escape without closing', async () => {
      open({ type: 'rooms' })
      await click('Rename Living room')
      const field = () => screen.getByRole('textbox', { name: 'Room name' })
      expect(field()).toHaveFocus()
      await userEvent.keyboard('Lounge{Enter}')
      expect(layout().otherRooms[0].scene.room.name).toBe('Lounge')
      expect(layout().otherRooms[0].history.past).toHaveLength(1)
      expect(screen.getByRole('button', { name: 'Rename Lounge' })).toHaveFocus()

      await click('Rename Kitchen')
      await userEvent.keyboard('Nope{Escape}')
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      expect(ui().dialog).toEqual({ type: 'rooms' })
      expect(scene().room.name).toBe('Kitchen')

      await click('Rename Kitchen')
      await userEvent.keyboard('Kitchenette')
      await userEvent.tab()
      expect(scene().room.name).toBe('Kitchenette')
      // The first Escape closes the tooltip of the button that took the focus.
      await userEvent.keyboard('{Escape}{Escape}')
      expect(ui().dialog).toBeNull()
    })

    it('ends the renaming with a second click on its button', async () => {
      open({ type: 'rooms' })
      await click('Rename Kitchen')
      await userEvent.keyboard('Kitchenette')
      await click('Rename Kitchen')
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
      expect(scene().room.name).toBe('Kitchenette')
    })

    it('deletes a room after confirmation, and keeps the only one', async () => {
      open({ type: 'rooms' })
      await click('Delete Kitchen')
      await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
      expect(layout().otherRooms).toHaveLength(1)
      await click('Delete Kitchen')
      expect(screen.getByRole('alertdialog')).toHaveTextContent('“Kitchen” and its layout will be deleted. Its furniture stays in the catalog.')
      await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
      expect(scene().room.name).toBe('Living room')
      expect(ui().fitRequest).toBe(1)
      expect(await screen.findByRole('button', { name: 'Delete Living room' })).toBeDisabled()
      expect(screen.getByRole('dialog')).toHaveTextContent('Your only room cannot be deleted.')
    })

    it('goes to the new room dialog', async () => {
      open({ type: 'rooms' })
      await click('New room')
      expect(ui().dialog).toEqual({ type: 'room' })
    })
  })

  describe('export / import', () => {
    it('shows the rooms as JSON and adds those of another one', async () => {
      open({ type: 'export' })
      const json = screen.getByRole('textbox', { name: 'Rooms JSON' })
      const exported = JSON.parse((json as HTMLTextAreaElement).value)
      expect(exported).toEqual({ version: 3, models: layout().models, rooms: [scene()] })
      // The export itself would only duplicate the rooms.
      expect(screen.getByRole('button', { name: 'Import this JSON' })).toBeDisabled()
      const [room] = exported.rooms
      const edited = JSON.stringify({ ...exported, rooms: [{ ...room, room: { ...room.room, name: 'Imported' } }] })
      await userEvent.clear(json)
      await userEvent.click(json)
      await userEvent.paste(edited)
      await userEvent.click(screen.getByRole('button', { name: 'Import this JSON' }))
      expect(scene().room.name).toBe('Imported')
      expect(layout().otherRooms).toHaveLength(1)
      expect(ui()).toMatchObject({ dialog: null, fitRequest: 1 })
    })

    it('refuses an invalid JSON with the reason', async () => {
      open({ type: 'export' })
      const json = screen.getByRole('textbox', { name: 'Rooms JSON' })
      await userEvent.clear(json)
      await userEvent.type(json, 'nope')
      await userEvent.click(screen.getByRole('button', { name: 'Import this JSON' }))
      expect(screen.getByRole('alert')).toHaveTextContent(/^Invalid JSON/)
      expect(ui().dialog).toEqual({ type: 'export' })
    })

    it('loads a file into the text', async () => {
      open({ type: 'export' })
      const file = new File(['{"hello": 1}'], 'scene.json', { type: 'application/json' })
      await userEvent.upload(screen.getByLabelText('Or load a .json file'), file)
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Rooms JSON' })).toHaveValue('{"hello": 1}'))
    })

    it('says so when the file loaded holds the current rooms', async () => {
      open({ type: 'export' })
      await userEvent.upload(screen.getByLabelText('Or load a .json file'), new File([serialized()], 'rooms.json', { type: 'application/json' }))
      expect(await screen.findByText(/there is nothing to import/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Import this JSON' })).toBeDisabled()
      await userEvent.type(screen.getByRole('textbox', { name: 'Rooms JSON' }), ' ')
      expect(screen.queryByText(/there is nothing to import/)).not.toBeInTheDocument()
    })

    it('copies the text to the clipboard, or explains why it could not', async () => {
      const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      open({ type: 'export' })
      await userEvent.click(screen.getByRole('button', { name: 'Copy' }))
      expect(await screen.findByText('Copied to the clipboard.')).toBeInTheDocument()
      expect(writeText).toHaveBeenCalledWith(serialized())
      await userEvent.click(screen.getByRole('button', { name: 'Copy' }))
      expect(await screen.findByText(/The browser refused to copy/)).toBeInTheDocument()
    })
  })
})

const serialized = () => JSON.stringify({ version: 3, models: layout().models, rooms: [scene()] }, null, 2)
