import { SNAPSHOT } from '../data/snapshot'
import {
  POLLUTION_LABEL, TODAY, YESTERDAY, causeMix, kingdomPlace, lastDays, officeOptions, opDay, perThousand, rankedDepartments, rankedOffices, rankedRegions, repeatFeeders, substationConditions,
  type OpDay, type Place, type RankBy, type Win,
} from '../data/synthetic/day'
import { OP_CAUSE_LABEL, minutesOff } from '../data/synthetic/events'
import { OFFICE_BY_ID, officeByName, placeName } from '../data/synthetic/org'
import { calendarOf, dayStartMs } from '../domain/history'
import { formatTime } from '../domain/time'
import { IDX, OFFICE_SIGNAL, substationCondition } from '../domain/network'
import type { Bilingual, KeyValue } from '../domain/types'
import { parseBudget, type AnswerChart, type ExpertAnswer, type ExpertRequest, type ExpertTurnMemory, type Intent } from './expert'
import { SUBSTATION_ALIASES, fold } from './nlu'
import { findPlaces, refFromKey, refKey, refOf, resolve, type PlaceRef } from './officePlaces'
import { AR_FEEDER, AR_OFFICE, AR_SUB, arN, listJoin, n0, outagesWord, within } from './reportAnswers'

/**
 * The digital experts on the office layer: the same outages as Today's report, read with their customers,
 * durations, causes, substation condition and costed options.
 */

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const has = (q: string, re: RegExp) => re.test(q)
const sar = (m: number) => L(`SAR ${m.toFixed(1)}M`, `${m.toFixed(1)} مليون ريال`)
const cmin = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : n0(Math.round(v)))
const hm = (min: number) => L(min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`, min >= 60 ? `${Math.floor(min / 60)} س ${min % 60} د` : `${min} د`)

export type OfficeKind = 'office' | 'impact' | 'cause' | 'condition' | 'options' | 'rank' | 'compare' | 'cluster' | 'trend'

export interface OfficeParse {
  kind: OfficeKind
  places: PlaceRef[]
  win: Win
  by: RankBy
  level: 'office' | 'department' | 'region'
  budgetSarM?: number
}

/** Office and department names that are also reference regions; they stay with the reference engine unless the question says office. */
const REFERENCE_NAMES = new Set(SNAPSHOT.regions.flatMap((r) => [fold(r.name.en), fold(r.name.ar)]).concat(['riyadh', 'riyadh city', 'الرياض', 'makkah', 'مكه', 'madinah', 'almadinah', 'qassim', 'hail', 'tabuk', 'jazan', 'najran', 'asir', 'albaha', 'aljouf']))
/** Substations named after their office's city match on their former spelling here, so a bare office name such as "Al Khobar" stays with the office layer. */
const REFERENCE_TEXT = SNAPSHOT.substations.flatMap((s) => [SUBSTATION_ALIASES[s.id]?.[0] ?? fold(s.name.en), fold(s.name.ar)]).concat(SNAPSHOT.regions.flatMap((r) => [fold(r.name.en), fold(r.name.ar)])).join(' | ')
const referenceLike = (key?: string) => !!key && (REFERENCE_NAMES.has(fold(key)) || REFERENCE_TEXT.includes(fold(key)))
const REFERENCE_ASSETS = SNAPSHOT.substations.flatMap((s) => [fold(s.name.en), fold(s.name.ar), fold(s.id)]).concat(SNAPSHOT.incidents.map((i) => fold(i.id)))
/** Questions the reference engine refuses or hands on; they keep its wording whichever place they name. */
const LIMITS = /\bsaidi\b|\bsaifi\b|\bcaidi\b|probabilit|likel(y|ihood) to fail|\bpredict|\bcrews?\b|\bdispatch|\bsend (a|someone|somebody)\b|\bforecast|\btomorrow\b|\bnext (week|month|year|summer)\b|احتمال|تنبؤ|فريق ميداني|فرق|ارسل|توقع|غدا/
const REFERENCE_ID = /\b(ss|fd|tx|inc)-[a-z]{3}-\d/
const OFFICE_WORDS = /\boffices?\b|\bdepartments?\b|\bbranch(es)?\b|مكتب|مكاتب|اداره|ادارات|الادارات|فرع/
const CLUSTER = /\bcluster|\bchronic|\brecurr|\brepeat(ed|ing)? (trip|outage|fault)|\bkeeps? (tripping|failing)|\bsalt|\binsulator|\bcoastal\b|\bflashover|تكرار|متكرر|مزمن|املاح|العوازل|ساحلي/
const IMPACT = /customer.?minutes|\bper (1,?000|thousand) customers|دقائق انقطاع العملاء|لكل الف عميل/
const CUSTOMERS = /\bcustomers? interrupted|\binterrupted customers|\bcustomers? (were |are )?(affected|off|without)|\bstill off\b|العملاء المنقطع|العملاء المتاثر|دون كهرباء/

/** True when the question is about the office layer rather than the reference substations. */
export function isOfficeQuestion(question: string, previous?: ExpertTurnMemory): boolean {
  const q = fold(question)
  if (LIMITS.test(q) || REFERENCE_ID.test(q) || REFERENCE_ASSETS.some((n) => q.includes(n)) || /\b(north riyadh|riyadh north) 247\b/.test(q)) return false
  if (previous?.op?.place && previous.intent === 'compare_options' && parseBudget(question) !== undefined) return true
  const named = findPlaces(question).filter((r) => !(referenceLike(r.key) || (r.level !== 'office' && referenceLike(r.department))) || OFFICE_WORDS.test(q))
  if (named.length) return true
  if (OFFICE_WORDS.test(q) || CLUSTER.test(q) || IMPACT.test(q)) return true
  return !!previous?.op?.place && previous.intent !== 'limit' && has(q, /\b(that office|this office|the office|there|same office)\b|هذا المكتب|ذلك المكتب|هناك/)
}

function parseWin(q: string): Win {
  if (has(q, /\b(12|twelve) months\b|\bthis year\b|\blast year\b|\bpast year\b|\bannual|\byear\b|العام|السنه|12 شهر/)) return lastDays(365)
  if (has(q, /\b(30|thirty) days\b|\bthis month\b|\blast month\b|\bpast month\b|\bmonth\b|الشهر|30 يوم/)) return lastDays(30)
  if (has(q, /\b(7|seven) days\b|\bthis week\b|\bweek\b|الاسبوع/)) return lastDays(7)
  if (has(q, /\byesterday\b|امس|البارحه/)) return YESTERDAY
  return TODAY
}

export function parseOffice(question: string, expertId: string, previous?: ExpertTurnMemory): OfficeParse {
  const q = fold(question)
  let places = findPlaces(question)
  if (!places.length && previous?.op) {
    const ord = [/\b(first|1st)\b|الاول/, /\b(second|2nd)\b|الثاني/, /\b(third|3rd)\b|الثالث/].findIndex((re) => re.test(q))
    const back = has(q, /\b(it|its|there|that office|this office|the office|same office|that one)\b|هناك|فيه|فيها|هذا المكتب|ذلك المكتب/) || (previous.intent === 'compare_options' && parseBudget(question) !== undefined)
    const key = ord >= 0 ? previous.op.ranked?.[ord] : back ? previous.op.place : undefined
    const ref = key ? refFromKey(key) : undefined
    if (ref) places = [ref]
  }
  const win = parseWin(q)
  const by: RankBy = has(q, /customer.?minutes|\bimpact|\blongest|\bduration|دقائق|الاثر|المده/) ? 'minutes' : has(q, /customers|عملاء|العملاء/) || expertId === 'customer' ? 'customers' : 'outages'
  const level: OfficeParse['level'] = has(q, /\bregions?\b|المناطق/) ? 'region' : has(q, /\bdepartments?\b|الادارات|ادارات/) ? 'department' : 'office'
  const base = { places, win, by, level, budgetSarM: parseBudget(question) }
  const isRank = has(q, /\bwhich\b|\btop\b|\bmost\b|\bhighest\b|\bworst\b|\brank|\blist\b|\bleading\b|ترتيب|رتب|اكثر|اعلي|اي (المكاتب|الادارات|المناطق|مكتب|اداره)/)
  if (has(q, /\bbudget\b|\bsar\b|\bcost|\bspend|\binvest|\boptions?\b|\bfix\b|\bworth\b|ميزانيه|تكلفه|تكلف|استثمار|الخيارات|ريال|معالجه/) || (expertId === 'planning' && places.length)) return { ...base, kind: 'options' }
  if (places.length >= 2) return { ...base, kind: 'compare' }
  if (has(q, /\btrend|\bover (the )?(last|past) (12|twelve) months|\bmonth by month|\bby month|\bseason|\bsummer\b|\bchart|\bgraph|اتجاه|شهريا|حسب الشهر|رسم/)) return { ...base, kind: 'trend', win: lastDays(365) }
  if (has(q, /\bcondition\b|\bwash|\bpollution|\bhealth\b|\bstate of\b|حاله|غسيل|تلوث/)) return { ...base, kind: 'condition' }
  if (CLUSTER.test(q) && !isRank && (!places.length || places.some((r) => r.key === 'Al Khobar')))
    return { ...base, kind: 'cluster', places: places.length ? places : [{ level: 'office', key: 'Al Khobar', department: 'Dammam', officeId: officeByName('Al Khobar')!.id }] }
  if (has(q, /\bwhy\b|\bcause|\bwhat (caused|happened)|لماذا|سبب|ماذا حدث/)) return { ...base, kind: places.length ? 'cause' : 'cluster' }
  if (CLUSTER.test(q) && !isRank) return { ...base, kind: 'cluster', places: places.length ? places : [{ level: 'office', key: 'Al Khobar', department: 'Dammam', officeId: officeByName('Al Khobar')!.id }] }
  if (isRank && !places.length) return { ...base, kind: 'rank' }
  if (IMPACT.test(q) || CUSTOMERS.test(q) || (expertId === 'customer' && !places.length)) return { ...base, kind: 'impact' }
  if (places.length) return { ...base, kind: expertId === 'customer' ? 'impact' : expertId === 'asset' ? 'cause' : 'office' }
  return { ...base, kind: 'rank' }
}

const INTENT: Record<OfficeKind, Intent> = {
  office: 'count',
  impact: 'customers',
  cause: 'cause',
  condition: 'asset_detail',
  options: 'compare_options',
  rank: 'rank',
  compare: 'compare',
  cluster: 'cause',
  trend: 'trend',
}
export const classifyOffice = (question: string, expertId: string, previous?: ExpertTurnMemory): Intent => INTENT[parseOffice(question, expertId, previous).kind]

function windowName(D: OpDay, w: Win): Bilingual {
  if (w.from === 0 && w.to === 0) return L(`today to ${formatTime(D.clockMs, 'en')}`, `اليوم حتى ${formatTime(D.clockMs, 'ar')}`)
  if (w.from === 1 && w.to === 1) return L('yesterday', 'أمس')
  return L(`over the last ${w.to + 1} days`, `خلال آخر ${w.to + 1} يوماً`)
}

const impactLine = (p: Place): Bilingual =>
  L(
    `${n0(p.tally.customers)} customers interrupted, ${cmin(p.tally.customerMinutes)} customer-minutes${p.tally.customersOff ? `, ${n0(p.tally.customersOff)} still off` : ''}`,
    `${n0(p.tally.customers)} عميل منقطع، ${cmin(p.tally.customerMinutes)} دقيقة انقطاع للعملاء${p.tally.customersOff ? `، و${n0(p.tally.customersOff)} ما زالوا دون كهرباء` : ''}`,
  )
const plural = (n: number, w: string) => `${n0(n)} ${w}${n === 1 ? '' : 's'}`
const countsLine = (p: Place): Bilingual =>
  L(`${outagesWord(p.tally.outages).en} on ${plural(p.tally.feeders, 'feeder')} across ${plural(p.tally.substations, 'substation')}`, `${outagesWord(p.tally.outages).ar} على ${arN(p.tally.feeders, AR_FEEDER)} في ${arN(p.tally.substations, AR_SUB)}`)

function topCause(p: Place): Bilingual | undefined {
  const mix = causeMix(p.events)
  if (!mix.length) return undefined
  const c = mix[0]
  return L(`${OP_CAUSE_LABEL[c.cause].en} (${pct(c.outages, p.tally.outages)}%)`, `${OP_CAUSE_LABEL[c.cause].ar} (${pct(c.outages, p.tally.outages)}%)`)
}

function facilitiesHit(p: Place): Bilingual[] {
  const feeders = new Set(p.events.map((e) => e.feederId))
  return SNAPSHOT.criticalFacilities.filter((f) => f.feederIds.some((id) => feeders.has(id))).map((f) => f.name)
}

function monthly(D: OpDay, p: Place, cause?: string): AnswerChart {
  const xs: Bilingual[] = []
  const vals: number[] = []
  const ev = p.offices.flatMap((o) => D.byOffice.get(o.id) ?? []).filter((e) => !cause || e.cause === cause)
  for (let m = 11; m >= 0; m--) {
    const now = calendarOf(D.clockMs, 0)
    const y = now.year + Math.floor((now.month - m) / 12)
    const mo = (((now.month - m) % 12) + 12) % 12
    const label = new Date(Date.UTC(y, mo, 15))
    xs.push(L(label.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), label.toLocaleString('ar-SA-u-nu-latn-ca-gregory', { month: 'short', timeZone: 'UTC' })))
    vals.push(ev.filter((e) => { const c = calendarOf(dayStartMs(e.startMs, 0), 0); return c.year === y && c.month === mo }).length)
  }
  return {
    kind: 'bar',
    title: L(`${p.name.en}: ${cause ? 'salt-contamination ' : ''}outages by month`, `${p.name.ar}: ${cause ? 'انقطاعات تلوث العوازل' : 'الانقطاعات'} حسب الشهر`),
    x: xs,
    series: [{ key: 'outages', label: L('Outages', 'الانقطاعات'), values: vals, unit: '' }],
  }
}

interface Built {
  intent: Intent
  conclusion: Bilingual
  points?: Bilingual[]
  metrics?: KeyValue[]
  followUps?: Bilingual[]
  chart?: AnswerChart
  op?: ExpertTurnMemory['op']
  tools: string[]
}

const F = {
  khobar: L('Tell me about Al Khobar', 'أخبرني عن الخبر'),
  north: L('Tell me about Riyadh North', 'أخبرني عن شمال الرياض'),
  compare: L('Compare Al Khobar and Riyadh North', 'قارن الخبر وشمال الرياض'),
  cluster: L('Why does Al Khobar keep tripping?', 'لماذا يتكرر الفصل في الخبر؟'),
  minutes: L('Which offices lost the most customer-minutes today?', 'أي المكاتب سجلت أكثر دقائق انقطاع للعملاء اليوم؟'),
  cost: L('What would it cost to fix Al Khobar?', 'كم تكلفة معالجة الخبر؟'),
  condition: L('What is the condition of the Al Khobar substations?', 'ما حالة محطات الخبر؟'),
  trend: L('Show Al Khobar outages over the last 12 months', 'اعرض انقطاعات الخبر خلال آخر 12 شهراً'),
  rank: L('Which offices had the most outages today?', 'أي المكاتب سجلت أكثر الانقطاعات اليوم؟'),
}

function office(D: OpDay, ref: PlaceRef, w: Win): Built {
  const p = resolve(D, w, ref)
  const m30 = resolve(D, lastDays(30), ref)
  const cause = topCause(m30)
  const ranks = rankedOffices(D, w, 'minutes')
  const pos = p.level === 'office' ? ranks.findIndex((x) => x.offices[0].id === ref.officeId) : -1
  const repeats = repeatFeeders(m30.events)
  const when = windowName(D, w)
  return {
    intent: 'count',
    conclusion: p.tally.outages
      ? L(`${within(p).en} ${when.en}: ${countsLine(p).en}, with ${impactLine(p).en}.`, `${within(p).ar} ${when.ar}: ${countsLine(p).ar}، و${impactLine(p).ar}.`)
      : L(`No outages at ${within(p).en} ${when.en}. It serves ${n0(p.customers)} customers.`, `لا انقطاعات في ${within(p).ar} ${when.ar}. ويخدم ${n0(p.customers)} عميل.`),
    points: [
      L(`It serves ${n0(p.customers)} customers on about ${n0(p.offices.reduce((s, o) => s + o.feeders, 0))} feeders.`, `يخدم ${n0(p.customers)} عميل على نحو ${n0(p.offices.reduce((s, o) => s + o.feeders, 0))} مغذياً.`),
      ...(pos >= 0 ? [L(`By customer-minutes it ranks ${pos + 1} of ${ranks.length} offices with outages ${when.en}.`, `من حيث دقائق انقطاع العملاء يأتي في المرتبة ${pos + 1} من ${arN(ranks.length, AR_OFFICE)} ${when.ar}.`)] : []),
      L(`Last 30 days: ${outagesWord(m30.tally.outages).en}, ${perThousand(m30).toFixed(0)} customer interruptions per 1,000 customers${cause ? `; most often ${cause.en}` : ''}.`, `آخر 30 يوماً: ${outagesWord(m30.tally.outages).ar}، و${perThousand(m30).toFixed(0)} انقطاعاً للعملاء لكل 1,000 عميل${cause ? `؛ وأكثرها ${cause.ar}` : ''}.`),
      ...(repeats.length ? [L(`${repeats.length} feeders tripped three times or more in 30 days, led by ${repeats[0].feederId} (${repeats[0].trips}).`, `${arN(repeats.length, AR_FEEDER)} فُصل كل منها ثلاث مرات أو أكثر خلال 30 يوماً، أكثرها ${repeats[0].feederId} (${repeats[0].trips}).`)] : []),
      ...facilitiesHit(p).map((f) => L(`Critical facility on an affected feeder: ${f.en}.`, `منشأة حيوية على مغذٍ متأثر: ${f.ar}.`)),
    ],
    metrics: [
      { label: L('Outages', 'الانقطاعات'), value: n0(p.tally.outages) },
      { label: L('Customers interrupted', 'العملاء المنقطعون'), value: n0(p.tally.customers), tone: p.tally.customersOff ? 'warning' : 'neutral' },
      { label: L('Customer-minutes', 'دقائق انقطاع العملاء'), value: cmin(p.tally.customerMinutes) },
      { label: L('Still off', 'ما زالوا دون كهرباء'), value: n0(p.tally.customersOff), tone: p.tally.customersOff ? 'critical' : 'neutral' },
    ],
    chart: monthly(D, p),
    followUps: [ref.key === 'Al Khobar' ? F.cluster : L(`Why did ${p.name.en} have outages?`, `ما سبب انقطاعات ${p.name.ar}؟`), ref.key === 'Al Khobar' ? F.compare : L(`Compare ${p.name.en} and Al Khobar`, `قارن ${p.name.ar} والخبر`), L(`What would it cost to fix ${p.name.en}?`, `كم تكلفة معالجة ${p.name.ar}؟`)],
    op: { place: refKey(ref) },
    tools: ['get_office', 'list_outage_events'],
  }
}

function impact(D: OpDay, p: OfficeParse): Built {
  const w = p.win
  const ref = p.places[0]
  const place = ref ? resolve(D, w, ref) : kingdomPlace(D, w)
  const when = windowName(D, w)
  const longest = [...place.events].sort((a, b) => minutesOff(b, D.clockMs) - minutesOff(a, D.clockMs))[0]
  const ranks = rankedOffices(D, w, 'minutes').filter((x) => !ref || place.offices.includes(x.offices[0])).slice(0, 4)
  const fac = facilitiesHit(place)
  return {
    intent: 'customers',
    conclusion: L(`${ref ? within(place).en : 'Nationally'} ${when.en}: ${impactLine(place).en}, across ${outagesWord(place.tally.outages).en}.`, `${ref ? within(place).ar : 'على مستوى المملكة'} ${when.ar}: ${impactLine(place).ar}، عبر ${outagesWord(place.tally.outages).ar}.`),
    points: [
      L(`${perThousand(place).toFixed(1)} customer interruptions per 1,000 customers served.`, `${perThousand(place).toFixed(1)} انقطاع للعملاء لكل 1,000 عميل.`),
      ...(longest ? [L(`Longest: ${longest.feederId} at ${placeName(OFFICE_BY_ID.get(longest.officeId)!.office).en}, ${hm(minutesOff(longest, D.clockMs)).en}${longest.endMs === undefined ? ' and still off' : ''}, ${n0(longest.customers)} customers.`, `الأطول: ${longest.feederId} في ${placeName(OFFICE_BY_ID.get(longest.officeId)!.office).ar}، ${hm(minutesOff(longest, D.clockMs)).ar}${longest.endMs === undefined ? ' وما زال مفصولاً' : ''}، ${n0(longest.customers)} عميل.`)] : []),
      ...(ranks.length > 1 ? [L(`Most customer-minutes: ${listJoin(ranks.map((x) => L(`${x.name.en} (${cmin(x.tally.customerMinutes)})`, `${x.name.ar} (${cmin(x.tally.customerMinutes)})`))).en}.`, `أكثر دقائق انقطاع: ${listJoin(ranks.map((x) => L(`${x.name.en} (${cmin(x.tally.customerMinutes)})`, `${x.name.ar} (${cmin(x.tally.customerMinutes)})`))).ar}.`)] : []),
      fac.length ? L(`Critical facilities on affected feeders: ${listJoin(fac).en}.`, `منشآت حيوية على مغذيات متأثرة: ${listJoin(fac).ar}.`) : L('No critical facility is listed on the affected feeders.', 'لا توجد منشأة حيوية مسجلة على المغذيات المتأثرة.'),
      L('Customer-minutes and interruptions per 1,000 customers are operating measures from these records, not the regulatory SAIDI or SAIFI.', 'دقائق انقطاع العملاء والانقطاعات لكل 1,000 عميل مقاييس تشغيلية من هذه السجلات، وليست مؤشري SAIDI وSAIFI الرسميين.'),
    ],
    metrics: [
      { label: L('Customers interrupted', 'العملاء المنقطعون'), value: n0(place.tally.customers) },
      { label: L('Customer-minutes', 'دقائق انقطاع العملاء'), value: cmin(place.tally.customerMinutes) },
      { label: L('Still off', 'ما زالوا دون كهرباء'), value: n0(place.tally.customersOff), tone: place.tally.customersOff ? 'critical' : 'neutral' },
      { label: L('Feeders still off', 'مغذيات ما زالت مفصولة'), value: n0(place.tally.ongoing) },
    ],
    followUps: [ref ? F.minutes : F.compare, F.north, L('Which offices interrupted the most customers this month?', 'أي المكاتب سجلت أكثر العملاء المنقطعين هذا الشهر؟')],
    op: { place: ref ? refKey(ref) : ranks[0] ? refKey(refOf(ranks[0])) : undefined, ranked: ranks.map((x) => refKey(refOf(x))) },
    tools: ['rank_offices', 'list_outage_events'],
  }
}

function cause(D: OpDay, ref: PlaceRef): Built {
  const today = resolve(D, TODAY, ref)
  const m30 = resolve(D, lastDays(30), ref)
  const year = resolve(D, lastDays(365), ref)
  const mixToday = causeMix(today.events)
  const mix30 = causeMix(m30.events).slice(0, 3)
  const salt = year.events.filter((e) => e.cause === 'salt').length
  const repeats = repeatFeeders(m30.events)
  const lead = mixToday[0] ?? mix30[0]
  return {
    intent: 'cause',
    conclusion: lead
      ? L(
          `${today.tally.outages ? `Today's ${outagesWord(today.tally.outages).en} at ${within(today).en} were mostly ${OP_CAUSE_LABEL[lead.cause].en} (${lead.outages} of ${today.tally.outages}).` : `No outages today at ${within(today).en}; over 30 days the leading cause is ${OP_CAUSE_LABEL[lead.cause].en}.`}`,
          `${today.tally.outages ? `كانت ${outagesWord(today.tally.outages).ar} اليوم في ${within(today).ar} في معظمها بسبب ${OP_CAUSE_LABEL[lead.cause].ar} (${lead.outages} من ${today.tally.outages}).` : `لا انقطاعات اليوم في ${within(today).ar}؛ وخلال 30 يوماً كان السبب الأول ${OP_CAUSE_LABEL[lead.cause].ar}.`}`,
        )
      : L(`No outages are recorded at ${within(today).en} in the last 30 days.`, `لا انقطاعات مسجلة في ${within(today).ar} خلال آخر 30 يوماً.`),
    points: [
      ...(mix30.length ? [L(`Last 30 days: ${listJoin(mix30.map((c) => L(`${OP_CAUSE_LABEL[c.cause].en} ${c.outages}`, `${OP_CAUSE_LABEL[c.cause].ar} ${c.outages}`))).en}.`, `آخر 30 يوماً: ${listJoin(mix30.map((c) => L(`${OP_CAUSE_LABEL[c.cause].ar} ${c.outages}`, `${OP_CAUSE_LABEL[c.cause].ar} ${c.outages}`))).ar}.`)] : []),
      ...(salt ? [L(`${salt} of its ${year.tally.outages} outages in 12 months were salt on insulators, peaking in the humid summer months.`, `${salt} من ${year.tally.outages} انقطاعاً خلال 12 شهراً كانت بسبب الأملاح على العوازل، وتبلغ ذروتها في أشهر الصيف الرطبة.`)] : []),
      ...(repeats.length ? [L(`Repeat feeders in 30 days: ${repeats.slice(0, 3).map((r) => `${r.feederId} (${r.trips})`).join(', ')}.`, `مغذيات متكررة الفصل خلال 30 يوماً: ${repeats.slice(0, 3).map((r) => `${r.feederId} (${r.trips})`).join('، ')}.`)] : []),
      L('Causes are as recorded on each outage; this is an operating pattern, not a failure probability.', 'الأسباب كما سُجلت لكل انقطاع؛ وهذا نمط تشغيلي وليس احتمالاً للعطل.'),
    ],
    metrics: [
      { label: L('Outages, 30 days', 'الانقطاعات، 30 يوماً'), value: n0(m30.tally.outages) },
      { label: L('Salt-related, 12 months', 'مرتبطة بالأملاح، 12 شهراً'), value: n0(salt), tone: salt > 50 ? 'warning' : 'neutral' },
      { label: L('Repeat feeders', 'مغذيات متكررة'), value: n0(repeats.length) },
    ],
    chart: salt ? monthly(D, year, 'salt') : undefined,
    followUps: [L(`What is the condition of the ${today.name.en} substations?`, `ما حالة محطات ${today.name.ar}؟`), L(`What would it cost to fix ${today.name.en}?`, `كم تكلفة معالجة ${today.name.ar}؟`), F.compare],
    op: { place: refKey(ref) },
    tools: ['list_outage_events'],
  }
}

function cluster(D: OpDay, ref: PlaceRef): Built {
  const c = cause(D, ref)
  const today = resolve(D, TODAY, ref)
  const year = resolve(D, lastDays(365), ref)
  const rank = rankedOffices(D, lastDays(365)).findIndex((x) => x.offices[0].id === ref.officeId)
  const salted = today.events.filter((e) => e.cause === 'salt')
  const north = officeByName('Riyadh North')!
  const rn = resolve(D, TODAY, { level: 'office', key: north.office, department: north.department, officeId: north.id })
  return {
    ...c,
    conclusion: salted.length
      ? L(
          `${today.name.en} is a recurring problem, not a one-off. Earlier today ${new Set(salted.map((e) => e.feederId)).size} feeders tripped ${salted.length} times on salt-contaminated insulators across ${new Set(salted.map((e) => e.substationId)).size} substations${rank === 0 ? ', and it has had more outages than any other office over 12 months' : ''}.`,
          `${today.name.ar} مشكلة متكررة وليست حادثة منفردة. في وقت سابق اليوم فُصل ${arN(new Set(salted.map((e) => e.feederId)).size, AR_FEEDER)} ${salted.length} مرة بسبب تلوث العوازل بالأملاح في ${arN(new Set(salted.map((e) => e.substationId)).size, AR_SUB)}${rank === 0 ? '، وسجل أكثر الانقطاعات بين جميع المكاتب خلال 12 شهراً' : ''}.`,
        )
      : c.conclusion,
    points: [
      L(`Over 12 months: ${outagesWord(year.tally.outages).en}, rank ${rank + 1} of all offices.`, `خلال 12 شهراً: ${outagesWord(year.tally.outages).ar}، في المرتبة ${rank + 1} بين جميع المكاتب.`),
      ...(c.points ?? []).slice(0, 3),
      L(
        `By contrast Riyadh North had ${rn.tally.outages} outages today but ${n0(rn.tally.customersOff)} customers are still off there. Al Khobar is the chronic reliability issue; Riyadh North is today's emergency.`,
        `في المقابل سجل شمال الرياض ${outagesWord(rn.tally.outages).ar} اليوم لكن ${n0(rn.tally.customersOff)} عميل ما زالوا دون كهرباء هناك. الخبر مشكلة موثوقية مزمنة، وشمال الرياض حالة اليوم الطارئة.`,
      ),
    ],
    followUps: [F.condition, F.cost, F.trend],
  }
}

