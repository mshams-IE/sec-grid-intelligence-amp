import { SNAPSHOT } from '../data/snapshot'
import { HISTORY_DAYS, calendarOf, dayIndexOf, dayStartMs, type BreakdownBy, type Granularity, type HistMetric } from '../domain/history'
import type { Bilingual, FacilityCategory } from '../domain/types'
import { HOUR, MINUTE, displayDayStart, formatMonthName } from '../domain/time'

/** Measures a question can ask about. */
export type Metric = 'loading' | 'top_oil' | 'customers' | 'unserved' | 'health' | 'reserve' | 'incidents' | 'feeders'
export type Grouping = 'substation' | 'region' | 'transformer' | 'feeder' | 'facility' | 'incident'

export interface Slots {
  /** Normalised text after dialect and spelling fixes. */
  text: string
  substationIds: string[]
  /** Several substations matched a partial name such as "Jeddah". */
  ambiguousSubstations: string[]
  transformerIds: string[]
  /** A transformer letter ("transformer B") whose substation comes from context. */
  transformerLetter?: string
  feederIds: string[]
  regionIds: string[]
  facilityIds: string[]
  facilityCategory?: FacilityCategory
  metric?: Metric
  grouping?: Grouping
  rank?: { dir: 'desc' | 'asc'; n: number; explicitN: boolean }
  compare: boolean
  count: boolean
  trend: boolean
  /** A point in time asked about, on the operating day. */
  atMs?: number
  /** Start of a look-back window ("last 3 hours"). */
  sinceMs?: number
  sinceEvent: boolean
  budgetSarM?: number
  demandPct?: number
  outOfScope?: OutOfScope
  /** Days or calendar periods asked about ("last 30 days", "in June", "summer"). */
  hist?: HistParse
  /** Asked for a chart or graph. */
  chart: boolean
  histMetric?: HistMetric
  breakdownBy?: BreakdownBy
  granularity?: Granularity
}

export type OutOfScope = 'crews' | 'weather' | 'billing' | 'forecast' | 'reliability_index' | 'failure' | 'unrelated' | 'history_range'

/** A look-back period as day indices: 0 is today, `from` the oldest day included. */
export interface HistWindowSpec {
  from: number
  to: number
  label: Bilingual
}

export interface HistParse {
  windows: HistWindowSpec[]
  /** Only today was asked about. */
  today: boolean
  /** Part of the period lies before the 12 months held. */
  beyond: boolean
}

/** Arabic letters folded so spelling variants compare equal; Arabic-Indic digits become Latin. */
export function fold(q: string) {
  return q
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/؟/g, '?')
    .replace(/،/g, ',')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Gulf and Najdi colloquial forms mapped to the Modern Standard words the rules use. */
const DIALECT: [RegExp, string][] = [
  [/(^|\s)ليش(?=\s|$|\?)/g, '$1لماذا'],
  [/(^|\s)ليه(?=\s|$|\?)/g, '$1لماذا'],
  [/(^|\s)(وش|ايش|شو|اش)(?=\s|$)/g, '$1ما'],
  [/(^|\s)شلون(?=\s|$)/g, '$1كيف'],
  [/(^|\s)وين(?=\s|$)/g, '$1اين'],
  [/(^|\s)(الحين|هالحين|ذحين|دحين)(?=\s|$|\?)/g, '$1الان'],
  [/(^|\s)(ابي|ابغي|ابغى|ودي)(?=\s|$)/g, '$1اريد'],
  [/(^|\s)(فيه|في)\s+(مشكله|خطر)/g, '$1هل يوجد $3'],
  [/(^|\s)(هالمحطه|ذي المحطه|هذي المحطه)(?=\s|$)/g, '$1هذه المحطه'],
  [/(^|\s)(هذي|هاذي)(?=\s|$)/g, '$1هذه'],
  [/(^|\s)(متى بترجع|متى ترجع|متى يرجع)(?=\s|$)/g, '$1متي تعود'],
  [/(^|\s)الكهربا(?=\s|$)/g, '$1الكهرباء'],
  [/(^|\s)قاطعه(?=\s|$)/g, '$1منقطعه'],
  [/(^|\s)(كثير|واجد|مره)\s+(حار|حاره)/g, '$1حراره عاليه'],
]

export function standardise(q: string) {
  let s = fold(q)
  for (const [re, to] of DIALECT) s = s.replace(re, to)
  return fixTypos(s)
}

