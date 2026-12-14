import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import { formatTime, toMs } from '../domain/time'
import { fixTypos, parseSlots, splitParts, standardise } from './nlu'

const clock = toMs(SNAPSHOT.defaultClockUtc)

describe('slot parser', () => {
  it('finds transformers, feeders, substations and regions', () => {
    const s = parseSlots('Compare TX-RYD-247-B and FD-133-04 in Jeddah North 133 and Riyadh', clock)
    expect(s.transformerIds).toEqual(['TX-RYD-247-B'])
    expect(s.feederIds).toEqual(['FD-133-04'])
    expect(s.substationIds).toContain('SS-JED-133')
    expect(s.regionIds).toContain('riyadh')
    expect(s.compare).toBe(true)
  })

  it('reads a transformer letter for the substation in context', () => {
    expect(parseSlots('what is transformer B loading?', clock).transformerLetter).toBe('B')
  })

  it('flags a partial substation name that matches several sites', () => {
    const s = parseSlots('How is the Jeddah substation doing?', clock)
    expect(s.substationIds).toEqual([])
    expect(s.ambiguousSubstations.sort()).toEqual(['SS-JED-133', 'SS-JED-219'])
  })

  it('treats a region name as the region, not an ambiguous substation', () => {
    const s = parseSlots('top 3 substations by loading in Riyadh', clock)
    expect(s.regionIds).toEqual(['riyadh'])
    expect(s.ambiguousSubstations).toEqual([])
    expect(s.rank).toEqual({ dir: 'desc', n: 3, explicitN: true })
    expect(s.metric).toBe('loading')
    expect(s.grouping).toBe('substation')
  })

  it('parses times on the operating day in Asia/Riyadh', () => {
    const s = parseSlots('What was the top-oil of TX-RYD-247-B at 13:00?', clock)
    expect(formatTime(s.atMs!, 'en', false)).toBe('13:00')
    expect(s.metric).toBe('top_oil')
    expect(parseSlots('loading 2 hours ago', clock).atMs).toBe(clock - 2 * 3600_000)
    expect(parseSlots('trend over the last 3 hours', clock).sinceMs).toBe(clock - 3 * 3600_000)
    expect(formatTime(parseSlots('كم كان التحميل الساعة 12:30', clock).atMs!, 'en', false)).toBe('12:30')
  })

  it('understands Gulf dialect', () => {
    expect(standardise('ليش طاح المحول؟')).toContain('لماذا')
    expect(standardise('وش الوضع الحين')).toBe('ما الوضع الان')
  })

  it('corrects small spelling mistakes in the domain vocabulary', () => {
    expect(fixTypos('which substaton has the higest loadng')).toBe('which substation has the highest loading')
    expect(fixTypos('trasformer in jedah')).toBe('transformer in jeddah')
  })

  it('counts and recognises out-of-scope topics', () => {
    expect(parseSlots('How many hospitals are on backup?', clock).count).toBe(true)
    expect(parseSlots('Dispatch a crew to 247', clock).outOfScope).toBe('crews')
    expect(parseSlots('What is the SAIDI this month?', clock).outOfScope).toBe('reliability_index')
    expect(parseSlots('Why did the transformer trip?', clock).outOfScope).toBeUndefined()
  })

  it('splits two-part questions in English and Arabic', () => {
    expect(splitParts('Why did the transformer trip and when will customers be restored?')).toEqual(['Why did the transformer trip', 'when will customers be restored?'])
    expect(splitParts('ما سبب الفصل؟ ومتى تعود الخدمة؟')).toEqual(['ما سبب الفصل', 'متى تعود الخدمة؟'])
    expect(splitParts('Compare Riyadh and Makkah')).toEqual(['Compare Riyadh and Makkah'])
  })
})