function condition(D: OpDay, ref: PlaceRef): Built {
  const p = resolve(D, lastDays(30), ref)
  const officesIn = p.offices.slice(0, 1)
  const subs = officesIn.flatMap((o) => substationConditions(D, o.id)).slice(0, 4)
  const dirty = subs.filter((s) => s.pollution === 'heavy' || s.pollution === 'very heavy')
  return {
    intent: 'asset_detail',
    conclusion: subs.length
      ? L(
          `At ${within(p).en}, ${subs[0].substationId} needs attention first: ${subs[0].trips30} trips in 30 days, ${POLLUTION_LABEL[subs[0].pollution].en} pollution on ${subs[0].insulators} insulators, last washed ${subs[0].daysSinceWash} days ago.`,
          `في ${within(p).ar}، تحتاج ${subs[0].substationId} إلى الاهتمام أولاً: ${subs[0].trips30} فصلاً خلال 30 يوماً، وتلوث ${POLLUTION_LABEL[subs[0].pollution].ar} على عوازل ${subs[0].insulators === 'porcelain' ? 'خزفية' : 'بوليمرية'}، وآخر غسيل قبل ${subs[0].daysSinceWash} يوماً.`,
        )
      : L(`No substation records at ${within(p).en}.`, `لا سجلات محطات في ${within(p).ar}.`),
    points: [
      ...subs.slice(1).map((s) => L(`${s.substationId}: ${s.trips30} trips (${s.saltTrips30} salt), ${POLLUTION_LABEL[s.pollution].en} pollution, washed ${s.daysSinceWash} days ago`, `${s.substationId}: ${s.trips30} فصلاً (${s.saltTrips30} بسبب الأملاح)، تلوث ${POLLUTION_LABEL[s.pollution].ar}، غُسلت قبل ${s.daysSinceWash} يوماً`)),
      L('Ranked by trips in 30 days with pollution and washing as context: an operating priority, not a failure probability.', 'مرتبة حسب عدد الفصل خلال 30 يوماً مع التلوث والغسيل كسياق: أولوية تشغيلية، وليست احتمالاً للعطل.'),
    ],
    metrics: [
      { label: L('Substations shown', 'المحطات المعروضة'), value: n0(subs.length) },
      { label: L('Heavy or very heavy pollution', 'تلوث شديد أو شديد جداً'), value: n0(dirty.length), tone: dirty.length ? 'warning' : 'neutral' },
    ],
    followUps: [L(`What would it cost to fix ${p.name.en}?`, `كم تكلفة معالجة ${p.name.ar}؟`), F.cluster],
    op: { place: refKey(ref) },
    tools: ['get_office'],
  }
}

