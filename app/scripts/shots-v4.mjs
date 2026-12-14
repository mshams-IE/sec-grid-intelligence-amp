import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const lang = process.argv[4] ?? 'en'
const ar = lang === 'ar'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
const shot = (name) => page.screenshot({ path: `${out}/d-${lang}-${name}.png` })
const ask = async (q) => {
  await page.getByTestId('expert-input').fill(q)
  await page.getByTestId('expert-input').press('Enter')
}

await page.goto(`${base}#/?lang=${lang}`)
await page.waitForTimeout(1500)
await shot('home')
await page.getByTestId('expert-chat-grid').click()
await page.waitForTimeout(800)
await shot('intro')
await page.getByTestId('expert-continue').click()
await page.waitForTimeout(2500)
await shot('welcome')
await ask(ar ? 'لماذا فصل المحول؟' : 'Why did the transformer trip?')
await page.waitForTimeout(1600)
await shot('cause-running')
await page.getByTestId('expert-answer').last().waitFor({ timeout: 20000 })
await page.waitForTimeout(1200)
await shot('cause-done')
await ask(ar ? 'ماذا يجب أن نفعل؟' : 'What should we do?')
await page.waitForTimeout(7000)
await shot('recommend-running')
await page.getByTestId('expert-answer').nth(1).waitFor({ timeout: 40000 })
await page.waitForTimeout(1200)
await shot('recommend-done')
await page.getByTestId('context-toggle').click()
await page.waitForTimeout(600)
await shot('no-context')
await page.goto(`${base}#/outages?lang=${lang}`)
await page.waitForTimeout(2500)
await shot('side-panel')
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
