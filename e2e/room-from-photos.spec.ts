import { expect, test, type Page } from '@playwright/test'
import { konvaCount } from './helpers/konva.ts'
import { readLayout } from './helpers/store.ts'

/*
 * The relay is replaced by fixed answers, except in the last test, whose requests are refused before
 * they reach Claude: these tests never call it. The photo is a real
 * image, since the browser decodes it and converts it to JPEG.
 */

interface Scene {
  room: { name: string; outline: number[][]; openings: { type: string; host: string; position: number; width: number }[] }
  layouts: { instances: { x: number; y: number; rotation: number }[] }[]
}

const scene = (page: Page) => readLayout(page, (s) => s.scene as Scene)

const analysis = {
  orientation: 'The window is on the top wall.',
  shape: { corners: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 360 }, { x: 0, y: 360 }], explanation: 'Four square corners.' },
  items: [
    { key: 'desk', kind: 'furniture', name: 'Desk', description: 'Wooden desk', location: 'Against the top wall' },
    { key: 'door', kind: 'door', name: 'Door', description: 'White door', location: 'Left wall' },
  ],
  measurements: [{ itemKey: 'desk', dimension: 'width', hint: 'Along the wall, from edge to edge.' }],
}
const generated = {
  furniture: [
    { key: 'desk', name: 'Desk', category: 'table', shape: 'box', width: 120, depth: 60, height: 75, color: '#aa8855', placements: [{ x: 250, y: 30, rotation: 0 }] },
    {
      key: 'chair',
      name: 'Chair',
      category: 'seating',
      shape: 'box',
      width: 45,
      depth: 50,
      height: 90,
      color: '#333333',
      placements: [
        { x: 250, y: 90, rotation: 180 },
        { x: 400, y: 200, rotation: 90 },
      ],
    },
  ],
  windows: [],
  doors: [{ key: 'door', wall: 4, x: 0, y: 100, width: 83, height: 204, hinge: 'end', opensInward: true }],
  walls: [],
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  await expect(page.getByTestId('plan-2d').locator('canvas').first()).toBeVisible()
})

/** Opens "From photos" and adds a screenshot of the page as a photo. */
async function openWithPhoto(page: Page, { detailed = false } = {}) {
  const buffer = await page.screenshot()
  await page.getByRole('button', { name: 'New room' }).click()
  const dialog = page.getByRole('dialog', { name: 'New room' })
  await dialog.getByRole('button', { name: 'From photos' }).click()
  await dialog.getByLabel('Photos', { exact: true }).setInputFiles({ name: 'room.png', mimeType: 'image/png', buffer })
  await expect(dialog.getByRole('img', { name: 'room.png' })).toBeVisible()
  if (!detailed) await dialog.getByLabel('Detail the new furniture in 3D (takes longer)').uncheck()
  return dialog
}

