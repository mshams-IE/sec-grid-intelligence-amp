import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useT } from '../app/i18n'
import { chooseExpert } from '../app/controllers'
import { EXPERTS, OWNER } from '../features/experts/catalog'
import { RobotAvatar } from '../features/agents/RobotAvatar'
import { stepLabel } from '../services/orchestrator'
import type { Bilingual } from '../domain/types'

const L = (en: string, ar: string): Bilingual => ({ en, ar })

export function ExpertIntro() {
  const { expertId } = useParams()
  const { p, dir } = useT()
  const e = EXPERTS.find((x) => x.id === expertId)
  if (!e || !e.available) return <Navigate to="/" replace />
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft
  const Next = dir === 'rtl' ? ArrowLeft : ArrowRight

  return (
    <div className="flex min-h-full flex-col items-center px-6 py-6" data-testid="expert-intro">
      <Link to="/" className="self-start text-[0.95rem] font-semibold text-se-blue hover:underline" data-testid="intro-back">
        <Back size={16} className="me-1 inline" aria-hidden />
        {p(L('All experts', 'كل الخبراء'))}
      </Link>
      <div className="mt-2 flex w-full max-w-[60rem] flex-col items-center text-center">
        <div className="relative">
          <img src={e.portrait} alt="" className="h-36 w-36 rounded-full object-cover shadow-[0_18px_40px_-18px_rgb(0_31_94/0.45)] ring-4 ring-white" />
          <span className="absolute bottom-3 end-3 h-5 w-5 rounded-full bg-se-green ring-4 ring-white" aria-label={p(L('Available', 'متاح'))} data-testid="intro-online" />
        </div>
        <div className="eyebrow mt-4 !text-se-blue">{p(L('Digital expert', 'خبير رقمي'))}</div>
        <h1 className="mt-1 text-[clamp(2rem,2.6vw,2.7rem)] font-semibold leading-tight tracking-tight text-se-navy" data-testid="intro-name">
          {p(e.persona)} · {p(e.name)}
        </h1>
        <div className="mt-1 text-[0.95rem] text-muted">{p(OWNER)}</div>
        <p className="mt-3 max-w-[46rem] text-[1.1rem] leading-relaxed text-ink">{p(e.intro)}</p>

        <div className="card mt-6 w-full p-5" data-testid="intro-team">
          <div className="eyebrow">{p(L('My team', 'فريقي'))}</div>
          <ul className="mt-4 flex flex-wrap justify-center gap-x-3 gap-y-4">
            {e.team.map((id) => (
              <li key={id} className="flex w-24 flex-col items-center gap-2 text-center">
                <RobotAvatar id={id} state="ready" size={52} />
                <span className="text-[0.8rem] font-medium leading-tight text-se-navy">{p(stepLabel(id))}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[0.88rem] text-muted">
            {p(L('I call the specialists each question needs and show you their work as they go.', 'أستدعي المختصين الذين يحتاجهم كل سؤال وأعرض لك عملهم أثناء التنفيذ.'))}
          </p>
        </div>

        <button type="button" className="btn btn-primary mt-6 !px-8 !py-3 !text-[1.05rem]" onClick={() => chooseExpert(e.id)} data-testid="expert-continue">
          {p(L('Continue', 'متابعة'))}
          <Next size={18} aria-hidden />
        </button>
        <p className="mt-4 text-[0.85rem] text-muted">{p(L('Arabic and English · voice and captions', 'العربية والإنجليزية · صوت وترجمة نصية'))}</p>
      </div>
    </div>
  )
}
