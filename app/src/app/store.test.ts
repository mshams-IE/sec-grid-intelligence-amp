import { beforeEach, describe, expect, it } from 'vitest'
import { allTurns, useApp, type ChatTurn } from './store'

const scope = { clockMs: 0 } as ChatTurn['scope']
const turn = (id: string, expertId?: string): ChatTurn => ({ id, role: expertId ? 'expert' : 'user', text: id, scope, expertId })

describe('one conversation per expert', () => {
  beforeEach(() => useApp.getState().resetSession())

  it('keeps each expert’s turns and memory apart and restores them on return', () => {
    const s = useApp.getState()
    s.setExpertId('grid')
    s.pushChat(turn('q1'))
    s.pushChat(turn('a1', 'grid'))
    s.setExpertMemory({ intent: 'history' })
    s.setExpertId('customer')
    expect(useApp.getState().chat).toEqual([])
    expect(useApp.getState().expertMemory).toBeUndefined()
    useApp.getState().pushChat(turn('q2'))
    useApp.getState().setExpertId('grid')
    expect(useApp.getState().chat.map((t) => t.id)).toEqual(['q1', 'a1'])
    expect(useApp.getState().expertMemory).toEqual({ intent: 'history' })
  })

  it('files an answer that arrives after a switch in the thread of the expert who wrote it', () => {
    const s = useApp.getState()
    s.setExpertId('grid')
    s.pushChat(turn('pending', 'grid'))
    s.setExpertId('asset')
    useApp.getState().updateChat('pending', { text: 'done' })
    useApp.getState().pushChat(turn('late', 'grid'))
    useApp.getState().setExpertMemory({ intent: 'rank' }, 'grid')
    expect(useApp.getState().chat).toEqual([])
    expect(useApp.getState().expertMemory).toBeUndefined()
    expect(allTurns(useApp.getState()).find((t) => t.id === 'pending')?.text).toBe('done')
    useApp.getState().setExpertId('grid')
    expect(useApp.getState().chat.map((t) => t.id)).toEqual(['pending', 'late'])
    expect(useApp.getState().expertMemory).toEqual({ intent: 'rank' })
  })

  it('clears only the selected expert’s conversation', () => {
    const s = useApp.getState()
    s.setExpertId('grid')
    s.pushChat(turn('g'))
    s.setExpertId('planning')
    useApp.getState().pushChat(turn('p'))
    useApp.getState().clearConversation()
    expect(useApp.getState().chat).toEqual([])
    useApp.getState().setExpertId('grid')
    expect(useApp.getState().chat.map((t) => t.id)).toEqual(['g'])
  })
})
