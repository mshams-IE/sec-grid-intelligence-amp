import { departmentPlace, kingdomPlace, mainOfficePlace, officePlace, regionPlace, type OpDay, type Place, type PlaceLevel, type Win } from '../data/synthetic/day'
import { DEPARTMENTS, MAIN_OFFICES, OFFICES, OFFICE_BY_ID, REGIONS, placeName } from '../data/synthetic/org'
import { fold } from './nlu'

/** A place in the organisation, independent of the window it is counted over. */
export interface PlaceRef {
  level: PlaceLevel
  key: string
  department?: string
  officeId?: string
}

export const refKey = (r: PlaceRef) => `${r.level}|${r.department ?? ''}|${r.officeId ?? r.key}`
export function refFromKey(k: string): PlaceRef | undefined {
  const [level, department, key] = k.split('|') as [PlaceLevel, string, string]
  if (level === 'office') {
    const o = OFFICE_BY_ID.get(key)
    return o ? { level, key: o.office, department: o.department, officeId: o.id } : undefined
  }
  if (!['kingdom', 'region', 'department', 'mainOffice'].includes(level)) return undefined
  return { level, key, department: department || undefined }
}
export const refOf = (p: Place): PlaceRef =>
  p.level === 'office' ? { level: 'office', key: p.key, department: p.offices[0].department, officeId: p.offices[0].id } : { level: p.level, key: p.key, department: p.level === 'mainOffice' ? p.offices[0]?.department : undefined }

/** A report slice: the region, department and office it narrows to. */
export interface SliceFocus {
  region?: string
  department?: string
  officeId?: string
}

export function focusOfRef(r: PlaceRef): SliceFocus {
  if (r.level === 'office') {
    const o = OFFICE_BY_ID.get(r.officeId!)
    return o ? { region: o.region, department: o.department, officeId: o.id } : {}
  }
  if (r.level === 'department' || r.level === 'mainOffice') {
    const department = r.level === 'department' ? r.key : r.department!
    return { region: OFFICES.find((o) => o.department === department)?.region, department }
  }
  if (r.level === 'region') return { region: r.key }
  return {}
}

export function refOfFocus(f: SliceFocus): PlaceRef | undefined {
  const o = f.officeId ? OFFICE_BY_ID.get(f.officeId) : undefined
  if (o) return { level: 'office', key: o.office, department: o.department, officeId: o.id }
  if (f.department) return { level: 'department', key: f.department }
  if (f.region) return { level: 'region', key: f.region }
  return undefined
}

export function resolve(D: OpDay, w: Win, r: PlaceRef): Place {
  if (r.level === 'office') return officePlace(D, w, r.officeId!)
  if (r.level === 'mainOffice') return mainOfficePlace(D, w, r.department!, r.key)
  if (r.level === 'department') return departmentPlace(D, w, r.key)
  if (r.level === 'region') return regionPlace(D, w, r.key)
  return kingdomPlace(D, w)
}

const ALIASES: Record<string, string[]> = {
  'Riyadh City': ['riyadh', 'riyadh city'],
  Alhasa: ['al hasa', 'al-hasa', 'al ahsa', 'al-ahsa', 'ahsa', 'hasa'],
  Almadinah: ['madinah', 'medina', 'al madinah', 'المدينه'],
  Makkah: ['mecca', 'مكه'],
  Aljouf: ['al jouf', 'jouf', 'al-jouf'],
  'Northern Frontier': ['northern borders', 'northern border'],
  Albaha: ['al baha', 'baha'],
  'Al Khobar': ['alkhobar', 'al-khobar', 'khobar', 'al khubar', 'alkhubar'],
  'Riyadh North': ['north riyadh'],
  'Riyadh South': ['south riyadh'],
  'Riyadh East': ['east riyadh'],
  'Jeddah North': ['north jeddah'],
  'Al Munaizlah': ['munaizlah', 'al munaizel', 'munaizel'],
  Central: ['central region', 'المنطقه الوسطي'],
  Western: ['western region', 'المنطقه الغربيه'],
  Eastern: ['eastern region', 'eastern province', 'المنطقه الشرقيه'],
  Southern: ['southern region', 'المنطقه الجنوبيه'],
}

interface Entry {
  alias: string
  prio: number
  ref: PlaceRef
}

function entries(): Entry[] {
  const out: Entry[] = []
  const add = (name: string, prio: number, ref: PlaceRef) => {
    for (const a of [name, placeName(name).ar, ...(ALIASES[name] ?? [])]) out.push({ alias: fold(a), prio, ref })
  }
  for (const r of REGIONS) add(r, 1, { level: 'region', key: r })
  for (const d of DEPARTMENTS) add(d, 4, { level: 'department', key: d })
  for (const o of OFFICES) add(o.office, 3, { level: 'office', key: o.office, department: o.department, officeId: o.id })
  for (const o of OFFICES)
    if (MAIN_OFFICES.includes(o.mainOffice) && o.mainOffice !== o.office && !OFFICES.some((x) => x.office === o.mainOffice)) add(o.mainOffice, 2, { level: 'mainOffice', key: o.mainOffice, department: o.department })
  return out.filter((e) => e.alias.length >= 3).sort((a, b) => b.alias.length - a.alias.length || b.prio - a.prio)
}
let ENTRIES: Entry[] | undefined

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Places named in the question, in the order they appear; the longest name wins, so "Riyadh North" beats "Riyadh". */
export function findPlaces(question: string): PlaceRef[] {
  ENTRIES ??= entries()
  let q = ` ${fold(question)} `
  const found: (PlaceRef & { at: number })[] = []
  for (const e of ENTRIES) {
    if (!q.includes(e.alias)) continue
    const m = new RegExp(`(^|[^\\p{L}\\d])(?:[وبلف]|ال)?${esc(e.alias)}(?=$|[^\\p{L}\\d])`, 'u').exec(q)
    if (!m) continue
    if (!found.some((f) => refKey(f) === refKey(e.ref))) found.push({ ...e.ref, at: m.index })
    q = q.slice(0, m.index) + ' '.repeat(m[0].length) + q.slice(m.index + m[0].length)
  }
  return found.sort((a, b) => a.at - b.at).map(({ at: _at, ...r }) => r)
}
