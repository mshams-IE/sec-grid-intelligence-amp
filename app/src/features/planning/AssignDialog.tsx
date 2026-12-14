import { ClipboardCheck, X } from 'lucide-react'
import { useState } from 'react'
import type { Bilingual } from '../../domain/types'
import { assignForReview } from '../../app/controllers'
import { useT } from '../../app/i18n'

export const OWNERS: Bilingual[] = [
  { en: 'Director, Central Region Grid Operations', ar: 'مدير عمليات الشبكة — المنطقة الوسطى' },
  { en: 'Control Centre Shift Manager', ar: 'مدير مناوبة مركز التحكم' },
  { en: 'Head of Asset Management', ar: 'رئيس إدارة الأصول' },
  { en: 'Customer Operations Lead', ar: 'قائد عمليات العملاء' },
]

export function AssignButton({ action, runId, incidentId, briefId, className = '' }: { action: Bilingual; runId?: string; incidentId?: string; briefId?: string; className?: string }) {
  const { t, p, locale } = useT()
  const [open, setOpen] = useState(false)
  const [owner, setOwner] = useState(0)
  const [due, setDue] = useState(4)
  return (
    <>
      <button type="button" className={`btn btn-primary ${className}`} onClick={() => setOpen(true)} data-testid="assign-review">
        <ClipboardCheck size={16} /> {t('assign')}
      </button>
      {open && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-se-navy/30 p-4" role="dialog" aria-modal="true" onClick={() => setOpen(false)}>
          <div className="card fade-up w-full max-w-lg p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h2 className="text-[1.25rem] font-semibold">{t('assign')}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="close" className="text-muted">
                <X size={18} />
              </button>
            </div>
            <p className="mt-2 rounded-xl bg-se-surface p-3 text-[0.9rem]">{p(action)}</p>
            <label className="mt-4 block text-[0.85rem] font-medium">
              {t('owner')}
              <select className="mt-1 w-full rounded-xl border border-se-line bg-white px-3 py-2" value={owner} onChange={(e) => setOwner(Number(e.target.value))} data-testid="assign-owner">
                {OWNERS.map((o, i) => (
                  <option key={i} value={i}>
                    {p(o)}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 block text-[0.85rem] font-medium">
              {t('due')}
              <select className="mt-1 w-full rounded-xl border border-se-line bg-white px-3 py-2" value={due} onChange={(e) => setDue(Number(e.target.value))}>
                {[1, 2, 4, 8, 24].map((h) => (
                  <option key={h} value={h}>
                    {locale === 'ar' ? `خلال ${h} ساعة` : `Within ${h} h`}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-4 text-[0.78rem] leading-relaxed text-muted">
              {locale === 'ar'
                ? 'ينشئ هذا سجل إجراء محلياً للمراجعة التشغيلية فقط. لا يفوّض أي عمليات قواطع أو تحويل أو إرسال فرق أو تواصل مع العملاء.'
                : 'This creates a local action record for operational review only. It does not authorise breaker operations, switching, crew dispatch, or customer communications.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                data-testid="assign-confirm"
                onClick={() => {
                  assignForReview({ action, owner: p(OWNERS[owner]), dueHours: due, runId, incidentId, briefId })
                  setOpen(false)
                }}
              >
                {t('assign')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
