import { ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import { useMemo } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import { incidentPhase, incidentsInScope, interruptedCustomers, regionSummaries } from '../../domain/analytics'
import { formatDuration, formatTime, toMs } from '../../domain/time'
import { fmtInt, useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { go } from '../../app/controllers'
import { SeverityChip } from '../shared/ui'

const PHASE = {
  pending: { en: 'Pending', ar: 'معلق' },
  active: { en: 'Active', ar: 'نشط' },
  restoring: { en: 'Restoring', ar: 'قيد الاستعادة' },
  resolved: { en: 'Resolved', ar: 'تم الحل' },
}

export function IncidentList({ navigateOnSelect = true, limit }: { navigateOnSelect?: boolean; limit?: number }) {
  const { t, p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const window = useApp((s) => s.window)
  const regionId = useApp((s) => s.regionId)
  const selected = useApp((s) => s.incidentId)
  const selectIncident = useApp((s) => s.selectIncident)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  const list = useMemo(() => incidentsInScope(minute, regionId ? { regionId } : {}, window), [minute, regionId, window])
  const Chevron = locale === 'ar' ? ChevronLeft : ChevronRight
  if (!list.length) return <p className="py-6 text-center text-[0.9rem] text-muted">{locale === 'ar' ? 'لا توجد حوادث ضمن النطاق.' : 'No incidents in scope.'}</p>
  return (
    <ul className="space-y-2.5" data-testid="incident-list">
      {list.slice(0, limit).map((inc) => {
        const ss = SNAPSHOT.substations.find((s) => s.id === inc.substationId)!
        const phase = incidentPhase(inc, minute)
        const cust = interruptedCustomers(minute, {}, inc.id).connections
        const since = minute - toMs(inc.eventAtUtc)
        return (
          <li key={inc.id}>
            <button
              type="button"
              onClick={() => {
                selectIncident(inc.id)
                if (navigateOnSelect) go('/outages')
              }}
              className={`group w-full rounded-2xl border p-3.5 text-start transition-colors hover:border-se-blue hover:bg-se-pale/40 ${selected === inc.id ? 'border-se-blue bg-se-pale/50' : 'border-se-line bg-white'}`}
              data-testid={`incident-${inc.id}`}
            >
              <div className="flex items-center gap-2">
                <SeverityChip severity={inc.severity} />
                <span className="chip bg-se-surface text-muted">{PHASE[phase][locale]}</span>
                <span className="num ms-auto text-[0.72rem] text-muted">{inc.id}</span>
              </div>
              <div className="mt-2 text-[0.98rem] font-semibold leading-snug">{p(inc.title)}</div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8rem] text-muted">
                <span>{p(SNAPSHOT.regions.find((r) => r.id === ss.regionId)!.name)}</span>
                <span className="flex items-center gap-1">
                  <Clock size={12} /> {formatTime(inc.eventAtUtc, locale)}
                  {phase !== 'resolved' && <span className="num">· {formatDuration(since, locale)}</span>}
                </span>
                {cust > 0 && (
                  <span className="num font-semibold text-sev-red">
                    {fmtInt(cust)} {t('connections')}
                  </span>
                )}
                <Chevron size={16} className="ms-auto text-muted group-hover:text-se-blue" />
              </div>
              {phase !== 'resolved' && inc.estimatedRestoration && <RestorationCountdown eventMs={toMs(inc.eventAtUtc)} est={inc.estimatedRestoration} clockMs={clockMs} />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function RestorationCountdown({ eventMs, est, clockMs }: { eventMs: number; est: { fromHours: number; toHours: number }; clockMs: number }) {
  const { locale } = useT()
  const open = eventMs + est.fromHours * 3_600_000
  const close = eventMs + est.toHours * 3_600_000
  const pct = Math.min(100, Math.max(0, ((clockMs - eventMs) / (close - eventMs)) * 100))
  const ar = locale === 'ar'
  const text =
    clockMs < open
      ? ar
        ? `تقدير الاستعادة خلال ${formatDuration(open - clockMs, locale)} – ${formatDuration(close - clockMs, locale)}`
        : `Restoration estimate in ${formatDuration(open - clockMs, locale)} – ${formatDuration(close - clockMs, locale)}`
      : clockMs < close
        ? ar
          ? `نافذة الاستعادة المقدرة مفتوحة · تغلق خلال ${formatDuration(close - clockMs, locale)}`
          : `Estimated restoration window open · closes in ${formatDuration(close - clockMs, locale)}`
        : ar
          ? 'تجاوز نافذة الاستعادة المقدرة'
          : 'Past the estimated restoration window'
  return (
    <div className="mt-2" data-testid="etr-countdown">
      <div className="flex items-center justify-between gap-2 text-[0.74rem]">
        <span className="num font-medium text-se-navy">{text}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-se-surface" dir="ltr">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: clockMs < close ? '#0066CC' : '#E08A00' }} />
      </div>
    </div>
  )
}

export function RegionalReserve() {
  const { t, p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  const regs = useMemo(() => regionSummaries(minute).sort((a, b) => a.reservePct - b.reservePct).slice(0, 5), [minute])
  return (
    <div data-testid="regional-reserve">
      <ul className="space-y-2.5">
        {regs.map((r) => {
          const reg = SNAPSHOT.regions.find((x) => x.id === r.regionId)!
          const pct = Math.max(0, r.reservePct)
          const tone = pct < 5 ? '#E08A00' : '#1FBC8E'
          return (
            <li key={r.regionId}>
              <div className="flex items-baseline justify-between text-[0.85rem]">
                <span className="font-medium">
                  {p(reg.name)}
                  {r.stressed && <span className="chip ms-2 bg-sev-amber-soft text-[#9A6200]">{locale === 'ar' ? 'ضغط إقليمي' : 'Regional stress'}</span>}
                </span>
                <span className="num text-muted">
                  {fmtInt(r.reserveMw)} MW · {pct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-se-surface">
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct * 6)}%`, background: tone }} />
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-[0.72rem] leading-relaxed text-muted">
        {locale === 'ar'
          ? 'الاحتياطي = السعة المتاحة − الطلب المتوقع للذروة على المستوى الإقليمي (ميجاواط)، بعد تطبيق أحداث الضغط الإقليمي.'
          : 'Reserve = available capacity − forecast peak demand at regional level (MW), after regional stress events.'}{' '}
        {t('observed')}: {formatTime(minute, locale)}
      </p>
    </div>
  )
}
