import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
for (const lang of ['en', 'ar']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  await page.goto(`${base}#/architecture?lang=${lang}`)
  await page.waitForSelector('[data-testid=page-architecture]')
  await page.waitForTimeout(1800)
  await page.screenshot({ path: `${out}/60-arch-${lang}.png` })
  await page.click('[data-testid=trace-incident]')
  await page.waitForTimeout(7200)
  await page.screenshot({ path: `${out}/61-arch-trace-${lang}.png` })
  await page.waitForSelector('[data-testid=trace-finale]', { timeout: 15000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}/62-arch-finale-${lang}.png` })
  await page.click('[data-testid=trace-close]')
  await page.click('[data-testid=arch-node-sdx]')
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${out}/63-arch-sdx-${lang}.png` })
  await page.click('[data-testid=arch-deploy-hybrid]')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/64-arch-hybrid-${lang}.png` })
  await page.close()
}
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
