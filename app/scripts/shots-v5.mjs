import { chromium } from '@playwright/test'

// Screenshots of the v5 Digital Expert answers: ranking with provenance, past-time telemetry,
// two-part, clarifying and dialect questions. Usage: node scripts/shots-v5.mjs <base> <outDir> <en|ar>
const base = process.argv[2] ?? 'http://127.0.0.1:5180/'
const out = process.argv[3] ?? '/tmp/shots'
const lang = process.argv[4] ?? 'en'
const ar = lang === 'ar'
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] })
const errors = []
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))
const shot = (name) => page.screenshot({ path: `${out}/v5-${lang}-${name}.png` })

async function fresh() {
  await page.goto(`${base}#/experts/grid/chat?lang=${lang}&pace=0.25`)
  await page.evaluate(() => localStorage.clear())
  await page.goto(`${base}#/experts/grid/chat?lang=${lang}&pace=0.25`)
  await page.reload()
  await page.waitForTimeout(1500)
}

async function ask(q) {
  const n = await page.getByTestId('expert-answer').count()
  await page.getByTestId('expert-input').fill(q)
  await page.getByTestId('expert-input').press('Enter')
  await page.waitForFunction((k) => document.querySelectorAll('[data-testid=expert-answer]').length > k, n, { timeout: 30000 })
  await page.waitForTimeout(1500)
  return page.getByTestId('expert-answer').last()
}

await fresh()
const rank = await ask(ar ? 'أعلى 3 محطات تحميلاً في الرياض' : 'Top 3 substations by loading in Riyadh')
await rank.getByTestId('how-i-know-toggle').click()
await page.waitForTimeout(500)
await shot('rank-how-i-know')

await fresh()
await ask(ar ? 'كم كانت حرارة الزيت في TX-RYD-247-B الساعة 13:00؟' : 'What was TX-RYD-247-B top-oil at 13:00?')
await ask(ar ? 'هل يرتفع تحميل TX-RYD-247-B؟' : 'Is TX-RYD-247-B loading rising?')
await shot('telemetry-trend')

await fresh()
await ask(ar ? 'لماذا فصل المحول ومتى تعود الخدمة؟' : 'Why did the transformer trip and when will customers be restored?')
await shot('two-part')

await fresh()
await ask(ar ? 'كيف حال محطة جدة؟' : 'How is the Jeddah substation doing?')
await ask(ar ? 'كم عدد المستشفيات على الاحتياطي؟' : 'How many hospitals are on backup?')
await shot('clarify-count')

await fresh()
await ask(ar ? 'وش الوضع الحين؟' : 'whats the most loaded transformr right now')
await ask(ar ? 'أرسل فريق صيانة إلى المحطة' : 'Dispatch a crew to 247')
await shot('dialect-limit')

await browser.close()
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log('ok')
