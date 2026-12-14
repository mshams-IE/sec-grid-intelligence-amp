import { expect, test, type Page } from '@playwright/test'

const sse = (chunks: object[]) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'
const text = (t: string) => sse(t.match(/.{1,8}/gsu)!.map((c) => ({ choices: [{ delta: { content: c } }] })))
const tool = (name: string) => sse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name, arguments: '{}' } }] } }] }])

async function mockModel(page: Page, answer: string) {
  await page.route('**/api/expert', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { configured: true, model: 'test-model' } })
    const body = route.request().postDataJSON() as { messages: { role: string }[] }
    const hasTool = body.messages.some((m) => m.role === 'tool')
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: hasTool ? text(answer) : tool('calculate_customer_impact') })
  })
}

test('model-backed expert answers with tool calls and a verified figure', async ({ page }) => {
  await mockModel(page, 'Riyadh North 247 has 13,032 interrupted connections.')
  await page.goto('/#/overview?pace=0.25&lang=en')
  await expect(page.getByTestId('expert-model')).toContainText('test-model')
  await page.getByTestId('expert-input').fill('How many customers are affected?')
  await page.keyboard.press('Enter')
  const answer = page.getByTestId('expert-answer').last()
  await expect(answer).toContainText('13,032 interrupted connections')
  await expect(answer.getByTestId('tool-chips')).toContainText('Customer impact')
  await expect(answer.getByTestId('grounding-chip')).toBeVisible()
})

test('an invented figure is rejected and the prepared answer is shown', async ({ page }) => {
  await mockModel(page, 'About 987,654 customers are out.')
  await page.goto('/#/overview?pace=0.25&lang=en')
  await expect(page.getByTestId('expert-model')).toBeVisible()
  await page.getByTestId('expert-input').fill('How many customers are affected?')
  await page.keyboard.press('Enter')
  const answer = page.getByTestId('expert-answer').last()
  await expect(answer).toContainText('13,032')
  await expect(answer).not.toContainText('987,654')
  await expect(answer.getByTestId('grounding-chip')).toHaveCount(0)
})

test('without a configured endpoint the local engine answers', async ({ page }) => {
  await page.goto('/#/overview?pace=0.25&lang=en')
  await page.getByTestId('expert-input').fill('How many customers are affected?')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('expert-answer').last()).toContainText('13,032')
  await expect(page.getByTestId('expert-model')).toHaveCount(0)
})

test('3D view tilts the map and explains column height', async ({ page }) => {
  await page.goto('/#/overview?pace=0.25&lang=en')
  const toggle = page.getByTestId('map-3d-toggle').first()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('legend-3d').first()).toBeVisible()
  await toggle.click()
  await expect(page.getByTestId('legend-3d')).toHaveCount(0)
})

test('second-trip what-if shows the added connections and mitigations', async ({ page }) => {
  await page.goto('/#/planning?lang=en')
  const card = page.getByTestId('whatif-card')
  await expect(card).toContainText('TX-RYD-247-B')
  await page.getByTestId('whatif-toggle').click()
  await expect(page.getByTestId('whatif-added')).toContainText('+9,567')
  await expect(page.getByTestId('whatif-mitigations')).toContainText('SAR 0.35M')
  await expect(page.getByTestId('whatif-warning')).toHaveCount(0)
  await page.getByTestId('heat-slider').fill('6')
  await page.getByTestId('growth-slider').fill('12')
  await expect(page.getByTestId('whatif-warning')).toBeVisible()
})