const VOCAB = [
  'transformer', 'transformers', 'substation', 'substations', 'feeder', 'feeders', 'hospital', 'hospitals', 'customers',
  'connections', 'loading', 'temperature', 'restoration', 'restored', 'interrupted', 'incident', 'incidents', 'region',
  'regions', 'compare', 'options', 'budget', 'demand', 'attention', 'critical', 'facility', 'facilities', 'highest',
  'lowest', 'reserve', 'capacity', 'happened', 'affected', 'recommend', 'investigate', 'trend', 'rising', 'health',
  'concerned', 'priority', 'outage', 'outages', 'executive', 'summary', 'second', 'between', 'versus',
  'chart', 'graph', 'visualise', 'visualize', 'visualization', 'visualisation', 'history', 'historical', 'months', 'month',
  'weeks', 'weekly', 'monthly', 'daily', 'summer', 'winter', 'spring', 'autumn', 'quarter', 'spend', 'spent', 'spending',
  'trips', 'faults', 'causes', 'cause', 'during', 'since', 'year', 'years', 'today',
  ...SNAPSHOT.regions.flatMap((r) => fold(r.name.en).split(/[\s-]+/)),
  ...SNAPSHOT.substations.flatMap((s) => fold(s.name.en).split(/[\s-]+/)),
].filter((w) => w.length >= 5)
const VOCAB_SET = new Set(VOCAB)

function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, cur[j])
    }
    if (best > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

/** Corrects Latin-script words one or two edits away from the domain vocabulary. */
export function fixTypos(s: string) {
  return s.replace(/[a-z]{5,}/g, (w) => {
    if (VOCAB_SET.has(w)) return w
    const max = w.length >= 8 ? 2 : 1
    let best: string | undefined
    let bestD = max + 1
    for (const v of VOCAB) {
      const d = editDistance(w, v, max)
      if (d < bestD) {
        bestD = d
        best = v
      }
    }
    return best ?? w
  })
}

export const hasAny = (q: string, terms: string[]) => terms.some((t) => q.includes(fold(t)))
const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Whole-word match; Arabic words may carry an attached و/ب/ل/ف prefix ("ومكه", "بالرياض"). */
const wordRe = (w: string) => {
  const arabic = /^[\u0600-\u06FF]/.test(w)
  const body = arabic && w.startsWith('ال') ? `(?:${esc(w)}|ل${esc(w.slice(1))})` : esc(w)
  return new RegExp(`(^|[^\\p{L}\\d])${arabic ? '(?:و|ب|ل|ف|وب|ول|وال)?' : ''}${body}($|[^\\p{L}\\d])`, 'u')
}

export const REGION_ALIASES: Record<string, string[]> = {
  riyadh: ['riyadh', 'الرياض'],
  makkah: ['makkah', 'mecca', 'makkah region', 'مكه', 'منطقه مكه'],
  madinah: ['madinah', 'al madinah', 'al-madinah', 'medina', 'المدينه', 'المدينه المنوره'],
  eastern: ['eastern province', 'eastern region', 'the east', 'الشرقيه', 'المنطقه الشرقيه'],
  qassim: ['qassim', 'al-qassim', 'القصيم'],
  hail: ['hail', 'حائل'],
  tabuk: ['tabuk', 'تبوك'],
  northern: ['northern frontier', 'northern borders', 'northern border', 'الحدود الشماليه'],
  jazan: ['jazan', 'jizan', 'جازان', 'جيزان'],
  najran: ['najran', 'نجران'],
  bahah: ['bahah', 'al-bahah', 'al baha', 'baha', 'الباحه'],
  jawf: ['jawf', 'al-jawf', 'jouf', 'al jouf', 'الجوف'],
  asir: ['asir', 'aseer', 'عسير'],
}

const METRICS: [Metric, string[]][] = [
  ['top_oil', ['top-oil', 'top oil', 'oil temp', 'temperature', 'hottest', 'hot', 'heat', 'حراره', 'الزيت', 'سخونه', 'الاسخن']],
  ['loading', ['loading', 'loaded', 'load ', 'load?', 'utilisation', 'utilization', 'تحميل', 'الحمل', 'محمل', 'المحمله']],
  ['unserved', ['unserved', 'mw', 'megawatt', 'ميجاواط', 'غير المخدوم', 'الطاقه غير']],
  ['health', ['health', 'condition', 'healthiest', 'مؤشر الصحه', 'الصحه', 'حاله الاصول']],
  ['reserve', ['reserve', 'margin', 'spare capacity', 'احتياطي', 'الهامش', 'السعه الاحتياطيه']],
  ['customers', ['customers', 'customer', 'connections', 'people', 'homes', 'عملاء', 'العملاء', 'توصيل', 'مشتركين', 'المشتركين', 'منقطعه', 'منقطع', 'منقطعين', 'المنقطعين', 'متاثر']],
  ['incidents', ['incident', 'incidents', 'events', 'حادث', 'حوادث', 'الحوادث']],
  ['feeders', ['interrupted feeders', 'feeders out', 'مغذيات منقطعه']],
]

const GROUPINGS: [Grouping, string[]][] = [
  ['transformer', ['transformers', 'transformer', 'محولات', 'المحولات', 'محول']],
  ['feeder', ['feeders', 'feeder', 'مغذيات', 'المغذيات', 'مغذي']],
  ['facility', ['facilities', 'hospitals', 'hospital', 'منشات', 'مستشفيات', 'المستشفيات', 'مستشفي']],
  ['region', ['regions', 'region', 'province', 'areas', 'مناطق', 'المناطق', 'منطقه']],
  ['incident', ['incidents', 'حوادث', 'الحوادث']],
  ['substation', ['substations', 'substation', 'stations', 'site', 'محطات', 'المحطات', 'محطه']],
]

const FACILITY: [FacilityCategory, string[]][] = [
  ['hospital', ['hospital', 'مستشفي', 'مستشفيات']],
  ['water', ['water', 'pumping', 'مياه', 'المياه', 'ضخ']],
  ['civil_defence', ['civil defence', 'civil defense', 'fire station', 'الدفاع المدني']],
  ['clinic', ['clinic', 'عياده', 'مستوصف', 'مركز صحي']],
]

const RANK_DESC = ['top ', 'rank ', 'ranking', 'sort by', 'order by', 'رتب', 'ترتيب', 'highest', 'most ', 'worst', 'largest', 'biggest', 'hottest', 'heaviest', 'max', 'اعلي', 'اكثر', 'اكبر', 'اسوا', 'الاعلي', 'الاكثر', 'الاكبر', 'الاسوا', 'اشد']
const RANK_ASC = ['lowest', 'least', 'smallest', 'best', 'healthiest', 'coolest', 'اقل', 'الاقل', 'ادني', 'افضل', 'الافضل']
const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, واحد: 1, اثنين: 2, ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5 }

