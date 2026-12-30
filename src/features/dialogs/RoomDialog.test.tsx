import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { emptyScene } from '@/domain/catalog'
import type { GeneratedRoom, PhotoAnalysis } from '@/domain/photo-room'
import { rectangleOutline, roomSize } from '@/domain/room'
import { currentLayoutOf } from '@/domain/scene'
import { useLayoutStore } from '@/store/layout-store'
import { useUiStore } from '@/store/ui-store'
import { AppDialogs } from './AppDialogs'
import { PreviewStub } from './PreviewStub'
import type * as PhotoFiles from './photo-files'

/** Ends the reading of `slow.jpg`, which waits for it. */
let finishSlowPhoto = () => {}

// jsdom decodes no image.
vi.mock('./photo-files', async (original) => ({
  ...(await original<typeof PhotoFiles>()),
  preparePhoto: async (file: File) => {
    if (file.name.endsWith('.heic')) throw new Error(`This browser cannot read “${file.name}”.`)
    if (file.name === 'slow.jpg') await new Promise<void>((done) => (finishSlowPhoto = done))
    return { id: file.name, name: file.name, url: 'data:image/jpeg;base64,AAAA' }
  },
}))

const initialLayout = useLayoutStore.getState()
const initialUi = useUiStore.getState()
const layout = () => useLayoutStore.getState()
const ui = () => useUiStore.getState()

const analysis: PhotoAnalysis = {
  orientation: 'The window is on the top wall.',
  shape: { corners: [{ x: 0, y: 0 }, { x: 420, y: 0 }, { x: 420, y: 360 }, { x: 0, y: 360 }], explanation: 'Four square corners.' },
  items: [{ key: 'the desk', kind: 'furniture', name: 'Desk', description: 'Wooden', location: 'Top wall' }],
  measurements: [
    { itemKey: 'the desk', dimension: 'width', hint: 'Along the wall.' },
    { itemKey: 'the desk', dimension: 'depth', hint: 'From the wall to the front.' },
  ],
}
const generated: GeneratedRoom = {
  furniture: [
    { key: 'the desk', name: 'Desk', category: 'table', shape: 'box', width: 120, depth: 60, height: 75, color: '#aa8855', placements: [{ x: 200, y: 30, rotation: 0 }] },
  ],
  windows: [],
  doors: [],
  walls: [],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = vi.fn<typeof fetch>()
const sentBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body))
/** A call that lasts until it is aborted. */
const pending: typeof fetch = (_, init) =>
  new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))

