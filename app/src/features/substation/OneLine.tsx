import { SNAPSHOT } from '../../data/snapshot'
import { IDX, feederStatus, transformerLoadMva, transformerState } from '../../domain/network'
import { useT } from '../../app/i18n'
import { useApp } from '../../app/store'

const FEEDER_COLOR = { energised: '#1FBC8E', partial: '#E08A00', interrupted: '#D92D20' }

/** Schematic one-line diagram from declared records: incomer, transformers, buses, feeders and ties. */
export function OneLine({ substationId }: { substationId: string }) {
  const { locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const ss = IDX.substation.get(substationId)!
  const txs = ss.transformerIds.map((id) => IDX.transformer.get(id)!)
  const buses = [...new Set(ss.feederIds.map((f) => IDX.feeder.get(f)!.busSection))]
  const W = 1100
  const busY = 210
  const busW = (W - 120) / buses.length
  const busX = (i: number) => 60 + i * busW
  const feedersByBus = buses.map((b) => ss.feederIds.map((id) => IDX.feeder.get(id)!).filter((f) => f.busSection === b))
  const maxFeeders = Math.max(...feedersByBus.map((f) => f.length))
  const ties = SNAPSHOT.ties.filter((t) => ss.feederIds.includes(t.fromFeederId))
  const facilityByFeeder = new Map<string, string[]>()
  for (const cf of SNAPSHOT.criticalFacilities) for (const f of cf.feederIds) facilityByFeeder.set(f, [...(facilityByFeeder.get(f) ?? []), cf.category])
  const H = 400
  const txLabel = (st: string) =>
    st === 'tripped' ? (locale === 'ar' ? 'مفصول' : 'Tripped') : st === 'planned_outage' ? (locale === 'ar' ? 'صيانة مخططة' : 'Planned outage') : locale === 'ar' ? 'في الخدمة' : 'In service'

  return (
    <div className="overflow-x-auto" dir="ltr" data-testid="one-line">
      <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[44rem] w-full" role="img" aria-label="one-line diagram">
        <line x1={60} y1={30} x2={W - 60} y2={30} stroke="#001F5E" strokeWidth={5} />
        <text x={60} y={20} fontSize={13} fontWeight={600} fill="#001F5E">
          {ss.voltageLevelsKv[0]} kV
        </text>
        {txs.map((tx, i) => {
          const st = transformerState(tx, clockMs)
          const x = 60 + (i + 0.5) * ((W - 120) / txs.length)
          const color = st === 'tripped' ? '#D92D20' : st === 'planned_outage' ? '#8A94A6' : '#0066CC'
          const loadPct = (transformerLoadMva(tx, clockMs) / tx.ratingMva) * 100
          const bi = buses.indexOf(tx.busSection)
          const targetX = bi >= 0 ? busX(bi) + busW / 2 : x
          return (
            <g key={tx.id}>
              <line x1={x} y1={30} x2={x} y2={70} stroke={color} strokeWidth={3} />
              <rect x={x - 9} y={58} width={18} height={12} fill={st === 'in_service' ? color : '#fff'} stroke={color} strokeWidth={2} />
              <circle cx={x} cy={96} r={18} fill="#fff" stroke={color} strokeWidth={3} />
              <circle cx={x} cy={120} r={18} fill="#fff" stroke={color} strokeWidth={3} strokeDasharray={st === 'planned_outage' ? '4 3' : undefined} />
              <text x={x + 28} y={100} fontSize={13} fontWeight={700} fill="#001F5E">
                TX-{tx.busSection} · {tx.ratingMva} MVA
              </text>
              <text x={x + 28} y={118} fontSize={12} fill={color} fontWeight={600}>
                {txLabel(st)}
                {st === 'in_service' ? ` · ${loadPct.toFixed(0)}%` : ''}
              </text>
              {bi >= 0 ? (
                <polyline points={`${x},138 ${x},170 ${targetX},170 ${targetX},${busY}`} fill="none" stroke={st === 'in_service' ? color : '#C9D3E3'} strokeWidth={3} strokeDasharray={st === 'in_service' ? undefined : '6 5'} />
              ) : (
                <>
                  <line x1={x} y1={138} x2={x} y2={175} stroke="#C9D3E3" strokeWidth={3} strokeDasharray="6 5" />
                  <text x={x} y={192} fontSize={11} textAnchor="middle" fill="#5B6B8C">
                    {locale === 'ar' ? 'يدعم A/B عبر رابط القضيب' : 'Backs A/B via bus coupler'}
                  </text>
                </>
              )}
            </g>
          )
        })}
        {buses.map((b, i) => {
          const tx = txs.find((t) => t.busSection === b)
          const live = tx && transformerState(tx, clockMs) === 'in_service'
          const x0 = busX(i) + 10
          const x1 = busX(i) + busW - 10
          const fs = feedersByBus[i]
          const step = (x1 - x0) / Math.max(maxFeeders, fs.length)
          return (
            <g key={b}>
              <line x1={x0} y1={busY} x2={x1} y2={busY} stroke={live ? '#001F5E' : '#D92D20'} strokeWidth={6} />
              <text x={x0} y={busY - 10} fontSize={12} fontWeight={600} fill="#001F5E">
                {locale === 'ar' ? `القضيب ${b}` : `Bus ${b}`} · {ss.voltageLevelsKv[1]} kV
              </text>
              {fs.map((f, k) => {
                const fx = x0 + step * (k + 0.5)
                const st = feederStatus(f.id, clockMs)
                const c = FEEDER_COLOR[st]
                const tie = ties.find((t) => t.fromFeederId === f.id)
                const fac = facilityByFeeder.get(f.id)
                return (
                  <g key={f.id}>
                    <line x1={fx} y1={busY} x2={fx} y2={busY + 70} stroke={c} strokeWidth={3} />
                    <rect x={fx - 6} y={busY + 18} width={12} height={12} fill={st === 'energised' ? c : '#fff'} stroke={c} strokeWidth={2} />
                    <path d={`M${fx - 6},${busY + 70} L${fx + 6},${busY + 70} L${fx},${busY + 80} Z`} fill={c} />
                    <text x={fx} y={busY + 98} fontSize={11} textAnchor="middle" fill="#001F5E" fontWeight={600}>
                      {f.id.slice(-2)}
                    </text>
                    <text x={fx} y={busY + 112} fontSize={10} textAnchor="middle" fill="#5B6B8C">
                      {f.loadMw.toFixed(1)} MW
                    </text>
                    {fac && (
                      <text x={fx} y={busY + 128} fontSize={10} textAnchor="middle" fill="#D92D20" fontWeight={700}>
                        {fac.map((c2) => (c2 === 'hospital' ? 'H' : c2 === 'water' ? 'W' : c2 === 'civil_defence' ? 'CD' : 'C')).join('·')}
                      </text>
                    )}
                    {tie && (
                      <g>
                        <line x1={fx} y1={busY + 80} x2={fx} y2={busY + 150} stroke="#0066CC" strokeWidth={2} strokeDasharray="5 4" />
                        <rect x={fx - 34} y={busY + 150} width={68} height={22} rx={6} fill="#E6F2FF" stroke="#0066CC" />
                        <text x={fx} y={busY + 165} fontSize={10} textAnchor="middle" fill="#0066CC" fontWeight={600}>
                          {tie.toFeederId}
                        </text>
                      </g>
                    )}
                  </g>
                )
              })}
            </g>
          )
        })}
        {buses.length > 1 && (
          <g>
            <line x1={busX(0) + busW - 10} y1={busY} x2={busX(1) + 10} y2={busY} stroke="#8A94A6" strokeWidth={2} strokeDasharray="4 4" />
            <text x={busX(1)} y={busY + 22} fontSize={10} textAnchor="middle" fill="#5B6B8C">
              {locale === 'ar' ? 'رابط مفتوح' : 'coupler open'}
            </text>
          </g>
        )}
      </svg>
      <div className="mt-1 flex flex-wrap gap-4 text-[0.72rem] text-muted" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        <span>H = {locale === 'ar' ? 'مستشفى' : 'hospital'}</span>
        <span>CD = {locale === 'ar' ? 'دفاع مدني' : 'civil defence'}</span>
        <span>W = {locale === 'ar' ? 'محطة مياه' : 'water'}</span>
        <span>C = {locale === 'ar' ? 'عيادة' : 'clinic'}</span>
        <span>{locale === 'ar' ? 'الخط المتقطع الأزرق: ربط معلن مفتوح طبيعياً' : 'Dashed blue: declared normally-open tie'}</span>
      </div>
    </div>
  )
}
