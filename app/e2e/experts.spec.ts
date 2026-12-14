import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1920, height: 1080 } })

async function open(page: Page, hash = '/') {
  await page.addInitScript(() => localStorage.clear())
  await page.goto(`/#${hash}${hash.includes('?') ? '&' : '?'}pace=0.25&lang=en`)
}

async function ask(page: Page, q: string) {
  await page.getByTestId('expert-input').fill(q)
  await page.getByTestId('expert-input').press('Enter')
}

test('home lists the experts with search, filters and unavailable cards', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('experts-home')).toBeVisible()
  await expect(page.locator('[data-testid^="expert-card-"]')).toHaveCount(6)
  await expect(page.locator('[data-testid^="expert-card-"][data-available="true"]')).toHaveCount(4)
  await expect(page.getByTestId('expert-card-grid')).toContainText('SE Grid & Operations')
  await expect(page.getByTestId('expert-chat-field')).toBeDisabled()
  await expect(page.getByTestId('expert-status-forecast')).toHaveText(/Available on request/)

  await page.getByTestId('expert-search').fill('transformer')
  await expect(page.locator('[data-testid^="expert-card-"]')).toHaveCount(1)
  await expect(page.getByTestId('expert-card-asset')).toBeVisible()

  await page.getByTestId('expert-search').fill('')
  await page.getByTestId('expert-filter-customers').click()
  await expect(page.locator('[data-testid^="expert-card-"]')).toHaveCount(1)
  await expect(page.getByTestId('expert-card-customer')).toBeVisible()
  await page.getByTestId('expert-filter-planning').click()
  await expect(page.locator('[data-testid^="expert-card-"]')).toHaveCount(2)
})

test('an unavailable expert cannot be opened by link', async ({ page }) => {
  await open(page, '/experts/field')
  await expect(page.getByTestId('experts-home')).toBeVisible()
})

