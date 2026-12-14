import { Clapperboard, Maximize, Minimize, MonitorPlay, Pause, Play, RotateCcw, Type, Wind } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import logoAr from '../assets/brand/se-logo-ar.svg?url'
import logoEn from '../assets/brand/se-logo-en.svg?url'
import { SNAPSHOT } from '../data/snapshot'
import { formatDate, formatTime, toMs, type TimeWindow } from '../domain/time'
import { Segmented } from '../features/shared/ui'
import { useT } from './i18n'
import { useApp } from './store'
import { ViewSwitch } from '../features/report/ReportViews'

function ClockControl() {
  const { t, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const playing = useApp((s) => s.clockPlaying)
  const speed = useApp((s) => s.clockSpeed)
  const setClock = useApp((s) => s.setClock)
  const setPlaying = useApp((s) => s.setClockPlaying)
  const setSpeed = useApp((s) => s.setClockSpeed)
  const live = useApp((s) => s.clockLive)
  const setLive = useApp((s) => s.setClockLive)
  const start = toMs(SNAPSHOT.replayStartUtc)
  const end = toMs(SNAPSHOT.replayEndUtc)
  const atDefault = Math.abs(clockMs - toMs(SNAPSHOT.defaultClockUtc)) < 60_000
  return (
    <div className="flex items-center gap-2 rounded-2xl border border-se-line bg-se-surface px-2 py-1.5 sm:gap-3 sm:px-3" data-testid="clock">
      <button
        type="button"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-se-blue text-white hover:bg-[#0057ad]"
        aria-label={playing ? t('pause') : t('replay')}
        onClick={() => {
          if (!playing && clockMs >= end) setClock(start)
          setPlaying(!playing)
        }}
        data-testid="clock-play"
      >
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <div className="leading-tight">
        <div className="num text-[1.35rem] font-semibold tracking-tight" data-testid="clock-time">
          {formatTime(clockMs, locale, false)} <span className="text-[0.8rem] font-medium text-muted">{locale === 'ar' ? 'بتوقيت الرياض' : 'AST'}</span>
        </div>
        <div className="hidden text-[0.72rem] text-muted sm:block">
          {formatDate(clockMs, locale)} · {live ? t('realTime') : playing ? t('replay') : t('snapshot')}
        </div>
      </div>
      <input
        type="range"
        min={start}
        max={end}
        step={60_000}
        value={clockMs}
        onChange={(e) => setClock(Number(e.target.value))}
        aria-label="application clock"
        className="hidden w-36 accent-se-blue 2xl:block"
        dir="ltr"
      />
      <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="hidden rounded-md bg-transparent text-[0.8rem] text-muted xl:block" aria-label="replay speed">
        {[60, 120, 300, 600].map((s) => (
          <option key={s} value={s}>
            ×{s}
          </option>
        ))}
      </select>
      <div className="seg hidden !text-[0.72rem] lg:flex" role="group" aria-label={t('realTimeHint')} title={t('realTimeHint')}>
        <button type="button" aria-pressed={live} onClick={() => !live && setLive(true)} data-testid="clock-live">
          {t('realTime')}
        </button>
        <button type="button" aria-pressed={!live} onClick={() => live && setLive(false)} data-testid="clock-replay">
          {t('replay')}
        </button>
      </div>
      {!atDefault && !live && (
        <button type="button" onClick={() => { setPlaying(false); setClock(toMs(SNAPSHOT.defaultClockUtc)) }} className="text-muted hover:text-se-blue" aria-label={t('resetClock')} title={t('resetClock')}>
          <RotateCcw size={16} />
        </button>
      )}
    </div>
  )
}

export function TopBar() {
  const { t, locale } = useT()
  const setLocale = useApp((s) => s.setLocale)
  const window = useApp((s) => s.window)
  const setWindow = useApp((s) => s.setWindow)
  const scale = useApp((s) => s.scale)
  const setScale = useApp((s) => s.setScale)
  const presenterOpen = useApp((s) => s.presenterOpen)
  const setPresenterOpen = useApp((s) => s.setPresenterOpen)
  const reduced = useApp((s) => s.reducedMotion)
  const setReduced = useApp((s) => s.setReducedMotion)
  const report = useApp((s) => s.view === 'report')
  const navigate = useNavigate()
  const [fs, setFs] = useState(false)
  useEffect(() => {
    const on = () => setFs(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  const scales = [1, 1.12, 1.25]
  return (
    <header className="no-print flex h-[5.2rem] shrink-0 items-center gap-2 border-b border-se-line bg-white px-3 sm:gap-4 sm:px-5">
      <img src={locale === 'ar' ? logoAr : logoEn} alt={locale === 'ar' ? 'الشركة السعودية للكهرباء' : 'Saudi Electricity'} className="h-[2.6rem] w-auto sm:h-[3.4rem]" />
      <div className="me-auto hidden min-w-0 border-s border-se-line ps-4 leading-tight sm:block">
        <h1 className="truncate text-[1.45rem] font-semibold tracking-tight text-se-navy">{t('appTitle')}</h1>
        <div className="truncate text-[0.85rem] text-muted">{t('expertName')}</div>
      </div>
      <ViewSwitch />
      <div className={report ? 'hidden' : 'hidden lg:block'}>
        <Segmented<TimeWindow>
          ariaLabel="time window"
          value={window}
          onChange={setWindow}
          options={[
            { value: 'today', label: t('windowToday') },
            { value: '6h', label: t('window6h') },
            { value: '24h', label: t('window24h') },
          ]}
        />
      </div>
      <ClockControl />
      <div className="flex items-center gap-1.5">
        <button type="button" className="btn btn-ghost !px-3" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} data-testid="lang-toggle" aria-label="language">
          {locale === 'ar' ? 'EN' : 'ع'}
        </button>
        <button
          type="button"
          className="btn btn-ghost hidden !px-3 md:inline-flex"
          onClick={() => setScale(scales[(scales.indexOf(scale) + 1) % scales.length])}
          title={t('textSize')}
          aria-label={t('textSize')}
        >
          <Type size={16} />
          <span className="num text-[0.75rem]">{Math.round(scale * 100)}%</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost hidden !px-3 md:inline-flex"
          title={t('fullscreen')}
          aria-label={t('fullscreen')}
          onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}
        >
          {fs ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
        <button
          type="button"
          className={`btn hidden !px-3 md:inline-flex ${reduced ? 'btn-primary' : 'btn-ghost'}`}
          title={locale === 'ar' ? 'تقليل الحركة' : 'Reduce motion'}
          aria-label={locale === 'ar' ? 'تقليل الحركة' : 'Reduce motion'}
          aria-pressed={reduced}
          onClick={() => setReduced(!reduced)}
          data-testid="motion-toggle"
        >
          <Wind size={16} />
        </button>
        <button
          type="button"
          className={`btn btn-ghost hidden !px-3 ${report ? '' : 'md:inline-flex'}`}
          title={locale === 'ar' ? 'شاشة القيادة' : 'Command wall'}
          aria-label={locale === 'ar' ? 'شاشة القيادة' : 'Command wall'}
          onClick={() => navigate({ pathname: '/wall', search: globalThis.location.hash.split('?')[1] ?? '' })}
          data-testid="wall-toggle"
        >
          <MonitorPlay size={16} />
        </button>
        <button
          type="button"
          className={`btn !px-3 ${presenterOpen ? 'btn-primary' : 'btn-ghost'} ${report ? 'hidden' : ''}`}
          title={t('presenter')}
          aria-label={t('presenter')}
          aria-pressed={presenterOpen}
          onClick={() => setPresenterOpen(!presenterOpen)}
          data-testid="presenter-toggle"
        >
          <Clapperboard size={16} />
        </button>
      </div>
    </header>
  )
}
