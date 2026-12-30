import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Look } from '@/domain/furniture-look'
import type { FurnitureAnswer } from '@/domain/photo-furniture'
import { currentLayoutOf } from '@/domain/scene'
import { useLayoutStore } from '@/store/layout-store'
import { useUiStore, type DialogRequest } from '@/store/ui-store'
import { AppDialogs } from './AppDialogs'
import type * as PhotoFiles from './photo-files'
import { PreviewStub } from './PreviewStub'

// jsdom decodes no image.
vi.mock('./photo-files', async (original) => ({
  ...(await original<typeof PhotoFiles>()),
  preparePhoto: async (file: File) => ({ id: file.name, name: file.name, url: 'data:image/jpeg;base64,AAAA' }),
}))

const initialLayout = useLayoutStore.getState()
const initialUi = useUiStore.getState()
const layout = () => useLayoutStore.getState()
const ui = () => useUiStore.getState()

const seat: Look[number] = { type: 'block', name: 'seat', material: 'fabric', at: [0, 0, 20], size: [100, 50, 20], radius: 2, tilt: 0 }
const leg: Look[number] = { type: 'bar', name: 'leg', material: 'wood', from: [5, 5, 0], to: [5, 5, 20], thickness: 4, round: true }
const answer: FurnitureAnswer = { name: 'Bench', category: 'seating', shape: 'box', color: '#aa8855', width: 110, depth: 50, height: 40, parts: [seat] }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = vi.fn<typeof fetch>()
const sentBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body))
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
const type = async (label: string, text: string) => {
  await userEvent.clear(screen.getByLabelText(label))
  await userEvent.type(screen.getByLabelText(label), text)
}

function open(request: DialogRequest) {
  act(() => ui().openDialog(request))
  render(<AppDialogs FurniturePreview={PreviewStub} />)
}

async function addPhoto(button = 'From photos') {
  await click(button)
  await userEvent.upload(screen.getByLabelText('Photos'), new File(['x'], 'one.jpg', { type: 'image/jpeg' }))
  await screen.findByRole('img', { name: 'one.jpg' })
}

describe('a new piece from photos', () => {
  it('fills in the form, with the typed lengths, and adds the piece in one undo step once it is saved', async () => {
    fetchMock.mockResolvedValueOnce(json(answer))
    open({ type: 'new-furniture' })
    await addPhoto()
    await type('Which piece is it? (optional)', 'The bench')
    await type('Width (cm)', '120.5')
    await click('Create the 3D look')
    expect(await screen.findByTestId('preview')).toHaveTextContent('1 parts, 120.5 × 50 × 40, #aa8855')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/room-from-photos/furniture')
    expect(sentBody(0)).toEqual({ photos: [{ mediaType: 'image/jpeg', data: 'AAAA' }], subject: 'The bench', size: [120.5, null, null], outline: null, correction: null })
    expect(screen.getByLabelText('Name')).toHaveValue('Bench')
    expect(screen.getByLabelText('Category')).toHaveValue('seating')
    expect(screen.queryByLabelText('Shape')).not.toBeInTheDocument()
    expect(layout().models).toHaveLength(5)

    await click('Save')
    expect(ui().dialog).toBeNull()
    expect(layout().models.at(-1)).toMatchObject({ name: 'Bench', size: [120.5, 50, 40], color: '#aa8855', look: [seat] })
    expect(layout().history.past).toHaveLength(1)
  })

  it('keeps a name typed before', async () => {
    fetchMock.mockResolvedValueOnce(json(answer))
    open({ type: 'new-furniture' })
    await type('Name', 'Entrance bench')
    await addPhoto()
    expect(screen.getByLabelText('Which piece is it? (optional)')).toHaveValue('Entrance bench')
    await click('Create the 3D look')
    await screen.findByTestId('preview')
    expect(screen.getByLabelText('Name')).toHaveValue('Entrance bench')
  })

  it('asks for a photo, and refuses a length that is not one, without calling Claude', async () => {
    open({ type: 'new-furniture' })
    await click('From photos')
    await click('Create the 3D look')
    expect(screen.getByRole('alert')).toHaveTextContent('Add at least one photo of the furniture.')
    await userEvent.upload(screen.getByLabelText('Photos'), new File(['x'], 'one.jpg', { type: 'image/jpeg' }))
    await screen.findByRole('img', { name: 'one.jpg' })
    await type('Height (cm)', '0')
    await click('Create the 3D look')
    expect(screen.getByRole('alert')).toHaveTextContent(/^Each dimension must be between/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows why it failed and keeps the photos, then stops a call with Escape', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Claude is not signed in.' }, 502)).mockImplementationOnce(pending)
    open({ type: 'new-furniture' })
    await addPhoto()
    await click('Create the 3D look')
    expect(await screen.findByRole('alert')).toHaveTextContent('Claude is not signed in.')
    await click('Create the 3D look')
    expect(screen.getByRole('status')).toHaveTextContent('Claude is modeling your furniture…')
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByRole('img', { name: 'one.jpg' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    // Then leaves the photos, then the form.
    await userEvent.keyboard('{Escape}')
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(ui().dialog).toBeNull()
  })

  it('says so when no part can be shown', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...answer, parts: [{ ...leg, to: [5, 5, 0] }] }))
    open({ type: 'new-furniture' })
    await addPhoto()
    await click('Create the 3D look')
    expect(await screen.findByRole('alert')).toHaveTextContent('Claude described no part that mobler can show. Try again.')
  })
})