test('builds a room from photos and measurements, next to the existing one', async ({ page }) => {
  const bodies: { photos: { mediaType: string; data: string }[]; measurements?: unknown }[] = []
  await page.route('**/api/room-from-photos/*', (route) => {
    bodies.push(route.request().postDataJSON())
    return route.fulfill({ json: route.request().url().endsWith('/analyze') ? analysis : generated })
  })
  const dialog = await openWithPhoto(page)
  await dialog.getByLabel('Name').fill('Office')
  await dialog.getByLabel('Length (cm)').fill('500')
  await dialog.getByRole('button', { name: 'Analyze the photos' }).click()
  await dialog.getByRole('button', { name: 'Confirm the shape' }).click()
  await dialog.getByRole('button', { name: 'Confirm the furniture' }).click()
  await dialog.getByLabel('Desk — width (cm)').fill('140')
  await dialog.getByRole('button', { name: 'Generate the room' }).click()
  await expect(dialog).toBeHidden()

  // A JPEG in base64 starts with these characters.
  expect(bodies[0].photos).toMatchObject([{ mediaType: 'image/jpeg', data: expect.stringMatching(/^\/9j\//) }])
  expect(bodies[1].measurements).toEqual([{ itemKey: 'desk', dimension: 'width', value: 140 }])

  const { room, layouts } = await scene(page)
  const models = await readLayout(page, (s) => s.models as { name: string; size: number[] }[])
  expect(room.name).toBe('Office')
  expect(room.outline[2]).toEqual([500, 360])
  // 100 cm from the top end of the left wall, which starts from the bottom.
  expect(room.openings).toMatchObject([{ type: 'door', host: 'e3', position: 260, width: 83 }])
  // After the furniture of the demo room.
  expect(models.slice(5)).toMatchObject([{ name: 'Desk', size: [140, 60, 75] }, { name: 'Chair' }])
  expect(layouts[0].instances).toMatchObject([{ x: 250, y: 30 }, { x: 250, y: 90, rotation: 180 }, { x: 400, y: 200, rotation: 90 }])
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(3)
  await expect(page.getByRole('contentinfo', { name: 'Status' })).toContainText('3 pieces placed from your photos')

  await page.getByRole('button', { name: 'Office', exact: true }).click()
  await page.getByRole('dialog', { name: 'My rooms' }).getByRole('button', { name: /^Living room/ }).click()
  expect((await scene(page)).room.name).toBe('Living room')
})

test('places a piece of the catalog again, details the new ones, and keeps the room when a call fails', async ({ page }) => {
  const models = () => readLayout(page, (s) => s.models as { id: string; name: string; look: unknown }[])
  const [sofa, coffeeTable] = await models()
  // Nine new pieces: two calls, the second one fails.
  const stools = Array.from({ length: 8 }, (_, k) => ({ ...generated.furniture[1], key: `stool-${k}`, name: `Stool ${k}`, placements: [{ x: 60 + k * 50, y: 250, rotation: 0 }] }))
  const furniture = [{ ...generated.furniture[0], key: 'sofa', name: 'Sofa' }, { ...generated.furniture[1], key: 'lamp' }, ...stools]
  const items = [
    { ...analysis.items[0], key: 'sofa', name: 'Sofa', catalogId: coffeeTable.id },
    { ...analysis.items[0], key: 'lamp', name: 'Lamp' },
  ]
  const batches: string[][] = []
  await page.route('**/api/room-from-photos/*', (route) => {
    const url = route.request().url()
    if (url.endsWith('/analyze')) return route.fulfill({ json: { ...analysis, items, measurements: [] } })
    if (url.endsWith('/generate')) return route.fulfill({ json: { ...generated, furniture } })
    const { pieces } = route.request().postDataJSON() as { pieces: { id: string; name: string }[] }
    batches.push(pieces.map((p) => p.name))
    if (batches.length > 1) return route.fulfill({ status: 502, json: { error: 'Claude took too long to answer.' } })
    const parts = [{ type: 'block', name: 'seat', material: 'wood', at: [0, 0, 40], size: [45, 50, 5], radius: 0, tilt: 0 }]
    return route.fulfill({ json: { pieces: pieces.map(({ id }) => ({ id, color: '#334455', parts })) } })
  })
  const dialog = await openWithPhoto(page, { detailed: true })
  await dialog.getByRole('button', { name: 'Analyze the photos' }).click()
  await dialog.getByRole('button', { name: 'Confirm the shape' }).click()
  // The proposal of Claude is wrong: the user corrects it.
  await expect(dialog.getByRole('combobox', { name: /^Sofa/ })).toHaveValue(coffeeTable.id)
  await dialog.getByRole('combobox', { name: /^Sofa/ }).selectOption(sofa.id)
  await dialog.getByRole('button', { name: 'Confirm the furniture' }).click()
  await expect(dialog).toBeHidden()

  expect(batches.map((b) => b.length)).toEqual([8, 1])
  const after = await models()
  expect(after).toHaveLength(14)
  expect(after[0]).toEqual(sofa)
  expect(after.slice(5).map((m) => m.look !== null)).toEqual([...Array(8).fill(true), false])
  const status = page.getByRole('contentinfo', { name: 'Status' })
  const reason = '“My room”: 1 new piece keeps a simple shape. Claude took too long to answer.'
  await expect(status).toContainText('placed from your photos')
  // The other message goes away by itself, this one stays until it is closed.
  await expect(status).not.toContainText('placed from your photos', { timeout: 8000 })
  await expect(status).toContainText(reason)
  await status.getByRole('button', { name: 'Close the message' }).click()
  await expect(status).not.toContainText(reason)
  // The lamp has two copies.
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(11)
})

test('builds an L seen in the photos, after the user corrected it on the drawing', async ({ page }) => {
  const corners = [[0, 0], [200, 0], [200, 160], [420, 160], [420, 360], [0, 360]]
  const bodies: { outline?: number[][] }[] = []
  await page.route('**/api/room-from-photos/*', (route) => {
    bodies.push(route.request().postDataJSON())
    const shape = { corners: corners.map(([x, y]) => ({ x, y })), explanation: 'The desk is in a recess.' }
    const door = { ...generated.doors[0], wall: 3, x: 330, y: 160 }
    return route.fulfill({ json: route.request().url().endsWith('/analyze') ? { ...analysis, shape, measurements: [] } : { ...generated, furniture: [], doors: [door] } })
  })
  const dialog = await openWithPhoto(page)
  await dialog.getByRole('button', { name: 'Analyze the photos' }).click()
  await expect(dialog.getByText('Claude: “The desk is in a recess.”')).toBeVisible()

  // Pulls the corner between walls 2 and 3 by 40 cm to the right and 20 cm up.
  const editor = dialog.getByTestId('outline-editor')
  const handle = await editor.locator('[data-corner="2"]').boundingBox()
  const [drawing, viewBox] = [await editor.boundingBox(), await editor.getAttribute('viewBox')]
  if (!handle || !drawing || !viewBox) throw new Error('The drawing is not shown')
  const scale = drawing.width / Number(viewBox.split(' ')[2])
  const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 20 * scale, y - 10 * scale)
  await page.mouse.move(x + 40 * scale, y - 20 * scale)
  await page.mouse.up()
  // Then makes the top wall longer, which squares the corner again.
  await dialog.getByLabel('Selected wall').selectOption('0')
  await dialog.getByLabel('Its length (cm)').fill('240')
  await dialog.getByLabel('Its length (cm)').press('Enter')
  await dialog.getByRole('button', { name: 'Confirm the shape' }).click()
  await dialog.getByRole('button', { name: 'Confirm the furniture' }).click()
  await expect(dialog).toBeHidden()

  const outline = [[0, 0], [240, 0], [240, 140], [420, 160], [420, 360], [0, 360]]
  expect(bodies[1].outline).toEqual(outline)
  const { room } = await scene(page)
  expect(room.outline).toEqual(outline)
  expect(room.openings).toMatchObject([{ type: 'door', host: 'e2' }])
  await expect.poll(() => konvaCount(page, '.side')).toBe(6)
  await page.reload()
  await expect.poll(() => konvaCount(page, '.side')).toBe(6)
  expect((await scene(page)).room).toEqual(room)
})

test('shows a failure, and stops a call without losing the photos', async ({ page }) => {
  let calls = 0
  await page.route('**/api/room-from-photos/*', (route) => {
    calls += 1
    // The second call is left without an answer.
    return calls === 1 ? route.fulfill({ status: 502, json: { error: 'Claude is not signed in on this computer.' } }) : undefined
  })
  const dialog = await openWithPhoto(page)
  await dialog.getByRole('button', { name: 'Analyze the photos' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Claude is not signed in on this computer.')

  const aborted = page.waitForEvent('requestfailed')
  await dialog.getByRole('button', { name: 'Analyze the photos' }).click()
  await expect(dialog.getByRole('status')).toHaveText('Claude is looking at your photos…')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await aborted
  await expect(dialog.getByRole('img', { name: 'room.png' })).toBeVisible()
  // A click beside the dialog keeps it, Escape closes it.
  await page.mouse.click(5, 5)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('button', { name: 'New room' })).toBeFocused()
  expect((await scene(page)).room.name).toBe('Living room')
})

test('mounts the relay on the local server, for its own page only', async ({ request, baseURL }) => {
  const analyze = (headers: Record<string, string>) => request.post('/api/room-from-photos/analyze', { headers, data: {} })
  expect((await analyze({ Origin: baseURL ?? '' })).status()).toBe(400)
  expect((await analyze({ Origin: 'https://example.com' })).status()).toBe(403)
})
