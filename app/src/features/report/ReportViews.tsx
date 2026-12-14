import { SNAPSHOT } from '../../data/snapshot'
import { ArrowDown, ArrowUp, ChevronRight, MessageCircleQuestion } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { GEO_ATTRIBUTION, KSA_BBOX, REGION_BBOX, REGIONS_GEO, type BBox } from '../../data/geo'
import { TODAY, YESTERDAY, causeMix, departmentPlace, officePlace, opDay, rankedOffices, regionPlace, slicePlace, spanWin, type OpDay, type Place, type Win } from '../../data/synthetic/day'
import { OP_CAUSE_LABEL } from '../../data/synthetic/events'
import { DEPARTMENTS, DEPARTMENT_ADM1, OFFICES, OFFICE_BY_ID, REGIONS, placeName } from '../../data/synthetic/org'
import { dayStartMs } from '../../domain/history'
import { formatShortDate, formatTime } from '../../domain/time'
import type { Bilingual } from '../../domain/types'
import { askExpert } from '../../app/controllers'
import { fmtInt, useT } from '../../app/i18n'
import { useApp, type ReportDay, type ReportFocus, type View } from '../../app/store'
import { expertById } from '../experts/catalog'

const L = (en: string, ar: string): Bilingual => ({ en, ar })

export const useOpDay = () => opDay(useApp((s) => Math.floor(s.clockMs / 60_000) * 60_000))

export function useReportDates() {
  const { locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  return {
    yesterday: formatShortDate(dayStartMs(clockMs, 1), locale),
    today: formatShortDate(dayStartMs(clockMs, 0), locale),
    time: formatTime(clockMs, locale),
  }
}

export function ViewSwitch() {
  const { p } = useT()
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)
  const opts: { value: View; label: Bilingual }[] = [
    { value: 'report', label: L("Today's report", 'التقرير الحالي') },
    { value: 'experts', label: L('With Digital Experts', 'مع الخبراء الرقميين') },
  ]
  return (
    <div className="seg hidden !text-[0.72rem] md:flex" role="group" aria-label={p(L('View', 'العرض'))}>
      {opts.map((o) => (
        <button key={o.value} type="button" className="whitespace-nowrap" aria-pressed={view === o.value} onClick={() => setView(o.value)} data-testid={`view-${o.value}`}>
          {p(o.label)}
        </button>
      ))}
    </div>
  )
}

const SPAN_LABEL: Record<ReportDay, Bilingual> = { today: L('today', 'اليوم'), yesterday: L('yesterday', 'أمس'), both: L('both days', 'خلال اليومين') }

export function ReportKpis({ compact = false }: { compact?: boolean }) {
  const { p } = useT()
  const D = useOpDay()
  const d = useReportDates()
  const focus = useApp((s) => s.reportFocus)
  const day = useApp((s) => s.reportDay)
  const y = slicePlace(D, YESTERDAY, focus).tally
  const t = slicePlace(D, TODAY, focus).tally
  const span = slicePlace(D, spanWin(day), focus).tally
  const where = slicePlace(D, TODAY, focus)
  const at = (x: Bilingual): Bilingual => (where.level === 'kingdom' ? x : L(`${where.name.en} · ${x.en}`, `${where.name.ar} · ${x.ar}`))
  const tiles = [
    { id: 'today', label: L('Outages today', 'انقطاعات اليوم'), value: t.outages, note: at(L(`${d.today} to ${d.time}`, `${d.today} حتى ${d.time}`)) },
    { id: 'yesterday', label: L('Outages yesterday', 'انقطاعات أمس'), value: y.outages, note: at(L(d.yesterday, d.yesterday)) },
    { id: 'substations', label: L(`Distribution substations, ${SPAN_LABEL[day].en}`, `محطات التوزيع، ${SPAN_LABEL[day].ar}`), value: span.substations, note: at(L('with at least one outage', 'بها انقطاع واحد على الأقل')) },
    { id: 'feeders', label: L(`Feeders, ${SPAN_LABEL[day].en}`, `المغذيات، ${SPAN_LABEL[day].ar}`), value: span.feeders, note: at(L('with at least one outage', 'بها انقطاع واحد على الأقل')) },
  ]
  const shown = compact ? tiles.filter((x) => x.id !== 'substations') : tiles
  return (
    <div className={`grid ${compact ? 'grid-cols-3 gap-2' : 'gap-4 sm:grid-cols-2 xl:grid-cols-4'}`} data-testid="report-kpis">
      {shown.map((x) => (
        <div key={x.id} className={compact ? 'rounded-2xl bg-se-surface px-3 py-2.5' : 'card px-5 py-4'} data-testid={`report-kpi-${x.id}`}>
          <div className={`num font-semibold tracking-tight text-se-navy ${compact ? 'text-[1.3rem]' : 'text-[2.1rem]'}`}>{fmtInt(x.value)}</div>
          <div className={`${compact ? 'text-[0.72rem]' : 'text-[0.95rem] font-medium text-ink'} leading-tight`}>{p(x.label)}</div>
          {!compact && <div className="mt-0.5 text-[0.78rem] text-muted">{p(x.note)}</div>}
        </div>
      ))}
    </div>
  )
}

