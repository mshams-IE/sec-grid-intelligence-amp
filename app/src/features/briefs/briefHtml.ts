import type { Bilingual, Locale } from '../../domain/types'
import { formatDateTime } from '../../domain/time'
import type { BriefDraft } from '../../services/tools'
import { translate, type DictKey } from '../../app/i18n'

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export const BRIEF_SECTIONS: { key: DictKey; get: (b: BriefDraft) => Bilingual | Bilingual[] }[] = [
  { key: 'situation', get: (b) => b.situation },
  { key: 'impact', get: (b) => b.impact },
  { key: 'cause', get: (b) => b.cause },
  { key: 'recommendation', get: (b) => b.recommendation },
  { key: 'decisions', get: (b) => b.decisions },
  { key: 'risks', get: (b) => b.risks },
  { key: 'assumptions', get: (b) => b.assumptions },
]

function column(b: BriefDraft, locale: Locale) {
  const dir = locale === 'ar' ? 'rtl' : 'ltr'
  const parts = BRIEF_SECTIONS.map(({ key, get }) => {
    const v = get(b)
    const body = Array.isArray(v) ? `<ul>${v.map((x) => `<li>${esc(x[locale])}</li>`).join('')}</ul>` : `<p>${esc(v[locale])}</p>`
    return `<section><h2>${esc(translate(locale, key))}</h2>${body}</section>`
  }).join('')
  return `<article dir="${dir}" lang="${locale}"><h1>${esc(b.title[locale])}</h1><div class="meta">${esc(formatDateTime(b.createdUtc, locale))} · ${esc(b.id)} · ${esc(b.scope.incidentId ?? '')}</div>${parts}<footer>${esc(translate(locale, 'sources'))}: ${b.sources.map(esc).join(', ')}</footer></article>`
}

export function briefToHtml(b: BriefDraft) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.title.en)}</title><style>
body{font-family:'IBM Plex Sans Arabic','Segoe UI',system-ui,sans-serif;color:#001F5E;margin:32px;background:#fff}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:40px}
article{border-top:4px solid #0066CC;padding-top:16px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#0066CC;margin:18px 0 4px}
[dir=rtl] h2{letter-spacing:0}
p,li{font-size:14px;line-height:1.6;margin:0}ul{margin:0;padding-inline-start:20px}
.meta{font-size:12px;color:#5B6B8C}footer{margin-top:20px;font-size:11px;color:#5B6B8C}
.note{margin-top:28px;font-size:11px;color:#5B6B8C;border-top:1px solid #E6E9EF;padding-top:8px}
@media print{body{margin:0}}
</style></head><body><div class="grid">${column(b, 'ar')}${column(b, 'en')}</div>
<div class="note">Load-transfer figures are indicative and require operational review. This brief does not authorise switching, crew dispatch or customer communications. · أرقام نقل الأحمال استرشادية وتتطلب مراجعة تشغيلية، ولا يفوّض هذا الملخص أي تحويل أو إرسال فرق أو تواصل مع العملاء.</div>
</body></html>`
}

export function downloadBrief(b: BriefDraft) {
  const blob = new Blob([briefToHtml(b)], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${b.id}.html`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
