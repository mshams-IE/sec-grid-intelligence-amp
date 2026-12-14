import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from './motion'

/** Animates from the previously shown value to `value`; starts from `from` on first mount. */
export function CountUp({ value, from = 0, durationMs = 1400, format = (n: number) => n.toLocaleString('en-US'), decimals = 0 }: { value: number; from?: number; durationMs?: number; format?: (n: number) => string; decimals?: number }) {
  const shown = useRef(from)
  const [v, setV] = useState(from)
  useEffect(() => {
    const start = shown.current
    if (prefersReducedMotion() || start === value) {
      shown.current = value
      setV(value)
      return
    }
    const t0 = performance.now()
    const f = Math.pow(10, decimals)
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / durationMs)
      const next = Math.round((start + (value - start) * (1 - Math.pow(1 - k, 3))) * f) / f
      shown.current = next
      setV(next)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, durationMs, decimals])
  return <>{format(v)}</>
}
