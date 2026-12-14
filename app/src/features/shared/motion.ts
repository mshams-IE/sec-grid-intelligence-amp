export function prefersReducedMotion() {
  if (typeof window === 'undefined') return false
  return document.documentElement.dataset.reducedMotion === 'true' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