test('intro shows the team and continues into the chat workspace', async ({ page }) => {
  await open(page)
  await page.getByTestId('expert-chat-grid').click()
  await expect(page.getByTestId('expert-intro')).toBeVisible()
  await expect(page.getByTestId('intro-name')).toContainText('Grid Operations Expert')
  await expect(page.getByTestId('intro-team').locator('[data-testid^="robot-"]')).toHaveCount(7)
  await page.getByTestId('expert-continue').click()
  await expect(page).toHaveURL(/#\/experts\/grid\/chat/)
  await expect(page.getByTestId('workspace-welcome')).toBeVisible()
  await expect(page.getByTestId('starter-card')).toHaveCount(6)
  await expect(page.getByTestId('expert-panel')).toHaveCount(0)
})

test('a cause question calls exactly the orchestrator and diagnostics', async ({ page }) => {
  await open(page, '/experts/grid/chat')
  await ask(page, 'What caused the trip?')
  const strip = page.getByTestId('team-strip')
  await expect(strip).toHaveAttribute('data-steps', 'orchestrator,diagnostics')
  await expect(page.getByTestId('plan-line')).toContainText('Asset Diagnostics')
  const answer = page.getByTestId('expert-answer')
  await expect(answer).toHaveAttribute('data-intent', 'cause', { timeout: 15_000 })
  await expect(strip).toHaveAttribute('data-state', 'done')
  await expect(answer.getByTestId('inline-telemetry')).toBeVisible()
  await page.getByTestId('show-team').click()
  await expect(page.getByTestId('agents-expanded')).toBeVisible()
  await expect(page.getByTestId('agents-expanded').locator('[data-testid="robot-customer"]')).toHaveCount(0)
})

test('"What should we do?" runs the full team and answers with a validated plan', async ({ page }) => {
  await open(page, '/experts/grid/chat')
  await ask(page, 'What should we do?')
  await expect(page.getByTestId('team-strip')).toHaveAttribute('data-steps', 'orchestrator,topology,diagnostics,customer,planning,validation,briefing')
  await expect(page.getByTestId('team-strip')).toHaveAttribute('data-state', 'working')
  const answer = page.getByTestId('expert-answer')
  await expect(answer).toHaveAttribute('data-intent', 'recommend', { timeout: 25_000 })
  await expect(answer).toContainText('validated a recommendation')
  await expect(answer.getByTestId('inline-plan')).toBeVisible()
  await expect(answer.getByTestId('inline-brief')).toBeVisible()
})

test('a narrow expert hands an out-of-scope question to the expert who owns it', async ({ page }) => {
  await open(page, '/experts/asset/chat')
  await expect(page.getByTestId('workspace-name')).toContainText('Asset Health Expert')
  await ask(page, 'How many customers are affected?')
  const handoff = page.getByTestId('expert-action-handoff')
  await expect(handoff).toBeVisible()
  await expect(page.getByTestId('team-strip')).toHaveCount(0)
  await handoff.click()
  await expect(page).toHaveURL(/#\/experts\/customer\/chat/)
  const last = page.getByTestId('expert-answer').last()
  await expect(last).toHaveAttribute('data-expert', 'customer', { timeout: 15_000 })
  await expect(page.getByTestId('chat-note')).toHaveText('Handed over from Noura, Asset Health Expert')
  await expect(page.locator('[data-testid="expert-answer"][data-expert="asset"]')).toHaveCount(0)
  await page.goto('/#/experts/asset/chat?pace=0.25&lang=en')
  await expect(page.getByTestId('expert-action-handoff')).toBeVisible()
  await expect(page.locator('[data-testid="expert-answer"][data-expert="customer"]')).toHaveCount(0)
  await expect(last).toHaveAttribute('data-intent', 'customers')
})

test('the context panel can be hidden and shown', async ({ page }) => {
  await open(page, '/experts/grid/chat')
  await expect(page.getByTestId('context-panel')).toBeVisible()
  await expect(page.getByTestId('context-kpis')).toBeVisible()
  await page.getByTestId('context-toggle').click()
  await expect(page.getByTestId('context-panel')).toHaveCount(0)
  await page.getByTestId('context-toggle').click()
  await expect(page.getByTestId('context-panel')).toBeVisible()
})

test('the conversation carries between the workspace and the side panel', async ({ page }) => {
  await open(page, '/experts/customer/chat')
  await ask(page, 'Is the hospital supplied?')
  await expect(page.getByTestId('expert-answer')).toBeVisible({ timeout: 15_000 })
  await page.getByTestId('nav-outages').click()
  const panel = page.getByTestId('expert-panel')
  await expect(panel).toHaveAttribute('data-expert', 'customer')
  await expect(panel.getByTestId('user-turn')).toHaveText('Is the hospital supplied?')
  await panel.getByTestId('panel-open-chat').click()
  await expect(page).toHaveURL(/#\/experts\/customer\/chat/)
  await expect(page.getByTestId('user-turn')).toHaveText('Is the hospital supplied?')
})

test('each expert keeps its own conversation', async ({ page }) => {
  await open(page, '/experts/grid/chat')
  await ask(page, 'Top 3 substations by loading in Riyadh')
  await expect(page.getByTestId('expert-answer')).toHaveCount(1, { timeout: 20_000 })
  await page.goto('/#/experts/customer/chat?pace=0.25&lang=en')
  await expect(page.getByTestId('workspace-name')).toContainText('Omar')
  await expect(page.getByTestId('expert-answer')).toHaveCount(0)
  await expect(page.getByTestId('user-turn')).toHaveCount(0)
  await ask(page, 'Which customers are affected?')
  await expect(page.locator('[data-testid="expert-answer"][data-expert="customer"]')).toHaveCount(1, { timeout: 20_000 })
  await page.goto('/#/experts/grid/chat?pace=0.25&lang=en')
  await expect(page.getByTestId('expert-answer')).toHaveCount(1)
  await expect(page.getByTestId('expert-answer')).toContainText('Riyadh North 247')
  await page.getByTestId('new-conversation').click()
  await expect(page.getByTestId('expert-answer')).toHaveCount(0)
  await page.goto('/#/experts/customer/chat?pace=0.25&lang=en')
  await expect(page.getByTestId('expert-answer')).toHaveCount(1)
})
