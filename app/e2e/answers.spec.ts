import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1600, height: 1000 } })

async function open(page: Page, lang: 'en' | 'ar' = 'en') {
  await page.addInitScript(() => localStorage.clear())
  await page.goto(`/#/experts/grid/chat?pace=0.25&lang=${lang}`)
}

async function ask(page: Page, q: string) {
  const before = await page.getByTestId('expert-answer').count()
  await page.getByTestId('expert-input').fill(q)
  await page.getByTestId('expert-input').press('Enter')
  await expect(page.getByTestId('expert-answer')).toHaveCount(before + 1, { timeout: 20_000 })
  return page.getByTestId('expert-answer').last()
}

test('a ranking question lists the leaders and offers follow-ups built from the answer', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'Top 3 substations by loading in Riyadh')
  await expect(a).toHaveAttribute('data-intent', 'rank')
  await expect(a).toContainText('Riyadh North 247')
  await expect(a).toContainText('90.1%')
  await expect(a.getByTestId('follow-up-chip').first()).toHaveText('Tell me about Riyadh North 247')
  await expect(a.getByTestId('team-strip')).toHaveAttribute('data-steps', /topology/)

  await a.getByTestId('how-i-know-toggle').click()
  await expect(a.getByTestId('how-i-know')).toContainText('OPS-2026.08.12-1430')
  await expect(a.getByTestId('how-i-know-evidence')).toContainText('SS-RYD-247')
  await expect(a.getByTestId('how-i-know')).not.toContainText(/confidence/i)

  await a.getByTestId('follow-up-chip').first().click()
  const next = page.getByTestId('expert-answer').last()
  await expect(page.getByTestId('expert-answer')).toHaveCount(2)
  await expect(next).toContainText('Riyadh North 247')
})

test('a past-time telemetry question gives the value then and now', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'What was TX-RYD-247-B top-oil at 13:00?')
  await expect(a).toHaveAttribute('data-intent', 'metric_at_time')
  await expect(a).toContainText('88.5 °C')
  await expect(a).toContainText('13:00 AST')
  await expect(a).toContainText('92.4 °C')
})

test('a two-part question is answered part by part', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'Why did the transformer trip and when will customers be restored?')
  await expect(a).toHaveAttribute('data-intent', 'multi')
  await expect(a.getByTestId('answer-part')).toHaveCount(2)
  await expect(a.getByTestId('answer-part').nth(0)).toHaveAttribute('data-intent', 'cause')
  await expect(a.getByTestId('answer-part').nth(1)).toHaveAttribute('data-intent', 'restoration_eta')
  await expect(a.getByTestId('team-strip')).toHaveAttribute('data-steps', /diagnostics.*planning|planning.*diagnostics/)
})

test('an ambiguous name gets a clarifying question with one-tap answers', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'How is the Jeddah substation doing?')
  await expect(a).toHaveAttribute('data-intent', 'clarify')
  await expect(a).toContainText('Jeddah North 133')
  await expect(a).toContainText('Jeddah Al-Safa 219')
  await a.getByTestId('expert-action-ask').first().click()
  const next = page.getByTestId('expert-answer').last()
  await expect(page.getByTestId('expert-answer')).toHaveCount(2)
  await expect(next).toContainText('Jeddah North 133')
  await expect(next).not.toHaveAttribute('data-intent', 'clarify')
})

test('an out-of-scope request gets an honest limit, not an invented action', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'Dispatch a crew to 247')
  await expect(a).toHaveAttribute('data-intent', 'limit')
  await expect(a).toContainText('cannot send anyone')
  await expect(a.getByTestId('expert-action-ask').first()).toBeVisible()
})

test('Gulf dialect in Arabic is understood and answered in Arabic', async ({ page }) => {
  await open(page, 'ar')
  const a = await ask(page, 'ليش طاح المحول؟')
  await expect(a).toHaveAttribute('data-intent', 'cause')
  await expect(a).toContainText('TX-RYD-247-A')
  const b = await ask(page, 'وش الوضع الحين؟')
  await expect(b).toHaveAttribute('data-intent', 'concern_now')
  await expect(b).toContainText('18,047')
  await expect(b.getByTestId('expert-insight')).toContainText('ملاحظة من اللقطة التشغيلية')
})

test('long answers stay short until "Tell me more"', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'Compare options within SAR 5 million')
  const more = a.getByTestId('tell-me-more')
  await expect(more).toBeVisible()
  const shown = await a.locator('ul > li').count()
  await more.click()
  await expect.poll(() => a.locator('ul > li').count()).toBeGreaterThan(shown)
})

test('a history question draws a chart and can be broken down', async ({ page }) => {
  await open(page)
  const a = await ask(page, 'Generate a visualization graph for the last 30 days outages')
  await expect(a).toHaveAttribute('data-intent', 'visualize')
  await expect(a).toContainText('45 incidents')
  await expect(a.getByTestId('answer-chart')).toBeVisible()
  await expect(a.getByTestId('answer-chart').locator('.recharts-bar-rectangle').first()).toBeVisible()
  await a.getByTestId('how-i-know-toggle').click()
  await expect(a.getByTestId('how-i-know')).toContainText('Outage history (reference data, 12 months)')
  await a.getByTestId('follow-up-chip').filter({ hasText: 'Break it down by cause' }).click()
  const b = page.getByTestId('expert-answer').last()
  await expect(page.getByTestId('expert-answer')).toHaveCount(2)
  await expect(b).toContainText('accounts for the most incidents')
  await expect(b.getByTestId('answer-chart')).toBeVisible()
})

test('a question outside an expert’s focus is handed to the expert who owns it', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear())
  await page.goto('/#/experts/asset/chat?pace=0.25&lang=en')
  const a = await ask(page, 'budget spend over the last 12 months')
  await expect(a).toContainText('Sarah')
  await a.getByTestId('expert-action-handoff').click()
  await expect(page.getByTestId('expert-workspace')).toHaveAttribute('data-expert', 'planning')
  const b = page.getByTestId('expert-answer').last()
  await expect(b).toHaveAttribute('data-intent', 'history', { timeout: 20_000 })
  await expect(b).toContainText('SAR 164.9M')
})
