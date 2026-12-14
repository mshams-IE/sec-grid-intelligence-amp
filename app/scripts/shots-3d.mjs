import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
await page.goto(`${base}#/?lang=en`)
await page.waitForSelector('[data-testid=map-3d-toggle]')
await page.waitForTimeout(1500)
await page.click('[data-testid=map-3d-toggle]')
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}/80-3d-national.png` })
await page.click('[data-testid=region-bubble-riyadh]').catch(() => {})
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}/81-3d-region.png` })
await page.click('[data-testid=ss-marker-SS-RYD-247]').catch((e) => errors.push(String(e)))
await page.waitForTimeout(3000)
await page.screenshot({ path: `${out}/82-3d-substation.png` })
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