beforeEach(() => {
  localStorage.clear()
  useLayoutStore.setState(initialLayout, true)
  useUiStore.setState(initialUi, true)
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => void vi.unstubAllGlobals())

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' })

/** Accepts the shape of the room as it is shown, then the furniture, when there is a catalog to look in. */
async function confirmShape() {
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm the shape' }))
  const confirm = screen.queryByRole('button', { name: 'Confirm the furniture' })
  if (confirm) await userEvent.click(confirm)
}

/** Opens "From photos" with one photo, without the details of the new furniture unless asked. */
async function openPhotos({ detailed = false } = {}) {
  act(() => ui().openDialog({ type: 'room' }))
  const view = render(<AppDialogs FurniturePreview={PreviewStub} />)
  await click('From photos')
  await userEvent.upload(screen.getByLabelText('Photos'), photo('one.jpg'))
  await screen.findByRole('img', { name: 'one.jpg' })
  if (!detailed) await userEvent.click(screen.getByLabelText('Detail the new furniture in 3D (takes longer)'))
  return view
}

describe('a room from photos', () => {
  it('asks for the measurements, then adds the generated room and shows it', async () => {
    const before = layout().scene
    fetchMock.mockResolvedValueOnce(json(analysis)).mockResolvedValueOnce(json(generated))
    await openPhotos()
    await click('Analyze the photos')
    await confirmShape()
    await userEvent.type(await screen.findByLabelText('Desk — width (cm)'), '143.5')
    expect(screen.getByLabelText('Desk — width (cm)')).toHaveAccessibleDescription('Along the wall.')
    await click('Generate the room')
    await waitFor(() => expect(ui().dialog).toBeNull())

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/room-from-photos/analyze', '/api/room-from-photos/generate'])
    const base = { room: { length: 420, width: 360, height: 250 }, photos: [{ mediaType: 'image/jpeg', data: 'AAAA' }] }
    expect(sentBody(0)).toMatchObject(base)
    const [{ id, name, category, size, color }] = initialLayout.models
    expect(sentBody(0).catalog).toHaveLength(5)
    expect(sentBody(0).catalog[0]).toEqual({ id, name, category, size, color })
    // The depth was left empty: Claude estimates it.
    expect(sentBody(1)).toEqual({ ...base, outline: rectangleOutline(420, 360), analysis, measurements: [{ itemKey: 'the desk', dimension: 'width', value: 143.5 }], owned: [] })

    const { models, scene, history } = layout()
    expect(models.slice(5)).toMatchObject([{ name: 'Desk', size: [143.5, 60, 75] }])
    expect(currentLayoutOf(scene).instances).toMatchObject([{ x: 200, y: 30 }])
    expect(ui()).toMatchObject({ selection: null, fitRequest: 1 })
    expect(ui().flash?.message).toBe('1 piece placed from your photos: check the positions and the sizes.')
    expect(history.past).toHaveLength(0)
    expect(layout().otherRooms.map((r) => r.scene)).toEqual([before])
  })

  it('reads the measurements in feet and inches, and refuses a text that is not a length', async () => {
    act(() => ui().setUnits('imperial'))
    fetchMock.mockResolvedValueOnce(json(analysis)).mockResolvedValueOnce(json(generated))
    await openPhotos()
    await click('Analyze the photos')
    await confirmShape()
    const width = await screen.findByLabelText('Desk — width (ft in)')
    await userEvent.type(width, 'wide')
    await click('Generate the room')
    expect(screen.getByRole('alert')).toHaveTextContent('Desk: the width must be between 1/2" and 32\' 9 1/2".')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await userEvent.clear(width)
    await userEvent.type(width, "4' 2\"")
    await click('Generate the room')
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(sentBody(1).measurements).toEqual([{ itemKey: 'the desk', dimension: 'width', value: 127 }])
  })

  it('generates the room at once when there is nothing to measure', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...analysis, measurements: [] })).mockResolvedValueOnce(json(generated))
    await openPhotos()
    await click('Analyze the photos')
    await confirmShape()
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(layout().models).toHaveLength(6)
  })

  it('stops Claude on Cancel and on Escape, and keeps what was typed', async () => {
    fetchMock.mockImplementationOnce(pending).mockResolvedValueOnce(json(analysis)).mockImplementationOnce(pending)
    await openPhotos()
    await click('Analyze the photos')
    expect(screen.getByRole('status')).toHaveTextContent('Claude is looking at your photos…')
    await click('Cancel')
    expect(await screen.findByRole('img', { name: 'one.jpg' })).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()

    await click('Analyze the photos')
    await confirmShape()
    await userEvent.type(await screen.findByLabelText('Desk — width (cm)'), '140')
    await click('Generate the room')
    expect(screen.getByRole('status')).toHaveTextContent('Claude is placing your furniture…')
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByLabelText('Desk — width (cm)')).toHaveValue(140)
    expect(ui().dialog).toEqual({ type: 'room' })
    expect(layout().history.past).toHaveLength(0)
  })

  it('stops Claude when the dialog goes away', async () => {
    fetchMock.mockImplementationOnce(pending)
    const { unmount } = await openPhotos()
    await click('Analyze the photos')
    unmount()
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })

  it('shows why Claude failed, and keeps the form', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: 'Claude is not signed in on this computer.' }, 502))
      .mockResolvedValueOnce(json(analysis))
      .mockResolvedValueOnce(json({ error: 'Your Claude plan has reached its usage limit.' }, 502))
    await openPhotos()
    await userEvent.clear(screen.getByLabelText('Name'))
    await userEvent.type(screen.getByLabelText('Name'), 'Office')
    await click('Analyze the photos')
    expect(await screen.findByText('Claude is not signed in on this computer.')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Office')
    await click('Analyze the photos')
    await confirmShape()
    await screen.findByLabelText('Desk — width (cm)')
    await click('Generate the room')
    expect(await screen.findByText('Your Claude plan has reached its usage limit.')).toBeInTheDocument()
    await click('Back')
    expect(screen.getByRole('heading', { name: 'Furniture you already have' })).toBeInTheDocument()
    await click('Back')
    expect(screen.getByRole('heading', { name: 'Shape of the room' })).toBeInTheDocument()
    await click('Back')
    expect(screen.getByRole('img', { name: 'one.jpg' })).toBeInTheDocument()
  })

  it('explains that the local server is missing', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html></html>', { status: 200 })).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await openPhotos()
    await click('Analyze the photos')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/start it with `bun run dev`/))
    await click('Analyze the photos')
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/start it with `bun run dev`/))
  })

  it('checks the form before it calls Claude', async () => {
    await openPhotos()
    await userEvent.clear(screen.getByLabelText('Width (cm)'))
    await click('Analyze the photos')
    expect(screen.getByRole('alert')).toHaveTextContent('Length and width must be between 50 and 3000 cm.')
    await click('Remove one.jpg')
    await click('Analyze the photos')
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one photo of the room.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('takes dropped photos, 8 at most, and names the one it cannot read', async () => {
    await openPhotos()
    const zone = screen.getByRole('group', { name: 'Photos of the room' })
    fireEvent.drop(zone, { dataTransfer: { files: [photo('two.jpg'), photo('three.heic')] } })
    expect(await screen.findByRole('img', { name: 'two.jpg' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('This browser cannot read “three.heic”.')
    fireEvent.drop(zone, { dataTransfer: { files: Array.from({ length: 7 }, (_, k) => photo(`more-${k}.jpg`)) } })
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(8))
    expect(screen.getByRole('alert')).toHaveTextContent('Only 8 photos can be used: the last ones were left out.')
    expect(screen.getByRole('button', { name: 'Browse photos' })).toBeDisabled()
  })
})

describe('the furniture the user already has', () => {
  const [sofa, , , table] = initialLayout.models
  const items: PhotoAnalysis['items'] = [
    { key: 'sofa', kind: 'furniture', name: 'Blue sofa', description: 'Three seats', location: 'Left wall', catalogId: sofa.id },
    { key: 'the desk', kind: 'furniture', name: 'Desk', description: 'Wooden', location: 'Top wall', catalogId: 'unknown' },
    { key: 'window', kind: 'window', name: 'Window', description: 'Large', location: 'Top wall' },
  ]
  const measurements: PhotoAnalysis['measurements'] = [{ itemKey: 'sofa', dimension: 'width', hint: 'Along the wall.' }]
  const seen = { ...analysis, items, measurements }
  const answer: GeneratedRoom = {
    ...generated,
    furniture: [{ ...generated.furniture[0], key: 'sofa', name: 'Sofa', width: 50, placements: [{ x: 210, y: 200, rotation: 0 }] }, ...generated.furniture],
  }

  async function openMatching() {
    fetchMock.mockResolvedValueOnce(json(seen))
    await openPhotos()
    await click('Analyze the photos')
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm the shape' }))
  }

  it('is proposed by Claude, and used as it is, without asking to measure it', async () => {
    await openMatching()
    expect(screen.getByLabelText('Blue sofa')).toHaveValue(sofa.id)
    expect(screen.getByLabelText('Blue sofa')).toHaveAccessibleDescription('Three seats')
    expect(screen.getByLabelText('Desk')).toHaveValue('')
    expect(screen.queryByLabelText('Window')).not.toBeInTheDocument()
    fetchMock.mockResolvedValueOnce(json(answer))
    await click('Confirm the furniture')
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(sentBody(1).owned).toMatchObject([{ itemKey: 'sofa', name: sofa.name, size: sofa.size }])
    expect(layout().models.map((m) => m.name)).toEqual([...initialLayout.models.map((m) => m.name), 'Desk'])
    expect(layout().models[0]).toEqual(sofa)
    expect(currentLayoutOf(layout().scene).instances.map((i) => i.modelId)).toEqual([sofa.id, layout().models[5].id])
  })

  it('is used as it is in the end, when another tab changed it in the meantime', async () => {
    await openMatching()
    let answerNow = (_answer: Response) => {}
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answerNow = resolve)))
    await click('Confirm the furniture')
    act(() => useLayoutStore.setState({ models: layout().models.map((m) => (m.id === sofa.id ? { ...m, color: '#123456' } : m)) }))
    await act(async () => answerNow(json(answer)))
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(layout().models).toHaveLength(6)
    expect(layout().models[0].color).toBe('#123456')
    expect(currentLayoutOf(layout().scene).instances[0].modelId).toBe(sofa.id)
  })

  it('is up to the user, who can pick another piece or none', async () => {
    await openMatching()
    await userEvent.selectOptions(screen.getByLabelText('Desk'), table.id)
    await userEvent.selectOptions(screen.getByLabelText('Blue sofa'), 'New furniture')
    await click('Confirm the furniture')
    // The sofa is new: its width is asked for after all.
    expect(await screen.findByLabelText('Blue sofa — width (cm)')).toBeInTheDocument()
    await click('Back')
    expect(screen.getByLabelText('Desk')).toHaveValue(table.id)
    await click('Confirm the furniture')
    fetchMock.mockResolvedValueOnce(json(answer))
    await click('Generate the room')
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(sentBody(1).owned).toMatchObject([{ itemKey: 'the desk', name: table.name }])
    expect(layout().models.slice(5)).toMatchObject([{ name: 'Sofa' }])
  })
})