const OUT_OF_SCOPE: [OutOfScope, string[]][] = [
  ['crews', ['crew', 'crews', 'dispatch', 'technician', 'work order', 'truck', 'team on site', 'الفرق', 'فريق ميداني', 'فني', 'امر عمل', 'اوامر العمل', 'ارسال فريق', 'ارسل فريق', 'فريق صيانه', 'فرق الصيانه', 'طاقم']],
  ['billing', ['bill', 'billing', 'tariff', 'invoice', 'refund', 'compensation', 'فاتوره', 'الفواتير', 'تعرفه', 'تعويض']],
  ['reliability_index', ['saidi', 'saifi', 'caidi', 'reliability index']],
  ['weather', ['weather', 'rain', 'sandstorm warning', 'الطقس', 'امطار', 'الارصاد']],
  ['forecast', ['tomorrow', 'next week', 'next month', 'next year', 'forecast', 'peak season', 'غدا', 'بكره', 'الاسبوع القادم', 'الشهر القادم', 'توقعات الطلب']],
  ['unrelated', ['football', 'match', 'stock price', 'share price', 'recipe', 'movie', 'مباراه', 'سهم', 'وصفه', 'فيلم']],
]

const FAILURE = /\bprobabilit|\blikel(y|ihood)\b.*\b(fail|break)|\bchance\b.*\bfail|\bpredict|\bwill (fail|break)\b|\bgoing to (fail|break)\b|\bnext to fail\b|\bfailure (score|model|rate|prediction)|احتمال|تنبؤ|يتنبا|سيتعطل|ستتعطل/

function riyadhDayStart(clockMs: number) {
  return displayDayStart(clockMs)
}

