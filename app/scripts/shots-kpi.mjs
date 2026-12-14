import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
for (const lang of ['en', 'ar']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await page.goto(`${base}#/?lang=${lang}`)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: `${out}/95-kpi-${lang}.png` })
  await page.close()
}
await browser.close()
