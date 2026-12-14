import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []

async function open(viewport, hash) {
  const page = await browser.newPage({ viewport })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
  await page.goto(`${base}#${hash}`)
  await page.waitForSelector('[data-testid=kpi-row], [data-testid=page-outages], [data-testid=page-planning]')
  await page.waitForTimeout(2200)
  return page
}

const en = await open({ width: 1920, height: 1080 }, '/?lang=en')
await en.screenshot({ path: `${out}/20-en-overview.png` })
await en.click('[data-testid=presenter-toggle]')
await en.click('[data-testid=presenter-play]')
await en.waitForTimeout(2500)
await en.screenshot({ path: `${out}/21-presenter-1.png` })
await en.click('[data-testid=presenter-play]')
await en.click('[data-testid=presenter-next]')
await en.waitForTimeout(4500)
await en.screenshot({ path: `${out}/22-presenter-2-trip.png` })
for (let i = 0; i < 3; i++) {
  await en.click('[data-testid=presenter-next]')
  await en.waitForTimeout(2500)
}
await en.screenshot({ path: `${out}/23-presenter-5-expert.png` })
await en.click('[data-testid=presenter-next]')
await en.waitForSelector('[data-testid=recommendation-ready]', { timeout: 20000 })
await en.waitForTimeout(800)
await en.screenshot({ path: `${out}/24-presenter-6-agents.png` })
await en.click('[data-testid=presenter-next]')
await en.waitForTimeout(7000)
await en.screenshot({ path: `${out}/25-presenter-7-planning.png` })
await en.click('[data-testid=presenter-next]')
await en.waitForTimeout(1500)
await en.click('[data-testid=assign-review]')
await en.waitForTimeout(500)
await en.screenshot({ path: `${out}/26-assign.png` })
await en.click('[data-testid=assign-confirm]')
await en.waitForTimeout(600)
await en.screenshot({ path: `${out}/27-assigned.png` })
await en.close()

const laptop = await open({ width: 1366, height: 768 }, '/outages?ss=SS-RYD-247')
await laptop.screenshot({ path: `${out}/30-laptop-outages.png` })
await laptop.close()
const laptop2 = await open({ width: 1366, height: 768 }, '/')
await laptop2.screenshot({ path: `${out}/31-laptop-overview.png` })
await laptop2.close()

const mobile = await open({ width: 390, height: 844 }, '/')
await mobile.screenshot({ path: `${out}/40-mobile-overview.png`, fullPage: false })
await mobile.click('[data-testid=open-expert-mobile]')
await mobile.waitForTimeout(600)
await mobile.screenshot({ path: `${out}/41-mobile-expert.png` })
await mobile.close()

console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
