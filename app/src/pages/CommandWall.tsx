import { Pause, Play, Radio, Route, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import logoAr from '../assets/brand/se-logo-ar.svg?url'
import logoEn from '../assets/brand/se-logo-en.svg?url'
import { SNAPSHOT } from '../data/snapshot'
import { isIncidentActive } from '../domain/analytics'
import { formatDate, formatTime, toMs } from '../domain/time'
import { useKpis } from '../features/dashboard/KpiRow'
import { IncidentList, RegionalReserve } from '../features/dashboard/IncidentList'
import { GridMap } from '../features/map/GridMap'
import { CountUp } from '../features/shared/CountUp'
import { fmtInt, useT } from '../app/i18n'
import { useApp } from '../app/store'

const TOUR_MS = 14_000

function useTour(on: boolean) {
  const clockMs = useApp((s) => s.clockMs)
  const bucket = Math.floor(clockMs / 600_000) * 600_000
  const stops = useMemo(
    () => [
      undefined,
      ...SNAPSHOT.incidents
        .filter((i) => isIncidentActive(i, bucket))
        .sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'))
        .map((i) => i.substationId),
    ],
    [bucket],
  )
  const [i, setI] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => setI((x) => x + 1), TOUR_MS)
    return () => clearInterval(id)
  }, [on])
  const stop = stops[i % stops.length]
  useEffect(() => {
    if (!on) return
    const s = useApp.getState()
    if (stop) s.selectSubstation(stop)
    else s.backToKingdom()
  }, [stop, on])
  return on ? stop : undefined
}