describe('the details of the new furniture', () => {
  const seat = { type: 'block', name: 'seat', material: 'wood', at: [0, 0, 0], size: [10, 10, 10], radius: 0, tilt: 0 }
  const many = (count: number): GeneratedRoom => ({
    ...generated,
    furniture: Array.from({ length: count }, (_, k) => ({ ...generated.furniture[0], key: `piece-${k}`, name: `Piece ${k}` })),
  })
  /** Details every piece it is asked for. */
  const detail: typeof fetch = async (_, init) =>
    json({ pieces: JSON.parse(String(init?.body)).pieces.map(({ id }: { id: string }) => ({ id, color: '#123456', parts: [seat] })) })

  async function generate(room: GeneratedRoom, ...then: (typeof fetch)[]) {
    fetchMock.mockResolvedValueOnce(json({ ...analysis, measurements: [] })).mockResolvedValueOnce(json(room))
    for (const answer of then) fetchMock.mockImplementationOnce(answer)
    await openPhotos({ detailed: true })
    await click('Analyze the photos')
    await confirmShape()
  }
  const looks = () => layout().models.slice(5).map((m) => m.look !== null)

  it('come 8 pieces at a time, with their final sizes, before the room is added', async () => {
    fetchMock.mockImplementation(detail)
    await generate({ ...many(9), furniture: [...generated.furniture, ...many(8).furniture] })
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(fetchMock.mock.calls.slice(2).map(([url]) => url)).toEqual(Array(2).fill('/api/room-from-photos/looks'))
    expect(sentBody(2).pieces).toHaveLength(8)
    expect(sentBody(2).pieces[0]).toMatchObject({ name: 'Desk', size: [120, 60, 75], shape: 'box', description: 'Wooden Top wall' })
    expect(sentBody(3).pieces).toHaveLength(1)
    expect(looks()).toEqual(Array(9).fill(true))
    expect(layout().models[5]).toMatchObject({ color: '#123456', look: [seat] })
    expect(ui().flash?.message).toBe('9 pieces placed from your photos: check the positions and the sizes.')
    expect(layout().history.past).toHaveLength(0)
  })

  it('are kept when a later call fails, and the room is built all the same', async () => {
    await generate(many(10), detail, async () => json({ error: 'Your Claude plan has reached its usage limit.' }, 502))
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(looks()).toEqual([...Array(8).fill(true), false, false])
    expect(ui().notice).toBe('“My room”: 2 new pieces keep a simple shape. Your Claude plan has reached its usage limit.')
    expect(ui().flash?.message).toMatch(/check the positions and the sizes\.$/)
  })

  it.each(['the button', 'Escape'])('can be skipped with %s', async (way) => {
    fetchMock.mockImplementation(pending)
    await generate(generated)
    expect(await screen.findByText('Piece 1 of 1')).toBeInTheDocument()
    expect(layout().scene).toBe(initialLayout.scene)
    await (way === 'Escape' ? userEvent.keyboard('{Escape}') : click('Skip the details'))
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(looks()).toEqual([false])
    expect(ui().flash?.message).toMatch(/1 new piece keeps a simple shape\.$/)
    // Their own choice: nothing to explain.
    expect(ui().notice).toBeNull()
  })
})

