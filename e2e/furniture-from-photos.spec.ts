import { expect, test, type Page } from '@playwright/test'
import { callLayout, readLayout } from './helpers/store.ts'

/*
 * The relay is replaced by fixed answers: these tests never call Claude. The photo is a real image, since the browser
 * decodes it and converts it to JPEG.
 */

interface Model {
  id: string
  name: string
  size: number[]
  color: string
  look: { name: string }[] | null
}

const top = { type: 'block', name: 'top', material: 'wood', at: [0, 0, 70], size: [120, 60, 4], radius: 1, tilt: 0 }
const leg = { type: 'bar', name: 'leg', material: 'metal', color: '#222222', from: [60, 30, 0], to: [60, 30, 70], thickness: 8, round: true }
const answer = { name: 'Oak desk', category: 'table', shape: 'box', color: '#b98a55', width: 120, depth: 60, height: 74, parts: [top, leg] }

const models = (page: Page) => readLayout(page, (s) => s.models as Model[])
const preview = (page: Page) => page.getByTestId('furniture-preview').locator('canvas')

interface Body {
  photos: { data: string }[]
  size: (number | null)[]
  correction: { instruction: string } | null
}

/** Answers the relay: a drawer more for a correction. */
async function fakeRelay(page: Page): Promise<Body[]> {
  const bodies: Body[] = []
  await page.route('**/api/room-from-photos/furniture', (route) => {
    const body = route.request().postDataJSON() as Body
    bodies.push(body)
    const drawer = { ...top, name: 'drawer', at: [10, 5, 55], size: [40, 50, 15] }
    return route.fulfill({ json: body.correction ? { ...answer, parts: [top, leg, drawer] } : answer })
  })
  return bodies
}

let problems: string[]

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/')
  await expect(page.getByTestId('plan-2d').locator('canvas').first()).toBeVisible()
})

test.afterEach(() => {
  expect(problems).toEqual([])
})

test('creates a piece from a photo, corrects it in writing, and finds it again in another room', async ({ page }) => {
  const bodies = await fakeRelay(page)
  const buffer = await page.screenshot()
  await page.getByRole('button', { name: 'New furniture' }).click()
  const dialog = page.getByRole('dialog', { name: 'New furniture' })
  await dialog.getByRole('button', { name: 'From photos' }).click()
  await dialog.getByLabel('Photos', { exact: true }).setInputFiles({ name: 'desk.png', mimeType: 'image/png', buffer })
  await expect(dialog.getByRole('img', { name: 'desk.png' })).toBeVisible()
  await dialog.getByLabel('Width (cm)').fill('140')
  await dialog.getByRole('button', { name: 'Create the 3D look' }).click()
  await expect(preview(page)).toBeVisible({ timeout: 15_000 })
  // A JPEG in base64 starts with these characters.
  expect(bodies[0]).toMatchObject({ photos: [{ data: expect.stringMatching(/^\/9j\//) }], size: [140, null, null], correction: null })

  // The preview draws something, and turns.
  const shown = await preview(page).screenshot()
  await dialog.getByRole('button', { name: 'Turn the piece right' }).click()
  await expect(async () => expect((await preview(page).screenshot()).equals(shown)).toBe(false)).toPass()

  await dialog.getByLabel('Ask Claude for a change').fill('Add a drawer')
  await dialog.getByRole('button', { name: 'Apply the change' }).click()
  // Cleared once the change is made.
  await expect(dialog.getByLabel('Ask Claude for a change')).toHaveValue('')
  expect(bodies[1].correction?.instruction).toBe('Add a drawer')
  // A click beside the dialog does not throw the look away.
  await page.mouse.click(5, 5)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()

  const desk = (await models(page)).at(-1)
  expect(desk).toMatchObject({ name: 'Oak desk', size: [140, 60, 74], color: '#b98a55', look: [{ name: 'top' }, { name: 'leg' }, { name: 'drawer' }] })
  await page.reload()
  expect((await models(page)).at(-1)).toEqual(desk)

  await callLayout(page, 'createRoom', { name: 'Attic', length: 400, width: 400, height: 250 })
  expect(await callLayout(page, 'placeFurniture', { modelId: desk?.id })).toEqual(expect.any(String))
})

test('gives a look to a piece of the room, from its properties, and takes it back with undo', async ({ page }) => {
  const bodies = await fakeRelay(page)
  const buffer = await page.screenshot()
  const [sofa] = await models(page)
  await page.evaluate('window.__MBLER__.ui.getState().select({ kind: "furniture", id: window.__MBLER__.layout.getState().scene.layouts[0].instances[0].id })')
  await page.getByRole('button', { name: '3D look from photos' }).click()
  const dialog = page.getByRole('dialog', { name: `Edit “${sofa.name}”` })
  await dialog.getByRole('button', { name: 'From photos' }).click()
  await dialog.getByLabel('Photos', { exact: true }).setInputFiles({ name: 'sofa.png', mimeType: 'image/png', buffer })
  await expect(dialog.getByRole('img', { name: 'sofa.png' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Create the 3D look' }).click()
  await expect(preview(page)).toBeVisible({ timeout: 15_000 })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  expect(bodies[0].size).toEqual(sofa.size)
  expect((await models(page))[0]).toMatchObject({ name: sofa.name, size: sofa.size, look: [{ name: 'top' }, { name: 'leg' }] })

  await page.getByRole('button', { name: 'Undo' }).click()
  expect((await models(page))[0]).toEqual(sofa)
})