function options(D: OpDay, ref: PlaceRef | undefined, budget: number): Built {
  const target = ref?.officeId ? ref : { level: 'office' as const, key: 'Al Khobar', department: 'Dammam', officeId: officeByName('Al Khobar')!.id }
  const p = resolve(D, lastDays(365), target)
  const o = officeOptions(D, target.officeId!)
  const best = o.bestWithin(budget)
  const at5 = o.bestWithin(5)
  const at7 = o.bestWithin(7)
  const short = (ids: string[]) => {
    const xs = o.options.filter((x) => ids.includes(x.id)).map((x) => x.short)
    return L(xs.map((x) => x.en).join(' + '), xs.map((x) => x.ar).join(' + '))
  }
  const nameOf = (ids: string[]) => listJoin(o.options.filter((x) => ids.includes(x.id)).map((x) => L(x.name.en.toLowerCase(), x.name.ar)))
  return {
    intent: 'compare_options',
    conclusion: best
      ? L(
          `Within ${sar(budget).en}, the strongest option for ${p.name.en} is ${nameOf(best.ids).en} at ${sar(best.costSarM).en}. On the last 12 months it would have prevented about ${best.avoidedOutages} of ${o.saltOutages12m} salt outages and ${cmin(best.avoidedCustomerMinutes)} customer-minutes.`,
          `ضمن ${sar(budget).ar}، أقوى خيار لـ${p.name.ar} هو ${nameOf(best.ids).ar} بتكلفة ${sar(best.costSarM).ar}. وفق آخر 12 شهراً كان سيمنع نحو ${best.avoidedOutages} من ${o.saltOutages12m} انقطاعاً بسبب الأملاح و${cmin(best.avoidedCustomerMinutes)} دقيقة انقطاع للعملاء.`,
        )
      : L(`No option for ${p.name.en} fits within ${sar(budget).en}.`, `لا يوجد خيار لـ${p.name.ar} ضمن ${sar(budget).ar}.`),
    points: [
      ...o.options.map((x) => L(`${x.name.en}: ${sar(x.costSarM).en} for ${x.scope.en}`, `${x.name.ar}: ${sar(x.costSarM).ar} لـ${x.scope.ar}`)),
      ...(at5 && at7 && at7.avoidedOutages > at5.avoidedOutages
        ? [L(`Moving from SAR 5M to SAR 7M buys ${nameOf(at7.ids).en}: about ${at7.avoidedOutages - at5.avoidedOutages} more outages avoided a year.`, `الانتقال من 5 إلى 7 ملايين ريال يتيح ${nameOf(at7.ids).ar}: نحو ${at7.avoidedOutages - at5.avoidedOutages} انقطاعاً إضافياً يُتجنب سنوياً.`)]
        : []),
      L('Avoided outages are estimated by applying each measure to last year’s salt outages; they are planning figures, not guarantees.', 'الانقطاعات المتجنبة مقدرة بتطبيق كل إجراء على انقطاعات الأملاح في العام الماضي؛ وهي أرقام تخطيطية وليست ضمانات.'),
    ],
    metrics: o.plans.map((pl) => ({ label: short(pl.ids), value: L(`${sar(pl.costSarM).en} · ${pl.avoidedOutages} avoided`, `${sar(pl.costSarM).ar} · ${pl.avoidedOutages} متجنب`) })),
    chart: {
      kind: 'bar',
      title: L(`${p.name.en}: outages avoided a year by option`, `${p.name.ar}: الانقطاعات المتجنبة سنوياً حسب الخيار`),
      x: o.plans.map((pl) => L(`${short(pl.ids).en} (${pl.costSarM.toFixed(1)})`, `${short(pl.ids).ar} (${pl.costSarM.toFixed(1)})`)),
      series: [{ key: 'avoided', label: L('Outages avoided', 'الانقطاعات المتجنبة'), values: o.plans.map((pl) => pl.avoidedOutages), unit: '' }],
    },
    followUps: [L('What if the budget is SAR 7M?', 'ماذا لو كانت الميزانية 7 ملايين ريال؟'), F.condition, F.cluster],
    op: { place: refKey(target) },
    tools: ['get_office'],
  }
}

