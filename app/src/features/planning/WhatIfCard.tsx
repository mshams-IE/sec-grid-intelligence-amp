import { AlertTriangle, Flame, Thermometer, Zap } from 'lucide-react'
import { useDeferredValue, useMemo, type ReactNode } from 'react'
import { fmtInt, useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { secondTrip, type Exposure } from '../../domain/whatif'
import { CountUp } from '../shared/CountUp'

function Gauge({ label, icon, value, unit, max, marks, tone }: { label: string; icon: ReactNode; value: number; unit: string; max: number; marks: { at: number; label: string }[]; tone: string }) {
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[0.82rem]">
        <span className="flex min-w-0 items-center gap-1.5 font-medium leading-tight text-se-navy">
          {icon}
          {label}
        </span>
        <span className="num whitespace-nowrap text-[1.25rem] font-semibold" style={{ color: tone }}>
          <CountUp value={value} decimals={1} durationMs={600} format={(n) => n.toFixed(1)} /> {unit}
        </span>
      </div>
      <div className="relative mt-2 h-3 rounded-full bg-se-surface" dir="ltr">
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: pct(value), background: tone }} />
        {marks.map((m) => (
          <div key={m.label} className="absolute -top-1 h-5 w-0.5 bg-se-navy/70" style={{ left: pct(m.at) }} />
        ))}
      </div>
      <div className="num mt-1.5 flex gap-3 text-[0.7rem] text-muted">
        {marks.map((m) => (
          <span key={m.label} className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-0.5 bg-se-navy/70" />
            {m.label}
          </span>
        ))}
      </div>
    </div>
  )
}

