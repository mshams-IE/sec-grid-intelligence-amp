import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5181/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
for (const lang of ['en', 'ar']) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  await page.goto(`${base}#/overview?view=experts&lang=${lang}&intro=0`)
  await page.waitForTimeout(4000)
  await page.screenshot({ path: `${out}/v9-${lang}-experts.png` })
  await page.getByTestId('region-bubble-eastern').click()
  await page.waitForTimeout(2500)
  await page.getByTestId('ss-marker-SS-KHB-052').click()
  await page.waitForTimeout(1500)
  await page.getByTestId('report-close').click()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}/v9-${lang}-khobar-popover.png` })
  await page.close()
  const rep = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await rep.goto(`${base}#/overview?view=report&lang=${lang}`)
  await rep.waitForTimeout(2500)
  await rep.screenshot({ path: `${out}/v9-${lang}-report.png` })
  await rep.close()
}
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
