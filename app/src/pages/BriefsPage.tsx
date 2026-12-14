import { Download, FileText, Play, Printer, Presentation } from 'lucide-react'
import { useState } from 'react'
import { formatDateTime, formatTime, toMs } from '../domain/time'
import type { ExecutiveAction, Locale } from '../domain/types'
import { BRIEF_SECTIONS, downloadBrief } from '../features/briefs/briefHtml'
import { AssignButton } from '../features/planning/AssignDialog'
import { Card, Segmented } from '../features/shared/ui'
import { go, startInvestigation } from '../app/controllers'
import { translate, useT } from '../app/i18n'
import { activeRun, useApp } from '../app/store'
import type { BriefDraft } from '../services/tools'
import { PageHeader } from './OverviewPage'

function BriefColumn({ b, locale }: { b: BriefDraft; locale: Locale }) {
  return (
    <article dir={locale === 'ar' ? 'rtl' : 'ltr'} lang={locale} className="border-t-4 border-se-blue pt-4" data-testid={`brief-${locale}`}>
      <h2 className="text-[1.5rem] font-semibold leading-tight">{b.title[locale]}</h2>
      <div className="num mt-1 text-[0.8rem] text-muted">
        {formatDateTime(b.createdUtc, locale)} · {b.id} · {b.scope.incidentId}
      </div>
      {BRIEF_SECTIONS.map(({ key, get }) => {
        const v = get(b)
        if (Array.isArray(v) && v.length === 0) return null
        return (
          <section key={key} className="mt-4">
            <h3 className="eyebrow !text-se-blue">{translate(locale, key)}</h3>
            {Array.isArray(v) ? (
              <ul className="mt-1 list-disc space-y-1 ps-5 text-[0.95rem] leading-relaxed">
                {v.map((x, i) => (
                  <li key={i}>{x[locale]}</li>
                ))}
              </ul>
            ) : (
              <p className={`mt-1 text-[0.98rem] leading-relaxed ${key === 'recommendation' ? 'font-semibold text-se-navy' : ''}`}>{v[locale]}</p>
            )}
          </section>
        )
      })}
      <footer className="num mt-5 text-[0.72rem] text-muted">
        {translate(locale, 'sources')}: {b.sources.join(', ')}
      </footer>
    </article>
  )
}

