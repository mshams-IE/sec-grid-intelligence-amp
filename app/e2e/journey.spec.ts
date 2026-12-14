import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1920, height: 1080 } })

async function openApp(page: Page, hash = '/overview', lang?: 'en') {
  await page.addInitScript(() => localStorage.clear())
  const q = `${hash.includes('?') ? '&' : '?'}pace=0.25${lang ? `&lang=${lang}` : ''}`
  await page.goto(`/#${hash}${q}`)
  await expect(page.getByTestId('kpi-row').or(page.getByTestId('page-outages')).or(page.getByTestId('page-planning')).or(page.getByTestId('page-briefs')).first()).toBeVisible()
}

async function runInvestigation(page: Page) {
  await page.getByTestId('run-investigation').click()
  await expect(page.getByTestId('recommendation-ready')).toBeVisible({ timeout: 20_000 })
}

test('overview opens in Arabic, right-to-left, with consistent national KPIs', async ({ page }) => {
  await openApp(page)
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByTestId('kpi-kpiIncidents').getByTestId('kpi-value')).toHaveText('3')
  await expect(page.getByTestId('kpi-kpiCustomers').getByTestId('kpi-value')).toHaveText('18,047')
  await expect(page.getByTestId('kpi-kpiAttention').getByTestId('kpi-value')).toHaveText('7')
  await expect(page.getByTestId('incident-INC-RYD-0812-01')).toBeVisible()
  await expect(page.getByText('Powered by')).toBeVisible()
  const body = (await page.locator('body').innerText()).toLowerCase()
  for (const word of ['simulated', 'synthetic', 'mock', 'demo', 'prototype']) expect(body).not.toContain(word)
})

test('map drills from Kingdom to region to substation and back', async ({ page }) => {
  await openApp(page, '/overview', 'en')
  await expect(page.getByTestId('grid-map')).toBeVisible()
  await page.getByTestId('region-bubble-riyadh').click()
  await expect(page.getByTestId('back-to-kingdom')).toBeVisible()
  await expect(page.getByTestId('kpi-kpiCustomers').getByTestId('kpi-value')).toHaveText('18,047')
  await page.getByTestId('ss-marker-SS-RYD-247').click()
  await expect(page.getByTestId('report-window')).toBeVisible()
  await page.getByTestId('report-close').click()
  await expect(page.getByTestId('substation-report')).toHaveCount(0)
  await expect(page.getByTestId('substation-popover')).toBeVisible({ timeout: 6000 })
  await expect(page.getByTestId('substation-popover')).toContainText('Riyadh North 247')
  await page.getByTestId('back-to-kingdom').click()
  await expect(page.getByTestId('region-bubble-riyadh')).toBeVisible()
})

test('substation investigation shows telemetry, one-line, staged timeline and suspected driver', async ({ page }) => {
  await openApp(page, '/outages?ss=SS-RYD-247', 'en')
  const inv = page.getByTestId('substation-investigation')
  await expect(inv).toBeVisible()
  await expect(page.getByTestId('telemetry')).toBeVisible()
  await expect(page.getByTestId('one-line')).toBeVisible()
  await expect(page.getByTestId('feeder-table')).toContainText('FD-247-02')
  await expect(page.getByTestId('expert-assessment')).toContainText(/suspected/i)
  await expect(page.getByTestId('incident-timeline')).toBeVisible()
  await expect(page.getByTestId('facilities')).toContainText(/hospital/i)
})

test('agents run in dependency order and become stale when scope changes', async ({ page }) => {
  await openApp(page, '/outages?ss=SS-RYD-247', 'en')
  await runInvestigation(page)
  for (const id of ['orchestrator', 'topology', 'diagnostics', 'customer', 'planning', 'validation', 'briefing']) {
    await expect(page.getByTestId(`agent-node-${id}`)).toHaveAttribute('data-state', 'completed')
  }
  await page.getByTestId('nav-planning').click()
  await page.getByTestId('budget-7').click()
  await expect(page.getByTestId('stale-banner')).toBeVisible()
})

