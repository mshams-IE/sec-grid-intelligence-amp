import { Captions, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canSpeak, speak, stopSpeaking } from '../voice/voice'
import { toMs } from '../../domain/time'
import { useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { STORIES, type Story } from './story'

function Spotlight({ selector }: { selector?: string }) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  useEffect(() => {
    setRect(null)
    if (!selector) return
    let raf = 0
    let last = ''
    const poll = () => {
      const el = document.querySelector(selector)
      const r = el?.getBoundingClientRect()
      const key = r ? `${r.x},${r.y},${r.width},${r.height}` : ''
      if (key !== last) {
        last = key
        setRect(r && r.width > 0 ? r : null)
      }
      raf = requestAnimationFrame(poll)
    }
    const start = setTimeout(() => (raf = requestAnimationFrame(poll)), 350)
    return () => {
      clearTimeout(start)
      cancelAnimationFrame(raf)
    }
  }, [selector])
  if (!rect) return null
  const pad = 10
  return createPortal(
    <div
      className="spotlight pointer-events-none fixed z-[70] rounded-[24px]"
      style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
      data-testid="presenter-spotlight"
    />,
    document.body,
  )
}

function CaptionLine({ text, spokenTo }: { text: string; spokenTo: number }) {
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-[8.5rem] z-[71] flex justify-center px-6" data-testid="presenter-caption">
      <p key={text} className="fade-up max-w-[64rem] rounded-2xl bg-black/75 px-6 py-3.5 text-center text-[clamp(1.1rem,1.6vw,1.6rem)] font-medium leading-snug text-white shadow-2xl">
        {spokenTo > 0 ? (
          <>
            <span>{text.slice(0, spokenTo)}</span>
            <span className="text-white/55">{text.slice(spokenTo)}</span>
          </>
        ) : (
          text
        )}
      </p>
    </div>
  )
}

