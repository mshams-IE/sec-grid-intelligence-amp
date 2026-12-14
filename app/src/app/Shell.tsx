import { ClipboardList, FileText, LayoutDashboard, Layers, MessageSquare, Network, Sparkles, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { SNAPSHOT } from '../data/snapshot'
import { toMs } from '../domain/time'
import { AgentDock, AgentExpanded } from '../features/agents/AgentPanel'
import { ExpertPanel } from '../features/expert/ExpertPanel'
import { PresenterBar } from '../features/presenter/PresenterBar'
import { SubstationReportDialog } from '../features/substation/SubstationReportDialog'
import { bindNavigate } from './controllers'
import { useT, type DictKey } from './i18n'
import { NATURAL_VIEW, useApp } from './store'
import { TopBar } from './TopBar'

const NAV: { to: string; key: DictKey; icon: typeof LayoutDashboard; reference?: boolean }[] = [
  { to: '/', key: 'navExperts', icon: Sparkles },
  { to: '/overview', key: 'navOverview', icon: LayoutDashboard },
  { to: '/outages', key: 'navOutages', icon: Zap, reference: true },
  { to: '/planning', key: 'navPlanning', icon: ClipboardList, reference: true },
  { to: '/briefs', key: 'navBriefs', icon: FileText, reference: true },
  { to: '/architecture', key: 'navArchitecture', icon: Layers },
]

/** Pages only the digital experts have; Today's report has nothing to put on them. */
const REFERENCE_ONLY = ['/outages', '/planning', '/briefs', '/wall', '/pack']

function useClockTicker() {
  const playing = useApp((s) => s.clockPlaying)
  const speed = useApp((s) => s.clockSpeed)
  const live = useApp((s) => s.clockLive)
  useEffect(() => {
    if (!live) return
    const s = useApp.getState()
    s.tickLive()
    const id = setInterval(() => useApp.getState().tickLive(), 1000)
    return () => clearInterval(id)
  }, [live])
  useEffect(() => {
    if (!playing) return
    const end = toMs(SNAPSHOT.replayEndUtc)
    let last = performance.now()
    const id = setInterval(() => {
      const now = performance.now()
      const s = useApp.getState()
      const next = s.clockMs + (now - last) * speed
      last = now
      if (next >= end) {
        s.setClock(end)
        s.setClockPlaying(false)
      } else s.setClock(next)
    }, 200)
    return () => clearInterval(id)
  }, [playing, speed])
}

function useDocumentAttributes() {
  const { locale } = useT()
  const scale = useApp((s) => s.scale)
  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr'
    document.title = locale === 'ar' ? 'الذكاء التنفيذي للشبكة' : 'Executive Grid Intelligence'
  }, [locale])
  useEffect(() => {
    document.documentElement.style.setProperty('--scale', String(scale))
  }, [scale])
  const reduced = useApp((s) => s.reducedMotion)
  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(reduced)
  }, [reduced])
}

/** Two-way sync of the selection and planning scope with URL search params. */
function useUrlSync() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    const s = useApp.getState()
    const lang = params.get('lang')
    if (lang === 'en' || lang === 'ar') s.setLocale(lang)
    const budget = Number(params.get('budget'))
    const growth = Number(params.get('growth'))
    const win = Number(params.get('window'))
    if (budget || growth || win) s.setPlanning({ budgetSarM: budget || s.budgetSarM, demandGrowthPct: growth || 0, windowHours: win || s.windowHours })
    const pace = Number(params.get('pace'))
    if (pace > 0 && pace <= 4) s.setPace(1000 * pace)
    const ss = params.get('ss')
    const region = params.get('region')
    if (ss && SNAPSHOT.substations.some((x) => x.id === ss)) s.selectSubstation(ss)
    else if (region && SNAPSHOT.regions.some((r) => r.id === region)) s.selectRegion(region)
    setHydrated(true)
    // Hydrate once from the initial URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  const locale = useApp((s) => s.locale)
  const budget = useApp((s) => s.budgetSarM)
  const growth = useApp((s) => s.demandGrowthPct)
  const win = useApp((s) => s.windowHours)
  const view = useApp((s) => s.view)
  useEffect(() => {
    if (!hydrated) return
    const next = new URLSearchParams()
    if (view !== NATURAL_VIEW) next.set('view', view)
    if (regionId) next.set('region', regionId)
    if (substationId) next.set('ss', substationId)
    if (locale !== 'ar') next.set('lang', locale)
    if (budget !== 5) next.set('budget', String(budget))
    if (growth) next.set('growth', String(growth))
    if (win !== 12) next.set('window', String(win))
    if (next.toString() === params.toString()) return
    const pathname = window.location.hash.replace(/^#/, '').split('?')[0] || '/'
    navigate({ pathname, search: next.toString() }, { replace: true })
  }, [hydrated, regionId, substationId, locale, budget, growth, win, view, params, navigate])
}

