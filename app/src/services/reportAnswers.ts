import { REPORT, TODAY, YESTERDAY, kingdomPlace, opDay, rankedDepartments, rankedOffices, rankedRegions, type OpDay, type Place, type Win } from '../data/synthetic/day'
import { placeName } from '../data/synthetic/org'
import { dayStartMs } from '../domain/history'
import { formatShortDate, formatTime } from '../domain/time'
import type { Bilingual, KeyValue } from '../domain/types'
import type { ExpertAnswer, ExpertRequest, ExpertTurnMemory, Intent } from './expert'
import { fold, parseSlots } from './nlu'
import { findPlaces, refFromKey, refKey, refOf, resolve, type PlaceRef } from './officePlaces'

/**
 * Answers on Today's report: outages, substations and feeders per office for yesterday and today.
 * Anything the table does not hold is a limit, never an estimate.
 */

const L = (en: string, ar: string): Bilingual => ({ en, ar })
export const n0 = (v: number) => v.toLocaleString('en-US')
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
/** Arabic count agreement: one, two, three to ten, eleven and above. */
export const arN = (n: number, [one, two, few, many]: [string, string, string, string]) =>
  n === 1 ? `${one} واحد` : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n0(n)} ${few}` : `${n0(n)} ${many}`
export const AR_OFFICE: [string, string, string, string] = ['مكتب', 'مكتبان', 'مكاتب', 'مكتباً']
export const AR_SUB: [string, string, string, string] = ['محطة', 'محطتان', 'محطات', 'محطة']
export const AR_FEEDER: [string, string, string, string] = ['مغذٍ', 'مغذيان', 'مغذيات', 'مغذياً']
export const AR_OUTAGE: [string, string, string, string] = ['انقطاع', 'انقطاعان', 'انقطاعات', 'انقطاعاً']
export const outagesWord = (n: number) => L(`${n0(n)} outage${n === 1 ? '' : 's'}`, arN(n, AR_OUTAGE))
export const listJoin = (xs: Bilingual[]): Bilingual =>
  xs.length <= 1 ? (xs[0] ?? L('', '')) : L(`${xs.slice(0, -1).map((x) => x.en).join(', ')} and ${xs[xs.length - 1].en}`, `${xs.slice(0, -1).map((x) => x.ar).join('، ')} و${xs[xs.length - 1].ar}`)
export const within = (p: Place): Bilingual => {
  const parents = p.parents.filter((x) => x !== p.key).slice(0, 2).map(placeName)
  return parents.length ? L(`${p.name.en} (${parents.map((x) => x.en).join(', ')})`, `${p.name.ar} (${parents.map((x) => x.ar).join('، ')})`) : p.name
}

/** "yesterday (14 Nov)", "today to 11:20", "yesterday and today to 11:20" */
export function windowLabel(D: OpDay, w: Win): Bilingual {
  const y = formatShortDate(dayStartMs(D.clockMs, 1), 'en')
  const yAr = formatShortDate(dayStartMs(D.clockMs, 1), 'ar')
  const t = formatTime(D.clockMs, 'en')
  const tAr = formatTime(D.clockMs, 'ar')
  if (w.from === 1 && w.to === 1) return L(`yesterday (${y})`, `أمس (${yAr})`)
  if (w.from === 0 && w.to === 0) return L(`today to ${t}`, `اليوم حتى ${tAr}`)
  return L(`yesterday and today to ${t}`, `أمس واليوم حتى ${tAr}`)
}

export type ReportKind = 'concern' | 'rank' | 'detail' | 'outages' | 'compare' | 'limit' | 'unknown'
export type ReportLimit = 'customers' | 'reliability' | 'failure' | 'window' | 'forecast' | 'cause' | 'crews' | 'asset' | 'budget' | 'outside'

export interface ReportParse {
  kind: ReportKind
  limit?: ReportLimit
  places: PlaceRef[]
  /** Rank only inside this region or department. */
  scope?: PlaceRef
  win: Win
  level: 'office' | 'department' | 'region'
  top: number
  ascending: boolean
}

const has = (q: string, re: RegExp) => re.test(q)
const ORDINALS: [RegExp, number][] = [
  [/\b(first|1st|top one)\b|الاول/, 0],
  [/\b(second|2nd)\b|الثاني/, 1],
  [/\b(third|3rd)\b|الثالث/, 2],
  [/\b(fourth|4th)\b|الرابع/, 3],
  [/\b(fifth|5th)\b|الخامس/, 4],
]

function parseWindow(q: string): { win?: Win; outside?: boolean } {
  const y = has(q, /\byesterday\b|امس|البارحه/)
  const t = has(q, /\btoday\b|\bthis morning\b|\bso far\b|اليوم|هذا الصباح/)
  if (y && t) return { win: REPORT }
  if (y) return { win: YESTERDAY }
  if (t) return { win: TODAY }
  if (
    has(
      q,
      /\b(january|february|march|april|june|july|august|september|october|november|december)\b|\b(last|past|previous|this) (week|month|year|quarter|summer|winter|season)\b|\b(last|past) \d+ (days|weeks|months|years)\b|\b(12|twelve) months\b|\byear on year\b|\byoy\b|\bsince\b|\bhistor|\bover time\b|\btrend|\brecurr|\brepeat(ed|ing)?\b|\bchronic\b|\bsummer\b|\bwinter\b|الشهر الماضي|الاسبوع الماضي|العام الماضي|السنه الماضيه|هذا الشهر|هذا العام|الصيف|الشتاء|منذ|اتجاه|تاريخي|متكرر/,
    )
  )
    return { outside: true }
  return {}
}

function parseLimit(q: string, raw: string, clockMs: number): ReportLimit | undefined {
  const oos = parseSlots(raw, clockMs).outOfScope
  if (oos === 'crews') return 'crews'
  if (has(q, /\bsaidi\b|\bsaifi\b|\bcaidi\b|reliability ind|مؤشر(ات)? الموثوقيه|مؤشر الاعتماديه/) || oos === 'reliability_index') return 'reliability'
  if (
    has(
      q,
      /\bcustomers?\b|people|homes|households|connections|meters|customer.?minutes|\bhospital|critical (facilit|load|site)|عملاء|العملاء|المشتركين|المتاثرين|انقطعت عنهم|بدون كهرباء|مستشفي|المنشات الحيويه/,
    )
  )
    return 'customers'
  if (has(q, /\bprobabilit|\blikel(y|ihood)\b.*\b(fail|break|trip|outage)|\bchance\b.*\b(fail|outage)|\bpredict|\bwill (fail|break|trip)|\bgoing to (fail|break|trip)|\bnext to fail\b|\bfailure (score|model|risk|rate|prediction)|\brisk score\b|احتمال|تنبؤ|يتنبا|سيتعطل|ستتعطل|معرض(ه)? للعطل/)) return 'failure'
  if (oos === 'forecast' || has(q, /\btomorrow\b|\bnext (week|month|year|summer)\b|\bforecast|غدا|الاسبوع القادم|الشهر القادم|توقع/)) return 'forecast'
  if (has(q, /\bwhy\b|\bcause|\bduration\b|\bhow long\b|\brestor|\bback on\b|\bstill off\b|\bsalt\b|لماذا|سبب|مده الانقطاع|كم استمر|متي تعود|استعاده|عوده الخدمه|املاح/)) return 'cause'
  if (has(q, /\btransformer|\bhealth index\b|\bdga\b|\btop.?oil\b|\bloading\b|\bcondition\b|\binsulator|\bwash|محول|مؤشر الصحه|حاله الاصول|تحميل|العوازل|غسيل/)) return 'asset'
  if (has(q, /\bbudget\b|\bsar\b|\bspend|\binvest|\bcapex\b|\bopex\b|\bcost\b|\boptions?\b|\bfix\b|ميزانيه|الميزانيه|استثمار|تكلفه|الخيارات|ريال/)) return 'budget'
  if (oos === 'weather' || oos === 'billing' || oos === 'unrelated') return 'outside'
  return undefined
}

export function parseReport(question: string, clockMs: number, previous?: ExpertTurnMemory, focus?: PlaceRef): ReportParse {
  const q = fold(question)
  let places = findPlaces(question)
  const { win, outside } = parseWindow(q)
  const level: ReportParse['level'] = has(q, /\bregions?\b|المناطق|مناطق/) && !places.some((p) => p.level === 'region') ? 'region' : has(q, /\bdepartments?\b|اداره|ادارات|الادارات/) ? 'department' : 'office'
  const topM = /\btop (\d+)\b|اعلي (\d+)|اكثر (\d+)/.exec(q)
  const top = Math.min(10, Math.max(1, Number(topM?.[1] ?? topM?.[2] ?? topM?.[3] ?? 5)))
  const ascending = has(q, /\b(fewest|least|lowest)\b|الاقل|اقل/)
  const base = { places, win: win ?? REPORT, level, top, ascending }
  const limit = parseLimit(q, question, clockMs) ?? (outside ? 'window' : undefined)
  if (limit) return { ...base, kind: 'limit', limit }

  if (!places.length && previous?.op) {
    const ord = ORDINALS.find(([re]) => re.test(q))
    const picked = ord && previous.op.ranked?.[ord[1]]
    const ref = picked ? refFromKey(picked) : previous.op.place && has(q, /\b(it|there|that office|this office|that one|the office|same)\b|هناك|فيه|فيها|هذا المكتب|نفس/) ? refFromKey(previous.op.place) : undefined
    if (ref) places = [ref]
    base.places = places
  }

  const isRank = has(q, /\bwhich\b|\btop\b|\bmost\b|\bhighest\b|\bworst\b|\brank|\blist\b|\bleading\b|\bfewest\b|\bleast\b|ترتيب|رتب|اكثر|اعلي|الاقل|اي (المكاتب|الادارات|المناطق|مكتب|اداره|منطقه)/)
  const isConcern = has(q, /concern|worr|\bpriorit|should i (know|look|focus|watch)|what('?s| is) (happening|going on)|situation|stand(s)? out|biggest (issue|problem|risk)|need(s)? attention|\bwatch\b|اقلق|القلق|الاولويه|الاولويات|الوضع|ماذا يحدث|يجب ان اعرف|انتباه|يلفت/)
  const area = (r?: PlaceRef) => (r && (r.level === 'region' || r.level === 'department' || r.level === 'mainOffice') ? r : undefined)
  if (isRank && places.length === 1 && area(places[0])) return { ...base, places: [], scope: places[0], kind: 'rank' }
  if (places.length >= 2) return { ...base, kind: 'compare' }
  if (isRank && !places.length) return { ...base, scope: base.level === 'region' ? undefined : (area(focus) ?? (focus?.level === 'office' && focus.department ? { level: 'department', key: focus.department } : undefined)), kind: 'rank' }
  if (isConcern && !places.length) return { ...base, kind: 'concern' }
  if (places.length) return { ...base, kind: 'detail' }
  if ((has(q, /how many|number of|total|كم|عدد/) || win) && focus) return { ...base, places: [focus], kind: 'detail' }
  if (has(q, /how many|number of|total|كم|عدد/) || win) return { ...base, kind: 'outages' }
  if (isRank) return { ...base, kind: 'rank' }
  return { ...base, kind: 'unknown' }
}

const INTENT: Record<ReportKind, Intent> = { concern: 'concern_now', rank: 'rank', detail: 'count', outages: 'count', compare: 'compare', limit: 'limit', unknown: 'unknown' }

/** The shared intent, so the team and handoff rules apply to report questions too. */
export const classifyReport = (question: string, clockMs: number, previous?: ExpertTurnMemory, focus?: PlaceRef): Intent => INTENT[parseReport(question, clockMs, previous, focus).kind]

export const Q = {
  concern: L('What should I be concerned about?', 'بماذا يجب أن أقلق؟'),
  rank: L('Which offices had the most outages?', 'أي المكاتب سجلت أكثر الانقطاعات؟'),
  compare: L('Compare Al Khobar and Riyadh North', 'قارن الخبر وشمال الرياض'),
  khobar: L('Tell me about Al Khobar', 'أخبرني عن الخبر'),
  today: L('How many outages today?', 'كم انقطاعاً اليوم؟'),
  yesterday: L('How many outages yesterday?', 'كم انقطاعاً أمس؟'),
  departments: L('Which departments had the most outages?', 'أي الإدارات سجلت أكثر الانقطاعات؟'),
  regions: L('Rank the regions by outages', 'رتب المناطق حسب الانقطاعات'),
  customers: L('How many customers were interrupted?', 'كم عدد العملاء المتأثرين؟'),
  why: L('Why did Al Khobar have so many outages?', 'لماذا كثرت الانقطاعات في الخبر؟'),
  failure: L('Which asset is most likely to fail?', 'أي أصل هو الأكثر احتمالاً للعطل؟'),
  budget: L('What would it cost to fix Al Khobar?', 'كم تكلفة معالجة الخبر؟'),
}

const EXPERTS_HINT: Record<ReportLimit, Bilingual | undefined> = {
  customers: L('With Digital Experts, Omar answers this from the outage records: customers interrupted, customer-minutes and critical facilities.', 'مع الخبراء الرقميين، يجيب عمر عن هذا من سجلات الانقطاع: العملاء المنقطعون ودقائق انقطاع العملاء والمنشآت الحيوية.'),
  reliability: undefined,
  failure: undefined,
  window: L('With Digital Experts, the same outages are read against twelve months of history.', 'مع الخبراء الرقميين، تُقرأ الانقطاعات نفسها مقابل اثني عشر شهراً من السجل.'),
  forecast: undefined,
  cause: L('With Digital Experts, Noura reads the cause, duration and restoration of each outage.', 'مع الخبراء الرقميين، تقرأ نورة سبب كل انقطاع ومدته وعودة الخدمة.'),
  crews: undefined,
  asset: L('With Digital Experts, Noura reads insulator pollution, washing and repeat trips for each substation.', 'مع الخبراء الرقميين، تقرأ نورة تلوث العوازل والغسيل وتكرار الفصل لكل محطة.'),
  budget: L('With Digital Experts, Sarah prices the options against the outages they would have prevented.', 'مع الخبراء الرقميين، تسعّر سارة الخيارات مقابل الانقطاعات التي كانت ستمنعها.'),
  outside: undefined,
}

const LIMIT_TEXT: Record<ReportLimit, { why: Bilingual; nearest: Bilingual[] }> = {
  customers: {
    why: L(
      'This report only counts outages, substations and feeders per office. It does not say how many customers each outage interrupted or for how long, so I will not put a number on it.',
      'يحصي هذا التقرير الانقطاعات والمحطات والمغذيات لكل مكتب فقط. ولا يذكر عدد العملاء الذين انقطعت عنهم الخدمة في كل انقطاع أو مدته، لذلك لن أضع رقماً لذلك.',
    ),
    nearest: [Q.rank, Q.khobar],
  },
  reliability: {
    why: L(
      'I do not report SAIDI or SAIFI. Both need customers interrupted and durations from the official records, and this report only counts outages.',
      'لا أقدم مؤشري SAIDI وSAIFI. فكلاهما يحتاج إلى عدد العملاء المنقطعين والمدد من السجلات الرسمية، وهذا التقرير يحصي الانقطاعات فقط.',
    ),
    nearest: [Q.compare, Q.today],
  },
  failure: {
    why: L(
      'I cannot give a failure probability. This report only counts outages for two days, with no asset condition or confirmed failure history, so any probability would be invented.',
      'لا يمكنني تقديم احتمال للعطل. يحصي هذا التقرير انقطاعات يومين فقط، دون حالة للأصول أو سجل مؤكد للأعطال، وأي احتمال سيكون مختلقاً.',
    ),
    nearest: [Q.concern, Q.rank],
  },
  window: {
    why: L('This report only counts outages for yesterday and today, so I cannot answer for any other period or show a trend.', 'يحصي هذا التقرير انقطاعات أمس واليوم فقط، لذلك لا يمكنني الإجابة عن فترة أخرى أو عرض اتجاه.'),
    nearest: [Q.yesterday, Q.today],
  },
  forecast: {
    why: L('I do not forecast. This report only counts outages for yesterday and today. Mei, our Demand Forecasting Expert, is available on request.', 'لا أقدم توقعات. يحصي هذا التقرير انقطاعات أمس واليوم فقط. مي، خبيرة توقع الطلب، متاحة عند الطلب.'),
    nearest: [Q.concern, Q.today],
  },
  cause: {
    why: L('This report only counts outages, substations and feeders. It has no cause, duration or restoration time for any outage.', 'يحصي هذا التقرير الانقطاعات والمحطات والمغذيات فقط، ولا يتضمن سبب أي انقطاع أو مدته أو وقت عودة الخدمة.'),
    nearest: [Q.rank, Q.compare],
  },
  crews: {
    why: L('I have no crew, dispatch or work-order data, and I cannot send anyone. Field coordination needs Khalid, our Field Operations Expert, available on request.', 'لا تتوفر لدي بيانات الفرق أو الإرسال أو أوامر العمل، ولا يمكنني إرسال أحد. يحتاج التنسيق الميداني إلى خالد، خبير العمليات الميدانية، المتاح عند الطلب.'),
    nearest: [Q.concern, Q.rank],
  },
  asset: {
    why: L('This report only counts outages. It carries no asset condition: no transformer loading, insulator state or health index.', 'يحصي هذا التقرير الانقطاعات فقط، ولا يتضمن حالة الأصول: لا تحميل للمحولات ولا حالة للعوازل ولا مؤشر صحة.'),
    nearest: [Q.rank, Q.khobar],
  },
  budget: {
    why: L('This report only counts outages. It carries no costs or options, so I will not put a priced plan in front of you from it.', 'يحصي هذا التقرير الانقطاعات فقط، ولا يتضمن تكاليف أو خيارات، لذلك لن أعرض عليك خطة مسعّرة بناءً عليه.'),
    nearest: [Q.departments, Q.concern],
  },
  outside: {
    why: L('That is outside this report, which counts outages, substations and feeders per office for yesterday and today.', 'هذا خارج هذا التقرير، الذي يحصي الانقطاعات والمحطات والمغذيات لكل مكتب لأمس واليوم.'),
    nearest: [Q.concern, Q.today],
  },
}

interface Built {
  intent: Intent
  conclusion: Bilingual
  points?: Bilingual[]
  metrics?: KeyValue[]
  followUps?: Bilingual[]
  op?: ExpertTurnMemory['op']
  focus?: string
}

const countsLine = (p: Place): Bilingual =>
  L(
    `${outagesWord(p.tally.outages).en} on ${p.tally.feeders} feeder${p.tally.feeders === 1 ? '' : 's'} across ${p.tally.substations} substation${p.tally.substations === 1 ? '' : 's'}`,
    `${outagesWord(p.tally.outages).ar} على ${arN(p.tally.feeders, AR_FEEDER)} في ${arN(p.tally.substations, AR_SUB)}`,
  )

function concern(D: OpDay): Built {
  const today = rankedOffices(D, TODAY)
  const top = today[0]
  const K = kingdomPlace(D, TODAY).tally
  const Y = kingdomPlace(D, YESTERDAY).tally
  const next = today.slice(1, 4)
  return {
    intent: 'concern_now',
    conclusion: L(
      `By count, ${top.name.en} leads today with ${countsLine(top).en}, ${pct(top.tally.outages, K.outages)}% of the ${K.outages} outages so far.`,
      `من حيث العدد، يتصدر ${top.name.ar} اليوم بـ ${countsLine(top).ar}، أي ${pct(top.tally.outages, K.outages)}% من ${K.outages} انقطاعاً حتى الآن.`,
    ),
    points: [
      L(`Next: ${listJoin(next.map((x) => L(`${x.name.en} (${x.tally.outages})`, `${x.name.ar} (${x.tally.outages})`))).en}.`, `يليه: ${listJoin(next.map((x) => L(`${x.name.en} (${x.tally.outages})`, `${x.name.ar} (${x.tally.outages})`))).ar}.`),
      L(`Yesterday there were ${Y.outages} outages nationally.`, `سُجل أمس ${arN(Y.outages, AR_OUTAGE)} على مستوى المملكة.`),
      L('This report ranks by how many outages, not by how many customers they interrupted or for how long.', 'هذا التقرير يرتب حسب عدد الانقطاعات، لا حسب عدد العملاء المتأثرين أو مدة الانقطاع.'),
    ],
    metrics: [
      { label: L('Outages today', 'انقطاعات اليوم'), value: n0(K.outages) },
      { label: L(`${top.name.en} today`, `${top.name.ar} اليوم`), value: n0(top.tally.outages), tone: 'warning' },
      { label: L('Outages yesterday', 'انقطاعات أمس'), value: n0(Y.outages) },
    ],
    followUps: [Q.customers, Q.why, Q.rank, Q.compare],
    op: { place: refKey(refOf(top)), ranked: today.map((p) => refKey(refOf(p))) },
  }
}

function rank(D: OpDay, p: ReportParse): Built {
  const area = p.scope ? resolve(D, p.win, p.scope) : undefined
  const level = area && p.level === 'region' ? 'department' : p.level
  const ranked = level === 'region' ? rankedRegions(D, p.win) : level === 'department' ? rankedDepartments(D, p.win) : rankedOffices(D, p.win)
  const all = area ? ranked.filter((x) => x.offices.every((o) => area.offices.includes(o))) : ranked
  const list = (p.ascending ? [...all].reverse() : all).slice(0, p.top)
  const lead = list[0]
  const scoped = area ? L(`, in ${area.name.en}`, ` في ${area.name.ar}`) : L('', '')
  const when = L(`${windowLabel(D, p.win).en}${scoped.en}`, `${windowLabel(D, p.win).ar}${scoped.ar}`)
  const what = L(level === 'region' ? 'region' : level === 'department' ? 'department' : 'office', level === 'region' ? 'المناطق' : level === 'department' ? 'الإدارات' : 'المكاتب')
  return {
    intent: 'rank',
    conclusion: lead
      ? L(
          `By outages ${when.en}, ${p.ascending ? 'the fewest are at' : `the leading ${what.en} is`} ${lead.name.en} with ${lead.tally.outages}${list.length > 1 ? `, then ${listJoin(list.slice(1, 4).map((x) => L(`${x.name.en} ${x.tally.outages}`, `${x.name.ar} ${x.tally.outages}`))).en}` : ''}.`,
          `بترتيب ${what.ar} حسب الانقطاعات ${when.ar}، ${p.ascending ? 'الأقل هو' : 'يتصدر'} ${lead.name.ar} بـ ${lead.tally.outages}${list.length > 1 ? `، ثم ${listJoin(list.slice(1, 4).map((x) => L(`${x.name.en} ${x.tally.outages}`, `${x.name.ar} ${x.tally.outages}`))).ar}` : ''}.`,
        )
      : L(`No outages are recorded ${when.en}.`, `لا توجد انقطاعات مسجلة ${when.ar}.`),
    points: list.map((x, i) => L(`${i + 1}. ${within(x).en}: ${countsLine(x).en}`, `${i + 1}. ${within(x).ar}: ${countsLine(x).ar}`)),
    metrics: [
      { label: L('Outages in window', 'الانقطاعات في الفترة'), value: n0((area ?? kingdomPlace(D, p.win)).tally.outages) },
      { label: L('Offices with outages', 'مكاتب بها انقطاعات'), value: n0(rankedOffices(D, p.win).filter((x) => !area || area.offices.includes(x.offices[0])).length) },
    ],
    followUps: [lead ? L(`Tell me about ${lead.name.en}`, `أخبرني عن ${lead.name.ar}`) : Q.concern, Q.customers, level === 'office' ? Q.departments : Q.rank],
    op: { ranked: list.map((x) => refKey(refOf(x))), place: lead ? refKey(refOf(lead)) : undefined },
    focus: p.scope ? refKey(p.scope) : undefined,
  }
}

function detail(D: OpDay, ref: PlaceRef, win: Win): Built {
  const p = resolve(D, win, ref)
  const y = resolve(D, YESTERDAY, ref)
  const t = resolve(D, TODAY, ref)
  const when = windowLabel(D, win)
  const ranks = rankedOffices(D, win)
  const pos = p.level === 'office' ? ranks.findIndex((x) => x.offices[0].id === ref.officeId) : -1
  const points: Bilingual[] = [L(`Yesterday: ${countsLine(y).en}.`, `أمس: ${countsLine(y).ar}.`), L(`Today so far: ${countsLine(t).en}.`, `اليوم حتى الآن: ${countsLine(t).ar}.`)]
  if (pos >= 0) points.push(L(`That ranks ${pos + 1} of the ${ranks.length} offices with outages ${when.en}.`, `وهذا يضعه في المرتبة ${pos + 1} من ${arN(ranks.length, AR_OFFICE)} سجلت انقطاعات ${when.ar}.`))
  if (p.level !== 'office') {
    const kids = rankedOffices(D, win).filter((o) => p.offices.includes(o.offices[0])).slice(0, 4)
    if (kids.length) points.push(L(`Most at ${listJoin(kids.map((k) => L(`${k.name.en} (${k.tally.outages})`, `${k.name.ar} (${k.tally.outages})`))).en}.`, `أكثرها في ${listJoin(kids.map((k) => L(`${k.name.en} (${k.tally.outages})`, `${k.name.ar} (${k.tally.outages})`))).ar}.`))
  }
  return {
    intent: 'count',
    conclusion: p.tally.outages
      ? L(`${within(p).en} had ${countsLine(p).en} ${when.en}.`, `سجل ${within(p).ar} ${countsLine(p).ar} ${when.ar}.`)
      : L(`No outages are recorded at ${within(p).en} ${when.en}.`, `لا توجد انقطاعات مسجلة في ${within(p).ar} ${when.ar}.`),
    points,
    metrics: [
      { label: L('Outages yesterday', 'انقطاعات أمس'), value: n0(y.tally.outages) },
      { label: L('Outages today', 'انقطاعات اليوم'), value: n0(t.tally.outages), tone: t.tally.outages >= 10 ? 'warning' : 'neutral' },
      { label: L('Feeders', 'المغذيات'), value: n0(p.tally.feeders) },
    ],
    focus: refKey(ref),
    followUps: [ref.key === 'Al Khobar' ? Q.compare : L(`Compare ${p.name.en} and Al Khobar`, `قارن ${p.name.ar} والخبر`), Q.rank, L(`How many customers were interrupted in ${p.name.en}?`, `كم عدد العملاء المتأثرين في ${p.name.ar}؟`)],
    op: { place: refKey(ref) },
  }
}

function outages(D: OpDay, p: ReportParse): Built {
  const t = kingdomPlace(D, p.win).tally
  const offices = rankedOffices(D, p.win)
  const lead = offices[0]
  const when = windowLabel(D, p.win)
  const y = kingdomPlace(D, YESTERDAY).tally
  const d = kingdomPlace(D, TODAY).tally
  return {
    intent: 'count',
    conclusion: L(
      `${outagesWord(t.outages).en} ${when.en}, on ${n0(t.feeders)} feeders across ${n0(t.substations)} distribution substations in ${offices.length} offices.${lead ? ` ${lead.name.en} had the most, with ${lead.tally.outages}.` : ''}`,
      `${outagesWord(t.outages).ar} ${when.ar}، على ${arN(t.feeders, AR_FEEDER)} في ${arN(t.substations, AR_SUB)} للتوزيع ضمن ${arN(offices.length, AR_OFFICE)}.${lead ? ` سجل ${lead.name.ar} أكثرها بـ ${lead.tally.outages}.` : ''}`,
    ),
    points: [],
    metrics: [
      { label: L('Outages yesterday', 'انقطاعات أمس'), value: n0(y.outages) },
      { label: L('Outages today', 'انقطاعات اليوم'), value: n0(d.outages) },
    ],
    followUps: [Q.rank, p.win === YESTERDAY ? Q.today : Q.yesterday, Q.concern],
    op: { place: lead ? refKey(refOf(lead)) : undefined },
  }
}

function compare(D: OpDay, p: ReportParse): Built {
  const [a, b] = p.places.map((r) => resolve(D, p.win, r))
  const when = windowLabel(D, p.win)
  const [hi, lo] = a.tally.outages >= b.tally.outages ? [a, b] : [b, a]
  return {
    intent: 'compare',
    conclusion:
      hi.tally.outages === lo.tally.outages
        ? L(`${a.name.en} and ${b.name.en} each had ${outagesWord(a.tally.outages).en} ${when.en}.`, `سجل كل من ${a.name.ar} و${b.name.ar} ${outagesWord(a.tally.outages).ar} ${when.ar}.`)
        : L(`${hi.name.en} had ${hi.tally.outages} outages ${when.en} against ${lo.tally.outages} at ${lo.name.en}.`, `سجل ${hi.name.ar} ${hi.tally.outages} انقطاعاً ${when.ar} مقابل ${lo.tally.outages} في ${lo.name.ar}.`),
    points: [
      L(`${within(a).en}: ${countsLine(a).en}`, `${within(a).ar}: ${countsLine(a).ar}`),
      L(`${within(b).en}: ${countsLine(b).en}`, `${within(b).ar}: ${countsLine(b).ar}`),
      L('This report only counts outages, not the customers they interrupted.', 'يحصي هذا التقرير الانقطاعات فقط، لا العملاء الذين تأثروا بها.'),
    ],
    metrics: [a, b].map((x) => ({ label: L(`${x.name.en} outages`, `انقطاعات ${x.name.ar}`), value: n0(x.tally.outages) })),
    followUps: [L(`Tell me about ${hi.name.en}`, `أخبرني عن ${hi.name.ar}`), Q.customers, Q.rank],
    op: { ranked: [hi, lo].map((x) => refKey(refOf(x))), place: refKey(refOf(hi)) },
  }
}

const unknown = (): Built => ({
  intent: 'unknown',
  conclusion: L(
    'This report counts outages, substations and feeders per office for yesterday and today. I can say where outages concentrated, rank offices, departments and regions, and compare them.',
    'يحصي هذا التقرير الانقطاعات والمحطات والمغذيات لكل مكتب لأمس واليوم. يمكنني تحديد أين تركزت الانقطاعات، وترتيب المكاتب والإدارات والمناطق، والمقارنة بينها.',
  ),
  followUps: [Q.concern, Q.rank, Q.compare],
})

export function answerReport(req: ExpertRequest): ExpertAnswer {
  const D = opDay(req.context.clockMs)
  const focus = req.context.reportFocus ? refFromKey(req.context.reportFocus) : undefined
  const p = parseReport(req.question, D.clockMs, req.previous, focus)
  let b: Built
  if (p.kind === 'limit') {
    const lim = LIMIT_TEXT[p.limit!]
    const hint = EXPERTS_HINT[p.limit!]
    b = { intent: 'limit', conclusion: lim.why, points: hint ? [hint] : [], followUps: lim.nearest }
  } else if (p.kind === 'concern') b = concern(D)
  else if (p.kind === 'rank') b = rank(D, p)
  else if (p.kind === 'compare') b = compare(D, p)
  else if (p.kind === 'outages') b = outages(D, p)
  else if (p.kind === 'detail') b = detail(D, p.places[0], p.win)
  else b = unknown()
  const follow = (b.followUps ?? []).filter((f) => fold(f.en) !== fold(req.question) && fold(f.ar) !== fold(req.question))
  return {
    intent: b.intent,
    conclusion: b.conclusion,
    points: b.points ?? [],
    metrics: b.metrics ?? [],
    actions: [],
    basis: L(`Today's report · ${windowLabel(D, REPORT).en}`, `التقرير الحالي · ${windowLabel(D, REPORT).ar}`),
    memory: { intent: b.intent, op: b.op ?? req.previous?.op },
    source: 'local',
    layer: 'report',
    focus: b.focus,
    followUps: follow,
    howIKnow: {
      specialists: [],
      tools: b.intent === 'limit' ? [] : ['daily_report'],
      evidence: [],
      notes: [L('Outages, substations and feeders per office, yesterday and today to the clock.', 'الانقطاعات والمحطات والمغذيات لكل مكتب، أمس واليوم حتى الوقت الحالي.')],
    },
  }
}

export const REPORT_STARTERS: Record<string, Bilingual[]> = {
  grid: [Q.concern, Q.rank, Q.compare, Q.khobar, Q.why, Q.failure],
  asset: [Q.rank, Q.khobar, Q.why, Q.failure],
  customer: [Q.customers, Q.today, Q.compare, L('Was any hospital affected?', 'هل تأثر أي مستشفى؟')],
  planning: [Q.departments, Q.regions, Q.budget, Q.yesterday],
}

export const REPORT_PROMPTS: Bilingual[] = [Q.concern, Q.rank, Q.compare, Q.customers, Q.why, Q.regions, Q.yesterday, Q.failure]
