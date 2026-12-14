import { useMemo } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import { interruptedCustomers, regionSummaries } from '../../domain/analytics'
import { IDX, feederStatus, substationCondition } from '../../domain/network'
import { useApp } from '../../app/store'

export function useMapData() {
  const clockMs = useApp((s) => s.clockMs)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  return useMemo(() => {
    const regions = regionSummaries(minute)
    const substations = SNAPSHOT.substations.map((s) => ({
      ss: s,
      cond: substationCondition(s.id, minute),
      interrupted: interruptedCustomers(minute, { substationId: s.id }).connections,
    }))
    const feeders = SNAPSHOT.feeders.map((f) => ({ f, status: feederStatus(f.id, minute) }))
    const ties = SNAPSHOT.ties.map((t) => ({ t, from: IDX.feeder.get(t.fromFeederId)!, to: IDX.feeder.get(t.toFeederId)! }))
    return { regions, substations, feeders, ties, clockMs: minute }
  }, [minute])
}

export type MapData = ReturnType<typeof useMapData>
