import { ChevronLeft, ChevronRight, Printer, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import logoAr from '../assets/brand/se-logo-ar.svg?url'
import logoEn from '../assets/brand/se-logo-en.svg?url'
import { SNAPSHOT } from '../data/snapshot'
import { computeKpis, isIncidentActive } from '../domain/analytics'
import { formatDate, formatTime, toIso, toMs } from '../domain/time'
import type { Bilingual, RunScope } from '../domain/types'
import { secondTrip } from '../domain/whatif'
import { CountUp } from '../features/shared/CountUp'
import { assessSubstationCondition, calculateCustomerImpact, evaluateRestorationOptions, getIncidentContext, validateRecommendation } from '../services/tools'
import { fmtInt, useT } from '../app/i18n'
import { useApp } from '../app/store'

function usePackData() {
  const clockMs = useApp((s) => s.clockMs)
  const window = useApp((s) => s.window)
  const budgetSarM = useApp((s) => s.budgetSarM)
  const windowHours = useApp((s) => s.windowHours)
  const demandGrowthPct = useApp((s) => s.demandGrowthPct)
  const ambientDeltaC = useApp((s) => s.whatIf.ambientDeltaC)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  return useMemo(() => {
    const kpis = computeKpis(minute, window)
    const inc =
      SNAPSHOT.incidents.find((i) => i.severity === 'critical' && isIncidentActive(i, minute)) ?? SNAPSHOT.incidents.find((i) => isIncidentActive(i, minute))
    if (!inc) return { kpis, minute }
    const scope: RunScope = {
      incidentId: inc.id,
      substationId: inc.substationId,
      budgetSarM,
      windowHours,
      demandGrowthPct,
      clockUtc: toIso(minute),
      snapshotVersion: SNAPSHOT.version,
    }
    const ctx = getIncidentContext(scope).data
    const impact = calculateCustomerImpact(scope).data
    const cond = assessSubstationCondition(scope).data
    const plan = evaluateRestorationOptions(scope).data
    const valid = validateRecommendation(scope, plan, cond).data
    const trip = secondTrip({ incidentId: inc.id, clockMs: minute, demandGrowthPct, ambientDeltaC })
    return { kpis, minute, inc, ss: SNAPSHOT.substations.find((s) => s.id === inc.substationId)!, ctx, impact, cond, plan, valid, trip, scope }
  }, [minute, window, budgetSarM, windowHours, demandGrowthPct, ambientDeltaC])
}

function Big({ label, value, tone = '#001F5E', suffix = '' }: { label: string; value: number; tone?: string; suffix?: string }) {
  return (
    <div className="rounded-3xl bg-se-surface px-7 py-6">
      <div className="text-[1.05rem] text-muted">{label}</div>
      <div className="num mt-1 text-[3.6rem] font-semibold leading-none tracking-tight" style={{ color: tone }}>
        <CountUp value={value} format={(n) => `${fmtInt(n)}${suffix}`} />
      </div>
    </div>
  )
}

function Scaled({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [k, setK] = useState(1)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setK(el.clientWidth / 1280))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="relative w-full" style={{ height: 720 * k }}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${k})` }}>
        {children}
      </div>
    </div>
  )
}

function Slide({ n, total, eyebrow, title, children, print }: { n: number; total: number; eyebrow: string; title: string; children: ReactNode; print?: boolean }) {
  const { locale } = useT()
  return (
    <section className="pack-slide flex h-[720px] w-[1280px] flex-col overflow-hidden rounded-[28px] bg-white px-16 py-10 text-ink shadow-2xl" data-testid={print ? undefined : `pack-slide-${n}`}>
      <div className="flex items-center justify-between">
        <img src={locale === 'ar' ? logoAr : logoEn} alt="" className="h-12 w-auto" />
        <span className="num text-[1rem] text-muted">
          {n} / {total}
        </span>
      </div>
      <div className="mt-5 text-[1rem] font-semibold uppercase tracking-[0.14em] text-se-blue">{eyebrow}</div>
      <h2 className="mt-1 text-[2.5rem] font-semibold leading-tight text-se-navy">{title}</h2>
      <div className="mt-6 min-h-0 flex-1">{children}</div>
    </section>
  )
}

export function ExecutivePack() {
  const { t, p, locale } = useT()
  const navigate = useNavigate()
  const d = usePackData()
  const [i, setI] = useState(0)
  const ar = locale === 'ar'
  const L = (en: string, arText: string): Bilingual => ({ en, ar: arText })
  const exit = () => navigate({ pathname: '/briefs', search: window.location.hash.split('?')[1] ?? '' })

  const slides: { eyebrow: Bilingual; title: Bilingual; body: ReactNode }[] = []
  slides.push({
    eyebrow: L('National situation', 'الوضع الوطني'),
    title: L(`Grid status at ${formatTime(d.minute, 'en')}`, `حالة الشبكة الساعة ${formatTime(d.minute, 'ar')}`),
    body: (
      <div className="grid h-full grid-cols-2 gap-5">
        <Big label={t('kpiIncidents')} value={d.kpis.activeIncidents} tone={d.kpis.criticalIncidents ? '#D92D20' : '#001F5E'} />
        <Big label={t('kpiCustomers')} value={d.kpis.interrupted.connections} tone="#D92D20" />
        <Big label={t('kpiAttention')} value={d.kpis.attention} tone="#E08A00" />
        <Big label={t('kpiProgress')} value={Math.round(d.kpis.progress.pct)} suffix="%" tone="#0066CC" />
      </div>
    ),
  })
  if (d.inc && d.ctx && d.impact && d.cond && d.plan && d.valid && d.ss) {
    const { inc, ctx, impact, cond, plan, valid, ss, trip } = d
    const titles = plan.plan.optionIds.map((id) => SNAPSHOT.options.find((o) => o.id === id)!.title)
    slides.push({
      eyebrow: L('Priority incident', 'الحادث ذو الأولوية'),
      title: inc.title,
      body: (
        <div className="grid h-full grid-cols-[1.1fr_1fr] gap-8">
          <div className="space-y-4 text-[1.25rem] leading-relaxed">
            <p>
              <span className="font-semibold">{ar ? 'الحدث:' : 'Event:'}</span> {formatTime(inc.eventAtUtc, locale)} · {p(ss.name)}
            </p>
            <p>
              <span className="font-semibold">{cond.driverConfirmed ? (ar ? 'السبب المؤكد:' : 'Confirmed cause:') : ar ? 'السبب المشتبه:' : 'Suspected driver:'}</span> {p(cond.driver)}
            </p>
            {!cond.driverConfirmed && <p className="text-[1.05rem] text-muted">{p(cond.uncertainty)}</p>}
            {ctx.regional?.stress && <p className="rounded-2xl bg-sev-amber-soft px-4 py-3 text-[1.05rem] text-[#7a4d00]">{p(ctx.regional.stress)}</p>}
          </div>
          <ol className="space-y-3 border-s-2 border-se-line ps-5">
            {inc.timeline
              .filter((o) => toMs(o.atUtc) <= d.minute)
              .slice(-5)
              .map((o) => (
                <li key={o.evidenceRef} className="text-[1.02rem]">
                  <span className="num font-semibold text-se-blue">{formatTime(o.atUtc, locale)}</span> <span>{p(o.text)}</span>
                </li>
              ))}
          </ol>
        </div>
      ),
    })
    slides.push({
      eyebrow: L('Customer impact', 'أثر العملاء'),
      title: L(`${fmtInt(impact.connections)} connections without supply`, `${fmtInt(impact.connections)} توصيلة دون تغذية`),
      body: (
        <div className="grid h-full grid-cols-[1fr_1.2fr] gap-8">
          <div className="grid content-start gap-5">
            <Big label={ar ? 'توصيلات منقطعة (دون تكرار)' : 'Interrupted connections (deduplicated)'} value={impact.connections} tone="#D92D20" />
            <div className="rounded-3xl bg-se-surface px-7 py-5 text-[1.2rem]">
              <span className="num font-semibold">{impact.unservedMw.toFixed(1)} MW</span> {ar ? 'من الحمل غير مخدوم' : 'of load unserved'}
            </div>
          </div>
          <ul className="space-y-3">
            {impact.facilities.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-4 rounded-2xl border border-se-line px-5 py-4 text-[1.15rem]">
                <span className="font-medium">{p(f.name)}</span>
                <span className={`chip !text-[0.95rem] ${f.onBackup ? 'bg-sev-amber-soft text-[#9A6200]' : f.supplied ? 'bg-[#E8F6EE] text-[#0F7B45]' : 'bg-sev-red-soft text-sev-red'}`}>
                  {f.onBackup ? (ar ? `على الاحتياطي · ${f.backupHours} س` : `On backup · ${f.backupHours} h`) : f.supplied ? (ar ? 'مغذاة' : 'Supplied') : ar ? 'منقطعة' : 'Interrupted'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ),
    })
    slides.push({
      eyebrow: L('Recommended plan', 'الخطة الموصى بها'),
      title: valid.passed ? L(`SAR ${plan.plan.costSarM}M restores ${fmtInt(plan.plan.restoredInWindow)} connections in ${plan.inputs.windowHours} h`, `${plan.plan.costSarM} مليون ريال تستعيد ${fmtInt(plan.plan.restoredInWindow)} توصيلة خلال ${plan.inputs.windowHours} ساعة`) : L('Recommendation withheld', 'تم حجب التوصية'),
      body: (
        <div className="grid h-full grid-cols-[1.2fr_1fr] gap-8">
          <ol className="space-y-3">
            {titles.map((x, k) => (
              <li key={k} className="flex gap-4 rounded-2xl bg-se-pale/60 px-5 py-4 text-[1.2rem] font-medium text-se-navy">
                <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-se-blue text-[1rem] text-white">{k + 1}</span>
                {p(x)}
              </li>
            ))}
          </ol>
          <div className="space-y-5">
            {[
              { k: ar ? 'خط الأساس' : 'Baseline', v: plan.baseline.restoredInWindow, c: '#8A94A6' },
              { k: ar ? 'الخطة' : 'Plan', v: plan.plan.restoredInWindow, c: '#1FBC8E' },
            ].map((r) => (
              <div key={r.k}>
                <div className="flex justify-between text-[1.1rem]">
                  <span>{r.k}</span>
                  <span className="num font-semibold">{fmtInt(r.v)}</span>
                </div>
                <div className="mt-2 h-5 overflow-hidden rounded-full bg-se-surface" dir="ltr">
                  <div className="pack-bar h-full rounded-full" style={{ width: `${(r.v / Math.max(1, plan.totalInterrupted)) * 100}%`, background: r.c }} />
                </div>
              </div>
            ))}
            <p className="text-[0.95rem] text-muted">{p(plan.loadBasis)}</p>
          </div>
        </div>
      ),
    })
    slides.push({
      eyebrow: L('Exposure and decisions', 'التعرض والقرارات'),
      title: trip ? L(`A second trip would add ${fmtInt(trip.addedConnections)} connections`, `الفصل الثاني سيضيف ${fmtInt(trip.addedConnections)} توصيلة`) : L('Decisions requested', 'القرارات المطلوبة'),
      body: (
        <div className="grid h-full grid-cols-2 gap-8">
          <div className="space-y-4">
            {trip && (
              <div className="rounded-3xl border-2 border-sev-red/40 px-6 py-5">
                <div className="text-[1.05rem] text-muted">{ar ? `إذا فصل ${trip.transformerId}` : `If ${trip.transformerId} trips`}</div>
                <div className="num mt-1 text-[3rem] font-semibold leading-none text-sev-red">
                  <CountUp value={trip.after.interrupted} from={trip.before.interrupted} />
                </div>
                <div className="mt-2 text-[1rem] text-muted">{ar ? `تحميل ${trip.loadMva} م.ف.أ مقابل حد ${trip.limitMva}` : `${trip.loadMva} MVA loading against a ${trip.limitMva} MVA limit`}</div>
              </div>
            )}
            {trip?.mitigations.slice(0, 2).map((m) => (
              <div key={m.optionId} className="flex items-start justify-between gap-4 text-[1.05rem]">
                <span>{p(m.title)}</span>
                <span className="num shrink-0 font-semibold">SAR {m.costSarM}M</span>
              </div>
            ))}
          </div>
          <div>
            <div className="mb-3 text-[1.1rem] font-semibold text-se-navy">{ar ? 'القرارات المطلوبة' : 'Decisions requested'}</div>
            <ul className="space-y-3 text-[1.15rem]">
              {[
                L('Approve the recommended measures for operational review', 'اعتماد الإجراءات الموصى بها للمراجعة التشغيلية'),
                L('Confirm an owner and due time for each measure', 'تأكيد المسؤول والموعد لكل إجراء'),
                ...(trip ? [L(`Decide on demand response for bus ${trip.busSection}`, `البت في الاستجابة للطلب على القضيب ${trip.busSection}`)] : []),
              ].map((x, k) => (
                <li key={k} className="flex gap-3">
                  <span className="mt-2.5 h-2 w-2 shrink-0 rounded-full bg-se-blue" />
                  {p(x)}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-[0.9rem] leading-relaxed text-muted">{t('indicative')}</p>
          </div>
        </div>
      ),
    })
  }
  const total = slides.length
  const go = (n: number) => setI(Math.max(0, Math.min(total - 1, n)))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const fwd = ar ? 'ArrowLeft' : 'ArrowRight'
      const back = ar ? 'ArrowRight' : 'ArrowLeft'
      if (e.key === fwd || e.key === ' ' || e.key === 'PageDown') go(i + 1)
      else if (e.key === back || e.key === 'PageUp') go(i - 1)
      else if (e.key === 'Escape') exit()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const Prev = ar ? ChevronRight : ChevronLeft
  const Next = ar ? ChevronLeft : ChevronRight
  return (
    <div className="pack flex h-full flex-col items-center justify-center gap-5 px-8 py-6" data-testid="executive-pack">
      <div className="pack-screen w-full max-w-[min(92rem,calc((100vh-9rem)*16/9))]">
        <Scaled>
          <div key={i} className="fade-up">
            <Slide n={i + 1} total={total} eyebrow={p(slides[i].eyebrow)} title={p(slides[i].title)}>
              {slides[i].body}
            </Slide>
          </div>
        </Scaled>
      </div>
      <div className="pack-print hidden">
        {slides.map((s, k) => (
          <Slide key={k} print n={k + 1} total={total} eyebrow={p(s.eyebrow)} title={p(s.title)}>
            {s.body}
          </Slide>
        ))}
      </div>
      <div className="no-print flex items-center gap-3 text-white">
        <button type="button" className="wall-btn" onClick={() => go(i - 1)} disabled={i === 0} aria-label={ar ? 'السابق' : 'Previous'} data-testid="pack-prev">
          <Prev size={20} />
        </button>
        <div className="flex gap-2">
          {slides.map((_, k) => (
            <button key={k} type="button" onClick={() => go(k)} aria-label={`${k + 1}`} className={`h-2.5 rounded-full transition-all ${k === i ? 'w-8 bg-white' : 'w-2.5 bg-white/40'}`} />
          ))}
        </div>
        <button type="button" className="wall-btn" onClick={() => go(i + 1)} disabled={i === total - 1} aria-label={ar ? 'التالي' : 'Next'} data-testid="pack-next">
          <Next size={20} />
        </button>
        <span className="mx-3 text-[0.85rem] text-white/60">
          {formatDate(d.minute, locale)} · {SNAPSHOT.version}
        </span>
        <button type="button" className="wall-btn" onClick={() => window.print()} aria-label={ar ? 'طباعة' : 'Print'} title={ar ? 'طباعة أو حفظ PDF' : 'Print or save as PDF'}>
          <Printer size={18} />
        </button>
        <button type="button" className="wall-btn" onClick={exit} aria-label={ar ? 'خروج' : 'Exit'} data-testid="pack-exit">
          <X size={18} />
        </button>
      </div>
    </div>
  )
}