/** "at 13:00", "at 1 pm", "الساعه 12:30", "an hour ago", "last 3 hours". */
export function parseTime(s: string, clockMs: number): { atMs?: number; sinceMs?: number; sinceEvent: boolean } {
  const day = riyadhDayStart(clockMs)
  const out: { atMs?: number; sinceMs?: number; sinceEvent: boolean } = { sinceEvent: /since the (trip|event|fault|incident)|منذ (الفصل|الحادث|العطل)/.test(s) }
  const hm = s.match(/(?:at|around|by|الساعه|عند|في)\s*(\d{1,2})(?::|\.)(\d{2})\s*(am|pm|ص|م)?/) ?? s.match(/(\d{1,2}):(\d{2})\s*(am|pm|ص|م)?/)
  const hOnly = !hm ? s.match(/(?:at|around|by|الساعه)\s*(\d{1,2})\s*(am|pm|ص|م|o'?clock)\b/) : null
  const m = hm ?? hOnly
  if (m) {
    let h = Number(m[1])
    const min = hm ? Number(hm[2]) : 0
    const ap = hm ? hm[3] : hOnly![2]
    if ((ap === 'pm' || ap === 'م') && h < 12) h += 12
    if ((ap === 'am' || ap === 'ص') && h === 12) h = 0
    if (h <= 23 && min <= 59) out.atMs = day + h * HOUR + min * MINUTE
  }
  const ago = s.match(/(\d+|an?|one|two|three)\s*(hour|hours|hr|hrs|minutes|mins)\s*ago/) ?? s.match(/قبل\s*(\d+|ساعه|ساعتين|نصف ساعه)\s*(ساعات|ساعه|دقيقه|دقائق)?/)
  if (ago) {
    const raw = ago[1]
    const n = /^\d+$/.test(raw) ? Number(raw) : raw === 'ساعتين' || raw === 'two' ? 2 : raw === 'three' ? 3 : raw === 'نصف ساعه' ? 0.5 : 1
    const unit = ago[2] && /min|دقي/.test(ago[2]) ? MINUTE : HOUR
    out.atMs = clockMs - n * unit
  }
  const last = s.match(/(?:last|past|previous)\s*(\d+|few|two|three|six)?\s*(hours|hour|hrs)/) ?? s.match(/(?:اخر|خلال)\s*(\d+|ساعتين|ثلاث|ست)?\s*(ساعات|ساعه)/)
  if (last) {
    const raw = last[1]
    const n = !raw ? 1 : /^\d+$/.test(raw) ? Number(raw) : ({ few: 3, two: 2, three: 3, six: 6, ساعتين: 2, ثلاث: 3, ست: 6 } as Record<string, number>)[raw] ?? 3
    out.sinceMs = clockMs - Math.min(12, n) * HOUR
  }
  if (out.atMs !== undefined && out.atMs > clockMs) out.atMs = undefined
  return out
}

/* ---------- periods, history measures and charts ---------- */

const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MONTHS_SHORT: Record<string, number> = { jan: 0, feb: 1, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 }
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيو', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر']
const COUNT_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, few: 3, several: 3, couple: 2 }
const SEASONS: { key: 'summer' | 'winter' | 'spring' | 'autumn'; words: string[]; start: number; months: number; en: string; ar: string }[] = [
  { key: 'summer', words: ['summer', 'الصيف', 'صيف'], start: 5, months: 4, en: 'summer', ar: 'صيف' },
  { key: 'winter', words: ['winter', 'الشتاء', 'شتاء'], start: 11, months: 3, en: 'winter', ar: 'شتاء' },
  { key: 'spring', words: ['spring', 'الربيع'], start: 2, months: 3, en: 'spring', ar: 'ربيع' },
  { key: 'autumn', words: ['autumn', 'fall season', 'الخريف'], start: 9, months: 2, en: 'autumn', ar: 'خريف' },
]

function monthLabel(clockMs: number, d: number): Bilingual {
  const ms = dayStartMs(clockMs, d)
  const y = calendarOf(clockMs, d).year
  return { en: `${formatMonthName(ms, 'en')} ${y}`, ar: `${formatMonthName(ms, 'ar')} ${y}` }
}

