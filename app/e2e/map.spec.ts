import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 800 } })

const zoomOf = async (page: Page) => Number(await page.getByTestId('grid-map').getAttribute('data-zoom'))

test('the overview map zooms out past the Kingdom to the globe, and fits back', async ({ page }) => {
  await page.goto('/#/overview?view=experts&lang=en')
  const map = page.getByTestId('grid-map')
  await expect(map).toBeVisible()
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(2.5)
  const fit = await zoomOf(page)
  await expect(page.getByTestId('region-bubble-riyadh')).toBeVisible()
  await expect(page.locator('[data-testid="map-emergency"]:visible')).toContainText('connections off')

  for (let i = 0; i < 3; i++) await page.getByTestId('map-zoom-out').click()
  await expect.poll(() => zoomOf(page)).toBeLessThan(fit - 2)
  await expect(page.getByTestId('region-bubble-riyadh')).toBeHidden()

  await page.getByTestId('map-zoom-fit').click()
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(fit - 0.2)

  const box = (await map.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400)
  await expect.poll(() => zoomOf(page)).toBeLessThan(fit - 0.5)
})
