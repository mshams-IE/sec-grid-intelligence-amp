import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
await page.goto(`${base}#/?lang=en`)
await page.click('[data-testid=presenter-toggle]')
await page.waitForTimeout(500)
await page.screenshot({ path: `${out}/b0-picker.png` })
await page.click('[data-testid=presenter-captions]')
await page.click('[data-testid=presenter-next]')
await page.waitForTimeout(2000)
await page.screenshot({ path: `${out}/b1-step1.png` })
for (let i = 0; i < 7; i++) await page.click('[data-testid=presenter-next]').then(() => page.waitForTimeout(400))
await page.waitForTimeout(8000)
await page.screenshot({ path: `${out}/b2-whatif.png` })
console.log(await page.getByTestId('presenter-title').innerText())
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
