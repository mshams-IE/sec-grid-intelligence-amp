import { Activity, Gauge, TrendingUp, Users } from 'lucide-react'
import { useMemo } from 'react'
import { computeKpis } from '../../domain/analytics'
import { formatTime, type TimeWindow } from '../../domain/time'
import { SNAPSHOT } from '../../data/snapshot'
import { fmt1, fmtInt, useT, type DictKey } from '../../app/i18n'
import { useApp } from '../../app/store'
import { CountUp } from '../shared/CountUp'
import { InfoPopover } from '../shared/ui'

const STEP = 15 * 60_000
const POINTS = 25

function useKpiHistory() {
  const clockMs = useApp((s) => s.clockMs)
  const window = useApp((s) => s.window)
  const bucket = Math.floor(clockMs / STEP) * STEP
  return useMemo(() => {
    const out: { incidents: number; customers: number; attention: number; progress: number }[] = []
    for (let i = POINTS - 1; i >= 0; i--) {
      const k = computeKpis(bucket - i * STEP, window)
      out.push({ incidents: k.activeIncidents, customers: k.interrupted.connections, attention: k.attention, progress: k.progress.pct })
    }
    return out
  }, [bucket, window])
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const w = 300
  const h = 46
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)])
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const id = `spark-${color.slice(1)}`
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="spark h-full w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="spark-line" />
    </svg>
  )
}

const WIN_KEY: Record<TimeWindow, DictKey> = { today: 'windowToday', '6h': 'window6h', '24h': 'window24h' }

export function useKpis() {
  const clockMs = useApp((s) => s.clockMs)
  const window = useApp((s) => s.window)
  const regionId = useApp((s) => s.regionId)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  return useMemo(() => ({ national: computeKpis(minute, window), scoped: regionId ? computeKpis(minute, window, { regionId }) : undefined }), [minute, window, regionId])
}

