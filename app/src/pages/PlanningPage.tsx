import { AlertTriangle, Check, ChevronDown, Info, X } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { SNAPSHOT } from '../data/snapshot'
import { isIncidentActive } from '../domain/analytics'
import { evaluatePlan, type OptionAssessment, type PlanEvaluation } from '../domain/planning'
import { formatHoursRange } from '../domain/time'
import { AssignButton } from '../features/planning/AssignDialog'
import { WhatIfCard } from '../features/planning/WhatIfCard'
import { Card, Segmented } from '../features/shared/ui'
import { fmtInt, useT } from '../app/i18n'
import { activeRun, useApp } from '../app/store'
import { PageHeader } from './OverviewPage'

const KIND_LABEL = {
  transfer: { en: 'Load transfer', ar: 'نقل حمل' },
  mobile: { en: 'Mobile substation', ar: 'محطة متنقلة' },
  expedite_return: { en: 'Expedite return', ar: 'تسريع العودة' },
  inspection: { en: 'Inspection', ar: 'فحص' },
  demand_response: { en: 'Demand response', ar: 'استجابة للطلب' },
  procurement: { en: 'Procurement', ar: 'شراء' },
  crew: { en: 'Repair crew', ar: 'فريق إصلاح' },
}

function OptionRow({ a, ev }: { a: OptionAssessment; ev: PlanEvaluation }) {
  const { t, p, locale } = useT()
  const [open, setOpen] = useState(false)
  const inPlan = ev.plan.optionIds.includes(a.option.id)
  const ex = ev.excluded.find((e) => e.optionId === a.option.id)
  const restored = ev.plan.feeders.filter((f) => f.source === a.option.id).map((f) => f.feederId)
  const status = inPlan
    ? { label: t('selected'), bg: '#E3F7F0', fg: '#0E8A66' }
    : !a.feasible
      ? { label: t('infeasible'), bg: '#FDE8E6', fg: '#D92D20' }
      : ex?.reason === 'over_budget' || ex?.reason === 'outside_window'
        ? { label: locale === 'ar' ? (ex.reason === 'over_budget' ? 'خارج الميزانية' : 'خارج النافذة') : ex.reason === 'over_budget' ? 'Over budget' : 'Outside window', bg: '#FDF3DC', fg: '#9A6200' }
        : { label: locale === 'ar' ? 'دون فائدة إضافية' : 'No added benefit', bg: '#F1F2F5', fg: '#5B6B8C' }
  return (
    <li className={`rounded-2xl border ${inPlan ? 'border-se-green/60 bg-[#F4FCF9]' : 'border-se-line bg-white'}`} data-testid={`option-${a.option.id}`} data-in-plan={inPlan}>
      <button type="button" className="flex w-full items-center gap-4 px-4 py-3 text-start" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full" style={{ background: status.bg, color: status.fg }}>
          {inPlan ? <Check size={15} /> : !a.feasible ? <X size={15} /> : <Info size={15} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.95rem] font-semibold leading-snug">{p(a.option.title)}</span>
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-[0.78rem] text-muted">
            <span>{p(KIND_LABEL[a.option.kind])}</span>
            <span className="num">SAR {a.option.costSarM}M</span>
            <span className="num">{formatHoursRange(a.option.durationHours, locale)}</span>
            {restored.length > 0 && <span className="num text-[#0E8A66]">{restored.join(', ')}</span>}
          </span>
        </span>
        <span className="chip shrink-0" style={{ background: status.bg, color: status.fg }}>
          {status.label}
        </span>
        <ChevronDown size={16} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="grid gap-4 border-t border-se-line px-4 py-3 text-[0.84rem] md:grid-cols-2">
          <div>
            <div className="eyebrow mb-1.5">{locale === 'ar' ? 'فحوص الإمكانية' : 'Feasibility checks'}</div>
            <ul className="space-y-1.5">
              {a.checks.map((c) => (
                <li key={c.id} className="flex gap-2">
                  {c.passed ? <Check size={15} className="mt-0.5 shrink-0 text-[#0E8A66]" /> : <X size={15} className="mt-0.5 shrink-0 text-sev-red" />}
                  <span>
                    <strong>{p(c.label)}: </strong>
                    <span className="num">{p(c.detail)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {ex && <p className="mt-2 text-muted">{p(ex.detail)}</p>}
            {a.riskReduction && <p className="mt-2 text-se-blue">{p(a.riskReduction)}</p>}
            {a.option.conditional && <p className="mt-2 text-[#9A6200]">{p(a.option.conditional)}</p>}
          </div>
          <div className="space-y-2">
            <div>
              <div className="eyebrow mb-1">{locale === 'ar' ? 'الإجراءات' : 'Measures'}</div>
              <ul className="list-disc space-y-0.5 ps-5">
                {a.option.measures.map((m, i) => (
                  <li key={i}>{p(m)}</li>
                ))}
              </ul>
            </div>
            <div>
              <div className="eyebrow mb-1">{locale === 'ar' ? 'القيود' : 'Constraints'}</div>
              <ul className="list-disc space-y-0.5 ps-5 text-muted">
                {a.option.constraints.map((m, i) => (
                  <li key={i}>{p(m)}</li>
                ))}
              </ul>
            </div>
            <div className="text-[0.78rem] text-muted">
              {t('cost')}: {p(a.option.costBasis)}
            </div>
          </div>
        </div>
      )}
    </li>
  )
}

export function PlanningPage() {
  const { t, p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const incidentId = useApp((s) => s.incidentId)
  const selectIncident = useApp((s) => s.selectIncident)
  const budget = useApp((s) => s.budgetSarM)
  const windowHours = useApp((s) => s.windowHours)
  const growth = useApp((s) => s.demandGrowthPct)
  const setPlanning = useApp((s) => s.setPlanning)
  const run = useApp(activeRun)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  const candidates = SNAPSHOT.incidents.filter((i) => isIncidentActive(i, minute) && SNAPSHOT.options.some((o) => o.incidentId === i.id))
  const incId = incidentId && candidates.some((c) => c.id === incidentId) ? incidentId : candidates[0]?.id
  const dBudget = useDeferredValue(budget)
  const dGrowth = useDeferredValue(growth)
  const ev = useMemo(() => (incId ? evaluatePlan({ incidentId: incId, budgetSarM: dBudget, windowHours, demandGrowthPct: dGrowth, clockMs: minute }) : undefined), [incId, dBudget, windowHours, dGrowth, minute])

  if (!incId || !ev) {
    return (
      <div className="p-6">
        <PageHeader title={t('navPlanning')} />
        <p className="mt-6 text-muted">{locale === 'ar' ? 'لا توجد حوادث نشطة تتطلب تخطيط استجابة.' : 'No active incidents require response planning.'}</p>
      </div>
    )
  }
  const inc = SNAPSHOT.incidents.find((i) => i.id === incId)!
  const curve = ev.plan.curve.map((pt, i) => ({ hour: pt.hour, plan: pt.restored, baseline: ev.baseline.curve[i].restored }))
  const planTitles = ev.plan.optionIds.map((id) => SNAPSHOT.options.find((o) => o.id === id)!.title)
  const lastRestore = Math.max(0, ...ev.plan.feeders.map((f) => f.restoredAtHours ?? 0))
  const actionText = {
    en: `Review restoration plan for ${inc.id}: ${planTitles.map((x) => x.en).join('; ')} (SAR ${ev.plan.costSarM}M, ${windowHours} h window${growth ? `, +${growth}% demand` : ''})`,
    ar: `مراجعة خطة الاستعادة للحادث ${inc.id}: ${planTitles.map((x) => x.ar).join('؛ ')} (${ev.plan.costSarM} مليون ريال، نافذة ${windowHours} ساعة${growth ? `، زيادة الطلب +${growth}%` : ''})`,
  }
  const summary = [
    { k: t('restored'), base: fmtInt(ev.baseline.restoredInWindow), plan: fmtInt(ev.plan.restoredInWindow), good: ev.plan.restoredInWindow > ev.baseline.restoredInWindow },
    { k: t('remaining'), base: fmtInt(ev.baseline.remainingInterrupted), plan: fmtInt(ev.plan.remainingInterrupted), good: ev.plan.remainingInterrupted < ev.baseline.remainingInterrupted },
    { k: t('exposure'), base: fmtInt(ev.baseline.exposureConnections), plan: fmtInt(ev.plan.exposureConnections), good: ev.plan.exposureConnections < ev.baseline.exposureConnections },
    { k: t('cost'), base: 'SAR 0M', plan: `SAR ${ev.plan.costSarM}M`, good: true },
  ]

  return (
    <div className="space-y-5 p-6" data-testid="page-planning">
      <PageHeader title={t('navPlanning')} subtitle={`${p(inc.title)} · ${fmtInt(ev.totalInterrupted)} ${t('connections')}`}>
        {candidates.length > 1 && (
          <Segmented ariaLabel="incident" value={incId} onChange={(v) => selectIncident(v)} options={candidates.map((c) => ({ value: c.id, label: p(SNAPSHOT.substations.find((s) => s.id === c.substationId)!.name) }))} />
        )}
      </PageHeader>

      <div className="grid gap-5 2xl:grid-cols-[24rem_minmax(0,1fr)]">
        <Card title={locale === 'ar' ? 'الافتراضات' : 'Assumptions'}>
          <div className="space-y-6">
            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor="budget" className="font-medium">
                  {t('budget')}
                </label>
                <span className="num text-[1.8rem] font-semibold text-se-blue" data-testid="budget-value">
                  SAR {budget}M
                </span>
              </div>
              <input id="budget" type="range" min={2} max={10} step={0.5} value={budget} onChange={(e) => setPlanning({ budgetSarM: Number(e.target.value) })} className="mt-2 w-full accent-se-blue" dir="ltr" data-testid="budget-slider" />
              <div className="num flex justify-between text-[0.72rem] text-muted" dir="ltr">
                <span>2M</span>
                <span>5M</span>
                <span>7M</span>
                <span>10M</span>
              </div>
              <div className="mt-2 flex gap-2">
                {[5, 7, 10].map((b) => (
                  <button key={b} type="button" className={`btn !px-3 !py-1 !text-[0.8rem] ${budget === b ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPlanning({ budgetSarM: b })} data-testid={`budget-${b}`}>
                    SAR {b}M
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 font-medium">{t('targetWindow')}</div>
              <Segmented ariaLabel="window" value={windowHours} onChange={(v) => setPlanning({ windowHours: v })} options={[6, 12, 24].map((h) => ({ value: h, label: `${h} ${t('hours')}` }))} />
            </div>
            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor="growth" className="font-medium">
                  {t('demandChange')}
                </label>
                <span className="num text-[1.3rem] font-semibold" style={{ color: growth ? '#9A6200' : '#001F5E' }} data-testid="growth-value">
                  +{growth}%
                </span>
              </div>
              <input id="growth" type="range" min={0} max={12} step={1} value={growth} onChange={(e) => setPlanning({ demandGrowthPct: Number(e.target.value) })} className="mt-2 w-full accent-se-blue" dir="ltr" data-testid="growth-slider" />
              <div className="mt-2 flex gap-2">
                {[0, 4, 8].map((g) => (
                  <button key={g} type="button" className={`btn !px-3 !py-1 !text-[0.8rem] ${growth === g ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setPlanning({ demandGrowthPct: g })} data-testid={`growth-${g}`}>
                    +{g}%
                  </button>
                ))}
              </div>
            </div>
            <p className="rounded-xl bg-se-surface p-3 text-[0.78rem] leading-relaxed text-muted">{p(ev.loadBasis)}</p>
          </div>
        </Card>

        <div className="space-y-5">
          <div className="card p-5" data-testid="plan-summary">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 max-w-[52rem]">
                <div className="eyebrow">{t('plan')}</div>
                <p className="mt-1 text-[1.2rem] font-semibold leading-snug" data-testid="plan-headline">
                  {ev.plan.optionIds.length
                    ? locale === 'ar'
                      ? `${planTitles.map((x) => x.ar).join(' + ')}`
                      : `${planTitles.map((x) => x.en).join(' + ')}`
                    : locale === 'ar'
                      ? 'لا يوجد خيار ممكن ضمن الميزانية'
                      : 'No feasible option within budget'}
                </p>
                <p className="num mt-1 text-[0.88rem] text-muted">
                  {locale === 'ar'
                    ? `تستعيد ${fmtInt(ev.plan.restoredInWindow)} من ${fmtInt(ev.totalInterrupted)} توصيلة خلال ${windowHours} ساعة · الاستعادة الكاملة بحلول نحو ${lastRestore} ساعة`
                    : `Restores ${fmtInt(ev.plan.restoredInWindow)} of ${fmtInt(ev.totalInterrupted)} connections within ${windowHours} h · full restoration by about ${lastRestore} h`}
                </p>
              </div>
              <AssignButton action={actionText} incidentId={inc.id} runId={run?.scope.incidentId === inc.id ? run.id : undefined} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {summary.map((s) => (
                <div key={s.k} className="rounded-2xl bg-se-surface p-3.5">
                  <div className="text-[0.78rem] text-muted">{s.k}</div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                    <span className="num whitespace-nowrap text-[1.6rem] font-semibold" style={{ color: s.good ? '#0E8A66' : '#001F5E' }}>
                      {s.plan}
                    </span>
                    <span className="num whitespace-nowrap text-[0.8rem] text-muted line-through decoration-muted/40">{s.base}</span>
                  </div>
                  <div className="text-[0.7rem] text-muted">{locale === 'ar' ? 'الخطة مقابل خط الأساس' : 'plan vs baseline'}</div>
                </div>
              ))}
            </div>
            {ev.marginalNote && (
              <div className="mt-4 flex gap-2 rounded-xl bg-se-pale px-4 py-3 text-[0.88rem] text-se-navy" data-testid="marginal-note">
                <Info size={18} className="mt-0.5 shrink-0 text-se-blue" />
                {p(ev.marginalNote)}
              </div>
            )}
            <div className="mt-3 flex gap-2 rounded-xl border border-[#F2D49B] bg-sev-amber-soft px-4 py-2.5 text-[0.82rem] text-[#7a4d00]">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              {t('indicative')}
            </div>
          </div>

          <WhatIfCard incidentId={inc.id} clockMs={minute} />

          <div className="grid gap-5 xl:grid-cols-2">
            <Card title={locale === 'ar' ? 'العملاء المستعادون عبر الزمن' : 'Customers restored over time'}>
              <div className="h-64" dir="ltr" data-testid="restoration-chart">
                <ResponsiveContainer>
                  <LineChart data={curve} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="#EEF1F6" vertical={false} />
                    <XAxis dataKey="hour" type="number" domain={[0, 72]} ticks={[0, 6, 12, 24, 36, 48, 60, 72]} tick={{ fontSize: 11, fill: '#5B6B8C' }} unit="h" />
                    <YAxis tick={{ fontSize: 11, fill: '#5B6B8C' }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(v) => fmtInt(Number(v))} labelFormatter={(v) => `${v} h`} />
                    <ReferenceLine x={windowHours} stroke="#0066CC" strokeDasharray="4 4" label={{ value: t('targetWindow'), fontSize: 10, fill: '#0066CC', position: 'insideTopRight' }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="stepAfter" dataKey="baseline" name={t('baseline')} stroke="#8A94A6" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                    <Line type="stepAfter" dataKey="plan" name={t('plan')} stroke="#1FBC8E" strokeWidth={3} dot={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title={t('budgetCurve')}>
              <div className="h-64" dir="ltr" data-testid="budget-chart">
                <ResponsiveContainer>
                  <ComposedChart data={ev.budgetCurve} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="#EEF1F6" vertical={false} />
                    <XAxis dataKey="budgetSarM" tick={{ fontSize: 11, fill: '#5B6B8C' }} tickFormatter={(v) => `${v}M`} />
                    <YAxis tick={{ fontSize: 11, fill: '#5B6B8C' }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(v) => fmtInt(Number(v))} labelFormatter={(v) => `SAR ${v}M`} />
                    <ReferenceLine x={Math.round(budget)} stroke="#0066CC" strokeDasharray="4 4" />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="restoredInWindow" name={t('restored')} fill="#1FBC8E" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Line dataKey="exposure" name={t('exposure')} stroke="#E08A00" strokeWidth={2.5} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card title={t('options')}>
            <ul className="space-y-2.5" data-testid="options-list">
              {ev.assessments
                .slice()
                .sort((a, b) => Number(ev.plan.optionIds.includes(b.option.id)) - Number(ev.plan.optionIds.includes(a.option.id)) || Number(b.feasible) - Number(a.feasible))
                .map((a) => (
                  <OptionRow key={a.option.id} a={a} ev={ev} />
                ))}
            </ul>
          </Card>

          <Card title={locale === 'ar' ? 'خطة استعادة المغذيات' : 'Feeder restoration plan'}>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6" data-testid="feeder-plan">
              {ev.plan.feeders.map((f) => {
                const inWin = (f.restoredAtHours ?? 999) <= windowHours
                return (
                  <div key={f.feederId} className="rounded-xl border p-3 text-[0.8rem]" style={{ borderColor: inWin ? '#1FBC8E' : '#F2D49B', background: inWin ? '#F4FCF9' : '#FFFBF2' }}>
                    <div className="num font-semibold">{f.feederId}</div>
                    <div className="num text-muted">{f.mva} MVA</div>
                    <div className="num mt-1 font-medium" style={{ color: inWin ? '#0E8A66' : '#9A6200' }}>
                      {f.restoredAtHours} h
                    </div>
                    <div className="truncate text-[0.7rem] text-muted">{f.source === 'baseline' ? t('baseline') : f.source}</div>
                  </div>
                )
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
