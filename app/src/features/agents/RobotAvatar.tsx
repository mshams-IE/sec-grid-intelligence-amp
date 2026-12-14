import type { AgentStepId, StepState } from '../../domain/types'

interface Look {
  body: string
  accent: string
  headRadius: number
  antenna: 'ball' | 'fork' | 'dish' | 'twin'
}

const LOOK: Record<AgentStepId, Look> = {
  orchestrator: { body: '#001F5E', accent: '#1FBC8E', headRadius: 9, antenna: 'twin' },
  topology: { body: '#0066CC', accent: '#7FD3FF', headRadius: 15, antenna: 'fork' },
  diagnostics: { body: '#0B6E8A', accent: '#8AF0E0', headRadius: 4, antenna: 'dish' },
  customer: { body: '#2E5BA8', accent: '#A9C8FF', headRadius: 13, antenna: 'ball' },
  planning: { body: '#0E8A66', accent: '#B8F5DE', headRadius: 6, antenna: 'ball' },
  validation: { body: '#3B4F86', accent: '#C9D6FF', headRadius: 11, antenna: 'dish' },
  briefing: { body: '#1A3F7A', accent: '#FFE1A6', headRadius: 7, antenna: 'twin' },
}

function Antenna({ kind, color }: { kind: Look['antenna']; color: string }) {
  const tip = <circle className="robot-tip" cx="32" cy="5" r="3" fill={color} />
  switch (kind) {
    case 'fork':
      return (
        <g stroke="#5B6B8C" strokeWidth="2" strokeLinecap="round" fill="none">
          <path d="M32 13 V8 M32 8 L26 4 M32 8 L38 4" />
          <circle className="robot-tip" cx="26" cy="4" r="2.4" fill={color} stroke="none" />
          <circle className="robot-tip" cx="38" cy="4" r="2.4" fill={color} stroke="none" />
        </g>
      )
    case 'dish':
      return (
        <g>
          <path d="M32 13 V8" stroke="#5B6B8C" strokeWidth="2" />
          <path d="M25 7 Q32 1 39 7 Z" fill={color} className="robot-tip" />
        </g>
      )
    case 'twin':
      return (
        <g stroke="#5B6B8C" strokeWidth="2" strokeLinecap="round">
          <path d="M24 13 L21 6 M40 13 L43 6" />
          <circle className="robot-tip" cx="21" cy="5" r="2.6" fill={color} stroke="none" />
          <circle className="robot-tip" cx="43" cy="5" r="2.6" fill={color} stroke="none" />
        </g>
      )
    default:
      return (
        <g>
          <path d="M32 13 V8" stroke="#5B6B8C" strokeWidth="2" />
          {tip}
        </g>
      )
  }
}