export function KpiRow() {
  const { t, p, locale } = useT()
  const { national: k, scoped } = useKpis()
  const window = useApp((s) => s.window)
  const clockMs = useApp((s) => s.clockMs)
  const regionId = useApp((s) => s.regionId)
  const region = SNAPSHOT.regions.find((r) => r.id === regionId)
  const obs = formatTime(clockMs, locale)
  const ar = locale === 'ar'
  const hist = useKpiHistory()
  const hourAgo = hist[hist.length - 5]

  const cards = [
    {
      key: 'kpiIncidents' as DictKey,
      icon: Activity,
      value: fmtInt(k.activeIncidents),
      num: k.activeIncidents,
      series: hist.map((h) => h.incidents),
      delta: k.activeIncidents - hourAgo.incidents,
      worseUp: true,
      sub: ar ? `${k.criticalIncidents} حرج` : `${k.criticalIncidents} critical`,
      scoped: scoped && `${p(region!.name)}: ${scoped.activeIncidents}`,
      tone: k.criticalIncidents ? '#D92D20' : '#001F5E',
      def: ar
        ? 'الحوادث المسجلة حتى وقت الساعة الحالي وغير المحلولة بعد. الحادث مرئي عند وقت اكتشافه، ويُحتسب نشطاً حتى وقت حله.'
        : 'Incidents detected at or before the application clock and not yet resolved. An incident becomes visible at its detection time and counts until its resolution time.',
    },
    {
      key: 'kpiCustomers' as DictKey,
      icon: Users,
      value: fmtInt(k.interrupted.connections),
      num: k.interrupted.connections,
      series: hist.map((h) => h.customers),
      delta: k.interrupted.connections - hourAgo.customers,
      worseUp: true,
      sub: ar ? `${t('connections')} · ${k.interrupted.critical} منشأة حرجة` : `${t('connections')} · ${k.interrupted.critical} critical facilities`,
      scoped: scoped && `${p(region!.name)}: ${fmtInt(scoped.interrupted.connections)}`,
      tone: k.interrupted.connections ? '#D92D20' : '#0E8A66',
      def: ar
        ? `توصيلات العملاء دون تغذية الآن، محتسبة مرة واحدة لكل مجموعة عملاء حتى لو ظهرت في عدة سجلات انقطاع أو مغذيات (تغذية مزدوجة). السجلات: ${k.interrupted.records} ← المجموعات: ${k.interrupted.groups}؛ أُزيلت ${fmtInt(k.interrupted.rawRecordConnections - k.interrupted.connections)} توصيلة مكررة.`
        : `Customer connections without supply now, counted once per customer group even when a group appears in several interruption records or feeders (dual-fed). Records: ${k.interrupted.records} → groups: ${k.interrupted.groups}; ${fmtInt(k.interrupted.rawRecordConnections - k.interrupted.connections)} duplicate connection removed.`,
    },
    {
      key: 'kpiAttention' as DictKey,
      icon: Gauge,
      value: fmtInt(k.attention),
      num: k.attention,
      series: hist.map((h) => h.attention),
      delta: k.attention - hourAgo.attention,
      worseUp: true,
      sub: ar ? `من ${SNAPSHOT.substations.length} محطة نقل مراقبة` : `of ${SNAPSHOT.substations.length} monitored`,
      scoped: scoped && `${p(region!.name)}: ${scoped.attention}`,
      tone: k.attention ? '#E08A00' : '#0E8A66',
      def: ar
        ? 'محطات النقل المراقبة (132/13.8 ك.ف) بحالة غير طبيعية مشتقة من السجلات: مغذيات منقطعة، أو محول مفصول، أو تحميل عند حد السياسة 90% أو أعلى، أو إنذار حرارة الزيت، أو تحميل فوق 80%، أو تحذير تحليل الغازات، أو تكرار فصل المغذيات اليوم في المكتب الذي يشاركها المدينة. يختلف ذلك عن محطات التوزيع في التقرير اليومي التي تُحتسب عند حدوث انقطاع واحد على الأقل.'
        : 'Monitored grid substations (132/13.8 kV) whose derived status is not normal: interrupted feeders, a tripped transformer, loading at or above the 90% policy limit, a top-oil alarm, loading above 80%, a DGA caution, or repeat feeder trips today in the office that shares its city. This is a different count from the distribution substations in Today\'s report, which count once they have at least one outage.',
    },
    {
      key: 'kpiProgress' as DictKey,
      icon: TrendingUp,
      value: `${Math.round(k.progress.pct)}%`,
      num: Math.round(k.progress.pct),
      suffix: '%',
      series: hist.map((h) => h.progress),
      delta: Math.round(k.progress.pct) - Math.round(hourAgo.progress),
      worseUp: false,
      sub: ar ? `${fmtInt(k.progress.restored)} من ${fmtInt(k.progress.affected)} · ${t(WIN_KEY[window])}` : `${fmtInt(k.progress.restored)} of ${fmtInt(k.progress.affected)} · ${t(WIN_KEY[window])}`,
      scoped: scoped && `${p(region!.name)}: ${Math.round(scoped.progress.pct)}%`,
      tone: '#0066CC',
      progress: k.progress.pct,
      def: ar
        ? `من بين التوصيلات التي انقطعت عنها الخدمة في أي وقت خلال النافذة (${t(WIN_KEY[window])}، بتوقيت الرياض)، نسبة التوصيلات المستعادة الآن. دقائق انقطاع العملاء في النافذة: ${fmtInt(k.progress.customerMinutes)}.`
        : `Of the connections interrupted at any point in the window (${t(WIN_KEY[window])}, Riyadh time), the share now restored. Customer-minutes in window: ${fmtInt(k.progress.customerMinutes)}.`,
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" data-testid="kpi-row">
      {cards.map((c) => (
        <div key={c.key} className={`card relative overflow-hidden p-5 ${c.progress !== undefined ? "pb-11" : "pb-9"}`} data-testid={`kpi-${c.key}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-[0.92rem] font-medium text-muted">
              <c.icon size={18} style={{ color: c.tone }} />
              {t(c.key)}
            </div>
            <InfoPopover title={`${t('definition')}: ${t(c.key)}`}>
              <p>{c.def}</p>
              <p className="mt-2 text-[0.78rem] text-muted">
                {t('observed')}: {obs} · {SNAPSHOT.version}
              </p>
            </InfoPopover>
          </div>
          <div className="num mt-2 text-[clamp(2.2rem,3.2vw,3.3rem)] font-semibold leading-none tracking-tight" style={{ color: c.tone }} data-testid="kpi-value">
            <CountUp value={c.num} durationMs={1200} format={(n) => `${fmtInt(n)}${c.suffix ?? ''}`} />
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 overflow-hidden rounded-b-[inherit] opacity-60" data-testid="kpi-spark" style={{ transform: ar ? 'scaleX(-1)' : undefined }}>
            <Sparkline values={c.series} color={c.tone} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[0.85rem] text-muted">
            <span>{c.sub}</span>
            {c.delta !== 0 && (
              <span className="num font-semibold" style={{ color: (c.delta > 0) === c.worseUp ? '#D92D20' : '#0E8A66' }} data-testid="kpi-delta">
                {c.delta > 0 ? '▲' : '▼'} {fmtInt(Math.abs(c.delta))}
                {c.suffix ?? ''} {ar ? 'عن الساعة الماضية' : 'vs 1 h ago'}
              </span>
            )}
          </div>
          {c.progress !== undefined && (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-se-surface">
              <div className="h-full rounded-full bg-se-green transition-all duration-700" style={{ width: `${c.progress}%` }} />
            </div>
          )}
          {c.scoped && <div className="mt-2 text-[0.78rem] font-semibold text-se-blue">{c.scoped}</div>}
        </div>
      ))}
      <span className="sr-only">{fmt1(k.unserved.mw)} MW</span>
    </div>
  )
}
