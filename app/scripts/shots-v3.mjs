import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const lang = process.argv[4] ?? 'en'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
await page.goto(`${base}#/?lang=${lang}`)
await page.waitForTimeout(3500)
await page.screenshot({ path: `${out}/c-${lang}-overview.png` })
await page.getByTestId('run-investigation').first().click()
await page.waitForTimeout(500)
await page.locator('#main').evaluate((m) => m.scrollTo({ top: m.scrollHeight }))
await page.waitForTimeout(6500)
await page.screenshot({ path: `${out}/c-${lang}-running.png` })
await page.waitForTimeout(14000)
await page.screenshot({ path: `${out}/c-${lang}-done.png` })
console.log(await page.getByTestId('run-elapsed').innerText())
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
