import { Activity, ArrowUpRight, Box, Building2, Droplets, HeartPulse, Home, MessageSquare, ShieldAlert } from 'lucide-react'
import { SNAPSHOT } from '../../data/snapshot'
import { fmt1, fmtInt, useT } from '../../app/i18n'
import { useApp, type MapLayer } from '../../app/store'
import { askExpert, go } from '../../app/controllers'
import { Segmented, STATUS_COLOR, STATUS_KEY, StatusChip } from '../shared/ui'
import type { MapData } from './useMapData'
import type { SubstationCondition } from '../../domain/network'
import { placeName } from '../../data/synthetic/org'

export function LayerSwitch() {
  const { t } = useT()
  const layer = useApp((s) => s.layer)
  const setLayer = useApp((s) => s.setLayer)
  return (
    <Segmented<MapLayer>
      ariaLabel="map layer"
      value={layer}
      onChange={setLayer}
      options={[
        { value: 'outage', label: t('layerOutage') },
        { value: 'health', label: t('layerHealth') },
        { value: 'customer', label: t('layerCustomer') },
      ]}
    />
  )
}

export function Map3dToggle() {
  const { locale } = useT()
  const on = useApp((s) => s.map3d)
  const set = useApp((s) => s.setMap3d)
  return (
    <button
      type="button"
      onClick={() => set(!on)}
      aria-pressed={on}
      data-testid="map-3d-toggle"
      title={locale === 'ar' ? 'عرض ثلاثي الأبعاد' : '3D view'}
      className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[0.8rem] font-semibold shadow-sm transition-colors ${on ? 'border-se-navy bg-se-navy text-white' : 'border-se-line bg-white text-se-navy hover:border-se-blue'}`}
    >
      <Box size={15} />
      3D
    </button>
  )
}

export function Legend() {
  const { t, locale } = useT()
  const layer = useApp((s) => s.layer)
  const map3d = useApp((s) => s.map3d)
  return (
    <div className="card pointer-events-auto px-4 py-3 text-[0.78rem]" data-testid="map-legend">
      <div className="eyebrow mb-2">{t('legend')}</div>
      {layer === 'customer' ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-16 rounded" style={{ background: 'linear-gradient(90deg,#FFFFFF,#BBD9F7,#0066CC)' }} />
            <span>{locale === 'ar' ? 'التوصيلات المنقطعة في المنطقة' : 'Interrupted connections in region'}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-4 w-4 rounded-full border-2 border-se-blue bg-se-pale" />
            <span>{locale === 'ar' ? 'حجم الدائرة حسب التوصيلات' : 'Bubble size by connections'}</span>
          </div>
        </div>
      ) : layer === 'health' ? (
        <div className="space-y-1">
          {[
            ['#1FBC8E', '≥ 92'],
            ['#0066CC', '80–91'],
            ['#E08A00', '60–79'],
            ['#D92D20', '< 60'],
          ].map(([c, l]) => (
            <div key={c} className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: c }} />
              <span className="num">{l}</span>
            </div>
          ))}
          <div className="pt-1 text-muted">{t('healthIndex')}</div>
        </div>
      ) : (
        <div className="space-y-1">
          {(['outage', 'constrained', 'elevated', 'normal'] as const).map((s) => (
            <div key={s} className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ background: STATUS_COLOR[s] }} />
              <span>{t(STATUS_KEY[s])}</span>
            </div>
          ))}
        </div>
      )}
      {layer !== 'customer' && (
        <div className="mt-2 flex max-w-[14rem] items-start gap-2 border-t border-se-line pt-2 text-muted" data-testid="legend-bubble">
          <span className="num mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 border-sev-amber bg-white text-[0.6rem] font-bold text-se-navy">2</span>
          <span>{locale === 'ar' ? 'رقم الدائرة: محطات النقل التي تحتاج انتباهاً في المنطقة' : 'Region bubble: grid substations needing attention'}</span>
        </div>
      )}
      <div className="mt-2 flex items-center gap-2 border-t border-se-line pt-2">
        <svg width="28" height="6">
          <line x1="0" y1="3" x2="28" y2="3" stroke="#0066CC" strokeWidth="2" strokeDasharray="4 3" />
        </svg>
        <span>{t('tieOpen')}</span>
      </div>
      {map3d && (
        <div className="mt-1.5 flex max-w-[14rem] items-start gap-2 text-muted" data-testid="legend-3d">
          <Box size={14} className="mt-0.5 shrink-0 text-se-navy" />
          <span>{locale === 'ar' ? 'الارتفاع: التوصيلات المنقطعة، أو التحميل عند استمرار التغذية' : 'Height: interrupted connections, or loading where supply is intact'}</span>
        </div>
      )}
    </div>
  )
}

const FAC_ICON = { hospital: HeartPulse, water: Droplets, civil_defence: ShieldAlert, clinic: Building2, telecom: Activity }

export function FacilityPin({ category, out }: { category: keyof typeof FAC_ICON; out: boolean }) {
  const Icon = FAC_ICON[category]
  return (
    <div className="flex h-7 w-7 items-center justify-center rounded-lg border-2 bg-white shadow" style={{ borderColor: out ? '#D92D20' : '#1FBC8E', color: out ? '#D92D20' : '#0E8A66' }}>
      <Icon size={15} />
    </div>
  )
}

export function SubstationPopover({ data, substationId, onClose }: { data: MapData; substationId: string; onClose: () => void }) {
  const { t, p, locale } = useT()
  const item = data.substations.find((x) => x.ss.id === substationId)
  if (!item) return null
  const inc = SNAPSHOT.incidents.find((i) => i.substationId === substationId && data.clockMs >= Date.parse(i.detectedAtUtc) && (!i.resolvedAtUtc || Date.parse(i.resolvedAtUtc) > data.clockMs))
  return (
    <div className="card fade-up w-[20rem] p-4 text-start" dir={locale === 'ar' ? 'rtl' : 'ltr'} data-testid="substation-popover" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[1.05rem] font-semibold">{p(item.ss.name)}</div>
          <div className="num text-[0.78rem] text-muted">{item.ss.id} · {item.ss.voltageLevelsKv.join('/')} kV</div>
        </div>
        <button type="button" onClick={onClose} className="text-muted hover:text-ink" aria-label="close">
          ×
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <StatusChip status={item.cond.status} />
        {inc && <span className="chip bg-sev-red-soft text-sev-red">{inc.id}</span>}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-se-surface p-2">
          <dt className="text-[0.7rem] text-muted">{locale === 'ar' ? 'أقصى تحميل' : 'Max load'}</dt>
          <dd className="num font-semibold">{fmt1(item.cond.maxLoadPct)}%</dd>
        </div>
        <div className="rounded-lg bg-se-surface p-2">
          <dt className="text-[0.7rem] text-muted">{locale === 'ar' ? 'منقطعة' : 'Interrupted'}</dt>
          <dd className="num font-semibold">{fmtInt(item.interrupted)}</dd>
        </div>
        <div className="rounded-lg bg-se-surface p-2">
          <dt className="text-[0.7rem] text-muted">{locale === 'ar' ? 'مؤشر الصحة' : 'Health'}</dt>
          <dd className="num font-semibold">{item.cond.healthIndex}</dd>
        </div>
      </dl>
      {item.cond.reasons.length > 0 && (
        <ul className="mt-3 space-y-1 text-[0.8rem] text-muted">
          {item.cond.reasons.slice(0, 3).map((r, i) => (
            <li key={i}>• {p(r)}</li>
          ))}
        </ul>
      )}
      <RepeatTripsLink cond={item.cond} compact />
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn btn-primary !px-3 !py-1.5 !text-[0.82rem]" onClick={() => go('/outages')}>
          {t('investigate')} <ArrowUpRight size={14} />
        </button>
        <button type="button" className="btn btn-ghost !px-3 !py-1.5 !text-[0.82rem]" onClick={() => void askExpert(locale === 'ar' ? 'ما الذي حدث في هذه المحطة؟' : 'What happened at this substation?')}>
          <MessageSquare size={14} /> {locale === 'ar' ? 'اسأل الخبير' : 'Ask expert'}
        </button>
      </div>
    </div>
  )
}

/** Links a grid substation flagged by its office's repeat trips to the office-layer explanation. */
export function RepeatTripsLink({ cond, compact = false }: { cond: SubstationCondition; compact?: boolean }) {
  const { locale } = useT()
  const r = cond.repeatTrips
  if (!r) return null
  const name = placeName(r.office)
  const q = locale === 'ar' ? `لماذا يتكرر الفصل في ${name.ar}؟` : `Why does ${name.en} keep tripping?`
  return (
    <button type="button" data-testid="repeat-trips-link" className={`${compact ? 'mt-2 text-[0.8rem]' : 'text-[0.88rem]'} flex items-center gap-1.5 text-start font-medium text-se-blue hover:underline`} onClick={() => void askExpert(q)}>
      <MessageSquare size={compact ? 13 : 15} /> {q}
    </button>
  )
}

export function BackToKingdom() {
  const { t } = useT()
  const back = useApp((s) => s.backToKingdom)
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  if (!regionId && !substationId) return null
  return (
    <button type="button" className="btn btn-ghost pointer-events-auto bg-white shadow-sm" onClick={back} data-testid="back-to-kingdom">
      <Home size={16} /> {t('backToKingdom')}
    </button>
  )
}

export function Breadcrumb() {
  const { t, p } = useT()
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  const region = SNAPSHOT.regions.find((r) => r.id === regionId)
  const ss = SNAPSHOT.substations.find((s) => s.id === substationId)
  const selectRegion = useApp((s) => s.selectRegion)
  const back = useApp((s) => s.backToKingdom)
  return (
    <nav className="card pointer-events-auto flex items-center gap-2 px-3 py-1.5 text-[0.85rem]" aria-label="scope">
      <button type="button" onClick={back} className={region ? 'text-se-blue hover:underline' : 'font-semibold'}>
        {t('kingdom')}
      </button>
      {region && (
        <>
          <span className="text-muted">/</span>
          <button type="button" onClick={() => selectRegion(region.id)} className={ss ? 'text-se-blue hover:underline' : 'font-semibold'}>
            {p(region.name)}
          </button>
        </>
      )}
      {ss && (
        <>
          <span className="text-muted">/</span>
          <span className="font-semibold">{p(ss.name)}</span>
        </>
      )}
    </nav>
  )
}
