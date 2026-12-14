import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import { REPORT, TODAY, YESTERDAY, departmentPlace, kingdomPlace, officePlace, opDay, regionPlace, slicePlace } from '../data/synthetic/day'
import { officeByName } from '../data/synthetic/org'
import { toMs } from '../domain/time'
import { answerLocally, type ExpertRequest } from './expert'
import { answerOffice, classifyOffice, isOfficeQuestion } from './officeAnswers'
import { runOfficeTool } from './officeTools'
import { answerReport, parseReport } from './reportAnswers'
import { focusOfRef, refFromKey } from './officePlaces'

const clockMs = toMs(SNAPSHOT.defaultClockUtc)
const D = opDay(clockMs)
const req = (question: string, expertId = 'grid', locale: 'en' | 'ar' = 'en'): ExpertRequest => ({
  question,
  locale,
  expertId,
  turn: 1,
  context: { clockMs, window: 'today', budgetSarM: 5, windowHours: 12, demandGrowthPct: 0 },
})
const n = (v: number) => v.toLocaleString('en-US')
const text = (a: ReturnType<typeof answerReport>) => [a.conclusion.en, ...a.points.map((p) => p.en)].join(' ')

describe("Today's report", () => {
  it('answers counts from the same table the page shows', () => {
    const a = answerReport(req('What should I be concerned about?'))
    expect(a.layer).toBe('report')
    expect(a.conclusion.en).toMatch(/^By count, Al Khobar leads today/)
    expect(a.conclusion.en).toContain(`${kingdomPlace(D, TODAY).tally.outages} outages so far`)
    expect(text(answerReport(req('How many outages yesterday?')))).toContain(`${n(kingdomPlace(D, YESTERDAY).tally.outages)} outages yesterday`)
    const kh = answerReport(req('Tell me about Al Khobar'))
    expect(kh.metrics.find((m) => m.label.en === 'Outages today')?.value).toBe(String(officePlace(D, TODAY, officeByName('Al Khobar')!.id).tally.outages))
  })

  it.each([
    ['How many customers were interrupted?', 'customers'],
    ['Was any hospital affected?', 'customers'],
    ['Why did Al Khobar have so many outages?', 'cause'],
    ['How long were they off?', 'cause'],
    ['What would it cost to fix Al Khobar?', 'budget'],
    ['Which asset is most likely to fail?', 'failure'],
    ['What is the SAIDI for Riyadh North?', 'reliability'],
    ['Send a crew to Al Khobar', 'crews'],
    ['Show the trend over the last 12 months', 'window'],
    ['What will happen tomorrow?', 'forecast'],
  ])('holds the limit for "%s"', (q, limit) => {
    expect(parseReport(q, clockMs).limit).toBe(limit)
    const a = answerReport(req(q))
    expect(a.intent).toBe('limit')
    expect(a.conclusion.en).not.toMatch(/\d{2,}/)
  })

  it('slices the report by region, department and office for either day', () => {
    const eastern = regionPlace(D, TODAY, 'Eastern')
    const sum = ['Dammam', 'Alhasa', 'Northern Region'].reduce((t, d) => t + departmentPlace(D, TODAY, d).tally.outages, 0)
    expect(eastern.tally.outages).toBe(sum)
    expect(slicePlace(D, TODAY, { region: 'Eastern' }).tally.outages).toBe(sum)
    const kh = officeByName('Al Khobar')!
    expect(slicePlace(D, TODAY, { region: 'Eastern', department: 'Dammam', officeId: kh.id }).tally.outages).toBe(17)
    expect(slicePlace(D, REPORT, {}).tally.outages).toBe(kingdomPlace(D, TODAY).tally.outages + kingdomPlace(D, YESTERDAY).tally.outages)
  })

  it('ranks inside the region on screen and points the page at what it answered', () => {
    const scoped = answerReport({ ...req('Which offices had the most outages today?'), context: { ...req('x').context, reportFocus: 'region||Eastern' } })
    expect(scoped.conclusion.en).toMatch(/^By outages today .*, in Eastern, the leading office is Al Khobar with 17/)
    expect(scoped.focus).toBe('region||Eastern')
    const named = answerReport(req('Which offices had the most outages in Riyadh City?'))
    expect(named.conclusion.en).toMatch(/in Riyadh City, the leading office is Riyadh North/)
    const kh = answerReport(req('Tell me about Al Khobar'))
    expect(focusOfRef(refFromKey(kh.focus!)!)).toEqual({ region: 'Eastern', department: 'Dammam', officeId: officeByName('Al Khobar')!.id })
    expect(answerReport(req('What should I be concerned about?')).focus).toBeUndefined()
  })

  it('words limits as what this report counts, and points to the experts for the rest', () => {
    const a = answerReport(req('How many customers were interrupted?'))
    expect(a.conclusion.en).toMatch(/^This report only counts outages/)
    expect(a.points[0].en).toMatch(/^With Digital Experts, Omar/)
    expect(answerReport(req('كم عدد العملاء المتأثرين؟', 'grid', 'ar')).conclusion.ar).toMatch(/^يحصي هذا التقرير/)
  })
})

