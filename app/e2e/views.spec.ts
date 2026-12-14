import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1920, height: 1080 } })

async function open(page: Page, hash: string) {
  await page.addInitScript(() => localStorage.clear())
  await page.goto(`/#${hash}${hash.includes('?') ? '&' : '?'}pace=0.25&lang=en`)
}

async function ask(page: Page, q: string) {
  await page.getByTestId('expert-input').fill(q)
  await page.getByTestId('expert-input').press('Enter')
}

const lastConclusion = (page: Page) => page.getByTestId('answer-conclusion').last()

/** Wording that would suggest the figures come from a real dataset handed over by someone. */
const PROVENANCE = /register we were given|register i was given|as supplied|supplied by|\bse extract\b|outage extract|operating extract|outages outside the register|not in the register|champion|real data|leaked/i

test("Today's report shows counts only, and its expert holds the limit", async ({ page }) => {
  await open(page, '/overview?view=report')
  await expect(page.getByTestId('page-overview')).toHaveAttribute('data-view', 'report')
  await expect(page.getByTestId('view-report')).toHaveAttribute('aria-pressed', 'true')
  const table = page.getByTestId('report-table')
  await expect(table).toBeVisible()
  await expect(table).toContainText('Al Khobar')
  await expect(table).not.toContainText(/customer|cause|minutes/i)
  await expect(page.getByTestId('report-kpi-substations')).toContainText('Distribution substations')
  await expect(page.getByTestId('report-map-legend')).toContainText('Bubble and shade: outages')
  const today = await page.getByTestId('report-kpi-today').locator('.num').innerText()
  await expect(page.getByTestId('report-total').locator('td').nth(4)).toHaveText(today)
  await expect(page.getByRole('link', { name: /Outages/ })).toHaveCount(0)

  await ask(page, 'What should I be concerned about?')
  await expect(lastConclusion(page)).toContainText('By count, Al Khobar leads today')
  await ask(page, 'How many customers were interrupted in Al Khobar?')
  await expect(lastConclusion(page)).toContainText('This report only counts outages')
})

test("Today's report slices by map, breadcrumb, day and chat", async ({ page }) => {
  await open(page, '/overview?view=report')
  await expect(page.getByTestId('report-map')).toBeVisible()
  await expect(page.getByTestId('report-map')).toHaveAttribute('data-level', 'kingdom')

  await page.getByTestId('report-adm1-eastern').click()
  await expect(page.getByTestId('report-slice')).toHaveAttribute('data-level', 'region')
  await expect(page.getByTestId('report-crumb').last()).toHaveText('Eastern')
  const table = page.getByTestId('report-table')
  await expect(table).toContainText('Dammam')
  await expect(table).not.toContainText('Riyadh City')
  const today = await page.getByTestId('report-kpi-today').locator('.num').innerText()
  await expect(page.getByTestId('report-total').locator('td').nth(4)).toHaveText(today)

  await page.getByTestId('report-map-row').filter({ hasText: 'Dammam' }).click()
  await expect(page.getByTestId('report-crumb').last()).toHaveText('Dammam')
  await page.getByTestId('report-day-today').click()
  await expect(table).toHaveAttribute('data-days', 'today')
  await expect(table).not.toContainText('Yesterday')
  await page.getByTestId('report-ask').click()
  await expect(lastConclusion(page)).toContainText('in Dammam, the leading office is Al Khobar')

  await page.getByTestId('report-crumb').first().click()
  await expect(page.getByTestId('report-slice')).toHaveAttribute('data-level', 'kingdom')
  await expect(table).toContainText('Riyadh City')

  await ask(page, 'Tell me about Riyadh North')
  await expect(page.getByTestId('report-crumb').last()).toHaveText('Riyadh North')
  await expect(page.locator('[data-testid="report-row"][data-focused="true"]')).toHaveAttribute('data-office', 'Riyadh North')
})

test('With Digital Experts answers the same question in full on the same data', async ({ page }) => {
  await open(page, '/overview?view=report')
  const today = await page.getByTestId('report-kpi-today').locator('.num').innerText()
  await page.getByTestId('view-experts').click()
  await expect(page.getByTestId('page-overview')).not.toHaveAttribute('data-view', 'report')
  await expect(page).not.toHaveURL(/view=report/)
  await expect(page.getByTestId('office-watch-row').first()).toHaveAttribute('data-office', 'Riyadh North')
  await expect(page.getByTestId('office-watch')).toContainText('By count alone, Al Khobar leads')

  await page.getByTestId('panel-open-chat').click()
  await ask(page, 'How many customers were interrupted in Al Khobar?')
  await expect(lastConclusion(page)).toContainText('Al Khobar (Khobar, Dammam) today')
  await expect(lastConclusion(page)).toContainText('customers interrupted')
  await ask(page, 'Which offices had the most outages today?')
  await expect(lastConclusion(page)).toContainText(`By outages today`)
  expect(Number(today.replace(/,/g, ''))).toBeGreaterThan(20)
  await ask(page, 'Compare Al Khobar and Riyadh North')
  await expect(lastConclusion(page)).toContainText('but Riyadh North cost customers more')
})

test('Al Khobar is the same story on the experts map: Al Khobar 052 is flagged for the repeat trips', async ({ page }) => {
  await open(page, '/overview?view=experts')
  await expect(page.getByTestId('kpi-kpiAttention').getByTestId('kpi-value')).toHaveText('7')
  await expect(page.getByTestId('kpi-kpiAttention')).toContainText('Grid substations requiring attention')
  await expect(page.getByTestId('region-bubble-eastern')).toHaveText('3')
  await page.getByTestId('region-bubble-eastern').click()
  await page.getByTestId('ss-marker-SS-KHB-052').click()
  await page.getByTestId('report-close').click()
  const pop = page.getByTestId('substation-popover')
  await expect(pop).toContainText('Al Khobar 052')
  await expect(pop).toContainText('17 feeder trips today from insulator salt, all restored')
  await pop.getByTestId('repeat-trips-link').click()
  await expect(lastConclusion(page)).toContainText('salt-contaminated insulators')

  await open(page, '/outages?ss=SS-KHB-052&view=experts')
  await expect(page.getByTestId('repeat-trips')).toContainText('17 feeder trips today')
})

test('Sarah prices the Al Khobar options and Noura reads the cause', async ({ page }) => {
  await open(page, '/experts/planning/chat?view=experts')
  await ask(page, 'What would it cost to fix Al Khobar?')
  await expect(lastConclusion(page)).toContainText('Within SAR 5.0M')
  await expect(page.getByTestId('answer-chart').last()).toBeVisible()
  await open(page, '/experts/asset/chat?view=experts')
  await ask(page, 'Why does Al Khobar keep tripping?')
  await expect(lastConclusion(page)).toContainText('salt-contaminated insulators')
})

for (const view of ['report', 'experts'])
  test(`no screen in ${view} view suggests a real data source`, async ({ page }) => {
    for (const path of ['/', '/overview', '/experts/grid/chat', '/experts/customer/chat', '/architecture']) {
      await open(page, `${path}?view=${view}`)
      await expect(page.locator('main, [data-testid="page-overview"], [data-testid="experts-home"]').first()).toBeVisible()
      const body = await page.locator('body').innerText()
      expect(body, path).not.toMatch(PROVENANCE)
      for (const word of ['simulated', 'synthetic', 'mock', 'prototype']) expect(body.toLowerCase(), `${path} ${word}`).not.toContain(word)
    }
  })
