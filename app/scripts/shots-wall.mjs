import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
for (const lang of ['en', 'ar']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  await page.goto(`${base}#/wall?lang=${lang}`)
  await page.waitForSelector('[data-testid=command-wall]')
  await page.waitForTimeout(3000)
  await page.screenshot({ path: `${out}/a0-wall-${lang}.png` })
  await page.goto(`${base}#/pack?lang=${lang}`)
  await page.waitForSelector('[data-testid=executive-pack]')
  for (let i = 1; i <= 5; i++) {
    await page.waitForTimeout(1500)
    await page.screenshot({ path: `${out}/a${i}-pack-${lang}.png` })
    await page.click('[data-testid=pack-next]').catch(() => {})
  }
  await page.close()
}
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
