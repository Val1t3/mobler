import { expect, test, type Page } from '@playwright/test'
import { clickWorld, dragBetween, konvaCount, konvaCenter, pageToWorld, planScale, worldToPage } from './helpers/konva.ts'
import { callLayout, readLayout, readUi } from './helpers/store.ts'

type Corner = [number, number]

const RECTANGLE: Corner[] = [[0, 0], [400, 0], [400, 300], [0, 300]]

const outline = (page: Page) => readLayout(page, (s) => (s.scene as { room: { outline: [number, number][] } }).room.outline)
const openings = (page: Page) => readLayout(page, (s) => (s.scene as { room: { openings: { host: string; type: string }[] } }).room.openings)
const pastSteps = (page: Page) => readLayout(page, (s) => (s.history as { past: unknown[] }).past.length)
const selection = (page: Page) => readUi(page, (s) => s.selection)
const pickTool = (page: Page, name: string) => page.getByRole('group', { name: 'Tools' }).getByRole('button', { name, exact: true }).click()

/** Waits until Konva has drawn, and updated what the pointer can hit. */
const nextFrame = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

async function dragWorld(page: Page, from: Corner, to: Corner, modifiers: ('Alt' | 'Shift')[] = []) {
  await nextFrame(page)
  await dragBetween(page, await worldToPage(page, ...from), await worldToPage(page, ...to), modifiers)
}

/** Draws an outline, one click per corner, without closing it. */
async function drawCorners(page: Page, corners: Corner[]) {
  for (const [x, y] of corners) await clickWorld(page, x, y)
  await expect.poll(() => readUi(page, (s) => (s.outlineDraft as unknown[]).length)).toBe(corners.length)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  await expect(page.getByTestId('plan-2d').locator('canvas').first()).toBeVisible()
  expect(await callLayout(page, 'createRoom', { name: 'Test', length: 400, width: 300, height: 250 })).toBeUndefined()
  await expect.poll(() => konvaCount(page, '.side')).toBe(4)
  await nextFrame(page)
})

test('gives the room a fifth wall, drags its corner, then undoes both', async ({ page }) => {
  await clickWorld(page, 200, -6)
  expect(await selection(page)).toEqual({ kind: 'side', index: 0 })
  await expect(page.getByRole('heading', { name: 'Room wall' })).toBeVisible()
  await expect.poll(() => konvaCount(page, 'Circle')).toBe(4)

  await page.getByRole('toolbar', { name: 'Room wall actions' }).getByRole('button', { name: 'Add a corner' }).click()
  expect(await outline(page)).toHaveLength(5)
  expect(await selection(page)).toEqual({ kind: 'corner', index: 1 })

  const scale = await planScale(page)
  const steps = await pastSteps(page)
  await dragWorld(page, [200, 0], [201, -79])
  expect(await outline(page)).toEqual([[0, 0], [200, -80], ...RECTANGLE.slice(1)])
  expect(await pastSteps(page)).toBe(steps + 1)
  // The plan stays still under the pointer, even though the room is larger.
  expect(await planScale(page)).toBe(scale)

  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await outline(page)).toEqual(RECTANGLE)
})

test('pushes a wall, its neighbors following', async ({ page }) => {
  const steps = await pastSteps(page)
  await dragWorld(page, [406, 150], [447, 170])
  expect(await outline(page)).toEqual([[0, 0], [440, 0], [440, 300], [0, 300]])
  expect(await pastSteps(page)).toBe(steps + 1)
  await expect(page.getByLabel('Length (cm)')).toHaveValue('300')
})

test('makes an L by pulling a corner inside, and removes it again', async ({ page }) => {
  await callLayout(page, 'addCorner', 0)
  await callLayout(page, 'addCorner', 2)
  await expect.poll(() => konvaCount(page, '.side')).toBe(6)
  await nextFrame(page)
  await clickWorld(page, 100, -6)
  await dragWorld(page, [400, 0], [203, 148])
  expect(await outline(page)).toEqual([[0, 0], [200, 0], [200, 150], [400, 150], [400, 300], [0, 300]])
  await expect(page.getByRole('heading', { name: 'Room corner' })).toBeVisible()
  await page.keyboard.press('Delete')
  expect(await outline(page)).toEqual([[0, 0], [200, 0], [400, 150], [400, 300], [0, 300]])
})

test('takes a typed length and angle, and explains a refused one', async ({ page }) => {
  await clickWorld(page, 200, -6)
  await page.getByLabel('Length (cm)').fill('350')
  await page.getByLabel('Length (cm)').press('Enter')
  expect((await outline(page))[1]).toEqual([350, 0])
  const angle = page.getByLabel('Angle with the previous wall (°)')
  await angle.fill('80')
  await angle.press('Enter')
  expect((await outline(page))[1]).toEqual([344.7, 60.8])
  await angle.fill('5')
  await angle.press('Enter')
  await expect(page.getByText('The angle must be between 15° and 345°.')).toBeVisible()
})