type SortCol = 'outages' | 'substations' | 'feeders'
interface Sort {
  col: SortCol
  day: 'y' | 't'
  asc: boolean
}

function Cells({ y, t, strong, days }: { y: Place; t: Place; strong?: boolean; days: ReportDay }) {
  const c = `num px-2 py-1.5 text-end ${strong ? 'font-semibold' : ''}`
  const group = (x: Place) => (
    <>
      <td className={`${c} border-s border-se-line`}>{fmtInt(x.tally.outages)}</td>
      <td className={c}>{fmtInt(x.tally.substations)}</td>
      <td className={c}>{fmtInt(x.tally.feeders)}</td>
    </>
  )
  return (
    <>
      {days !== 'today' && group(y)}
      {days !== 'yesterday' && group(t)}
    </>
  )
}

/** Outages, substations and feeders per office for yesterday and today, in organisation order unless sorted, filtered to the report slice. */
export function ReportTable({ compact = false }: { compact?: boolean }) {
  const { p } = useT()
  const D = useOpDay()
  const d = useReportDates()
  const focus = useApp((s) => s.reportFocus)
  const setFocus = useApp((s) => s.setReportFocus)
  const days = useApp((s) => s.reportDay)
  const [sort, setSort] = useState<Sort | undefined>()
  const value = (y: Place, t: Place) => (sort ? (sort.day === 'y' ? y : t).tally[sort.col] : 0)
  const sorted = <T extends { y: Place; t: Place }>(xs: T[]) => (sort ? [...xs].sort((a, b) => (value(a.y, a.t) - value(b.y, b.t)) * (sort.asc ? 1 : -1)) : xs)
  const groups = sorted(
    REGIONS.filter((r) => !focus.region || r === focus.region).map((region) => ({
      region,
      y: regionPlace(D, YESTERDAY, region),
      t: regionPlace(D, TODAY, region),
      departments: sorted(
        DEPARTMENTS.filter((dep) => (!focus.department || dep === focus.department) && OFFICES.some((o) => o.department === dep && o.region === region))
          .map((dep) => ({
            dep,
            y: departmentPlace(D, YESTERDAY, dep),
            t: departmentPlace(D, TODAY, dep),
            rows: sorted(
              OFFICES.filter((o) => o.department === dep)
                .map((o) => ({ o, y: officePlace(D, YESTERDAY, o.id), t: officePlace(D, TODAY, o.id) }))
                .filter((r) => r.y.tally.outages || r.t.tally.outages || r.o.id === focus.officeId),
            ),
          }))
          .filter((g) => g.rows.length),
      ),
    })),
  )
  const cols = (days === 'both' ? 6 : 3) + 1
  const head = (x: Bilingual, col: SortCol, day: 'y' | 't') => {
    const on = sort?.col === col && sort.day === day
    const next = () => setSort(!on ? { col, day, asc: false } : !sort.asc ? { col, day, asc: true } : undefined)
    return (
      <th className="px-2 py-1.5 text-end font-medium" aria-sort={on ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
        <button type="button" onClick={next} className={`inline-flex items-center gap-0.5 hover:text-se-blue ${on ? 'text-se-navy' : ''}`} data-testid={`report-sort-${day}-${col}`}>
          {p(x)}
          {on && (sort.asc ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />)}
        </button>
      </th>
    )
  }
  const heads = (day: 'y' | 't') => (
    <Fragment key={day}>
      {head(L('Outages', 'الانقطاعات'), 'outages', day)}
      {head(L('Substations', 'المحطات'), 'substations', day)}
      {head(L('Feeders', 'المغذيات'), 'feeders', day)}
    </Fragment>
  )
  const total = slicePlace(D, TODAY, focus)
  return (
    <div className={`scroll-thin overflow-auto ${compact ? 'max-h-[26rem]' : ''}`} data-testid="report-table" data-days={days}>
      <table className="w-full border-collapse text-[0.82rem]">
        <thead className="sticky top-0 bg-white text-[0.72rem] text-muted">
          <tr>
            <th rowSpan={2} className="px-2 py-1.5 text-start font-medium">
              {p(L('Department / office', 'الإدارة / المكتب'))}
            </th>
            {days !== 'today' && (
              <th colSpan={3} className="num border-s border-se-line px-2 pt-1.5 text-center font-semibold text-ink">
                {p(L(`Yesterday · ${d.yesterday}`, `أمس · ${d.yesterday}`))}
              </th>
            )}
            {days !== 'yesterday' && (
              <th colSpan={3} className="num border-s border-se-line px-2 pt-1.5 text-center font-semibold text-ink">
                {p(L(`Today · to ${d.time}`, `اليوم · حتى ${d.time}`))}
              </th>
            )}
          </tr>
          <tr className="border-b border-se-line">
            {days !== 'today' && heads('y')}
            {days !== 'yesterday' && heads('t')}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <Fragment key={g.region}>
              <tr className="bg-se-pale/60">
                <td colSpan={cols} className="px-2 py-1.5 text-[0.75rem] font-semibold uppercase tracking-wide text-se-navy">
                  <button type="button" className="uppercase hover:underline" onClick={() => setFocus({ region: g.region })} data-testid="report-region">
                    {p(placeName(g.region))}
                  </button>
                </td>
              </tr>
              {g.departments.map(({ dep, y, t, rows }) => (
                <Fragment key={dep}>
                  <tr
                    className={`cursor-pointer border-t border-se-line hover:bg-se-pale ${focus.department === dep && !focus.officeId ? 'bg-se-pale' : 'bg-se-surface'}`}
                    onClick={() => setFocus({ region: g.region, department: dep })}
                    data-testid="report-dept"
                    data-department={dep}
                  >
                    <td className="px-2 py-1.5 font-semibold">{p(placeName(dep))}</td>
                    <Cells y={y} t={t} days={days} strong />
                  </tr>
                  {!compact &&
                    rows.map(({ o, y, t }) => (
                      <tr
                        key={o.id}
                        className={`cursor-pointer border-t border-se-line/60 hover:bg-se-pale/60 ${focus.officeId === o.id ? 'bg-se-pale font-semibold' : ''}`}
                        onClick={() => setFocus({ region: o.region, department: o.department, officeId: o.id })}
                        data-testid="report-row"
                        data-office={o.office}
                        data-focused={focus.officeId === o.id || undefined}
                      >
                        <td className="px-2 py-1.5 ps-5">{p(placeName(o.office))}</td>
                        <Cells y={y} t={t} days={days} />
                      </tr>
                    ))}
                </Fragment>
              ))}
            </Fragment>
          ))}
          <tr className="border-t-2 border-se-navy/30 font-semibold" data-testid="report-total">
            <td className="px-2 py-2">{total.level === 'kingdom' ? p(L('Total', 'الإجمالي')) : p(L(`Total · ${total.name.en}`, `الإجمالي · ${total.name.ar}`))}</td>
            <Cells y={slicePlace(D, YESTERDAY, focus)} t={total} days={days} strong />
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- slice bar