describe('a blank piece described again', () => {
  it('sends the lengths typed since, and brings the whole first piece back with undo', async () => {
    fetchMock.mockResolvedValueOnce(json(answer)).mockResolvedValueOnce(json({ ...answer, shape: 'angle', category: 'decor', depth: 180, parts: [seat, leg] }))
    open({ type: 'new-furniture' })
    await type('Height (cm)', '45')
    await addPhoto()
    expect(screen.getByLabelText('Height (cm)')).toHaveValue(45)
    expect(screen.getByLabelText('Width (cm)')).toHaveValue(null)
    await click('Create the 3D look')
    await screen.findByTestId('preview')
    await type('Width (cm)', '130')
    await click('Start again from photos')
    await click('Create the 3D look')
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent('2 parts, 130 × 180 × 45'))
    expect(sentBody(0).size).toEqual([null, null, 45])
    expect(sentBody(1).size).toEqual([130, null, 45])

    await click('Undo the last change')
    expect(screen.getByTestId('preview')).toHaveTextContent('1 parts, 130 × 50 × 45')
    await click('Save')
    expect(layout().models.at(-1)).toMatchObject({ shape: 'box', category: 'seating', size: [130, 50, 45], look: [seat] })
  })
})

describe('a look that is not saved', () => {
  it('is not lost without asking', async () => {
    fetchMock.mockResolvedValueOnce(json(answer))
    open({ type: 'new-furniture' })
    await addPhoto()
    await click('Create the 3D look')
    await screen.findByTestId('preview')
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog', { name: 'Close without saving?' })).toBeInTheDocument()
    await click('Cancel')
    expect(await screen.findByTestId('preview')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Bench')
    await click('Cancel')
    await click('Close without saving')
    expect(ui().dialog).toBeNull()
    expect(layout().models).toHaveLength(5)
  })
})

describe('a look that did not change', () => {
  it('closes without asking, even after another tab has saved', async () => {
    const [model, ...others] = layout().models
    useLayoutStore.setState({ models: [{ ...model, look: [seat] }, ...others] })
    open({ type: 'edit-furniture', modelId: model.id })
    act(() => useLayoutStore.setState({ models: structuredClone(layout().models) }))
    await click('Cancel')
    expect(ui().dialog).toBeNull()
  })
})

describe('undoing step by step', () => {
  it('goes back through a simple shape to the first look, each with its own size', async () => {
    fetchMock.mockResolvedValueOnce(json(answer)).mockResolvedValueOnce(json({ ...answer, width: 200, depth: 180 }))
    open({ type: 'new-furniture' })
    await addPhoto()
    await click('Create the 3D look')
    await screen.findByTestId('preview')
    await click('Back to a simple shape')
    await click('From photos')
    await click('Create the 3D look')
    expect(await screen.findByTestId('preview')).toHaveTextContent('200 × 180 × 40')
    await click('Undo the last change')
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Width (cm)')).toHaveValue(110)
    await click('Undo the last change')
    expect(screen.getByTestId('preview')).toHaveTextContent('110 × 50 × 40')
  })
})

describe('an existing piece from photos', () => {
  it('brings a look back with the shape it was made for', async () => {
    const [model, ...others] = layout().models
    useLayoutStore.setState({ models: [{ ...model, look: [seat] }, ...others] })
    open({ type: 'edit-furniture', modelId: model.id })
    await click('Back to a simple shape')
    await userEvent.selectOptions(screen.getByLabelText('Shape'), 'cylinder')
    await click('Undo the last change')
    await click('Save')
    expect(layout().models[0]).toMatchObject({ shape: model.shape, look: [seat] })
  })

  it('keeps the change asked for when the call fails or is cancelled, and clears it once done', async () => {
    const [model, ...others] = layout().models
    useLayoutStore.setState({ models: [{ ...model, look: [seat] }, ...others] })
    fetchMock.mockResolvedValueOnce(json({ error: 'Too slow.' }, 504)).mockImplementationOnce(pending).mockResolvedValueOnce(json(answer))
    open({ type: 'edit-furniture', modelId: model.id })
    await type('Ask Claude for a change', 'Thinner legs')
    await click('Apply the change')
    expect(await screen.findByRole('alert')).toHaveTextContent('Too slow.')
    expect(screen.getByLabelText('Ask Claude for a change')).toHaveValue('Thinner legs')
    await click('Apply the change')
    await userEvent.keyboard('{Escape}')
    expect(await screen.findByLabelText('Ask Claude for a change')).toHaveValue('Thinner legs')
    await click('Apply the change')
    await waitFor(() => expect(screen.getByLabelText('Ask Claude for a change')).toHaveValue(''))
  })

  it('gets a look and its color, and keeps the rest; its copies do not move', async () => {
    const before = layout().models[0]
    const instances = currentLayoutOf(layout().scene).instances
    fetchMock.mockResolvedValueOnce(json({ ...answer, shape: 'cylinder' }))
    open({ type: 'edit-furniture', modelId: before.id })
    await addPhoto()
    expect(screen.getByLabelText('Width (cm)')).toHaveValue(before.size[0])
    await click('Create the 3D look')
    await screen.findByTestId('preview')
    expect(sentBody(0)).toMatchObject({ subject: before.name, size: before.size, outline: { shape: 'box' }, correction: null })
    expect(layout().models[0]).toBe(before)
    await click('Save')
    expect(layout().models[0]).toEqual({ ...before, color: '#aa8855', look: [seat] })
    expect(currentLayoutOf(layout().scene).instances).toBe(instances)
    act(() => layout().undo())
    expect(layout().models[0]).toEqual(before)
  })

  it('corrects the look in writing, undoes that, and saves nothing when cancelled', async () => {
    const [model, ...others] = layout().models
    const detailed = { ...model, look: [seat] }
    useLayoutStore.setState({ models: [detailed, ...others] })
    fetchMock.mockResolvedValueOnce(json({ ...answer, name: 'Other', color: '#112233', width: 1, parts: [seat, leg] }))
    open({ type: 'edit-furniture', modelId: model.id })
    expect(screen.getByRole('button', { name: 'Apply the change' })).toBeDisabled()
    await type('Ask Claude for a change', ' Add a leg ')
    await click('Apply the change')
    const size = model.size.join(' × ')
    await waitFor(() => expect(screen.getByTestId('preview')).toHaveTextContent(`2 parts, ${size}, #112233`))
    // No photo was added: the look is enough.
    expect(sentBody(0)).toMatchObject({ photos: [], size: model.size, correction: { look: [seat], color: model.color, instruction: 'Add a leg' } })
    expect(screen.getByLabelText('Name')).toHaveValue(model.name)

    await click('Undo the last change')
    expect(screen.getByTestId('preview')).toHaveTextContent(`1 parts, ${size}, ${model.color}`)
    await click('Back to a simple shape')
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Shape')).toBeInTheDocument()
    await click('Undo the last change')
    expect(screen.getByTestId('preview')).toBeInTheDocument()
    await click('Cancel')
    expect(layout().models[0]).toBe(detailed)
  })

  it('does not send a size that is not valid, and shows the last one that was', async () => {
    const [model, ...others] = layout().models
    useLayoutStore.setState({ models: [{ ...model, look: [seat] }, ...others] })
    open({ type: 'edit-furniture', modelId: model.id })
    await userEvent.clear(screen.getByLabelText('Width (cm)'))
    expect(screen.getByTestId('preview')).toHaveTextContent(model.size.join(' × '))
    await type('Ask Claude for a change', 'Red')
    await click('Apply the change')
    expect(screen.getByRole('alert')).toHaveTextContent(/^Each dimension must be between/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
