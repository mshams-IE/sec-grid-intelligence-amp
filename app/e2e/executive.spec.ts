import { expect, test } from '@playwright/test'

test('command wall shows national KPIs, ticker and exits back to the overview', async ({ page }) => {
  await page.goto('/#/overview?pace=0.25&lang=en')
  await page.getByTestId('wall-toggle').click()
  await expect(page.getByTestId('command-wall')).toBeVisible()
  await expect(page.getByTestId('wall-kpi')).toHaveCount(4)
  await expect(page.getByTestId('wall-kpi').nth(1)).toContainText('18,047')
  await expect(page.getByTestId('wall-ticker')).toContainText('Riyadh North 247')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('page-overview')).toBeVisible()
})

test('executive pack walks five slides with the keyboard', async ({ page }) => {
  await page.goto('/#/briefs?lang=en')
  await page.getByTestId('open-pack').click()
  await expect(page.getByTestId('pack-slide-1')).toContainText('18,047')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('pack-slide-2')).toContainText('Suspected driver')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('pack-slide-3')).toContainText('13,032')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('pack-slide-4')).toContainText('SAR')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('pack-slide-5')).toContainText('9,567')
  await page.getByTestId('pack-exit').click()
  await expect(page.getByTestId('page-briefs')).toBeVisible()
})

test('reduce-motion toggle persists on the document', async ({ page }) => {
  await page.goto('/#/overview?pace=0.25&lang=en')
  await page.getByTestId('motion-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true')
})

test('expert prompts follow the current page', async ({ page }) => {
  await page.goto('/#/planning?lang=en')
  await expect(page.getByTestId('prompt-chip').first()).toHaveText('What is the risk of a second trip?')
  await page.goto('/#/architecture?lang=en')
  await page.getByTestId('open-expert-mobile').click()
  await expect(page.getByTestId('prompt-chip').first()).toHaveText('How does this work behind the scenes?')
})

test('presenter story picker runs the Jeddah story with spotlight and captions', async ({ page }) => {
  await page.goto('/#/overview?pace=0.25&lang=en')
  await page.getByTestId('presenter-toggle').click()
  await page.getByTestId('story-jeddah').click()
  await page.getByTestId('presenter-captions').click()
  await page.getByTestId('presenter-next').click()
  await expect(page.getByTestId('presenter-caption')).toContainText('Jeddah North 133')
  await expect(page.getByTestId('presenter-spotlight')).toBeVisible()
  await page.getByTestId('presenter-next').click()
  await page.getByTestId('presenter-next').click()
  await expect(page.getByTestId('presenter-title')).toHaveText('Substation investigation')
  await expect(page).toHaveURL(/ss=SS-JED-133/)
})