function Ticker() {
  const { p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  const items = useMemo(
    () =>
      SNAPSHOT.incidents
        .flatMap((inc) => inc.timeline.map((o) => ({ o, inc })))
        .filter(({ o }) => toMs(o.atUtc) <= minute)
        .sort((a, b) => toMs(b.o.atUtc) - toMs(a.o.atUtc))
        .slice(0, 10),
    [minute],
  )
  if (!items.length) return null
  const row = (copy: number) =>
    items.map(({ o, inc }, k) => (
      <span key={`${copy}-${inc.id}-${k}`} className="inline-flex items-center gap-2 pe-12" aria-hidden={copy > 0 || undefined}>
        <span className="num font-semibold text-[#7FC4FF]">{formatTime(o.atUtc, locale)}</span>
        <span className="font-medium text-white/90">{p(SNAPSHOT.substations.find((s) => s.id === inc.substationId)!.name)}</span>
        <span className="text-white/65">{p(o.text)}</span>
      </span>
    ))
  return (
    <div className="overflow-hidden whitespace-nowrap border-t border-white/10 bg-black/25 py-3 text-[1rem]" data-testid="wall-ticker">
      <div className={`ticker inline-flex ${locale === 'ar' ? 'ticker-rtl' : ''}`}>
        {row(0)}
        {row(1)}
      </div>
    </div>
  )
}

export function CommandWall() {
  const { t, p, locale } = useT()
  const navigate = useNavigate()
  const { national: k } = useKpis()
  const clockMs = useApp((s) => s.clockMs)
  const playing = useApp((s) => s.clockPlaying)
  const setPlaying = useApp((s) => s.setClockPlaying)
  const [tour, setTour] = useState(true)
  const stop = useTour(tour)
  const ar = locale === 'ar'
  const exit = () => {
    useApp.getState().backToKingdom()
    navigate({ pathname: '/overview', search: window.location.hash.split('?')[1] ?? '' })
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !useApp.getState().reportSubstationId && exit()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const focus = stop ? SNAPSHOT.substations.find((s) => s.id === stop) : undefined
  const tiles = [
    { k: t('kpiIncidents'), v: k.activeIncidents, sub: ar ? `${k.criticalIncidents} حرج` : `${k.criticalIncidents} critical`, c: '#FF7A6E' },
    { k: t('kpiCustomers'), v: k.interrupted.connections, sub: ar ? `${k.interrupted.critical} منشأة حرجة` : `${k.interrupted.critical} critical facilities`, c: '#FF7A6E' },
    { k: t('kpiAttention'), v: k.attention, sub: ar ? `من ${SNAPSHOT.substations.length} محطة نقل مراقبة` : `of ${SNAPSHOT.substations.length} monitored`, c: '#FFB547' },
    { k: t('kpiProgress'), v: Math.round(k.progress.pct), suffix: '%', sub: `${fmtInt(k.progress.restored)} / ${fmtInt(k.progress.affected)}`, c: '#4FD1A5' },
  ]
  return (
    <div className="wall flex h-full flex-col overflow-hidden text-white" data-testid="command-wall">
      <header className="flex items-center gap-5 px-8 pb-4 pt-5">
        <div className="rounded-2xl bg-white px-3 py-2">
          <img src={ar ? logoAr : logoEn} alt={ar ? 'الشركة السعودية للكهرباء' : 'Saudi Electricity'} className="h-10 w-auto" />
        </div>
        <div className="me-auto min-w-0">
          <div className="text-[0.85rem] font-medium uppercase tracking-[0.18em] text-[#7FC4FF]">{ar ? 'مركز القيادة الوطني' : 'National command view'}</div>
          <h1 className="truncate text-[1.9rem] font-semibold leading-tight">{t('appTitle')}</h1>
        </div>
        {focus && (
          <div key={focus.id} className="fade-up hidden items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-[1rem] lg:flex" data-testid="wall-focus">
            <Radio size={16} className="text-[#FF7A6E]" />
            {p(focus.name)}
          </div>
        )}
        <div className="text-end">
          <div className="num text-[2.6rem] font-semibold leading-none tracking-tight">{formatTime(clockMs, locale, false)}</div>
          <div className="text-[0.82rem] text-white/60">
            {formatDate(clockMs, locale)} · {ar ? 'بتوقيت الرياض' : 'AST'}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setPlaying(!playing)} className="wall-btn" aria-label={playing ? t('pause') : t('replay')} aria-pressed={playing} data-testid="wall-play">
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button type="button" onClick={() => setTour(!tour)} className="wall-btn" aria-pressed={tour} aria-label={ar ? 'جولة تلقائية' : 'Auto tour'} title={ar ? 'جولة تلقائية' : 'Auto tour'} data-testid="wall-tour">
            <Route size={18} />
          </button>
          <button type="button" onClick={exit} className="wall-btn" aria-label={ar ? 'خروج' : 'Exit'} data-testid="wall-exit">
            <X size={18} />
          </button>
        </div>
      </header>

      <div className="grid grid-cols-4 gap-4 px-8">
        {tiles.map((x) => (
          <div key={x.k} className="rounded-2xl border border-white/10 bg-white/[0.06] px-5 py-4" data-testid="wall-kpi">
            <div className="text-[0.95rem] text-white/70">{x.k}</div>
            <div className="num mt-1 text-[3.4rem] font-semibold leading-none tracking-tight" style={{ color: x.c }}>
              <CountUp value={x.v} format={(n) => `${fmtInt(n)}${x.suffix ?? ''}`} />
            </div>
            <div className="mt-1.5 text-[0.88rem] text-white/60">{x.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_30rem] gap-4 px-8 py-4">
        <div className="min-h-0 overflow-hidden rounded-[22px] border border-white/10 text-ink shadow-2xl">
          <GridMap />
        </div>
        <div className="flex min-h-0 flex-col gap-4">
          <div className="flex min-h-0 flex-1 flex-col rounded-[22px] bg-white p-4 text-ink">
            <div className="eyebrow mb-3">{t('priorityIncidents')}</div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto pe-1">
              <IncidentList navigateOnSelect={false} limit={4} />
            </div>
          </div>
          <div className="rounded-[22px] bg-white p-4 text-ink">
            <div className="eyebrow mb-3">{t('regionalReserve')}</div>
            <RegionalReserve />
          </div>
        </div>
      </div>
      <Ticker />
    </div>
  )
}
