import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageSquare, Search } from 'lucide-react'
import { useT } from '../app/i18n'
import { CATEGORY_LABEL, EXPERTS, OWNER, type ExpertCategory, type ExpertDef } from '../features/experts/catalog'
import type { Bilingual } from '../domain/types'

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const FILTERS: ('all' | ExpertCategory)[] = ['all', 'operations', 'assets', 'customers', 'planning']

function matches(e: ExpertDef, q: string) {
  if (!q) return true
  const hay = [e.name.en, e.name.ar, e.persona.en, e.persona.ar, e.summary.en, e.summary.ar, ...e.skills.flatMap((k) => [k.en, k.ar])].join(' ').toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w))
}

export function ExpertsHome() {
  const { p } = useT()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | ExpertCategory>('all')
  const list = useMemo(() => EXPERTS.filter((e) => (filter === 'all' || e.category === filter) && matches(e, query.trim())), [filter, query])

  return (
    <div className="mx-auto max-w-[88rem] space-y-7 p-8" data-testid="experts-home">
      <div>
        <div className="eyebrow">{p(L('Digital experts', 'الخبراء الرقميون'))}</div>
        <h1 className="mt-1 text-[clamp(2rem,2.6vw,2.8rem)] font-semibold leading-tight tracking-tight text-se-navy">
          {p(L('Who would you like to work with?', 'مع من تود أن تعمل؟'))}
        </h1>
        <p className="mt-2 max-w-[52rem] text-[1.05rem] text-muted">
          {p(
            L(
              'Each expert leads a team of AI specialists and brings in the ones your question needs.',
              'يقود كل خبير فريقاً من المختصين بالذكاء الاصطناعي ويستدعي منهم من يحتاجه سؤالك.',
            ),
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-[20rem] flex-1 items-center gap-3 rounded-full border border-se-line bg-white px-5 py-3 shadow-sm focus-within:border-se-blue">
          <Search size={20} className="text-muted" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={p(L('Search experts, skills or topics', 'ابحث عن خبير أو مهارة أو موضوع'))}
            aria-label={p(L('Search experts', 'ابحث عن الخبراء'))}
            className="w-full bg-transparent text-[1.05rem] !outline-none"
            data-testid="expert-search"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label={p(L('Filter by area', 'تصفية حسب المجال'))}>
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              data-testid={`expert-filter-${f}`}
              className={`rounded-full border px-4 py-2 text-[0.95rem] font-semibold transition ${
                filter === f ? 'border-se-blue bg-se-blue text-white' : 'border-se-line bg-white text-se-navy hover:bg-se-pale'
              }`}
            >
              {f === 'all' ? p(L('All', 'الكل')) : p(CATEGORY_LABEL[f])}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2" data-testid="expert-grid">
        {list.map((e) => (
          <ExpertCard key={e.id} expert={e} />
        ))}
        {list.length === 0 && (
          <p className="text-muted" data-testid="expert-empty">
            {p(L('No expert matches that search yet.', 'لا يوجد خبير يطابق هذا البحث بعد.'))}
          </p>
        )}
      </div>
    </div>
  )
}

function ExpertCard({ expert: e }: { expert: ExpertDef }) {
  const { p } = useT()
  return (
    <article
      className={`card flex gap-5 p-5 transition ${e.available ? 'hover:-translate-y-0.5 hover:shadow-lg' : 'opacity-75'}`}
      data-testid={`expert-card-${e.id}`}
      data-available={e.available}
    >
      <img src={e.portrait} alt="" className={`h-28 w-28 shrink-0 rounded-2xl object-cover ${e.available ? '' : 'grayscale-[40%]'}`} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-[1.25rem] font-semibold text-se-navy">{p(e.name)}</h2>
          <span className="flex items-center gap-1.5 text-[0.85rem] font-medium text-muted" data-testid={`expert-status-${e.id}`}>
            <span className={`h-2 w-2 rounded-full ${e.available ? 'bg-se-blue' : 'bg-[#B8C2D6]'}`} aria-hidden />
            {e.available ? p(L('Available', 'متاح')) : p(L('Available on request', 'متاح عند الطلب'))}
          </span>
        </div>
        <div className="text-[0.85rem] text-muted">
          {p(e.persona)} · {p(OWNER)}
        </div>
        <p className="mt-2 text-[0.98rem] leading-relaxed text-ink">{p(e.summary)}</p>
        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <div className="flex flex-wrap gap-1.5">
            {e.skills.slice(0, 4).map((s) => (
              <span key={s.en} className="chip bg-se-surface text-muted">
                {p(s)}
              </span>
            ))}
          </div>
          {e.available ? (
            <Link to={`/experts/${e.id}`} className="btn btn-primary" data-testid={`expert-chat-${e.id}`}>
              <MessageSquare size={17} aria-hidden />
              {p(L('Chat', 'محادثة'))}
            </Link>
          ) : (
            <button type="button" className="btn btn-ghost" disabled data-testid={`expert-chat-${e.id}`}>
              {p(L('On request', 'عند الطلب'))}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