/** Questions about the slice on screen, offered ahead of the report's usual prompts. */
export function useSlicePrompts(): Bilingual[] {
  const focus = useApp((s) => s.reportFocus)
  return useMemo(() => {
    const o = focus.officeId ? OFFICE_BY_ID.get(focus.officeId) : undefined
    if (o) {
      const n = placeName(o.office)
      return [L(`Tell me about ${n.en}`, `أخبرني عن ${n.ar}`), ...(o.office === 'Al Khobar' ? [] : [L(`Compare ${n.en} and Al Khobar`, `قارن ${n.ar} والخبر`)])]
    }
    const key = focus.department ?? focus.region
    if (!key) return []
    const n = placeName(key)
    return [L(`Which offices had the most outages in ${n.en}?`, `أي المكاتب سجلت أكثر الانقطاعات في ${n.ar}؟`), L(`How many outages in ${n.en} today?`, `كم انقطاعاً في ${n.ar} اليوم؟`)]
  }, [focus])
}


function crumbsOf(f: ReportFocus): { label: Bilingual; f: ReportFocus }[] {
  const out: { label: Bilingual; f: ReportFocus }[] = [{ label: L('All regions', 'كل المناطق'), f: {} }]
  if (f.region) out.push({ label: placeName(f.region), f: { region: f.region } })
  if (f.department) out.push({ label: placeName(f.department), f: { region: f.region, department: f.department } })
  const o = f.officeId ? OFFICE_BY_ID.get(f.officeId) : undefined
  if (o) out.push({ label: placeName(o.office), f })
  return out
}