export function PresenterBar() {
  const { t, p, locale } = useT()
  const open = useApp((s) => s.presenterOpen)
  const setOpen = useApp((s) => s.setPresenterOpen)
  const [story, setStory] = useState<Story>(STORIES[0])
  const STORY = story.steps
  const [step, setStep] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [captions, setCaptions] = useState(false)
  const [narrate, setNarrate] = useState(false)
  const [spokenTo, setSpokenTo] = useState(0)
  const speaking = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const enter = useCallback(
    (i: number) => {
      const clamped = Math.max(0, Math.min(STORY.length - 1, i))
      setStep(clamped)
      STORY[clamped].enter()
    },
    [STORY],
  )

  useEffect(() => {
    setSpokenTo(0)
    if (!narrate || step < 0) return
    const text = STORY[step].narration[locale]
    speaking.current = true
    void speak(text, locale, (i) => setSpokenTo(i)).then(() => {
      speaking.current = false
      setSpokenTo(0)
    })
    return () => {
      stopSpeaking()
      speaking.current = false
    }
  }, [narrate, step, locale, STORY])

  useEffect(() => {
    const s = step >= 0 ? STORY[step] : undefined
    if (!s?.playUntilUtc) return
    const until = toMs(s.playUntilUtc)
    return useApp.subscribe((st) => {
      if (st.clockPlaying && st.clockMs >= until) {
        st.setClockPlaying(false)
        st.setClock(until)
      }
    })
  }, [step])

  useEffect(() => {
    clearTimeout(timer.current)
    if (!playing || step < 0) return
    const s = STORY[step]
    const started = Date.now()
    const tick = () => {
      const elapsed = Date.now() - started
      if (elapsed >= s.durationMs && !speaking.current && (!s.ready || s.ready())) {
        if (step >= STORY.length - 1) setPlaying(false)
        else enter(step + 1)
        return
      }
      timer.current = setTimeout(tick, 400)
    }
    timer.current = setTimeout(tick, 400)
    return () => clearTimeout(timer.current)
  }, [playing, step, enter, STORY])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') enter(step + (locale === 'ar' && e.key === 'ArrowRight' ? -1 : 1))
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') enter(step + (locale === 'ar' && e.key === 'ArrowLeft' ? 1 : -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, step, enter, locale])

  useEffect(() => {
    if (!open) {
      stopSpeaking()
      setPlaying(false)
    }
  }, [open])

  if (!open) return null
  const cur = step >= 0 ? STORY[step] : undefined
  const Prev = locale === 'ar' ? ChevronRight : ChevronLeft
  const Next = locale === 'ar' ? ChevronLeft : ChevronRight
  return (
    <>
    {cur && <Spotlight selector={cur.spotlight} />}
    {cur && captions && <CaptionLine text={p(cur.narration)} spokenTo={narrate ? spokenTo : 0} />}
    <div className="no-print fixed bottom-5 left-1/2 z-[72] w-[min(64rem,calc(100vw-2rem))] -translate-x-1/2" data-testid="presenter-bar">
      {step < 0 && (
        <div className="mb-2 grid grid-cols-3 gap-2" data-testid="story-picker">
          {STORIES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStory(s)}
              aria-pressed={story.id === s.id}
              className={`rounded-2xl border px-4 py-3 text-start shadow-xl transition-colors ${story.id === s.id ? 'border-se-green bg-se-navy text-white' : 'border-white/20 bg-se-navy/85 text-white/80 hover:bg-se-navy'}`}
              data-testid={`story-${s.id}`}
            >
              <div className="text-[0.95rem] font-semibold">{p(s.title)}</div>
              <div className="mt-0.5 line-clamp-2 text-[0.76rem] text-white/65">{p(s.summary)}</div>
              <div className="num mt-1 text-[0.7rem] text-se-green">
                {s.steps.length} {locale === 'ar' ? 'خطوات' : 'steps'}
              </div>
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-4 rounded-3xl bg-se-navy px-5 py-3.5 text-white shadow-2xl">
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40" onClick={() => enter(step - 1)} disabled={step <= 0} aria-label={t('previous')} data-testid="presenter-prev">
            <Prev size={20} />
          </button>
          <button
            type="button"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-se-green text-se-navy hover:brightness-105"
            onClick={() => {
              if (step < 0) enter(0)
              setPlaying((pl) => !pl)
            }}
            aria-label={playing ? t('pause') : t('start')}
            data-testid="presenter-play"
          >
            {playing ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40" onClick={() => enter(step + 1)} disabled={step >= STORY.length - 1} aria-label={t('next')} data-testid="presenter-next">
            <Next size={20} />
          </button>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[0.72rem] text-white/60">
            <span className="num">{step >= 0 ? `${step + 1} / ${STORY.length}` : `0 / ${STORY.length}`}</span>
            <div className="flex gap-1" dir="ltr">
              {STORY.map((_, i) => (
                <button key={i} type="button" onClick={() => enter(i)} className="h-1.5 rounded-full transition-all" style={{ width: i === step ? 22 : 10, background: i <= step ? '#1FBC8E' : 'rgba(255,255,255,0.25)' }} aria-label={`step ${i + 1}`} />
              ))}
            </div>
          </div>
          <div className="mt-0.5 truncate text-[1.05rem] font-semibold" data-testid="presenter-title">
            {cur ? p(cur.title) : t('presenter')}
          </div>
          <div className="line-clamp-2 text-[0.82rem] leading-snug text-white/80">{cur ? p(cur.narration) : p(story.summary)}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className={`flex h-9 w-9 items-center justify-center rounded-full ${captions ? 'bg-white/20' : 'hover:bg-white/10'}`} onClick={() => setCaptions(!captions)} aria-pressed={captions} aria-label={locale === 'ar' ? 'الترجمة النصية' : 'Captions'} title={locale === 'ar' ? 'الترجمة النصية' : 'Captions'} data-testid="presenter-captions">
            <Captions size={17} />
          </button>
          {canSpeak() && (
            <button type="button" className={`flex h-9 w-9 items-center justify-center rounded-full ${narrate ? 'bg-white/20' : 'hover:bg-white/10'}`} onClick={() => setNarrate(!narrate)} aria-pressed={narrate} aria-label={locale === 'ar' ? 'السرد الصوتي' : 'Narration'} title={locale === 'ar' ? 'السرد الصوتي' : 'Narration'} data-testid="presenter-narrate">
              {narrate ? <Volume2 size={17} /> : <VolumeX size={17} />}
            </button>
          )}
          <button
            type="button"
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
            onClick={() => {
              setPlaying(false)
              setStep(-1)
              useApp.getState().resetSession()
              useApp.getState().setClock(toMs('2026-08-12T11:30:00Z'))
            }}
            aria-label={t('reset')}
            title={t('reset')}
            data-testid="presenter-reset"
          >
            <RotateCcw size={17} />
          </button>
          <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10" onClick={() => { setPlaying(false); setOpen(false) }} aria-label={t('collapse')}>
            <X size={17} />
          </button>
        </div>
      </div>
    </div>
  </>
  )
}