function rank(D: OpDay, p: OfficeParse): Built {
  const all = p.level === 'region' ? rankedRegions(D, p.win, p.by) : p.level === 'department' ? rankedDepartments(D, p.win, p.by) : rankedOffices(D, p.win, p.by)
  const list = all.slice(0, 5)
  const when = windowName(D, p.win)
  const metric = p.by === 'minutes' ? L('customer-minutes', 'دقائق انقطاع العملاء') : p.by === 'customers' ? L('customers interrupted', 'العملاء المنقطعين') : L('outages', 'الانقطاعات')
  const val = (x: Place) => (p.by === 'minutes' ? cmin(x.tally.customerMinutes) : p.by === 'customers' ? n0(x.tally.customers) : n0(x.tally.outages))
  const byCount = rankedOffices(D, p.win)[0]
  const lead = list[0]
  return {
    intent: 'rank',
    conclusion: lead
      ? L(`By ${metric.en} ${when.en}, ${lead.name.en} leads with ${val(lead)}${list.length > 1 ? `, then ${listJoin(list.slice(1, 4).map((x) => L(`${x.name.en} ${val(x)}`, `${x.name.ar} ${val(x)}`))).en}` : ''}.`, `حسب ${metric.ar} ${when.ar}، يتصدر ${lead.name.ar} بـ ${val(lead)}${list.length > 1 ? `، ثم ${listJoin(list.slice(1, 4).map((x) => L(`${x.name.en} ${val(x)}`, `${x.name.ar} ${val(x)}`))).ar}` : ''}.`)
      : L(`No outages ${when.en}.`, `لا انقطاعات ${when.ar}.`),
    points: [
      ...list.map((x, i) => L(`${i + 1}. ${within(x).en}: ${countsLine(x).en}; ${impactLine(x).en}`, `${i + 1}. ${within(x).ar}: ${countsLine(x).ar}؛ ${impactLine(x).ar}`)),
      ...(p.by !== 'outages' && byCount && lead && byCount.key !== lead.key ? [L(`By count alone ${byCount.name.en} would lead, with ${byCount.tally.outages} outages.`, `لو رُتبت حسب العدد وحده لتصدر ${byCount.name.ar} بـ ${byCount.tally.outages} انقطاعاً.`)] : []),
    ],
    metrics: [
      { label: L('Outages', 'الانقطاعات'), value: n0(kingdomPlace(D, p.win).tally.outages) },
      { label: L('Customer-minutes', 'دقائق انقطاع العملاء'), value: cmin(kingdomPlace(D, p.win).tally.customerMinutes) },
    ],
    followUps: [lead ? L(`Tell me about ${lead.name.en}`, `أخبرني عن ${lead.name.ar}`) : F.khobar, p.by === 'outages' ? F.minutes : F.rank, F.cluster],
    op: { ranked: list.map((x) => refKey(refOf(x))), place: lead ? refKey(refOf(lead)) : undefined },
    tools: ['rank_offices'],
  }
}

