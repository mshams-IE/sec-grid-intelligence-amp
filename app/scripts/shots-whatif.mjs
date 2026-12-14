import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
for (const lang of ['en', 'ar']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  await page.goto(`${base}#/planning?lang=${lang}`)
  const card = page.getByTestId('whatif-card')
  await card.scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  await card.screenshot({ path: `${out}/90-whatif-off-${lang}.png` })
  await page.click('[data-testid=whatif-toggle]')
  await page.getByTestId('heat-slider').fill('5')
  await page.click('[data-testid=growth-8]')
  await page.waitForTimeout(1600)
  await card.scrollIntoViewIfNeeded()
  await card.screenshot({ path: `${out}/91-whatif-on-${lang}.png` })
  await page.close()
}
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
