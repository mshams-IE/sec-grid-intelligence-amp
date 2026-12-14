import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const width = Number(process.env.W ?? 1920)
const height = Number(process.env.H ?? 1080)
const lang = process.env.LANG_UI ?? 'ar'

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width, height } })
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
const q = lang === 'en' ? '?lang=en' : ''
const snap = async (name) => {
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${out}/${name}.png` })
}
await page.goto(`${base}#/${q}`)
await page.waitForSelector('[data-testid=kpi-row]')
await page.waitForTimeout(2500)
await snap('01-overview')
await page.click('[data-testid=region-bubble-riyadh]')
await page.waitForTimeout(1800)
await snap('02-riyadh')
await page.click('[data-testid=ss-marker-SS-RYD-247]')
await page.waitForTimeout(2500)
await snap('03-substation-map')
await page.click('[data-testid=nav-outages]')
await page.waitForSelector('[data-testid=substation-investigation]')
await snap('04-outages')
await page.mouse.wheel(0, 900)
await snap('05-outages-scrolled')
await page.click('[data-testid=prompt-chip] >> nth=0')
await page.waitForSelector('[data-testid=expert-answer]')
await snap('06-expert')
await page.click('[data-testid=run-investigation]')
await page.waitForTimeout(2500)
await snap('07-agents-running')
await page.click('[data-testid=expand-agents]')
await page.waitForSelector('[data-testid=recommendation-ready]', { timeout: 20000 })
await snap('08-agents-expanded')
await page.click('[data-testid=close-agents]')
await page.click('[data-testid=nav-planning]')
await page.waitForSelector('[data-testid=plan-summary]')
await snap('09-planning-5m')
await page.click('[data-testid=budget-7]')
await snap('10-planning-7m')
await page.click('[data-testid=nav-briefs]')
await snap('11-briefs')
console.log(errors.length ? errors.join('\n') : 'no errors')
await browser.close()
