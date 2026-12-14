import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const lang = process.argv[4] ?? 'en'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
await page.goto(`${base}#/?lang=${lang}&ss=SS-RYD-247`)
await page.waitForTimeout(4000)
await page.getByTestId('ss-marker-SS-RYD-247').click()
await page.waitForTimeout(2600)
await page.screenshot({ path: `${out}/d-${lang}-working.png` })
await page.waitForTimeout(4500)
await page.screenshot({ path: `${out}/d-${lang}-report.png` })
await page.getByTestId('report-window').locator('.scroll-thin').first().evaluate((m) => m.scrollTo({ top: 900 }))
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/d-${lang}-report2.png` })
await page.getByTestId('report-window').locator('.scroll-thin').first().evaluate((m) => m.scrollTo({ top: m.scrollHeight }))
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/d-${lang}-report3.png` })
console.log(await page.getByTestId('report-window').getAttribute('data-phase'))
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