function compare(D: OpDay, p: OfficeParse): Built {
  const [a, b] = p.places.slice(0, 2).map((r) => resolve(D, p.win, r))
  const [a30, b30] = p.places.slice(0, 2).map((r) => resolve(D, lastDays(30), r))
  const when = windowName(D, p.win)
  const more = a.tally.outages >= b.tally.outages ? [a, b] : [b, a]
  const worse = a.tally.customerMinutes >= b.tally.customerMinutes ? [a, b] : [b, a]
  return {
    intent: 'compare',
    conclusion:
      more[0].key !== worse[0].key
        ? L(
            `${more[0].name.en} had more outages ${when.en} (${more[0].tally.outages} against ${more[1].tally.outages}), but ${worse[0].name.en} cost customers more: ${cmin(worse[0].tally.customerMinutes)} customer-minutes against ${cmin(worse[1].tally.customerMinutes)}${worse[0].tally.customersOff ? `, with ${n0(worse[0].tally.customersOff)} still off` : ''}.`,
            `سجل ${more[0].name.ar} انقطاعات أكثر ${when.ar} (${more[0].tally.outages} مقابل ${more[1].tally.outages})، لكن أثر ${worse[0].name.ar} على العملاء أكبر: ${cmin(worse[0].tally.customerMinutes)} دقيقة انقطاع مقابل ${cmin(worse[1].tally.customerMinutes)}${worse[0].tally.customersOff ? `، و${n0(worse[0].tally.customersOff)} ما زالوا دون كهرباء` : ''}.`,
          )
        : L(`${more[0].name.en} had both more outages and more customer-minutes ${when.en}.`, `سجل ${more[0].name.ar} انقطاعات ودقائق انقطاع أكثر ${when.ar}.`),
    points: [
      L(`${within(a).en}: ${countsLine(a).en}; ${impactLine(a).en}`, `${within(a).ar}: ${countsLine(a).ar}؛ ${impactLine(a).ar}`),
      L(`${within(b).en}: ${countsLine(b).en}; ${impactLine(b).en}`, `${within(b).ar}: ${countsLine(b).ar}؛ ${impactLine(b).ar}`),
      L(`Last 30 days: ${a.name.en} ${a30.tally.outages} outages (${perThousand(a30).toFixed(0)} customer interruptions per 1,000 customers), ${b.name.en} ${b30.tally.outages} (${perThousand(b30).toFixed(0)}).`, `آخر 30 يوماً: ${a.name.ar} ${a30.tally.outages} انقطاعاً (${perThousand(a30).toFixed(0)} انقطاعاً للعملاء لكل 1,000 عميل)، و${b.name.ar} ${b30.tally.outages} (${perThousand(b30).toFixed(0)}).`),
      ...[...facilitiesHit(a), ...facilitiesHit(b)].map((f) => L(`Critical facility affected: ${f.en}.`, `منشأة حيوية متأثرة: ${f.ar}.`)),
    ],
    metrics: [a, b].flatMap((x) => [
      { label: L(`${x.name.en} outages`, `انقطاعات ${x.name.ar}`), value: n0(x.tally.outages) },
      { label: L(`${x.name.en} customer-minutes`, `دقائق ${x.name.ar}`), value: cmin(x.tally.customerMinutes) },
    ]),
    followUps: [F.cluster, L(`Tell me about ${worse[0].name.en}`, `أخبرني عن ${worse[0].name.ar}`), F.cost],
    op: { ranked: [worse[0], worse[1]].map((x) => refKey(refOf(x))), place: refKey(refOf(worse[0])) },
    tools: ['get_office', 'get_office'],
  }
}