/** Where the report is sliced to, which days it shows, and a way to hand the slice to the expert. */
export function ReportSliceBar() {
  const { p, locale } = useT()
  const D = useOpDay()
  const focus = useApp((s) => s.reportFocus)
  const setFocus = useApp((s) => s.setReportFocus)
  const day = useApp((s) => s.reportDay)
  const setDay = useApp((s) => s.setReportDay)
  const busy = useApp((s) => s.expertBusy)
  const expert = expertById(useApp((s) => s.expertId))
  const place = slicePlace(D, TODAY, focus)
  const crumbs = crumbsOf(focus)
  const days: { value: ReportDay; label: Bilingual }[] = [
    { value: 'both', label: L('Both days', 'اليومان') },
    { value: 'yesterday', label: L('Yesterday', 'أمس') },
    { value: 'today', label: L('Today', 'اليوم') },
  ]
  const when = day === 'both' ? L('', '') : day === 'today' ? L(' today', ' اليوم') : L(' yesterday', ' أمس')
  const question =
    place.level === 'office'
      ? L(`Tell me about ${place.name.en}${when.en}`, `أخبرني عن ${place.name.ar}${when.ar}`)
      : L(`Which offices had the most outages in ${place.name.en}${when.en}?`, `أي المكاتب سجلت أكثر الانقطاعات في ${place.name.ar}${when.ar}؟`)
  return (
    <div className="card flex flex-wrap items-center gap-3 px-4 py-2.5" data-testid="report-slice" data-level={place.level}>
      <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[0.88rem]" aria-label={p(L('Report slice', 'نطاق التقرير'))}>
        {crumbs.map((c, i) => (
          <span key={i} className="inline-flex items-center gap-1">
            {i > 0 && <ChevronRight size={14} className="text-muted rtl:rotate-180" aria-hidden />}
            <button type="button" onClick={() => setFocus(c.f)} className={i === crumbs.length - 1 ? 'font-semibold text-se-navy' : 'text-se-blue hover:underline'} data-testid="report-crumb">
              {p(c.label)}
            </button>
          </span>
        ))}
      </nav>
      <div className="seg !text-[0.75rem]" role="group" aria-label={p(L('Days shown', 'الأيام المعروضة'))}>
        {days.map((x) => (
          <button key={x.value} type="button" aria-pressed={day === x.value} onClick={() => setDay(x.value)} data-testid={`report-day-${x.value}`}>
            {p(x.label)}
          </button>
        ))}
      </div>
      {place.level !== 'kingdom' && (
        <button type="button" className="btn btn-ghost !py-1.5 !text-[0.82rem]" disabled={busy} onClick={() => void askExpert(locale === 'ar' ? question.ar : question.en)} data-testid="report-ask">
          <MessageCircleQuestion size={15} aria-hidden />
          {p(L(`Ask ${expert.persona.en} about ${place.name.en}`, `اسأل ${expert.persona.ar} عن ${place.name.ar}`))}
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- map

const MW = 1400
const MH = 620

function projector(bb: BBox) {
  const [x0, y0, x1, y1] = bb
  const kx = Math.cos(((y0 + y1) / 2) * (Math.PI / 180))
  const s = Math.min(MW / ((x1 - x0) * kx), MH / (y1 - y0)) * 0.92
  const ox = (MW - (x1 - x0) * kx * s) / 2
  const oy = (MH - (y1 - y0) * s) / 2
  return ([lng, lat]: number[]) => [ox + (lng - x0) * kx * s, oy + (y1 - lat) * s] as [number, number]
}

/** Area centroid of the largest ring, so labels sit inside the province. */
function anchor(f: (typeof REGIONS_GEO.features)[number]): [number, number] {
  const rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((poly) => poly[0])
  let best: [number, number] = [0, 0]
  let bestA = 0
  for (const r of rings) {
    let a = 0
    let cx = 0
    let cy = 0
    for (let i = 0; i < r.length - 1; i++) {
      const k = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]
      a += k
      cx += (r[i][0] + r[i + 1][0]) * k
      cy += (r[i][1] + r[i + 1][1]) * k
    }
    if (Math.abs(a) > bestA) {
      bestA = Math.abs(a)
      best = [cx / (3 * a), cy / (3 * a)]
    }
  }
  return best
}

const fill = (n: number) => (n >= 10 ? '#F4B4AC' : n >= 4 ? '#F9D3A5' : n > 0 ? '#FCEBC8' : '#FFFFFF')
const tone = (n: number) => (n >= 10 ? '#B42318' : n >= 4 ? '#B54708' : '#7A5A00')
const regionOfDepartment = (dep: string) => OFFICES.find((o) => o.department === dep)?.region
const departmentsIn = (adm1: string) => DEPARTMENTS.filter((d) => DEPARTMENT_ADM1[d] === adm1)

function provinceOutages(D: OpDay, w: Win): Record<string, number> {
  const m: Record<string, number> = {}
  for (const dep of DEPARTMENTS) {
    const id = DEPARTMENT_ADM1[dep]
    if (id) m[id] = (m[id] ?? 0) + departmentPlace(D, w, dep).tally.outages
  }
  return m
}

/** The places one level below the slice, by outages: regions, then departments, then offices. */
function childrenOf(D: OpDay, w: Win, place: Place): Place[] {
  const by = (a: Place, b: Place) => b.tally.outages - a.tally.outages || b.tally.feeders - a.tally.feeders || a.key.localeCompare(b.key)
  if (place.level === 'kingdom') return REGIONS.map((r) => regionPlace(D, w, r)).sort(by)
  if (place.level === 'region') return [...new Set(place.offices.map((o) => o.department))].map((dep) => departmentPlace(D, w, dep)).sort(by)
  if (place.level === 'department') return place.offices.map((o) => officePlace(D, w, o.id)).filter((x) => x.tally.outages).sort(by)
  return []
}

const focusOfPlace = (x: Place): ReportFocus => {
  const o = x.offices[0]
  if (x.level === 'office') return { region: o.region, department: o.department, officeId: o.id }
  if (x.level === 'department') return { region: o?.region, department: x.key }
  if (x.level === 'region') return { region: x.key }
  return {}
}

/** Provinces shaded by the slice's outages; clicking one narrows the report to its region, then its department. */
export function ReportMap() {
  const { p, locale } = useT()
  const D = useOpDay()
  const focus = useApp((s) => s.reportFocus)
  const setFocus = useApp((s) => s.setReportFocus)
  const day = useApp((s) => s.reportDay)
  const w = spanWin(day)
  const place = slicePlace(D, w, focus)
  const counts = provinceOutages(D, w)
  const lit = [...new Set(place.level === 'kingdom' ? [] : place.offices.map((o) => DEPARTMENT_ADM1[o.department]).filter(Boolean))]
  const litKey = lit.join()
  const narrow = (place.level === 'department' || place.level === 'office') && lit.length === 1
  const view: BBox = useMemo(() => {
    const ids = litKey ? litKey.split(',') : []
    if (!ids.length) return KSA_BBOX
    const bbs = ids.map((id) => REGION_BBOX[id])
    const u: BBox = [Math.min(...bbs.map((b) => b[0])), Math.min(...bbs.map((b) => b[1])), Math.max(...bbs.map((b) => b[2])), Math.max(...bbs.map((b) => b[3]))]
    const padX = (u[2] - u[0]) * 0.35
    const padY = (u[3] - u[1]) * 0.2
    return [u[0] - padX, u[1] - padY, u[2] + padX, u[3] + padY]
  }, [litKey])
  const proj = useMemo(() => projector(view), [view])
  const shapes = useMemo(
    () =>
      REGIONS_GEO.features.map((f) => {
        const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
        const d = polys.map((poly) => poly.map((ring) => 'M' + ring.map((pt) => proj(pt).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z').join('')).join('')
        const region = SNAPSHOT.regions.find((r) => r.id === f.properties.id)
        return { id: f.properties.id, name: region ? region.name[locale] : locale === 'ar' ? f.properties.nameAr : f.properties.nameEn, d, at: proj(anchor(f)) }
      }),
    [proj, locale],
  )
  const click = (adm1: string) => {
    const deps = departmentsIn(adm1)
    const region = deps.length ? regionOfDepartment(deps[0]) : undefined
    if (!region) return
    if (focus.region !== region) return setFocus({ region })
    const top = deps.map((dep) => departmentPlace(D, w, dep)).sort((a, b) => b.tally.outages - a.tally.outages)[0]
    if (top && focus.department !== top.key) setFocus({ region, department: top.key })
  }
  const kids = childrenOf(D, w, place)
  const max = Math.max(1, ...kids.map((k) => k.tally.outages))
  const level = L(
    place.level === 'kingdom' ? 'Regions' : place.level === 'region' ? 'Departments' : 'Offices with outages',
    place.level === 'kingdom' ? 'المناطق' : place.level === 'region' ? 'الإدارات' : 'المكاتب التي بها انقطاعات',
  )
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit] bg-[#DCEAF8]" data-testid="report-map" data-level={place.level}>
      <svg viewBox={`0 0 ${MW} ${MH}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label={p(L('Outages by administrative region', 'الانقطاعات حسب المنطقة الإدارية'))}>
        {shapes.map((sh) => (
          <path
            key={sh.id}
            d={sh.d}
            fill={fill(counts[sh.id] ?? 0)}
            opacity={lit.length && !lit.includes(sh.id) ? 0.45 : 1}
            stroke={lit.includes(sh.id) ? '#0066CC' : '#9FB3D1'}
            strokeWidth={lit.includes(sh.id) ? 2.5 : 1}
            className="cursor-pointer hover:brightness-95"
            onClick={() => click(sh.id)}
            data-testid={`report-adm1-${sh.id}`}
          >
            <title>{`${sh.name}: ${counts[sh.id] ?? 0}`}</title>
          </path>
        ))}
        {shapes
          .filter((sh) => counts[sh.id] && (!lit.length || lit.includes(sh.id)))
          .map((sh) => {
            const n = narrow ? place.tally.outages : counts[sh.id]
            return (
              <g key={sh.id} transform={`translate(${sh.at[0]},${sh.at[1]})`} className="pointer-events-none" data-testid="report-map-bubble">
                <circle r={20} fill="#FFFFFF" stroke={tone(n)} strokeWidth={2.5} />
                <text textAnchor="middle" dy="0.35em" fontSize={18} fontWeight={700} fill={tone(n)}>
                  {n}
                </text>
                <text textAnchor="middle" y={36} fontSize={14} fontWeight={600} fill="#1F2A44">
                  {narrow ? p(place.name) : sh.name}
                </text>
              </g>
            )
          })}
      </svg>
      {kids.length > 0 && (
        <div className="absolute end-3 top-3 w-[19rem] rounded-xl bg-white/95 px-3 py-2.5 shadow-sm" data-testid="report-map-list">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <span className="eyebrow">{p(level)}</span>
            <span className="text-[0.7rem] text-muted">{p(L(`Outages, ${SPAN_LABEL[day].en}`, `الانقطاعات، ${SPAN_LABEL[day].ar}`))}</span>
          </div>
          <ul className="scroll-thin max-h-[19rem] space-y-0.5 overflow-y-auto">
            {kids.slice(0, 12).map((k) => (
              <li key={`${k.level}-${k.key}`}>
                <button
                  type="button"
                  onClick={() => setFocus(focusOfPlace(k))}
                  className="grid w-full grid-cols-[minmax(0,1fr)_5rem_2rem] items-center gap-2 rounded-lg px-2 py-1 text-start hover:bg-se-surface"
                  data-testid="report-map-row"
                  data-place={k.key}
                >
                  <span className="truncate text-[0.84rem] font-medium text-se-navy">{p(k.name)}</span>
                  <span className="block h-1.5 overflow-hidden rounded-full bg-se-surface">
                    <span className="block h-full rounded-full bg-se-blue/60" style={{ width: `${Math.max(3, (k.tally.outages / max) * 100)}%` }} />
                  </span>
                  <span className="num text-end text-[0.88rem] font-semibold" style={{ color: k.tally.outages ? tone(k.tally.outages) : undefined }}>
                    {k.tally.outages}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="absolute bottom-3 start-3 max-w-[24rem] rounded-xl bg-white/95 px-3 py-2 text-[0.72rem] leading-snug text-muted shadow-sm" data-testid="report-map-legend">
        <div className="mb-1 flex items-center gap-2 font-semibold text-ink">
          {[1, 4, 10].map((n) => (
            <span key={n} className="inline-flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded-sm border border-[#9FB3D1]" style={{ background: fill(n) }} />
              {n === 1 ? '1–3' : n === 4 ? '4–9' : '10+'}
            </span>
          ))}
        </div>
        {p(L(`Bubble and shade: outages ${SPAN_LABEL[day].en}, by the administrative region of each department. Departments do not follow provincial borders exactly.`, `الدائرة واللون: الانقطاعات ${SPAN_LABEL[day].ar} حسب المنطقة الإدارية لكل إدارة. لا تتطابق الإدارات مع حدود المناطق تماماً.`))}
        <div className="mt-0.5 text-[0.62rem]" dir="ltr">
          {GEO_ATTRIBUTION}
        </div>
      </div>
    </div>
  )
}

/** The offices the experts would look at first: today's outages read with their customers and causes. */
export function OfficeWatch({ limit = 6 }: { limit?: number }) {
  const { p } = useT()
  const D = useOpDay()
  const list = rankedOffices(D, TODAY, 'minutes').slice(0, limit)
  const byCount = rankedOffices(D, TODAY)[0]
  return (
    <div data-testid="office-watch">
      <p className="mb-2 text-[0.8rem] text-muted">
        {p(
          L(
            `Ranked by customer-minutes today. By count alone, ${byCount?.name.en ?? ''} leads.`,
            `مرتبة حسب دقائق انقطاع العملاء اليوم. ولو رُتبت حسب العدد وحده لتصدر ${byCount?.name.ar ?? ''}.`,
          ),
        )}
      </p>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {list.map((o, i) => {
          const cause = causeMix(o.events)[0]
          return (
            <button
              key={o.key}
              type="button"
              onClick={() => void askExpert(p(L(`Tell me about ${o.name.en}`, `أخبرني عن ${o.name.ar}`)))}
              className="group flex items-start gap-3 rounded-2xl border border-se-line bg-white px-3 py-2.5 text-start hover:border-se-blue"
              data-testid="office-watch-row"
              data-office={o.key}
            >
              <span className="num mt-0.5 w-5 shrink-0 text-center text-[0.8rem] font-semibold text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-se-navy">{p(o.name)}</span>
                <span className="block truncate text-[0.72rem] text-muted">
                  {p(placeName(o.offices[0].department))}
                  {cause ? ` · ${p(OP_CAUSE_LABEL[cause.cause])}` : ''}
                </span>
                <span className="num mt-1 block text-[0.78rem]">
                  {fmtInt(o.tally.outages)} {p(o.tally.outages === 1 ? L('outage', 'انقطاع') : L('outages', 'انقطاعات'))} · {fmtInt(o.tally.customers)} {p(L('customers', 'عميل'))}
                  {o.tally.customersOff ? <span className="font-semibold text-sev-red"> · {fmtInt(o.tally.customersOff)} {p(L('still off', 'دون كهرباء'))}</span> : null}
                </span>
              </span>
              <MessageCircleQuestion size={15} className="mt-1 shrink-0 text-muted group-hover:text-se-blue" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