test('a permanent tool failure withholds the recommendation', async ({ page }) => {
  await openApp(page, '/outages?ss=SS-RYD-247', 'en')
  await page.getByTestId('expand-agents').click()
  await page.getByTestId('failure-select').selectOption('diagnostics:permanent')
  await page.getByTestId('agents-expanded').getByTestId('run-investigation').click()
  await expect(page.getByTestId('agents-expanded').getByTestId('recommendation-withheld')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('agents-expanded').getByTestId('agent-node-diagnostics')).toHaveAttribute('data-state', 'failed')
  await expect(page.getByTestId('agents-expanded').getByTestId('agent-node-briefing')).not.toHaveAttribute('data-state', 'completed')
})

test('expert answers in context and resolves follow-ups', async ({ page }) => {
  await openApp(page, '/outages?ss=SS-RYD-247', 'en')
  await page.getByTestId('expert-input').fill('What happened at this substation?')
  await page.getByTestId('expert-input').press('Enter')
  const first = page.getByTestId('expert-answer').last()
  await expect(first).toContainText('Riyadh North 247')
  await expect(page.getByTestId('turn-scope').last()).toContainText('Riyadh North 247')
  await page.getByTestId('expert-input').fill('Why?')
  await page.getByTestId('expert-input').press('Enter')
  await expect(page.getByTestId('expert-answer')).toHaveCount(2)
  await expect(page.getByTestId('expert-answer').last()).toContainText(/cooling/i)
})

test('Arabic question is understood', async ({ page }) => {
  await openApp(page)
  await page.getByTestId('expert-input').fill('أي منطقة لديها أكبر أثر للانقطاع؟')
  await page.getByTestId('expert-input').press('Enter')
  await expect(page.getByTestId('expert-answer').last()).toHaveAttribute('data-intent', 'region_impact')
  await expect(page.getByTestId('expert-answer').last()).toContainText('الرياض')
})

test('planning compares SAR 5M and 7M and explains when more budget adds nothing', async ({ page }) => {
  await openApp(page, '/planning', 'en')
  await page.getByTestId('budget-5').click()
  const five = await page.getByTestId('plan-headline').innerText()
  await expect(page.getByTestId('plan-summary')).toContainText('SAR 4.8M')
  await page.getByTestId('budget-7').click()
  await expect(page.getByTestId('plan-summary')).toContainText('SAR 6.8M')
  expect(await page.getByTestId('plan-headline').innerText()).not.toEqual(five)
  await page.getByTestId('budget-10').click()
  await expect(page.getByTestId('marginal-note')).toBeVisible()
  await page.getByTestId('growth-8').click()
  await expect(page.getByTestId('plan-summary')).toContainText(/not a switching plan/i)
})

test('brief is generated and an action is recorded for operational review', async ({ page }) => {
  await openApp(page, '/outages?ss=SS-RYD-247', 'en')
  await runInvestigation(page)
  await page.getByTestId('nav-briefs').click()
  await expect(page.getByTestId('brief-en')).toContainText('Riyadh North 247')
  await expect(page.getByTestId('brief-ar')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByTestId('download-brief').click()
  expect((await download).suggestedFilename()).toMatch(/BRF-.*\.html$/)
  await page.getByTestId('assign-review').click()
  await expect(page.getByRole('dialog')).toContainText(/does not/i)
  await page.getByTestId('assign-confirm').click()
  await expect(page.getByTestId('toast')).toContainText(/ACT-/)
  await expect(page.getByTestId('actions-table')).toContainText(/ACT-/)
})

test('presenter walks the story with next, previous and reset', async ({ page }) => {
  await openApp(page, '/overview', 'en')
  await page.getByTestId('presenter-toggle').click()
  await expect(page.getByTestId('presenter-bar')).toBeVisible()
  await page.getByTestId('presenter-next').click()
  await expect(page.getByTestId('presenter-title')).toHaveText('National situation')
  await page.getByTestId('presenter-next').click()
  await expect(page.getByTestId('presenter-title')).toHaveText('A transformer trips')
  await expect(page.getByTestId('clock-time')).toContainText('13:', { timeout: 8000 })
  await page.getByTestId('presenter-next').click()
  await page.getByTestId('presenter-next').click()
  await expect(page.getByTestId('substation-investigation')).toBeVisible()
  await page.getByTestId('presenter-prev').click()
  await expect(page.getByTestId('presenter-title')).toHaveText('Drill into Riyadh')
  await page.getByTestId('presenter-reset').click()
  await expect(page.getByTestId('clock-time')).toContainText('14:30')
})

test('mobile layout keeps the expert reachable', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto('/#/overview?pace=0.25&lang=en')
  await expect(page.getByTestId('kpi-row')).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await expect(page.locator('[data-testid=expert-input]:visible')).toHaveCount(1)
  await page.goto('/#/outages?lang=en')
  await page.getByTestId('open-expert-mobile').click()
  await expect(page.locator('[data-testid=expert-input]:visible')).toHaveCount(1)
  await page.close()
})