function trend(D: OpDay, ref: PlaceRef | undefined): Built {
  const p = ref ? resolve(D, lastDays(365), ref) : kingdomPlace(D, lastDays(365))
  const chart = monthly(D, p)
  const vals = chart.series[0].values.map((v) => v ?? 0)
  const peak = vals.indexOf(Math.max(...vals))
  const low = vals.indexOf(Math.min(...vals))
  return {
    intent: 'trend',
    conclusion: L(
      `${p.name.en} had ${outagesWord(p.tally.outages).en} over the last 12 months, peaking in ${chart.x[peak].en} (${vals[peak]}) and lowest in ${chart.x[low].en} (${vals[low]}).`,
      `سجل ${p.name.ar} ${outagesWord(p.tally.outages).ar} خلال آخر 12 شهراً، بذروة في ${chart.x[peak].ar} (${vals[peak]}) وأدنى مستوى في ${chart.x[low].ar} (${vals[low]}).`,
    ),
    points: [L(`${n0(p.tally.customers)} customers interrupted and ${cmin(p.tally.customerMinutes)} customer-minutes over the year.`, `${n0(p.tally.customers)} عميل منقطع و${cmin(p.tally.customerMinutes)} دقيقة انقطاع للعملاء خلال العام.`), L('History, not a forecast. Mei, our Demand Forecasting Expert, is available on request for forward views.', 'هذا سجل تاريخي وليس توقعاً. مي، خبيرة توقع الطلب، متاحة عند الطلب للنظرة المستقبلية.')],
    metrics: [{ label: L('Outages, 12 months', 'الانقطاعات، 12 شهراً'), value: n0(p.tally.outages) }],
    chart,
    followUps: [F.cluster, F.cost],
    op: ref ? { place: refKey(ref) } : undefined,
    tools: ['list_outage_events'],
  }
}