/** "last 30 days", "this month", "in June", "summer", "year to date", "آخر 30 يوم", "الشهر الماضي". */
export function parseHistory(s: string, clockMs: number): HistParse | undefined {
  const today = calendarOf(clockMs, 0)
  const wins: (HistWindowSpec & { at: number })[] = []
  let beyond = false
  const push = (at: number, from: number, to: number, label: Bilingual) => {
    if (to > HISTORY_DAYS - 1) {
      beyond = true
      return
    }
    if (from > HISTORY_DAYS - 1) beyond = true
    wins.push({ at, from: Math.min(from, HISTORY_DAYS - 1), to: Math.max(0, to), label })
  }
  const calMonth = (at: number, y: number, m: number) => {
    const from = dayIndexOf(clockMs, y, m, 1)
    const to = Math.max(0, dayIndexOf(clockMs, y, m + 1, 0))
    push(at, from, to, monthLabel(clockMs, to))
  }

  let rest = s
  const year = s.match(/(?:over|during|in|for|across)\s+the\s+(?:last|past)\s+year|(?:the\s+)?past\s+year|(?:last|past|previous)\s*(?:12|twelve)\s*months|\b12[\s-]*months?|twelve[\s-]months?|this year|year to date|\bytd\b|اخر\s*(?:12\s*(?:شهر|شهرا)|سنه|عام)|خلال\s*(?:السنه|العام)|هذا العام|هذه السنه|منذ بدايه (?:العام|السنه)|العام الحالي|السنه الحاليه/)
  if (year) {
    rest = s.replace(year[0], ' ')
    if (/this year|year to date|ytd|هذا العام|هذه السنه|منذ بدايه|الحالي/.test(year[0])) push(year.index!, dayIndexOf(clockMs, today.year, 0, 1), 0, { en: 'this year so far', ar: 'هذا العام حتى الآن' })
    else push(year.index!, HISTORY_DAYS - 1, 0, { en: 'the last 12 months', ar: 'آخر 12 شهراً' })
  }
  if (/(?:last|past|previous)\s*(?:2|3|4|5|two|three|five|\d{2,})\s*years|year[\s-]*(?:on|over)[\s-]*year|\byoy\b|(?:than|to|with|versus|vs\.?)\s+last year|same (?:month|period|time) last year|\blast year\b|previous year|سنتين|السنوات الماضيه|العام الماضي|السنه الماضيه|العام السابق/.test(rest)) beyond = true
  for (const m of rest.matchAll(/\b(20\d\d)\b/g)) if (Number(m[1]) < today.year) beyond = true

  for (const m of rest.matchAll(/(?:last|past|previous|recent|over the last|over the past)\s+(\d+|a|one|two|three|four|five|six|seven|eight|nine|ten|twelve|few|several|couple of)?\s*(days?|weeks?|months?)\b/g)) {
    const word = m[1]?.replace(' of', '')
    const unit = m[2].replace(/s$/, '')
    if (!word && /^(?:last|previous)/.test(m[0]) && unit !== 'day') continue
    const n = !word ? 1 : /^\d+$/.test(word) ? Number(word) : COUNT_WORDS[word] ?? 1
    const days = unit === 'day' ? n : unit === 'week' ? n * 7 : n >= 12 ? HISTORY_DAYS : Math.round(n * 30.44)
    if (days > HISTORY_DAYS) {
      beyond = true
      continue
    }
    const label: Bilingual =
      unit === 'day' ? { en: `the last ${n} days`, ar: `آخر ${n} يوماً` } : unit === 'week' ? { en: n === 1 ? 'the past week' : `the last ${n} weeks`, ar: n === 1 ? 'الأسبوع الأخير' : `آخر ${n} أسابيع` } : { en: n === 1 ? 'the past month' : `the last ${n} months`, ar: n === 1 ? 'الشهر الأخير' : `آخر ${n} أشهر` }
    push(m.index!, days - 1, 0, label)
  }
  for (const m of rest.matchAll(/(?:اخر|خلال|في)\s*(?:ال)?(\d+)?\s*(يوم|ايام|يوما|اسبوع|اسابيع|شهر|اشهر|شهور|شهرا)(?=\s|$|\?)/g)) {
    if (!m[1] && (!/^(اخر|خلال)/.test(m[0]) || /^\s*(الماضي|السابق|الحالي)/.test(s.slice(m.index! + m[0].length)))) continue
    const n = m[1] ? Number(m[1]) : 1
    const unit = /يوم|ايام/.test(m[2]) ? 'day' : /اسبوع|اسابيع/.test(m[2]) ? 'week' : 'month'
    const days = unit === 'day' ? n : unit === 'week' ? n * 7 : n >= 12 ? HISTORY_DAYS : Math.round(n * 30.44)
    if (days > HISTORY_DAYS) {
      beyond = true
      continue
    }
    const en = unit === 'day' ? `the last ${n} days` : unit === 'week' ? `the last ${n} weeks` : `the last ${n} months`
    const ar = unit === 'day' ? `آخر ${n} يوماً` : unit === 'week' ? `آخر ${n} أسابيع` : `آخر ${n} أشهر`
    push(m.index!, days - 1, 0, { en, ar })
  }
  const two = s.match(/الشهرين الماضيين|الاسبوعين الماضيين|الاشهر الثلاثه الماضيه|الثلاثه اشهر الماضيه/)
  if (two) {
    const days = /الشهرين/.test(two[0]) ? 61 : /الاسبوعين/.test(two[0]) ? 14 : 91
    push(two.index!, days - 1, 0, { en: days === 14 ? 'the last 2 weeks' : days === 61 ? 'the last 2 months' : 'the last 3 months', ar: two[0].replace(/^ال/, '') })
  }

  const weekStart = today.weekday
  let w: RegExpMatchArray | null
  if ((w = s.match(/this week|هذا الاسبوع/))) push(w.index!, weekStart, 0, { en: 'this week', ar: 'هذا الأسبوع' })
  if ((w = s.match(/(?:last|previous) week|الاسبوع الماضي|الاسبوع السابق/))) push(w.index!, weekStart + 7, weekStart + 1, { en: 'last week', ar: 'الأسبوع الماضي' })
  if ((w = s.match(/this month|month to date|so far this month|هذا الشهر|الشهر الحالي/))) push(w.index!, today.date - 1, 0, { en: `${monthLabel(clockMs, 0).en} so far`, ar: `${monthLabel(clockMs, 0).ar} حتى الآن` })
  if ((w = s.match(/(?:last|previous) month|الشهر الماضي|الشهر السابق/))) calMonth(w.index!, today.year, today.month - 1)
  if ((w = s.match(/(?:last|past|previous|this) quarter|الربع الاخير|الربع الماضي/))) push(w.index!, 90, 0, { en: 'the last quarter', ar: 'الربع الأخير' })

  MONTHS_EN.forEach((name, i) => {
    const re = name === 'may' ? /\b(?:in|during|for|of|over|since|from|and|vs|versus|with)\s+may\b/ : new RegExp(`\\b${name}\\b`)
    const m = s.match(re)
    if (m) calMonth(m.index!, i <= today.month ? today.year : today.year - 1, i)
  })
  for (const [name, i] of Object.entries(MONTHS_SHORT)) {
    const m = s.match(new RegExp(`\\b${name}\\b`))
    if (m && !wins.some((x) => x.at === m.index)) calMonth(m.index!, i <= today.month ? today.year : today.year - 1, i)
  }
  MONTHS_AR.forEach((name, i) => {
    const m = s.match(wordRe(name))
    if (m) calMonth(m.index!, i <= today.month ? today.year : today.year - 1, i)
  })
  for (const season of SEASONS) {
    const m = season.words.map((word) => s.match(wordRe(word))).find(Boolean)
    if (!m) continue
    const inSeason = (today.month - season.start + 12) % 12 < season.months
    const startYear = inSeason ? (today.month >= season.start ? today.year : today.year - 1) : season.start <= today.month ? today.year : today.year - 1
    const endMonth = season.start + season.months - 1
    const from = dayIndexOf(clockMs, startYear, season.start, 1)
    const to = Math.max(0, dayIndexOf(clockMs, startYear, endMonth + 1, 0))
    const span = endMonth >= 12 ? `${startYear}–${String(startYear + 1).slice(2)}` : String(startYear)
    push(m.index!, from, to, { en: `${season.en} ${span}`, ar: `${season.ar} ${span}` })
  }

  const ordered = wins.sort((a, b) => a.at - b.at).filter((x, i, all) => all.findIndex((y) => y.from === x.from && y.to === x.to) === i)
  const windows = ordered.map(({ from, to, label }) => ({ from, to, label }))
  if (windows.length || beyond) return { windows, today: false, beyond }
  if (/\btoday\b|so far today|اليوم/.test(s)) return { windows: [{ from: 0, to: 0, label: { en: 'today', ar: 'اليوم' } }], today: true, beyond: false }
  return undefined
}

