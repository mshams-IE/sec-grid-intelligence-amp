import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SNAPSHOT } from '../data/snapshot'
import { interruptedCustomers } from '../domain/analytics'
import { statusRank, substationCondition } from '../domain/network'
import { IncidentList } from '../features/dashboard/IncidentList'
import { GridMap } from '../features/map/GridMap'
import { Card, Segmented, STATUS_COLOR } from '../features/shared/ui'
import { SubstationInvestigation } from '../features/substation/SubstationInvestigation'
import { fmt1, fmtInt, useT } from '../app/i18n'
import { normalise as normaliseSearch } from '../services/expert'
import { useApp } from '../app/store'

function SubstationList() {
  const { p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const regionId = useApp((s) => s.regionId)
  const selected = useApp((s) => s.substationId)
  const select = useApp((s) => s.selectSubstation)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'attention' | 'all'>('attention')
  const minute = Math.floor(clockMs / 60_000) * 60_000
  const rows = useMemo(
    () =>
      SNAPSHOT.substations
        .filter((s) => !regionId || s.regionId === regionId)
        .map((s) => ({ s, c: substationCondition(s.id, minute), n: interruptedCustomers(minute, { substationId: s.id }).connections }))
        .sort((a, b) => statusRank[b.c.status] - statusRank[a.c.status] || b.c.maxLoadPct - a.c.maxLoadPct),
    [minute, regionId],
  )
  const nq = normaliseSearch(q)
  const shown = rows.filter((r) => (filter === 'all' || r.c.status !== 'normal') && (!nq || normaliseSearch(r.s.name.en + ' ' + r.s.name.ar + ' ' + r.s.id).includes(nq)))
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <Segmented
          ariaLabel="filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'attention', label: locale === 'ar' ? 'تحتاج انتباهاً' : 'Needs attention' },
            { value: 'all', label: locale === 'ar' ? 'الكل' : 'All' },
          ]}
        />
        <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-se-line px-3 py-1.5">
          <Search size={14} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={locale === 'ar' ? 'بحث' : 'Search'} className="min-w-0 flex-1 bg-transparent text-[0.82rem] outline-none" aria-label="search substations" />
        </label>
      </div>
      <ul className="space-y-1.5" data-testid="substation-list">
        {shown.map(({ s, c, n }) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => select(s.id)}
              className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-start transition-colors hover:border-se-blue ${selected === s.id ? 'border-se-blue bg-se-pale/50' : 'border-transparent bg-se-surface'}`}
              data-testid={`ss-row-${s.id}`}
            >
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: STATUS_COLOR[c.status] }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.9rem] font-semibold">{p(s.name)}</span>
                <span className="num block text-[0.72rem] text-muted">
                  {s.id} · {fmt1(c.maxLoadPct)}%{n ? ` · ${fmtInt(n)}` : ''}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OutagesPage() {
  const { t } = useT()
  const substationId = useApp((s) => s.substationId)
  const [tab, setTab] = useState<'incidents' | 'substations'>('incidents')
  return (
    <div className="grid gap-5 p-6 xl:grid-cols-[20rem_minmax(0,1fr)]" data-testid="page-outages">
      <div className="space-y-5">
        <div className="card h-72 overflow-hidden">
          <GridMap compact />
        </div>
        <Card
          title={
            <Segmented
              ariaLabel="list"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'incidents', label: t('allIncidents') },
                { value: 'substations', label: t('allSubstations') },
              ]}
            />
          }
        >
          <div className="scroll-thin max-h-[calc(100vh-30rem)] min-h-[18rem] overflow-y-auto pe-1">{tab === 'incidents' ? <IncidentList navigateOnSelect={false} /> : <SubstationList />}</div>
        </Card>
      </div>
      <div className="min-w-0">
        {substationId ? (
          <SubstationInvestigation substationId={substationId} />
        ) : (
          <div className="card flex h-full min-h-[40rem] flex-col overflow-hidden">
            <div className="border-b border-se-line px-5 py-4 text-[1rem] text-muted">{t('selectSubstation')}</div>
            <div className="min-h-0 flex-1">
              <GridMap />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