export function answerOffice(req: ExpertRequest): ExpertAnswer {
  const D = opDay(req.context.clockMs)
  const p = parseOffice(req.question, req.expertId ?? 'grid', req.previous)
  const ref = p.places[0]
  const b: Built =
    p.kind === 'options'
      ? options(D, ref, p.budgetSarM ?? req.context.budgetSarM)
      : p.kind === 'compare'
        ? compare(D, p)
        : p.kind === 'trend'
          ? trend(D, ref)
          : p.kind === 'cluster'
            ? cluster(D, ref ?? { level: 'office', key: 'Al Khobar', department: 'Dammam', officeId: officeByName('Al Khobar')!.id })
            : p.kind === 'cause' && ref
              ? cause(D, ref)
              : p.kind === 'condition' && ref
                ? condition(D, ref)
                : p.kind === 'impact'
                  ? impact(D, p)
                  : p.kind === 'office' && ref
                    ? office(D, ref, p.win)
                    : rank(D, p)
  const follow = (b.followUps ?? []).filter((f) => fold(f.en) !== fold(req.question) && fold(f.ar) !== fold(req.question))
  return {
    intent: b.intent,
    conclusion: b.conclusion,
    points: b.points ?? [],
    metrics: b.metrics ?? [],
    actions: [],
    chart: b.chart,
    basis: L(`Outage records, customers and assets · to ${formatTime(D.clockMs, 'en')}`, `سجلات الانقطاع والعملاء والأصول · حتى ${formatTime(D.clockMs, 'ar')}`),
    memory: { intent: b.intent, op: b.op ?? req.previous?.op },
    source: 'local',
    layer: 'office',
    followUps: follow,
    howIKnow: {
      specialists: [],
      tools: [...new Set(b.tools)],
      evidence: [],
      notes: [L('Every outage with its office, feeder, start, duration, customers and recorded cause; twelve months of history.', 'كل انقطاع بمكتبه ومغذيه وبدايته ومدته وعملائه وسببه المسجل؛ مع اثني عشر شهراً من السجل.')],
    },
  }
}