const HIST_METRICS: [HistMetric, string[]][] = [
  ['actions', ['actions approved', 'approved actions', 'approvals', 'الاجراءات المعتمده', 'الموافقات']],
  ['spend', ['spend', 'spent', 'spending', 'expenditure', 'expenses', 'cost', 'costs', 'budget', 'انفاق', 'الانفاق', 'المصروف', 'المصروفات', 'الصرف', 'التكاليف', 'التكلفه', 'الميزانيه', 'ميزانيه']],
  ['dga', ['dga', 'dissolved gas', 'gas analysis', 'acetylene', 'ethylene', 'oil sample', 'الغازات', 'تحليل الغازات', 'الاسيتيلين']],
  ['health', ['health index', 'health', 'condition', 'مؤشر الصحه', 'الصحه', 'حاله الاصول']],
  ['trips', ['trips', 'tripped', 'trip count', 'times did', 'مرات الفصل', 'عدد مرات الفصل', 'فصل المحولات']],
  ['customer_hours', ['customer-hours', 'customer hours', 'customers-hours', 'customers hours', 'customer minutes', 'customer-minutes', 'hours lost', 'ساعات العملاء', 'ساعات الانقطاع', 'ساعات انقطاع', 'دقائق الانقطاع']],
  ['facility_events', ['hospital', 'critical facilit', 'facilities', 'facility', 'مستشفي', 'مستشفيات', 'المنشات', 'منشات']],
  ['restoration_hours', ['restoration time', 'time to restore', 'restore time', 'how long to restore', 'average restoration', 'duration of outages', 'outage duration', 'زمن الاستعاده', 'مده الاستعاده', 'وقت الاستعاده', 'مده الانقطاع']],
  ['demand', ['demand', 'peak load', 'consumption', 'الطلب', 'الاحمال', 'الاستهلاك']],
  ['top_oil', ['top-oil', 'top oil', 'oil temp', 'temperature', 'hottest', 'حراره', 'الزيت']],
  ['loading', ['loading', 'utilisation', 'utilization', 'تحميل', 'التحميل']],
  ['connections', ['customers', 'customer', 'connections', 'people', 'homes', 'interrupted', 'عملاء', 'العملاء', 'توصيلات', 'التوصيلات', 'المشتركين', 'المنقطعين']],
  ['incidents', ['outage', 'outages', 'incident', 'incidents', 'fault', 'faults', 'interruption', 'events', 'انقطاع', 'انقطاعات', 'الانقطاعات', 'اعطال', 'الاعطال', 'حوادث', 'الحوادث']],
]