describe('With Digital Experts: offices', () => {
  it('routes office questions to the office records and leaves the reference network alone', () => {
    for (const q of ['Compare Al Khobar and Riyadh North', 'Tell me about Riyadh North', 'How many customers were interrupted in Al Khobar?', 'Why does Al Khobar keep tripping?', 'Which offices lost the most customer-minutes today?', 'What would it cost to fix Al Khobar?', 'أخبرني عن الخبر'])
      expect(isOfficeQuestion(q), q).toBe(true)
    for (const q of ['What should I be concerned about?', 'Tell me about Riyadh', 'What happened at Riyadh North 247?', 'Is the hospital supplied?', 'Which substations need attention in Makkah?', 'Compare restoration options', 'How is the Jeddah substation doing?', 'How many customers were interrupted?', 'What is the SAIDI for Riyadh North?', 'Dispatch a crew to Al Khobar', 'Which office in Dammam is most likely to fail?'])
      expect(isOfficeQuestion(q), q).toBe(false)
  })

  it('answers the same question the report refused, from the same events', () => {
    const a = answerOffice(req('How many customers were interrupted?', 'customer'))
    const k = kingdomPlace(D, TODAY).tally
    expect(a.intent).toBe('customers')
    expect(a.conclusion.en).toContain(`${n(k.customers)} customers interrupted`)
    expect(a.conclusion.en).toContain(`${n(k.outages)} outages`)
    expect(text(a)).toContain('not the regulatory SAIDI or SAIFI')
  })

  it('contrasts the chronic cluster with the acute incident', () => {
    const c = answerOffice(req('Compare Al Khobar and Riyadh North'))
    expect(c.conclusion.en).toMatch(/^Al Khobar had more outages .* but Riyadh North cost customers more/)
    const why = answerOffice(req('Why does Al Khobar keep tripping?'))
    expect(why.conclusion.en).toMatch(/recurring problem/)
    expect(text(why)).toContain("Riyadh North is today's emergency")
  })

  it('gives each expert their own lens on an office', () => {
    expect(classifyOffice('Tell me about Al Khobar', 'customer')).toBe('customers')
    expect(classifyOffice('Tell me about Al Khobar', 'asset')).toBe('cause')
    expect(classifyOffice('Tell me about Al Khobar', 'planning')).toBe('compare_options')
    expect(answerOffice(req('What is the condition of the Al Khobar substations?', 'asset')).conclusion.en).toMatch(/needs attention first/)
    const cost = answerOffice(req('What would it cost to fix Al Khobar?', 'planning'))
    expect(cost.conclusion.en).toMatch(/^Within SAR 5\.0M/)
    const seven = answerOffice({ ...req('What if the budget is SAR 7M?', 'planning'), previous: cost.memory })
    expect(seven.conclusion.en).toMatch(/^Within SAR 7\.0M/)
  })

  it('never gives a probability, confidence or SAIDI figure', () => {
    for (const q of ['Tell me about Al Khobar', 'Why does Al Khobar keep tripping?', 'What is the condition of the Al Khobar substations?', 'Which offices lost the most customer-minutes today?']) {
      const t = text(answerOffice(req(q)))
      expect(t, q).not.toMatch(/\d+(\.\d+)?\s*%\s*(chance|probab|confiden)/i)
      expect(t, q).not.toMatch(/SAIDI (is|of|=)\s*\d/)
    }
  })

  it('keeps the experts’ limits on failure probability, SAIDI and crews', () => {
    const cases: [string, RegExp][] = [
      ['Which asset is most likely to fail?', /do not give failure probabilities/],
      ['What is the SAIDI for Riyadh North?', /do not report SAIDI/],
      ['Dispatch a crew to Al Khobar', /Khalid/],
    ]
    for (const [q, re] of cases) {
      const a = answerLocally(req(q))
      expect(a.intent, q).toBe('limit')
      expect(a.conclusion.en, q).toMatch(re)
    }
  })

  it('grounds office answers in the model tools', () => {
    const tool = runOfficeTool('get_office', { name: 'Al Khobar' }, req('x')) as { outages: number; customersInterrupted: number }
    const a = answerOffice(req('Tell me about Al Khobar'))
    expect(a.metrics.find((m) => m.label.en === 'Outages')?.value).toBe(n(tool.outages))
    expect(a.metrics.find((m) => m.label.en === 'Customers interrupted')?.value).toBe(n(tool.customersInterrupted))
    const rank = runOfficeTool('rank_offices', { by: 'minutes' }, req('x')) as { rows: { name: string }[] }
    expect(rank.rows[0].name).toBe('Riyadh North')
    expect(runOfficeTool('get_office', { name: 'Atlantis' }, req('x'))).toHaveProperty('error')
  })
})
