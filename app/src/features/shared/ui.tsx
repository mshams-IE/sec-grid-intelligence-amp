import { Info, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { SubstationStatus } from '../../domain/network'
import type { IncidentSeverity, KeyValue, StepState } from '../../domain/types'
import { useT, type DictKey } from '../../app/i18n'

export const STATUS_COLOR: Record<SubstationStatus, string> = {
  outage: '#D92D20',
  constrained: '#E08A00',
  elevated: '#F2B84B',
  normal: '#1FBC8E',
}
export const STATUS_KEY: Record<SubstationStatus, DictKey> = {
  outage: 'stOutage',
  constrained: 'stConstrained',
  elevated: 'stElevated',
  normal: 'stNormal',
}
export const SEVERITY_COLOR: Record<IncidentSeverity, string> = { critical: '#D92D20', major: '#E08A00', minor: '#5B6B8C' }

export function healthColor(hi: number) {
  if (hi < 60) return '#D92D20'
  if (hi < 80) return '#E08A00'
  if (hi < 92) return '#0066CC'
  return '#1FBC8E'
}

export function StatusChip({ status }: { status: SubstationStatus }) {
  const { t } = useT()
  const c = STATUS_COLOR[status]
  return (
    <span className="chip" style={{ background: `${c}1A`, color: status === 'elevated' ? '#9A6200' : c }}>
      <span className="h-2 w-2 rounded-full" style={{ background: c }} />
      {t(STATUS_KEY[status])}
    </span>
  )
}

export function SeverityChip({ severity }: { severity: IncidentSeverity }) {
  const { locale } = useT()
  const label = { critical: { en: 'Critical', ar: 'حرج' }, major: { en: 'Major', ar: 'كبير' }, minor: { en: 'Minor', ar: 'محدود' } }[severity][locale]
  const c = SEVERITY_COLOR[severity]
  return (
    <span className="chip" style={{ background: `${c}18`, color: c }}>
      {label}
    </span>
  )
}

export const STEP_STATE_STYLE: Record<StepState, { bg: string; fg: string; en: string; ar: string }> = {
  queued: { bg: '#EEF1F6', fg: '#5B6B8C', en: 'Queued', ar: 'في الانتظار' },
  running: { bg: '#E6F2FF', fg: '#0066CC', en: 'Running', ar: 'قيد التنفيذ' },
  completed: { bg: '#E3F7F0', fg: '#0E8A66', en: 'Completed', ar: 'مكتمل' },
  failed: { bg: '#FDE8E6', fg: '#D92D20', en: 'Failed', ar: 'فشل' },
  cancelled: { bg: '#F1F2F5', fg: '#7A869E', en: 'Not run', ar: 'لم يُنفذ' },
  stale: { bg: '#FDF3DC', fg: '#9A6200', en: 'Stale', ar: 'قديم' },
}

export function StepStateChip({ state }: { state: StepState }) {
  const { locale } = useT()
  const s = STEP_STATE_STYLE[state]
  return (
    <span className="chip" style={{ background: s.bg, color: s.fg }}>
      {state === 'running' && <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: s.fg }} />}
      {s[locale]}
    </span>
  )
}

const TONE: Record<NonNullable<KeyValue['tone']>, string> = {
  neutral: '#001F5E',
  warning: '#9A6200',
  critical: '#D92D20',
  positive: '#0E8A66',
}

export function KeyValueList({ items, compact }: { items: KeyValue[]; compact?: boolean }) {
  const { p } = useT()
  return (
    <dl className={compact ? 'space-y-1' : 'space-y-1.5'}>
      {items.map((kv, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 text-[0.88rem]">
          <dt className="text-muted">{p(kv.label)}</dt>
          <dd className="num text-end font-semibold" style={{ color: TONE[kv.tone ?? 'neutral'] }}>
            {typeof kv.value === 'string' ? kv.value : p(kv.value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Click-to-open info popover for definitions. */
export function InfoPopover({ title, children, label }: { title: string; children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="relative inline-flex" ref={ref}>
      <button
        type="button"
        aria-label={label ?? title}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted hover:bg-se-pale hover:text-se-blue"
      >
        <Info size={16} />
      </button>
      {open && (
        <div role="dialog" className="card fade-up absolute end-0 top-9 z-40 w-[22rem] p-4 text-start text-[0.85rem] leading-relaxed text-ink">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="font-semibold">{title}</div>
            <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-ink" aria-label="close">
              <X size={14} />
            </button>
          </div>
          {children}
        </div>
      )}
    </div>
  )
}

export function Card({ children, className = '', title, actions, pad = true }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode; pad?: boolean }) {
  return (
    <section className={`card ${pad ? 'p-5' : ''} ${className}`}>
      {(title || actions) && (
        <header className={`mb-3 flex items-center justify-between gap-3 ${pad ? '' : 'px-5 pt-4'}`}>
          {typeof title === 'string' ? <h2 className="section-title">{title}</h2> : title}
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function Segmented<T extends string | number>({ value, options, onChange, ariaLabel }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Ltr({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`ltr ${className}`}>{children}</span>
}