function ExposurePanel({ title, e, from, active, accent }: { title: string; e: Exposure; from?: Exposure; active: boolean; accent: string }) {
  const { locale } = useT()
  const rows = [
    { k: locale === 'ar' ? 'توصيلات منقطعة' : 'Interrupted connections', v: e.interrupted, f: from?.interrupted, fmt: fmtInt, d: 0 },
    { k: locale === 'ar' ? 'منشآت حرجة متأثرة' : 'Critical facilities affected', v: e.critical, f: from?.critical, fmt: fmtInt, d: 0 },
    { k: locale === 'ar' ? 'حمل غير مخدوم (ميجاواط)' : 'Unserved load (MW)', v: e.unservedMw, f: from?.unservedMw, fmt: (n: number) => n.toFixed(1), d: 1 },
  ]
  return (
    <div className={`rounded-2xl border-2 p-4 transition-all duration-500 ${active ? '' : 'opacity-45 saturate-50'}`} style={{ borderColor: active ? accent : '#E6E9EF' }}>
      <div className="eyebrow" style={{ color: accent }}>
        {title}
      </div>
      <div className="mt-2 space-y-2.5">
        {rows.map((r) => (
          <div key={r.k}>
            <div className="text-[0.76rem] text-muted">{r.k}</div>
            <div className="text-[1.6rem] font-semibold leading-tight text-se-navy">
              <span className="num">
                <CountUp value={r.v} from={r.f ?? r.v} decimals={r.d} durationMs={1100} format={r.fmt} />
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function WhatIfCard({ incidentId, clockMs }: { incidentId: string; clockMs: number }) {
  const { p, locale } = useT()
  const growth = useApp((s) => s.demandGrowthPct)
  const whatIf = useApp((s) => s.whatIf)
  const setWhatIf = useApp((s) => s.setWhatIf)
  const dGrowth = useDeferredValue(growth)
  const dHeat = useDeferredValue(whatIf.ambientDeltaC)
  const w = useMemo(() => secondTrip({ incidentId, clockMs, demandGrowthPct: dGrowth, ambientDeltaC: dHeat }), [incidentId, clockMs, dGrowth, dHeat])
  if (!w) return null
  const on = whatIf.secondTrip
  const loadTone = w.loadMva >= w.ratingMva ? '#D92D20' : w.aboveLimit ? '#E08A00' : '#1FBC8E'
  const oilTone = w.atTripSetting ? '#D92D20' : w.aboveAlarm ? '#E08A00' : '#1FBC8E'
  const ar = locale === 'ar'
  return (
    <section className={`card @container overflow-hidden transition-shadow ${on ? 'ring-2 ring-sev-red/40' : ''}`} data-testid="whatif-card" data-on={on || undefined}>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-se-line px-5 py-4">
        <div className="min-w-0">
          <div className="eyebrow">{ar ? 'سيناريو ماذا لو' : 'Contingency what-if'}</div>
          <h3 className="mt-0.5 text-[1.15rem] font-semibold text-se-navy">{ar ? `ماذا لو فصل ${w.transformerId} أيضاً؟` : `What if ${w.transformerId} also trips?`}</h3>
          <p className="mt-0.5 text-[0.82rem] text-muted">
            {ar
              ? `المحول العامل المتبقي يغذي القضيب ${w.busSection} (${w.feederIds.length} مغذيات) بينما المحول الثالث في صيانة مخططة.`
              : `The last in-service transformer carries bus ${w.busSection} (${w.feederIds.length} feeders) while the third unit is on planned maintenance.`}
          </p>
        </div>
        <button type="button" onClick={() => setWhatIf({ secondTrip: !on })} className={`btn ${on ? 'btn-ghost' : 'btn-primary'} !px-4`} data-testid="whatif-toggle" aria-pressed={on}>
          <Zap size={16} />
          {on ? (ar ? 'العودة للوضع الحالي' : 'Back to current state') : ar ? 'محاكاة الفصل الثاني' : 'Simulate second trip'}
        </button>
      </div>

      <div className="grid gap-6 px-5 py-5 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="grid content-start gap-5 @xl:grid-cols-3 @4xl:grid-cols-1">
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="heat" className="flex items-center gap-1.5 font-medium">
                <Flame size={15} className="text-sev-amber" />
                {ar ? 'حرارة إضافية فوق التوقع' : 'Ambient above forecast'}
              </label>
              <span className="num whitespace-nowrap text-[1.2rem] font-semibold" style={{ color: whatIf.ambientDeltaC ? '#9A6200' : '#001F5E' }} data-testid="heat-value">
                +{whatIf.ambientDeltaC} °C
              </span>
            </div>
            <input id="heat" type="range" min={0} max={6} step={1} value={whatIf.ambientDeltaC} onChange={(e) => setWhatIf({ ambientDeltaC: Number(e.target.value) })} className="mt-2 w-full accent-[#E08A00]" dir="ltr" data-testid="heat-slider" />
            <div className="mt-1 text-[0.74rem] text-muted">
              {ar ? `الحرارة المحيطة ${w.ambientC} °م · الطلب +${growth}% من الافتراضات` : `Ambient ${w.ambientC} °C · demand +${growth}% from the assumptions`}
            </div>
          </div>
          <Gauge
            label={ar ? `تحميل ${w.transformerId}` : `${w.transformerId} loading`}
            icon={<Zap size={14} />}
            value={w.loadMva}
            unit="MVA"
            max={60}
            tone={loadTone}
            marks={[
              { at: w.limitMva, label: ar ? `حد ${w.limitMva}` : `limit ${w.limitMva}` },
              { at: w.ratingMva, label: ar ? `اسمي ${w.ratingMva}` : `rating ${w.ratingMva}` },
            ]}
          />
          <div>
            <Gauge
              label={ar ? 'تقدير زيت أعلى المحول' : 'Top-oil estimate'}
              icon={<Thermometer size={14} />}
              value={w.topOilC}
              unit="°C"
              max={120}
              tone={oilTone}
              marks={[
                { at: w.topOilAlarmC, label: ar ? `إنذار ${w.topOilAlarmC}` : `alarm ${w.topOilAlarmC}` },
                { at: w.topOilTripC, label: ar ? `فصل ${w.topOilTripC}` : `trip ${w.topOilTripC}` },
              ]}
            />
          </div>
          {(w.atTripSetting || w.loadMva >= w.ratingMva) && (
            <div className="flex gap-2 rounded-xl bg-sev-red-soft px-3 py-2.5 text-[0.82rem] text-sev-red @xl:col-span-3 @4xl:col-span-1" data-testid="whatif-warning">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              {ar ? 'بهذه الافتراضات يبلغ التقدير إعداد حماية الفصل أو يتجاوز السعة الاسمية.' : 'Under these assumptions the estimate reaches the trip setting or exceeds nameplate rating.'}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <ExposurePanel title={ar ? 'الوضع الحالي' : 'Current'} e={w.before} active={!on} accent="#0066CC" />
            <ExposurePanel title={ar ? `إذا فصل ${w.transformerId}` : `If ${w.transformerId} trips`} e={on ? w.after : w.before} from={w.before} active={on} accent="#D92D20" />
          </div>
          {on && (
            <div className="fade-up space-y-3" data-testid="whatif-impact">
              <div className="flex flex-wrap items-center gap-2 text-[0.84rem]">
                <span className="chip num bg-sev-red-soft font-semibold text-sev-red" data-testid="whatif-added">
                  +{fmtInt(w.addedConnections)} {ar ? 'توصيلة' : 'connections'}
                </span>
                {w.feederIds.map((f) => (
                  <span key={f} className="chip num bg-se-surface text-se-navy">
                    {f}
                  </span>
                ))}
              </div>
              {w.addedCriticalFacilities.map((f) => (
                <div key={f.id} className="text-[0.84rem] text-ink">
                  <span className="font-medium">{p(f.name)}</span>
                  <span className="text-muted"> · {ar ? `احتياطي ${f.backupHours} ساعة` : `${f.backupHours} h backup`}</span>
                </div>
              ))}
              <div className="rounded-2xl bg-se-pale/60 p-3.5">
                <div className="eyebrow mb-2">{ar ? 'ما يخفض هذا التعرض' : 'What reduces this exposure'}</div>
                <ul className="space-y-2" data-testid="whatif-mitigations">
                  {w.mitigations.map((m) => (
                    <li key={m.optionId} className="flex items-start justify-between gap-3 text-[0.84rem]">
                      <div className="min-w-0">
                        <div className="font-medium text-se-navy">{p(m.title)}</div>
                        <div className="num text-[0.76rem] text-muted">{p(m.effect)}</div>
                      </div>
                      <span className="num shrink-0 font-semibold text-se-navy">SAR {m.costSarM}M</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          <p className="text-[0.74rem] leading-relaxed text-muted">
            {ar
              ? 'تقدير فرز يعتمد على نموذج الحمل والحرارة في هذه اللقطة؛ ليس دراسة حماية ولا يعبر عن احتمال الحدوث.'
              : 'Screening estimate from the load and thermal model in this snapshot; not a protection study and not a likelihood.'}
          </p>
        </div>
      </div>
    </section>
  )
}