function Toast() {
  const toast = useApp((s) => s.toast)
  const { p } = useT()
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!toast) return
    setVisible(true)
    const id = setTimeout(() => setVisible(false), 3600)
    return () => clearTimeout(id)
  }, [toast])
  if (!toast || !visible) return null
  return (
    <div role="status" className="fade-up fixed top-24 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-se-navy px-6 py-3 text-[0.95rem] font-medium text-white shadow-xl" data-testid="toast">
      {p(toast.text)}
    </div>
  )
}

export function Shell() {
  const { t, dir } = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileDock, setMobileDock] = useState<'none' | 'expert' | 'team'>('none')
  const expanded = useApp((s) => s.agentExpanded)
  const report = useApp((s) => s.view === 'report')
  const nav = NAV.filter((n) => !(report && n.reference))
  const wide = location.pathname === '/architecture'
  const embedded = location.pathname === '/overview'
  const expertPages = location.pathname === '/' || location.pathname.startsWith('/experts')
  const noAside = embedded || expertPages
  useClockTicker()
  useDocumentAttributes()
  useUrlSync()
  useEffect(() => bindNavigate((path) => navigate({ pathname: path, search: location.search })), [navigate, location.search])

  if (report && REFERENCE_ONLY.includes(location.pathname)) return <Navigate to={{ pathname: '/overview', search: location.search }} replace />

  if (location.pathname === '/wall' || location.pathname === '/pack')
    return (
      <div dir={dir} className="h-full">
        <Outlet />
        <SubstationReportDialog />
        <Toast />
      </div>
    )

  return (
    <div dir={dir} className="flex h-full flex-col bg-se-surface text-ink">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <nav className="no-print hidden w-[7rem] shrink-0 flex-col items-stretch gap-1 bg-se-navy px-2 py-4 text-white lg:flex" aria-label="primary">
          {nav.map(({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={{ pathname: to, search: location.search }}
              end={to === '/'}
              data-testid={`nav-${to.replace('/', '') || 'experts'}`}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1.5 rounded-xl px-1 py-3 text-center text-[0.74rem] font-medium leading-tight transition-colors ${isActive ? 'bg-white/14 text-white shadow-inner' : 'text-white/70 hover:bg-white/8 hover:text-white'}`
              }
            >
              <Icon size={24} strokeWidth={1.8} />
              {t(key)}
            </NavLink>
          ))}
          <div className="mt-auto px-1 text-center text-[0.62rem] leading-tight text-white/55" dir="ltr">
            {t('poweredBy')}
          </div>
        </nav>
        <main className="scroll-thin min-w-0 flex-1 overflow-y-auto pb-20 lg:pb-0" id="main">
          <Outlet />
        </main>
        {!noAside && (
          <aside className={`no-print hidden w-[25vw] min-w-[24rem] max-w-[34rem] shrink-0 flex-col border-s border-se-line bg-white ${wide ? '' : 'xl:flex'}`} aria-label="expert and operations team">
            <AgentDock />
            <ExpertPanel />
          </aside>
        )}
      </div>
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-se-line bg-white py-1.5 lg:hidden" aria-label="primary mobile">
        {nav.map(({ to, key, icon: Icon }) => (
          <NavLink key={to} to={{ pathname: to, search: location.search }} end={to === '/'} className={({ isActive }) => `flex flex-col items-center gap-0.5 px-2 py-1 text-[0.65rem] ${isActive ? 'text-se-blue' : 'text-muted'}`}>
            <Icon size={20} />
            {t(key)}
          </NavLink>
        ))}
      </nav>
      <div className={`no-print fixed bottom-20 end-4 z-40 flex-col gap-2 ${noAside ? 'hidden' : 'flex'} ${wide ? 'lg:bottom-6' : 'xl:hidden'}`}>
        <button type="button" className="btn btn-ghost bg-white shadow-lg" onClick={() => setMobileDock('team')} data-testid="open-team-mobile">
          <Network size={18} /> {t('opsTeam')}
        </button>
        <button type="button" className="btn btn-primary shadow-lg" onClick={() => setMobileDock('expert')} data-testid="open-expert-mobile">
          <MessageSquare size={18} /> {t('expertName')}
        </button>
      </div>
      {mobileDock !== 'none' && !noAside && (
        <div className={`fixed z-[60] flex flex-col bg-white ${wide ? 'inset-0 shadow-2xl xl:inset-y-0 xl:end-0 xl:start-auto xl:w-[30rem]' : 'inset-0 xl:hidden'}`} dir={dir}>
          <div className="flex items-center justify-between border-b border-se-line px-4 py-3">
            <div className="seg">
              <button type="button" aria-pressed={mobileDock === 'expert'} onClick={() => setMobileDock('expert')}>
                {t('expertName')}
              </button>
              <button type="button" aria-pressed={mobileDock === 'team'} onClick={() => setMobileDock('team')}>
                {t('opsTeam')}
              </button>
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => setMobileDock('none')}>
              {t('collapse')}
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">{mobileDock === 'expert' ? <ExpertPanel /> : <AgentDock fill />}</div>
        </div>
      )}
      {expanded && <AgentExpanded />}
      <SubstationReportDialog />
      <PresenterBar />
      <Toast />
    </div>
  )
}