test('draws a room with six walls and closes it on its first corner', async ({ page }) => {
  await pickTool(page, 'Room shape')
  const corners: Corner[] = [[0, 0], [300, 0], [380, 80], [380, 280], [100, 280], [0, 180]]
  await drawCorners(page, corners)
  await clickWorld(page, 2, 2)
  expect(await outline(page)).toEqual(corners)
  expect(await readUi(page, (s) => s.tool)).toBe('select')
  await expect.poll(() => konvaCount(page, '.side')).toBe(6)
})

test('gives up a corner with Backspace, the outline with Escape, and closes with Enter', async ({ page }) => {
  await pickTool(page, 'Room shape')
  await drawCorners(page, [[0, 0], [300, 0], [300, 200], [100, 100]])
  await page.keyboard.press('Backspace')
  expect(await readUi(page, (s) => s.outlineDraft)).toEqual([[0, 0], [300, 0], [300, 200]])
  await page.keyboard.press('Escape')
  expect(await readUi(page, (s) => s.outlineDraft)).toEqual([])
  expect(await outline(page)).toEqual(RECTANGLE)

  await pickTool(page, 'Room shape')
  await drawCorners(page, [[0, 0], [300, 0], [300, 200]])
  await page.keyboard.press('Enter')
  expect(await outline(page)).toEqual([[0, 0], [300, 0], [300, 200]])
})

test('draws the shape of a new room from the dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'New room' }).click()
  await page.getByRole('button', { name: /Start from scratch/ }).click()
  await page.getByRole('button', { name: 'Draw the shape' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await readUi(page, (s) => s.tool)).toBe('outline')
  await nextFrame(page)
  await drawCorners(page, [[0, 0], [300, 0], [200, 250]])
  await page.keyboard.press('Enter')
  expect(await outline(page)).toHaveLength(3)
})

test('puts a door in a slanted wall, and finds the room again after a reload', async ({ page }) => {
  await callLayout(page, 'drawOutline', [[0, 0], [400, 0], [400, 150], [250, 300], [0, 300]])
  await expect.poll(() => konvaCount(page, '.side')).toBe(5)
  await nextFrame(page)
  await pickTool(page, 'Door')
  await clickWorld(page, 328, 228)
  expect(await openings(page)).toMatchObject([{ type: 'door', host: 'e2' }])
  await expect(page.getByText(/on the (right|bottom) side/)).toBeVisible()
  const before = await outline(page)
  await page.reload()
  await expect.poll(() => konvaCount(page, '.side')).toBe(5)
  expect(await outline(page)).toEqual(before)
  expect(await openings(page)).toHaveLength(1)
})

test('drags a corner freely with Alt', async ({ page }) => {
  await clickWorld(page, 200, -6)
  await nextFrame(page)
  const handle = await konvaCenter(page, '.handle:corner:1')
  const to = await worldToPage(page, 377.3, 23.4)
  await dragBetween(page, handle, to, ['Alt'])
  const end = await pageToWorld(page, to.x, to.y)
  const [x, y] = (await outline(page))[1]
  expect(Math.abs(x - end.x)).toBeLessThan(1)
  expect(Math.abs(y - end.y)).toBeLessThan(1)
})

test('commits a length being typed when another wall is grabbed, which follows the pointer without a jump', async ({ page }) => {
  await clickWorld(page, 200, -6)
  await page.getByLabel('Length (cm)').fill('600')
  const right = await worldToPage(page, 406, 150)
  await page.mouse.move(right.x, right.y)
  await page.mouse.down()
  await expect.poll(async () => (await outline(page))[1]).toEqual([600, 0])
  await nextFrame(page)
  const scale = await planScale(page)
  await page.mouse.move(right.x + 20 * scale, right.y, { steps: 4 })
  await page.mouse.up()
  // The wall is slanted now: pushed 20 cm to the right, it moves by one or two squares, not by meters.
  const [, topRight] = await outline(page)
  expect(Math.abs(topRight[0] - 600)).toBeLessThan(45)
})

test('commits a length being typed before an action of the floating toolbar', async ({ page }) => {
  await clickWorld(page, 200, -6)
  await page.getByLabel('Length (cm)').fill('600')
  await page.getByRole('toolbar', { name: 'Room wall actions' }).getByRole('button', { name: 'Add a corner' }).click()
  expect((await outline(page)).slice(0, 3)).toEqual([[0, 0], [300, 0], [600, 0]])
  expect(await selection(page)).toEqual({ kind: 'corner', index: 1 })
})
