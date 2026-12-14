import { beforeEach, describe, expect, it, vi } from 'vitest'
import { askExpert, setExpertProvider } from './controllers'
import { useApp } from './store'

const lastAnswer = () => [...useApp.getState().chat].reverse().find((t) => t.role === 'expert')?.answer

describe("Today's report and With Digital Experts", () => {
  beforeEach(() => {
    useApp.getState().setView('experts')
    useApp.getState().setLocale('en')
    useApp.getState().setExpertId('grid')
  })

  it('answers the report from its table without a specialist run or the model', async () => {
    useApp.getState().setView('report')
    const model = { id: 'model', answer: vi.fn() }
    setExpertProvider(model)
    await askExpert('What should I be concerned about right now?')
    expect(model.answer).not.toHaveBeenCalled()
    expect(Object.keys(useApp.getState().runs)).toHaveLength(0)
    expect(lastAnswer()?.layer).toBe('report')
    await askExpert('How many customers were interrupted?')
    expect(lastAnswer()?.intent).toBe('limit')
  })

  it('answers the same question in full once the experts read the records', async () => {
    useApp.getState().setExpertId('customer')
    await askExpert('How many customers were interrupted in Al Khobar?')
    expect(lastAnswer()?.layer).toBe('office')
    expect(lastAnswer()?.intent).toBe('customers')
    expect(lastAnswer()?.conclusion.en).toMatch(/customers interrupted/)
  })

  it('switching views clears the conversation and keeps the clock', async () => {
    await askExpert('Which offices had the most outages today?')
    const clock = useApp.getState().clockMs
    useApp.getState().setView('report')
    const s = useApp.getState()
    expect(s.chat).toHaveLength(0)
    expect(Object.keys(s.threads)).toHaveLength(0)
    expect(s.view).toBe('report')
    expect(s.clockMs).toBe(clock)
  })
})
