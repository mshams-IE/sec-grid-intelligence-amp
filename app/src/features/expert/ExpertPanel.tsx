import { Maximize2 } from 'lucide-react'
import { useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { SNAPSHOT } from '../../data/snapshot'
import { FOLLOW_UPS, SUGGESTED_PROMPTS } from '../../services/expert'
import { go } from '../../app/controllers'
import { useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { expertById } from '../experts/catalog'
import { ChatThread, Composer, ExpertAvatar, useLastFollowUps } from './chat'
import { REPORT_PROMPTS } from '../../services/reportAnswers'
import { useSlicePrompts } from '../report/ReportViews'
import { OFFICE_STARTERS } from '../../services/officeAnswers'

const SP = SUGGESTED_PROMPTS
const ROUTE_PROMPTS: Record<string, number[]> = {
  '/overview': [0, 1, 2, 7, 12],
  '/outages': [3, 4, 5, 6, 7, 8],
  '/planning': [7, 9, 10, 11, 8],
  '/briefs': [12, 0, 10],
  '/architecture': [13, 0, 3],
}

function useContextPrompts(followUp: boolean) {
  const { pathname } = useLocation()
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  const last = useLastFollowUps()
  const report = useApp((s) => s.view === 'report')
  const expertId = useApp((s) => s.expertId)
  const slice = useSlicePrompts()
  return useMemo(() => {
    if (report) return [...slice, ...(followUp ? last : []), ...REPORT_PROMPTS].filter((q, i, all) => all.findIndex((x) => x.en === q.en) === i).slice(0, 8)
    const idx = ROUTE_PROMPTS[pathname] ?? ROUTE_PROMPTS['/overview']
    let list = idx.map((i) => SP[i])
    if (pathname === '/overview' && !substationId && !regionId) list = [...list.slice(0, 3), ...(OFFICE_STARTERS[expertId] ?? OFFICE_STARTERS.grid), ...list.slice(3)]
    if (pathname === '/overview' && substationId) list = [SP[3], SP[5], SP[7], ...list.filter((x) => x !== SP[3] && x !== SP[5] && x !== SP[7])]
    else if (pathname === '/overview' && regionId) {
      const r = SNAPSHOT.regions.find((x) => x.id === regionId)!
      list = [{ en: `Which substations need attention in ${r.name.en}?`, ar: `أي المحطات تحتاج انتباهاً في ${r.name.ar}؟` }, ...list.filter((x) => x !== SP[2])]
    }
    const rest = SP.filter((x) => !list.includes(x))
    if (!followUp) return [...list, ...rest].slice(0, 9)
    const lead = last.length ? last : FOLLOW_UPS
    return [...lead, ...list, ...rest].filter((q, i, all) => all.findIndex((x) => x.en === q.en) === i).slice(0, 8)
  }, [pathname, regionId, substationId, followUp, last, report, expertId, slice])
}

export function ExpertPanel() {
  const { t, p, locale } = useT()
  const chatCount = useApp((s) => s.chat.length)
  const substationId = useApp((s) => s.substationId)
  const regionId = useApp((s) => s.regionId)
  const mode = useApp((s) => s.expertMode)
  const expert = expertById(useApp((s) => s.expertId))
  const ss = SNAPSHOT.substations.find((s) => s.id === substationId)
  const region = SNAPSHOT.regions.find((r) => r.id === regionId)
  const prompts = useContextPrompts(chatCount > 0)
  const report = useApp((s) => s.view === 'report')
  return (
    <section className="flex min-h-0 flex-1 flex-col" data-testid="expert-panel" data-expert={expert.id}>
      <header className="flex items-center gap-3 px-4 pb-2 pt-3">
        <ExpertAvatar expertId={expert.id} size={40} online />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[1.02rem] font-semibold" data-testid="panel-expert-name">
            {p(expert.persona)} · {p(expert.name)}
          </h2>
          <div className="truncate text-[0.72rem] text-muted">
            {t('scope')}: {report ? (locale === 'ar' ? 'التقرير الحالي' : "Today's report") : ss ? p(ss.name) : region ? p(region.name) : t('national')}
            {mode.kind === 'model' && mode.model && (
              <span className="ms-1.5" data-testid="expert-model" dir="ltr">
                · {mode.model}
              </span>
            )}
          </div>
        </div>
        <button type="button" className="btn btn-ghost !px-3 !py-1.5 !text-[0.8rem]" onClick={() => go(`/experts/${expert.id}/chat`)} data-testid="panel-open-chat">
          <Maximize2 size={14} aria-hidden />
          {locale === 'ar' ? 'فتح المحادثة' : 'Open chat'}
        </button>
      </header>
      <ChatThread
        welcome={
          <div className="rounded-2xl bg-se-surface p-4 text-[0.88rem] leading-relaxed text-[#33476E]">
            {p(expert.intro)}
          </div>
        }
      />
      <Composer prompts={prompts} />
    </section>
  )
}