test('overview puts the map full width with the team, insights and expert underneath', async ({ page }) => {
  await openApp(page, '/overview', 'en')
  const map = await page.getByTestId('overview-map').boundingBox()
  const main = await page.locator('#main').boundingBox()
  expect(map!.width).toBeGreaterThan(main!.width - 80)
  const row = page.getByTestId('overview-row')
  for (const id of ['agent-dock', 'priority-insights', 'expert-panel']) await expect(row.getByTestId(id)).toBeVisible()
  await expect(page.locator('aside')).toHaveCount(0)
  await expect(page.getByTestId('agent-dock')).toHaveCount(1)
  await expect(page.getByTestId('expert-panel')).toHaveCount(1)
})

test('robot specialists show working, parallel and done states with elapsed time', async ({ page }) => {
  await openApp(page, '/overview', 'en')
  await page.getByTestId('run-investigation').click()
  await expect(page.getByTestId('run-phase')).toHaveText('Gathering context')
  await expect(page.getByTestId('robot-orchestrator')).toHaveAttribute('data-state', 'running')
  await expect(page.getByTestId('agent-activity-orchestrator')).not.toBeEmpty()
  await expect(page.getByTestId('run-phase')).toHaveText('Three specialists in parallel', { timeout: 5000 })
  for (const id of ['topology', 'diagnostics', 'customer']) await expect(page.getByTestId(`robot-${id}`)).toHaveAttribute('data-state', 'running')
  await expect(page.getByTestId('robot-planning')).toHaveAttribute('data-state', 'queued')
  await expect(page.getByTestId('recommendation-ready')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('run-phase')).toHaveText('Investigation complete')
  await expect(page.getByTestId('run-elapsed')).toHaveText(/0:0[4-6]/)
  for (const id of ['orchestrator', 'topology', 'diagnostics', 'customer', 'planning', 'validation', 'briefing']) {
    await expect(page.getByTestId(`robot-${id}`)).toHaveAttribute('data-state', 'completed')
    await expect(page.getByTestId(`agent-status-${id}`)).toContainText('Done')
  }
})

test('clicking a substation opens the investigation window, then the report', async ({ page }) => {
  await openApp(page, '/overview?ss=SS-RYD-247', 'en')
  await page.getByTestId('ss-marker-SS-RYD-247').click()
  const win = page.getByTestId('report-window')
  await expect(win).toHaveAttribute('data-phase', 'working')
  await expect(page.getByTestId('report-agent-orchestrator')).toBeVisible()
  await expect(win).toHaveAttribute('data-phase', 'report', { timeout: 6000 })
  await expect(page.getByTestId('report-findings')).toContainText('13,032 connections are interrupted')
  await expect(page.getByTestId('report-findings')).toContainText('Suspected driver')
  for (const id of ['report-transformers', 'report-feeders', 'report-customers', 'report-events', 'report-options', 'report-evidence']) await expect(page.getByTestId(id)).toBeVisible()
  await expect(page.getByTestId('report-transformers').getByTestId('telemetry')).toBeVisible()
  await expect(page.getByTestId('report-feeders').getByTestId('one-line')).toBeVisible()
  await expect(page.getByTestId('report-options')).toContainText('operational review')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('substation-report')).toHaveCount(0)
})

test('the investigation window can skip ahead and run the full investigation', async ({ page }) => {
  await openApp(page, '/overview?ss=SS-RYD-247', 'en')
  await page.getByTestId('ss-marker-SS-RYD-247').click()
  await page.getByTestId('report-skip').click()
  await expect(page.getByTestId('report-window')).toHaveAttribute('data-phase', 'report')
  await page.getByTestId('report-run-investigation').click()
  await expect(page.getByTestId('substation-report')).toHaveCount(0)
  await expect(page.getByTestId('recommendation-ready')).toBeVisible({ timeout: 15_000 })
})
