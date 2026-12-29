import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLayoutStore } from '@/store/layout-store'
import { useUiStore, type Selection } from '@/store/ui-store'
import { InspectorPanel } from './InspectorPanel'

const initialLayout = useLayoutStore.getState()
const initialUi = useUiStore.getState()
const outline = () => useLayoutStore.getState().scene.room.outline

beforeEach(() => {
  localStorage.clear()
  useLayoutStore.setState(initialLayout, true)
  useUiStore.setState(initialUi, true)
  useLayoutStore.getState().createRoom({ name: 'Test', length: 400, width: 300, height: 250 })
})

function show(selection: Selection | null) {
  useUiStore.getState().select(selection)
  render(<InspectorPanel />)
}

async function enter(label: string, value: string) {
  const field = screen.getByLabelText(label)
  await userEvent.clear(field)
  await userEvent.type(field, value)
  await userEvent.tab()
}

describe('SideInspector', () => {
  it('edits the length and the angle of a wall of the room', async () => {
    show({ kind: 'side', index: 0 })
    expect(screen.getByText('the top wall · 400 cm long · 250 cm high')).toBeInTheDocument()
    const { fitRequest } = useUiStore.getState()
    await enter('Length (cm)', '350')
    expect(useUiStore.getState().fitRequest).toBe(fitRequest + 1)
    expect(outline()[1]).toEqual([350, 0])
    await enter('Angle with the previous wall (°)', '100')
    // Wider than a square corner: the end of the wall goes up, out of the former room.
    expect(outline()[1][1]).toBeLessThan(-20)
    expect(screen.getByText(/^wall 1 of 4, on the top side/)).toBeInTheDocument()
  })

  it('leaves the wall alone when the angle is typed as it was, and shows why one is refused', async () => {
    show({ kind: 'side', index: 1 })
    await enter('Angle with the previous wall (°)', '90')
    expect(useLayoutStore.getState().history.past).toHaveLength(0)
    await enter('Angle with the previous wall (°)', '5')
    expect(screen.getByRole('alert')).toHaveTextContent('The angle must be between 15° and 345°.')
    expect(screen.getByLabelText('Angle with the previous wall (°)')).toHaveValue(90)
  })

  it('adds a corner, then removes it', async () => {
    show({ kind: 'side', index: 2 })
    await userEvent.click(screen.getByRole('button', { name: 'Add a corner' }))
    expect(screen.getByRole('heading', { name: 'Room corner' })).toBeInTheDocument()
    expect(screen.getByText('Corner 4 of 5 · 180°')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remove corner' }))
    expect(outline()).toHaveLength(4)
    expect(screen.getByRole('heading', { name: 'Room wall' })).toBeInTheDocument()
  })
})

describe('RoomInspector', () => {
  it('shows the walls and the overall size of a room that is not a rectangle, instead of its length and width', () => {
    show(null)
    expect(screen.getByLabelText('Length')).toBeInTheDocument()
    act(() => void useLayoutStore.getState().moveCorner(1, 380, 0))
    expect(screen.queryByLabelText('Length')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Height')).toBeInTheDocument()
    expect(screen.getByText(/Room with 4 walls, 400 × 300 cm overall/)).toBeInTheDocument()
  })
})