function ActionsTracker() {
  const { t, p, locale } = useT()
  const actions = useApp((s) => s.actions)
  const update = useApp((s) => s.updateAction)
  const clockMs = useApp((s) => s.clockMs)
  const STATUS: Record<ExecutiveAction['status'], { en: string; ar: string; c: string }> = {
    open: { en: 'Open', ar: 'مفتوح', c: '#0066CC' },
    in_review: { en: 'In review', ar: 'قيد المراجعة', c: '#9A6200' },
    closed: { en: 'Closed', ar: 'مغلق', c: '#0E8A66' },
  }
  if (!actions.length) return <p className="text-[0.88rem] text-muted">{t('noActions')}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[0.86rem]" data-testid="actions-table">
        <thead>
          <tr className="border-b border-se-line text-[0.75rem] text-muted">
            <th className="py-2 text-start font-medium">ID</th>
            <th className="text-start font-medium">{locale === 'ar' ? 'الإجراء' : 'Action'}</th>
            <th className="text-start font-medium">{t('owner')}</th>
            <th className="text-start font-medium">{t('due')}</th>
            <th className="text-start font-medium">{t('status')}</th>
          </tr>
        </thead>
        <tbody>
          {actions.map((a) => {
            const overdue = a.status !== 'closed' && toMs(a.dueUtc) < clockMs
            return (
              <tr key={a.id} className="border-b border-se-line/60 align-top last:border-0">
                <td className="num py-2 font-semibold">{a.id}</td>
                <td className="max-w-[28rem] py-2">
                  {p(a.action)}
                  <div className="num text-[0.7rem] text-muted">{[a.incidentId, a.runId, a.briefId].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="py-2">{a.owner}</td>
                <td className="num py-2" style={{ color: overdue ? '#D92D20' : undefined }}>
                  {formatTime(a.dueUtc, locale)}
                </td>
                <td className="py-2">
                  <select
                    value={a.status}
                    onChange={(e) => update(a.id, { status: e.target.value as ExecutiveAction['status'] })}
                    className="rounded-lg border border-se-line bg-white px-2 py-1 font-semibold"
                    style={{ color: STATUS[a.status].c }}
                    aria-label="status"
                  >
                    {(Object.keys(STATUS) as ExecutiveAction['status'][]).map((s) => (
                      <option key={s} value={s}>
                        {STATUS[s][locale]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function BriefsPage() {
  const { t, locale } = useT()
  const run = useApp(activeRun)
  const briefs = useApp((s) => s.briefs)
  const [selectedId, setSelectedId] = useState<string>()
  const [mode, setMode] = useState<'both' | 'ar' | 'en'>('both')
  const live = run?.state === 'completed' ? run.outputs.brief : undefined
  const brief = briefs.find((b) => b.id === selectedId) ?? live ?? briefs[0]
  const isCurrent = !!live && brief?.id === live.id
  return (
    <div className="space-y-5 p-6" data-testid="page-briefs">
      <PageHeader title={t('navBriefs')} subtitle={brief ? `${brief.id} · ${isCurrent ? run!.id : locale === 'ar' ? 'من السجل' : 'from history'}` : undefined}>
        <div className="no-print flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => go('/pack')} data-testid="open-pack">
            <Presentation size={16} /> {locale === 'ar' ? 'عرض الحزمة التنفيذية' : 'Present executive pack'}
          </button>
        {brief && (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented ariaLabel="language" value={mode} onChange={setMode} options={[{ value: 'both', label: t('bilingual') }, { value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} />
            <button type="button" className="btn btn-ghost" onClick={() => window.print()} data-testid="print-brief">
              <Printer size={16} /> {t('print')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => downloadBrief(brief)} data-testid="download-brief">
              <Download size={16} /> {t('download')}
            </button>
            <AssignButton
              action={{ en: `Review executive brief ${brief.id} recommendation`, ar: `مراجعة توصية الملخص التنفيذي ${brief.id}` }}
              briefId={brief.id}
              incidentId={brief.scope.incidentId}
              runId={isCurrent ? run!.id : undefined}
            />
          </div>
        )}
        </div>
      </PageHeader>
      {run?.state === 'stale' && brief && isCurrent === false && (
        <div className="rounded-xl bg-sev-amber-soft px-4 py-2 text-[0.85rem] text-[#7a4d00]">{t('staleNotice')}</div>
      )}
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="card p-8">
          {brief ? (
            <div className={mode === 'both' ? 'grid gap-10 lg:grid-cols-2' : ''}>
              {(mode === 'both' ? (['ar', 'en'] as Locale[]) : [mode]).map((l) => (
                <BriefColumn key={l} b={brief} locale={l} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 py-16 text-center">
              <FileText size={40} className="text-se-blue" />
              <p className="max-w-md text-muted">{t('noBrief')}</p>
              <button type="button" className="btn btn-primary" onClick={() => startInvestigation()} data-testid="brief-run">
                <Play size={16} /> {t('runInvestigation')}
              </button>
            </div>
          )}
        </div>
        <div className="no-print space-y-5">
          <Card title={t('history')}>
            {briefs.length === 0 ? (
              <p className="text-[0.85rem] text-muted">—</p>
            ) : (
              <ul className="space-y-1.5">
                {briefs.map((b) => (
                  <li key={b.id}>
                    <button type="button" onClick={() => setSelectedId(b.id)} className={`w-full rounded-xl px-3 py-2 text-start text-[0.85rem] ${brief?.id === b.id ? 'bg-se-pale' : 'hover:bg-se-surface'}`}>
                      <div className="num font-semibold">{b.id}</div>
                      <div className="num text-[0.72rem] text-muted">
                        {formatDateTime(b.createdUtc, locale)} · SAR {b.scope.budgetSarM}M · {b.scope.incidentId}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      <div className="no-print">
        <Card title={t('actionsTracker')}>
          <ActionsTracker />
        </Card>
      </div>
    </div>
  )
}