const BREAKDOWNS: [BreakdownBy, string[]][] = [
  ['cause', ['by cause', 'per cause', 'causes', 'cause', 'why', 'what caused', 'حسب السبب', 'الاسباب', 'اسباب', 'السبب']],
  ['region', ['by region', 'per region', 'each region', 'across regions', 'regional', 'which region', 'حسب المنطقه', 'لكل منطقه', 'حسب المناطق', 'اي منطقه']],
  ['substation', ['by substation', 'per substation', 'each substation', 'which substation', 'حسب المحطه', 'لكل محطه', 'اي محطه']],
  ['transformer', ['by transformer', 'per transformer', 'each transformer', 'which transformer', 'حسب المحول', 'لكل محول', 'اي محول']],
]

const CHART_WORDS = ['chart', 'graph', 'plot', 'visuali', 'diagram', 'histogram', 'draw', 'رسم', 'مخطط', 'بياني', 'بيانيا', 'منحني']

/* ---------- entities ---------- */

const GENERIC = new Set(['north', 'south', 'east', 'west', 'central', 'industrial', 'شمال', 'جنوب', 'شرق', 'غرب', 'وسط', 'الصناعيه'])

/** Earlier and common spellings; displayed names follow the office register. */
export const SUBSTATION_ALIASES: Record<string, string[]> = {
  'SS-RYD-247': ['north riyadh 247'],
  'SS-RYD-305': ['east riyadh 305'],
  'SS-RYD-412': ['south riyadh 412'],
  'SS-KHJ-021': ['al-kharj 021', 'al kharj', 'al-kharj', 'kharj'],
  'SS-DMM-077': ['dammam 077'],
  'SS-KHB-052': ['al-khobar 052', 'alkhobar 052', 'khobar 052'],
  'SS-HOF-045': ['al-ahsa 045', 'al-ahsa', 'al ahsa', 'alhasa', 'al-hasa', 'hofuf', 'al-hofuf'],
  'SS-MED-091': ['madinah central 091', 'madinah central'],
  'SS-BRD-033': ['buraidah 033', 'buraidah'],
  'SS-UNZ-008': ['unaizah 008', 'unaizah'],
  'SS-BAH-005': ['al-bahah 005'],
  'SS-KMS-015': ['khamis mushait 015', 'khamis mushait'],
}

function substationMatches(s: string) {
  const exact = new Set<string>()
  const partial = new Set<string>()
  for (const ss of SNAPSHOT.substations) {
    const num = ss.id.slice(-3)
    const en = fold(ss.name.en)
    const ar = fold(ss.name.ar)
    const aliases = SUBSTATION_ALIASES[ss.id] ?? []
    if (s.includes(fold(ss.id)) || s.includes(en) || s.includes(ar) || wordRe(num).test(s) || aliases.some((a) => /\d/.test(a) && s.includes(a))) {
      exact.add(ss.id)
      continue
    }
    const tokens = [...en.replace(/\s*\d+$/, '').split(/[\s-]+/), ...ar.replace(/\s*\d+$/, '').split(/\s+/), ...aliases.filter((a) => !/\d/.test(a))].filter((w) => w.length >= (/^[\u0600-\u06FF]/.test(w) ? 3 : 4) && !GENERIC.has(w))
    if (tokens.some((w) => wordRe(w).test(s))) partial.add(ss.id)
  }
  return { exact: [...exact], partial: [...partial] }
}