/** A small glyph on the chest that identifies the specialist's job. */
function Emblem({ id, color }: { id: AgentStepId; color: string }) {
  const s = { stroke: color, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (id) {
    case 'orchestrator':
      return (
        <g {...s}>
          <circle cx="32" cy="48" r="2" fill={color} />
          <circle cx="25" cy="54" r="1.6" fill={color} />
          <circle cx="32" cy="55" r="1.6" fill={color} />
          <circle cx="39" cy="54" r="1.6" fill={color} />
          <path d="M32 50 L25 53 M32 50 V53.5 M32 50 L39 53" />
        </g>
      )
    case 'topology':
      return <path {...s} d="M24 54 H29 V48 H35 V54 H40 M32 48 V45" />
    case 'diagnostics':
      return (
        <g {...s}>
          <path d="M25 55 A7 7 0 0 1 39 55" />
          <path d="M32 55 L36 50" />
        </g>
      )
    case 'customer':
      return (
        <g {...s}>
          <circle cx="32" cy="48" r="2.6" />
          <path d="M26.5 56 Q32 50 37.5 56" />
        </g>
      )
    case 'planning':
      return (
        <g {...s}>
          <rect x="27" y="46" width="10" height="11" rx="1.5" />
          <path d="M29.5 50 H34.5 M29.5 53 H33" />
        </g>
      )
    case 'validation':
      return <path {...s} d="M32 45.5 L38 48 V52 Q38 56 32 57.5 Q26 56 26 52 V48 Z M29.5 51.5 L31.5 53.5 L35 50" />
    case 'briefing':
      return (
        <g {...s}>
          <path d="M28 45.5 H34 L37 48.5 V57 H28 Z" />
          <path d="M30 51 H35 M30 54 H35" />
        </g>
      )
  }
}

function Badge({ state }: { state: StepState }) {
  if (state === 'completed')
    return (
      <g className="robot-badge" data-badge="done">
        <circle cx="52" cy="13" r="8.5" fill="#0E8A66" stroke="#fff" strokeWidth="2" />
        <path d="M48 13 L51 16 L56.5 10" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    )
  if (state === 'failed')
    return (
      <g className="robot-badge" data-badge="failed">
        <circle cx="52" cy="13" r="8.5" fill="#D92D20" stroke="#fff" strokeWidth="2" />
        <path d="M52 8.5 V14 M52 17 V17.4" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    )
  if (state === 'cancelled' || state === 'stale')
    return (
      <g className="robot-badge" data-badge="blocked">
        <circle cx="52" cy="13" r="8.5" fill="#E08A00" stroke="#fff" strokeWidth="2" />
        <path d="M47.5 13 H56.5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      </g>
    )
  return null
}

/** `ready` shows a specialist on the roster, before any run. */
export function RobotAvatar({ id, state, size = 48 }: { id: AgentStepId; state: StepState | 'ready'; size?: number }) {
  const look = LOOK[id]
  const working = state === 'running'
  return (
    <span className={`robot robot-${state}`} style={{ width: size, height: size }} data-testid={`robot-${id}`} data-state={state} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <g className="robot-figure">
          <Antenna kind={look.antenna} color={working ? look.accent : '#9FB3D1'} />
          <rect x="6" y="20" width="5" height="10" rx="2" fill={look.body} opacity="0.75" />
          <rect x="53" y="20" width="5" height="10" rx="2" fill={look.body} opacity="0.75" />
          <rect x="10" y="12" width="44" height="28" rx={look.headRadius} fill={look.body} />
          <rect x="15" y="17" width="34" height="16" rx="8" fill="#0B1A3A" />
          {id === 'diagnostics' ? (
            <g>
              <circle className="robot-eye" cx="32" cy="25" r="5.5" fill="none" stroke={look.accent} strokeWidth="2" />
              <path className="robot-needle" d="M32 25 L35.5 21.5" stroke={look.accent} strokeWidth="2" strokeLinecap="round" />
            </g>
          ) : (
            <g className="robot-eye">
              <rect x="21" y="21.5" width="7" height="7" rx="3.5" fill={look.accent} />
              <rect x="36" y="21.5" width="7" height="7" rx="3.5" fill={look.accent} />
            </g>
          )}
          {working && <rect className="robot-scan" x="15" y="17" width="4" height="16" rx="2" fill={look.accent} opacity="0.55" />}
          <rect x="17" y="42" width="30" height="18" rx="7" fill="#fff" stroke={look.body} strokeWidth="2.5" />
          <Emblem id={id} color={look.body} />
        </g>
        {state !== 'ready' && <Badge state={state} />}
      </svg>
    </span>
  )
}

export const ROBOT_STATUS: Record<StepState, { en: string; ar: string }> = {
  queued: { en: 'Queued', ar: 'في الانتظار' },
  running: { en: 'Working', ar: 'يعمل' },
  completed: { en: 'Done', ar: 'تم' },
  failed: { en: 'Failed', ar: 'فشل' },
  cancelled: { en: 'Blocked', ar: 'محظور' },
  stale: { en: 'Stale', ar: 'قديم' },
}
