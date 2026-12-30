import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { konvaCount } from './helpers/konva.ts'
import { callLayout, readLayout } from './helpers/store.ts'

const dialog = (page: Page) => page.getByRole('dialog', { name: 'My rooms' })
const title = (page: Page) => page.getByRole('heading', { level: 1 })

/** Opens "My rooms" by clicking the name of the room shown. */
async function openRooms(page: Page) {
  await title(page).getByRole('button').click()
  await expect(dialog(page)).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  await expect(page.getByTestId('plan-2d').locator('canvas').first()).toBeVisible()
  await callLayout(page, 'createRoom', { name: 'Kitchen', length: 300, width: 200, height: 250 })
})

test('goes back to another room, which is still there after a reload', async ({ page }) => {
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(0)
  await openRooms(page)
  await dialog(page).getByRole('button', { name: /^Living room/ }).click()
  await expect(dialog(page)).toBeHidden()
  await expect(title(page)).toContainText('Living room')
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(5)

  await page.reload()
  await expect(title(page)).toContainText('Living room')
  await openRooms(page)
  await expect(dialog(page).getByRole('listitem')).toHaveText([/^Living room/, /^Kitchen/])
})

test('renames a room, gives up on Escape, then deletes the room shown', async ({ page }) => {
  await openRooms(page)
  await dialog(page).getByRole('button', { name: 'Rename Kitchen' }).click()
  await page.keyboard.type('Bathroom')
  await page.keyboard.press('Enter')
  await expect(dialog(page).getByRole('button', { name: 'Rename Bathroom' })).toBeFocused()

  await dialog(page).getByRole('button', { name: 'Rename Living room' }).click()
  await page.keyboard.type('Nope')
  await page.keyboard.press('Escape')
  await expect(dialog(page).getByRole('listitem')).toHaveText([/^Bathroom/, /^Living room/])

  await dialog(page).getByRole('button', { name: 'Delete Bathroom' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(dialog(page).getByRole('listitem')).toHaveText([/^Living room/])
  await expect(dialog(page).getByRole('button', { name: 'Delete Living room' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(title(page)).toContainText('Living room')
})

test('downloads every room in one file, and adds them when it is loaded', async ({ page }) => {
  await page.getByRole('button', { name: 'Export / import' }).click()
  const exportDialog = page.getByRole('dialog', { name: 'Export / import JSON' })
  const [download] = await Promise.all([page.waitForEvent('download'), exportDialog.getByRole('button', { name: 'Download' }).click()])
  expect(download.suggestedFilename()).toBe('mobler-rooms.json')
  const buffer = await readFile(await download.path())
  await exportDialog.getByRole('button', { name: 'Close' }).click()

  // Another browser, without these rooms.
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await page.getByRole('button', { name: 'Export / import' }).click()
  await exportDialog.getByLabel('Or load a .json file').setInputFiles({ name: 'rooms.json', mimeType: 'application/json', buffer })
  await exportDialog.getByRole('button', { name: 'Import this JSON' }).click()
  await expect(title(page)).toContainText('Kitchen')
  await openRooms(page)
  await expect(dialog(page).getByRole('listitem')).toHaveText([/^Kitchen/, /^Living room/, /^Living room/])
})

test('keeps the rooms added in another tab', async ({ page, context }) => {
  const other = await context.newPage()
  await other.goto('/')
  await callLayout(other, 'createRoom', { name: 'Bedroom', length: 300, width: 200, height: 250 })
  await openRooms(page)
  // The room on screen stays the one of this tab.
  await expect(dialog(page).getByRole('listitem')).toHaveText([/^Kitchen/, /^Bedroom/, /^Living room/])
  await callLayout(page, 'updateRoom', { name: 'Kitchenette' })
  await page.reload()
  await openRooms(page)
  await expect(dialog(page).getByRole('listitem')).toHaveText([/^Kitchenette/, /^Bedroom/, /^Living room/])
})

test('shares the furniture between the rooms, and warns before it is deleted from all of them', async ({ page }) => {
  const catalog = page.getByRole('list', { name: 'Furniture' })
  const sofa = catalog.getByRole('listitem').filter({ hasText: '3-seat sofa' })
  await sofa.getByRole('button', { name: '3-seat sofa', exact: false }).first().click()
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(1)

  await sofa.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByRole('dialog')).toContainText('Also used in Living room: your changes apply there too.')
  await page.getByRole('button', { name: 'Delete from the catalog' }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('is already used in other rooms: Living room.')
  await confirm.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(0)

  await page.reload()
  await openRooms(page)
  await dialog(page).getByRole('button', { name: /^Living room/ }).click()
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(4)
  await expect(sofa).toHaveCount(0)
})

test('reads the rooms saved when each one had its own catalog', async ({ page }) => {
  await page.evaluate(() => {
    const { state } = JSON.parse(localStorage.getItem('mobler-scene-v3') ?? '')
    const own = (scene: object) => ({ version: 1, ...scene, models: state.models })
    localStorage.clear()
    localStorage.setItem('mobler-scene-v2', JSON.stringify({ state: { scene: own(state.scene), otherScenes: state.otherScenes.map(own) }, version: 1 }))
  })
  await page.reload()
  await expect(title(page)).toContainText('Kitchen')
  expect(await readLayout(page, (s) => (s.models as unknown[]).length)).toBe(5)
  await openRooms(page)
  await dialog(page).getByRole('button', { name: /^Living room/ }).click()
  await expect.poll(() => konvaCount(page, '.furniture')).toBe(5)
})

test('gives the focus back to the name of the room after a new room is given up', async ({ page }) => {
  await openRooms(page)
  await dialog(page).getByRole('button', { name: 'New room' }).click()
  const newRoom = page.getByRole('dialog', { name: 'New room' })
  await newRoom.getByRole('button', { name: 'Cancel' }).click()
  await expect(newRoom).toBeHidden()
  await expect(title(page).getByRole('button')).toBeFocused()
})