describe('the shape of the room seen in the photos', () => {
  // Without a catalog, there is no furniture to look for in it.
  beforeEach(() => useLayoutStore.setState({ models: [], scene: emptyScene({ name: 'Empty', length: 400, width: 300, height: 250 }) }))

  const corners = [[0, 0], [220, 0], [220, 160], [420, 160], [420, 360], [0, 360]]
  const lAnalysis = { ...analysis, measurements: [], shape: { corners: corners.map(([x, y]) => ({ x, y })), explanation: 'The kitchen is in a recess.' } }

  /** Goes to the confirmation of the shape. */
  async function openShape(answer: unknown = lAnalysis) {
    fetchMock.mockResolvedValueOnce(json(answer))
    await openPhotos()
    await click('Analyze the photos')
    await screen.findByRole('heading', { name: 'Shape of the room' })
  }
  async function enter(label: string, value: string) {
    await userEvent.clear(screen.getByLabelText(label))
    await userEvent.type(screen.getByLabelText(label), value)
  }

  it('shows what Claude saw, and builds it once confirmed', async () => {
    await openShape()
    expect(screen.getByText('Claude: “The kitchen is in a recess.”')).toBeInTheDocument()
    expect(screen.getByText(/^6 walls · 420 × 360 cm overall/)).toBeInTheDocument()
    fetchMock.mockResolvedValueOnce(json(generated))
    await confirmShape()
    await waitFor(() => expect(ui().dialog).toBeNull())
    expect(sentBody(1).outline).toEqual(corners)
    expect(layout().scene.room.outline).toEqual(corners)
  })

  it('takes a typed length and angle, on Enter or when leaving the field, without confirming', async () => {
    await openShape()
    await userEvent.selectOptions(screen.getByLabelText('Selected wall'), 'Wall 2 of 6, on the right side')
    expect(screen.getByLabelText('Its length (cm)')).toHaveValue(160)
    await enter('Its length (cm)', '200{Enter}')
    expect(screen.getByLabelText('Its length (cm)')).toHaveValue(200)
    await enter('Angle before it (°)', '100')
    // The click applies the value typed last, but its shape has to be seen before it is confirmed.
    await click('Confirm the shape')
    expect(screen.getByLabelText('Angle before it (°)')).toHaveValue(100)
    expect(screen.getByRole('alert')).toHaveTextContent('The shape has just changed: check it, then confirm it.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await click('Confirm the shape')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const [, , corner] = sentBody(1).outline
    expect(corner[0]).toBeGreaterThan(250)
  })

  it('applies what was typed when another wall is picked on the drawing', async () => {
    await openShape()
    await enter('Its length (cm)', '250')
    const wall = screen.getByTestId('outline-editor').querySelector('[data-side="4"]')
    if (!wall) throw new Error('The wall is not drawn')
    await userEvent.click(wall)
    expect(screen.getByLabelText('Selected wall')).toHaveValue('4')
    await userEvent.selectOptions(screen.getByLabelText('Selected wall'), '0')
    expect(screen.getByLabelText('Its length (cm)')).toHaveValue(250)
  })

  it('confirms at once when the value typed changes nothing, or after a press given up', async () => {
    await openShape()
    const confirm = screen.getByRole('button', { name: 'Confirm the shape' })
    fireEvent.pointerDown(confirm)
    await enter('Its length (cm)', '240{Enter}')
    confirm.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('alert')).not.toHaveTextContent('The shape has just changed')
    await enter('Its length (cm)', '240')
    await click('Confirm the shape')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  })

  it('refuses what is not a room, and does not go on with it', async () => {
    await openShape()
    await enter('Its length (cm)', '5')
    await click('Confirm the shape')
    expect(screen.getByRole('alert')).toHaveTextContent(/^The length must be between/)
    await click('Confirm the shape')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await userEvent.selectOptions(screen.getByLabelText('Selected wall'), '1')
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('adds and removes corners, and goes from a rectangle back to the shape of Claude', async () => {
    await openShape()
    await click('Add a corner')
    expect(screen.getByText(/^7 walls/)).toBeInTheDocument()
    await click('Remove the corner at its end')
    expect(screen.getByText(/^6 walls/)).toBeInTheDocument()
    // The end of the last wall is the first corner.
    await userEvent.selectOptions(screen.getByLabelText('Selected wall'), '5')
    await click('Remove the corner at its end')
    expect(screen.getByLabelText('Selected wall')).toHaveValue('4')
    await click('Use a rectangle')
    expect(screen.getByText(/^4 walls · 420 × 360 cm/)).toBeInTheDocument()
    await click('Remove the corner at its end')
    expect(screen.getByRole('button', { name: 'Remove the corner at its end' })).toBeDisabled()
    await click('Back to Claude’s shape')
    expect(screen.getByText(/^6 walls/)).toBeInTheDocument()
  })

  it('selects a wall with a click, and drags a corner on the drawing', async () => {
    await openShape()
    const svg = screen.getByTestId('outline-editor')
    const [vx, vy, vw, vh] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number)
    // One pixel per cm.
    svg.getBoundingClientRect = () => new DOMRect(0, 0, vw, vh)
    Object.assign(svg, { setPointerCapture: () => {} })
    const part = (selector: string) => svg.querySelector(selector) ?? svg
    const drag = (x: number, y: number, keys = {}) => fireEvent.pointerMove(svg, { pointerId: 1, clientX: x - vx, clientY: y - vy, ...keys })
    fireEvent.pointerDown(part('[data-side="3"]'))
    expect(screen.getByLabelText('Selected wall')).toHaveValue('3')

    fireEvent.change(screen.getByLabelText('Its length (cm)'), { target: { value: '210' } })
    const corner = () => part('[data-corner="2"]')
    const at = () => [Number(corner().getAttribute('cx')), Number(corner().getAttribute('cy'))]
    fireEvent.pointerDown(corner(), { pointerId: 1, button: 0, clientX: 220 - vx, clientY: 160 - vy })
    // What was typed is applied when a corner is grabbed, even with a finger, which leaves the focus in the field.
    expect(screen.getByLabelText('Its length (cm)')).toHaveValue(210)
    // A click that shakes.
    drag(222, 158)
    expect(at()).toEqual([220, 160])
    drag(253, 188)
    expect(at()).toEqual([250, 190])
    // In line with both neighbors.
    drag(223, 157)
    expect(at()).toEqual([220, 160])
    drag(253, 188, { altKey: true })
    expect(at()).toEqual([253, 188])
    drag(283, 57, { shiftKey: true })
    expect(at()).toEqual([276.6, 56.6])
    // Walls that cross: the last shape stays.
    drag(-200, 400)
    expect(at()).toEqual([276.6, 56.6])
    expect(svg.getAttribute('viewBox')).toBe([vx, vy, vw, vh].join(' '))
    fireEvent.pointerUp(svg, { pointerId: 1 })
    drag(253, 188)
    expect(at()).toEqual([276.6, 56.6])
  })

  it('says when the shape made no sense, and starts from a rectangle', async () => {
    await openShape({ ...lAnalysis, shape: { corners: [], explanation: 'Too dark.' } })
    expect(screen.getByText(/Claude could not tell the shape of the room/)).toBeInTheDocument()
    expect(screen.getByText(/^4 walls · 420 × 360 cm/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back to Claude’s shape' })).not.toBeInTheDocument()
  })

  it('keeps the corrected shape after the measurements, a failure or a cancelled call', async () => {
    await openShape({ ...lAnalysis, measurements: analysis.measurements })
    await click('Use a rectangle')
    await confirmShape()
    await screen.findByLabelText('Desk — width (cm)')
    await click('Back')
    expect(screen.getByText(/^4 walls/)).toBeInTheDocument()
  })

  it('comes back to the shape when the generation fails with nothing to measure', async () => {
    await openShape()
    await click('Use a rectangle')
    fetchMock.mockResolvedValueOnce(json({ error: 'Your Claude plan has reached its usage limit.' }, 502)).mockImplementationOnce(pending)
    await confirmShape()
    expect(await screen.findByText('Your Claude plan has reached its usage limit.')).toBeInTheDocument()
    expect(screen.getByText(/^4 walls/)).toBeInTheDocument()
    await confirmShape()
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByText(/^4 walls/)).toBeInTheDocument()
  })
})

describe('photos still being read', () => {
  it('keeps 8 photos at most when others were added in the meantime', async () => {
    await openPhotos()
    await userEvent.upload(screen.getByLabelText('Photos'), photo('slow.jpg'))
    await click('Back')
    await click('From photos')
    await userEvent.upload(screen.getByLabelText('Photos'), Array.from({ length: 7 }, (_, k) => photo(`more-${k}.jpg`)))
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(8))
    await act(async () => finishSlowPhoto())
    expect(screen.getAllByRole('img')).toHaveLength(8)
    expect(screen.queryByRole('img', { name: 'slow.jpg' })).not.toBeInTheDocument()
  })
})

describe('the start of a new room', () => {
  it('creates the room, then lets the user draw its shape', async () => {
    act(() => ui().openDialog({ type: 'room' }))
    render(<AppDialogs FurniturePreview={PreviewStub} />)
    await click('Start from scratch')
    await click('Draw the shape')
    expect(roomSize(layout().scene.room)).toEqual({ length: 420, width: 360 })
    expect(ui()).toMatchObject({ dialog: null, tool: 'outline' })
  })

  it('goes back to the choice, and keeps the dimensions from one way to the other', async () => {
    act(() => ui().openDialog({ type: 'room' }))
    render(<AppDialogs FurniturePreview={PreviewStub} />)
    await click('Start from scratch')
    await userEvent.clear(screen.getByLabelText('Length (cm)'))
    await userEvent.type(screen.getByLabelText('Length (cm)'), '500')
    await click('Back')
    await click('From photos')
    expect(screen.getByLabelText('Length (cm)')).toHaveValue(500)
    await click('Back')
    await click('Start from scratch')
    await click('Create the room')
    expect(roomSize(layout().scene.room)).toEqual({ length: 500, width: 360 })
  })
})
