import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from './snapshot'
import { DEPARTMENTS, MAIN_OFFICES, OFFICES, REGIONS } from './synthetic/org'
import { parseSlots } from '../services/nlu'
import { resolveEntities } from '../services/expert'
import { isOfficeQuestion } from '../services/officeAnswers'

const REGISTER = [...new Set([...REGIONS, ...DEPARTMENTS, ...MAIN_OFFICES, ...OFFICES.map((o) => o.office)])]
/** Reference names with no office or department of their own in the register. */
const EXCEPTIONS = new Set(['Olaya'])
const inRegister = (name: string) => EXCEPTIONS.has(name) || REGISTER.some((n) => name === n || name.startsWith(`${n} `) || n.startsWith(`${name} `))
const clock = Date.parse(SNAPSHOT.defaultClockUtc)

describe('names across the two views', () => {
  it('spells every substation after an office or department in the register', () => {
    const off = SNAPSHOT.substations.map((s) => s.name.en.replace(/\s*\d+$/, '')).filter((n) => !inRegister(n))
    expect(off).toEqual([])
  })

  it('spells every province after a region or department in the register', () => {
    expect(SNAPSHOT.regions.map((r) => r.name.en).filter((n) => !inRegister(n))).toEqual([])
  })

  it('still understands the former spellings', () => {
    expect(parseSlots('What happened at North Riyadh 247?', clock).substationIds).toEqual(['SS-RYD-247'])
    expect(parseSlots('Status of Al-Khobar 052', clock).substationIds).toEqual(['SS-KHB-052'])
    expect(parseSlots('How is Al-Ahsa 045?', clock).substationIds).toEqual(['SS-HOF-045'])
    expect(parseSlots('Tell me about Northern Borders', clock).regionIds).toEqual(['northern'])
    expect(resolveEntities('Status of Dammam 077', { clockMs: clock, window: 'today', budgetSarM: 5, windowHours: 12, demandGrowthPct: 0 }).substationId).toBe('SS-DMM-077')
  })

  it('keeps a bare office name with the office layer and a substation name with the reference engine', () => {
    expect(isOfficeQuestion('Tell me about Al Khobar')).toBe(true)
    expect(isOfficeQuestion('Compare Al Khobar and Riyadh North')).toBe(true)
    expect(isOfficeQuestion('Tell me about Riyadh North 247')).toBe(false)
    expect(isOfficeQuestion('What is the status of Al Khobar 052?')).toBe(false)
  })
})