export function parseSlots(question: string, clockMs: number): Slots {
  const s = standardise(question)
  const regionIds = SNAPSHOT.regions.filter((r) => {
    const names = [fold(r.name.en), fold(r.name.ar), ...(REGION_ALIASES[r.id] ?? []).map(fold)]
    return names.some((n) => n.length >= 3 && wordRe(n).test(s))
  }).map((r) => r.id)

  const { exact, partial } = substationMatches(s)
  // A partial name that is also a region ("Riyadh") reads as the region; one that is unique reads as that substation.
  const partialOnly = partial.filter((id) => !exact.includes(id))
  const partialRegions = new Set(partialOnly.map((id) => SNAPSHOT.substations.find((x) => x.id === id)!.regionId))
  const partialIsRegion = partialOnly.length > 0 && [...partialRegions].every((r) => regionIds.includes(r))
  let substationIds = exact
  let ambiguous: string[] = []
  if (!exact.length && partialOnly.length === 1 && !partialIsRegion) substationIds = partialOnly
  else if (!exact.length && partialOnly.length > 1 && !partialIsRegion) ambiguous = partialOnly

  const transformerIds = SNAPSHOT.transformers.filter((t) => s.includes(fold(t.id))).map((t) => t.id)
  const letter = s.match(/(?:transformer|tx|محول|المحول)[\s-]*([abc])\b/)?.[1]?.toUpperCase()
  const feederIds = SNAPSHOT.feeders.filter((f) => s.includes(fold(f.id))).map((f) => f.id)
  const facilityIds = SNAPSHOT.criticalFacilities.filter((c) => s.includes(fold(c.name.en)) || s.includes(fold(c.name.ar))).map((c) => c.id)
  const facilityCategory = FACILITY.find(([, t]) => hasAny(s, t))?.[0]

  const metric = METRICS.find(([, t]) => hasAny(s + ' ', t))?.[0]
  const grouping = GROUPINGS.find(([, t]) => t.some((w) => wordRe(fold(w)).test(s)))?.[0]

  const r = s.replace(/top[\s-]?oil/g, 'oil')
  const nMatch = r.match(/(?:top|اعلي|اكثر|اكبر|اول|اسوا)\s*(\d+|one|two|three|four|five|ten|ثلاث|ثلاثه|خمس|خمسه|اربع|اربعه)/)
  const explicitN = !!nMatch
  const n = nMatch ? (/^\d+$/.test(nMatch[1]) ? Number(nMatch[1]) : NUM_WORDS[nMatch[1]] ?? 3) : 1
  const asc = RANK_ASC.some((w) => r.includes(fold(w)))
  const desc = RANK_DESC.some((w) => (r + ' ').includes(fold(w)))
  const rank = asc || desc || explicitN ? { dir: asc && !desc ? ('asc' as const) : ('desc' as const), n: Math.min(10, Math.max(1, n)), explicitN } : undefined

  const compare = hasAny(s, [' vs ', ' vs. ', 'versus', 'compare', 'compared', 'comparison', 'difference between', 'قارن', 'مقارنه', 'الفرق بين'])
  const count = hasAny(s, ['how many', 'number of', 'count of', 'كم عدد', 'عدد ']) || /^كم\s/.test(s)
  const trend = hasAny(s, ['trend', 'rising', 'increasing', 'falling', 'decreasing', 'going up', 'going down', 'getting worse', 'getting better', 'over time', 'changed', 'change over', 'still going up', 'climbing', 'يرتفع', 'تغير', 'تغيرت', 'يزيد', 'ينخفض', 'يتحسن', 'يسوء', 'اتجاه', 'تطور'])

  const t = parseTime(s, clockMs)
  const budget = s.match(/(\d+(?:\.\d+)?)\s*(m\b|million|mn|مليون|ملايين)/) ?? s.match(/(?:sar|ريال)\s*(\d+(?:\.\d+)?)/)
  const pct = s.match(/(\d+(?:\.\d+)?)\s*(%|٪|percent|بالمئه|في المئه)/)
  const hist = parseHistory(s, clockMs)
  const outOfScope = hist?.beyond && !hist.windows.length ? 'history_range' : FAILURE.test(s) ? 'failure' : OUT_OF_SCOPE.find(([, terms]) => terms.some((w) => wordRe(fold(w).trim()).test(s)))?.[0]
  const granularity: Granularity | undefined = /\bdaily\b|per day|by day|each day|day by day|يومي|يوميا/.test(s)
    ? 'day'
    : /weekly|per week|by week|each week|week by week|اسبوعي|اسبوعيا/.test(s)
      ? 'week'
      : /monthly|per month|by month|each month|month by month|شهري|شهريا/.test(s)
        ? 'month'
        : undefined

  return {
    text: s,
    substationIds,
    ambiguousSubstations: ambiguous,
    transformerIds,
    transformerLetter: transformerIds.length ? undefined : letter,
    feederIds,
    regionIds,
    facilityIds,
    facilityCategory,
    metric,
    grouping,
    rank,
    compare,
    count,
    trend,
    atMs: t.atMs,
    sinceMs: t.sinceMs,
    sinceEvent: t.sinceEvent,
    budgetSarM: budget ? Number(budget[1]) : undefined,
    demandPct: pct ? Number(pct[1]) : undefined,
    outOfScope,
    hist,
    chart: CHART_WORDS.some((w) => s.includes(fold(w))),
    histMetric: HIST_METRICS.find(([, t]) => hasAny(s, t))?.[0],
    breakdownBy: BREAKDOWNS.find(([, t]) => t.some((w) => wordRe(fold(w)).test(s)))?.[0],
    granularity,
  }
}

const JOINERS = [
  /[?؟]\s+(?=\S)/,
  /\s+and also\s+/,
  /,?\s+and\s+(?=(?:what|which|how|when|why|is|are|who|where|show|tell)\b)/,
  /\s+(?=و(?:ما|ماذا|كم|هل|مت[يى]|من|[أا]ين|لماذا|كيف|[أا]ي)\s)/,
  /\s+ثم\s+/,
]

/** Splits "X and what about Y" into separately answerable parts. */
export function splitParts(question: string): string[] {
  let parts = [question.trim()]
  for (const re of JOINERS) parts = parts.flatMap((p) => p.split(re))
  return parts
    .map((p) => p.replace(/^و(?=(?:ما|ماذا|كم|هل|متى|متي|من|أين|اين|لماذا|كيف|أي|اي)\s)/, '').trim())
    .filter((p) => p.replace(/[?؟.!]/g, '').trim().split(/\s+/).length >= 2)
}
