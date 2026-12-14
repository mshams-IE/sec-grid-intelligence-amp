import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
for (const [lang, q] of [['en', 'How many customers are affected?'], ['ar', 'كم عدد العملاء المتأثرين؟']]) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  await page.goto(`${base}#/?lang=${lang}`)
  await page.waitForSelector('[data-testid=expert-model]')
  await page.fill('[data-testid=expert-input]', q)
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-testid=expert-stream] .stream-caret', { timeout: 10000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/70-llm-stream-${lang}.png` })
  await page.waitForSelector('[data-testid=grounding-chip]', { timeout: 15000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${out}/71-llm-done-${lang}.png` })
  console.log(lang, await page.locator('[data-testid=expert-answer]').last().innerText())
  await page.close()
}
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