/** One line on the chronic cluster, added to the national concern answer. */
export function clusterPoint(clockMs: number): Bilingual | undefined {
  const D = opDay(clockMs)
  const top = rankedOffices(D, TODAY)[0]
  if (!top) return undefined
  const salt = top.events.filter((e) => e.cause === 'salt')
  if (salt.length < 5) return undefined
  const grid = Object.keys(OFFICE_SIGNAL).find((id) => OFFICE_SIGNAL[id] === top.key && substationCondition(id, clockMs).repeatTrips)
  const gridName = grid ? IDX.substation.get(grid)!.name : undefined
  return L(
    `Separately, ${top.name.en} had ${top.tally.outages} outages today, the most of any office: ${new Set(salt.map((e) => e.feederId)).size} feeders tripped ${salt.length} times on salt-contaminated insulators earlier today, all restored.${gridName ? ` Its grid substation, ${gridName.en}, is flagged elevated for it.` : ''} It is a recurring problem worth a programme, not today's emergency.`,
    `وبشكل منفصل، سجل ${top.name.ar} ${outagesWord(top.tally.outages).ar} اليوم، وهو الأعلى بين المكاتب: فُصل ${arN(new Set(salt.map((e) => e.feederId)).size, AR_FEEDER)} ${salt.length} مرة بسبب تلوث العوازل بالأملاح في وقت سابق اليوم وأعيدت جميعها.${gridName ? ` ومحطة النقل ${gridName.ar} مصنفة مرتفعة بسبب ذلك.` : ''} إنها مشكلة متكررة تستحق برنامجاً، وليست حالة اليوم الطارئة.`,
  )
}


/** Office-layer questions offered alongside each expert's own starters. */
export const OFFICE_STARTERS: Record<string, Bilingual[]> = {
  grid: [F.compare, F.cluster],
  asset: [F.cluster, F.condition],
  customer: [F.minutes, L('How many customers are still off in Riyadh North?', 'كم عميلاً ما زال دون كهرباء في شمال الرياض؟')],
  planning: [F.cost],
}
