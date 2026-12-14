import type { AgentStepId, Bilingual } from '../../domain/types'
import type { Intent } from '../../services/expert'
import type { HistDomain } from '../../domain/history'
import grid from '../../assets/experts/grid.jpg'
import asset from '../../assets/experts/asset.jpg'
import customer from '../../assets/experts/customer.jpg'
import planning from '../../assets/experts/planning.jpg'
import field from '../../assets/experts/field.jpg'
import forecast from '../../assets/experts/forecast.jpg'

export type ExpertId = 'grid' | 'asset' | 'customer' | 'planning' | 'field' | 'forecast'
export type ExpertCategory = 'operations' | 'assets' | 'customers' | 'planning'

export interface ExpertDef {
  id: ExpertId
  available: boolean
  name: Bilingual
  persona: Bilingual
  category: ExpertCategory
  summary: Bilingual
  intro: Bilingual
  greeting: Bilingual
  /** Specialists this expert can call. */
  team: AgentStepId[]
  /** Question types it answers itself; anything else is handed to the Grid Operations Expert. */
  intents: Intent[] | 'all'
  /** Reference-history domains it can chart and summarise. */
  historyDomains: HistDomain[] | 'all'
  starters: Bilingual[]
  skills: Bilingual[]
  portrait: string
}

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const ALL_STEPS: AgentStepId[] = ['orchestrator', 'topology', 'diagnostics', 'customer', 'planning', 'validation', 'briefing']
const ALWAYS: Intent[] = ['why', 'other_option', 'architecture', 'unknown', 'clarify', 'limit', 'multi']

export const EXPERTS: ExpertDef[] = [
  {
    id: 'grid',
    available: true,
    name: L('Grid Operations Expert', 'خبير عمليات الشبكة'),
    persona: L('Faisal', 'فيصل'),
    category: 'operations',
    summary: L('Outages, substations, customer impact and restoration plans across the Kingdom', 'الانقطاعات والمحطات وأثر العملاء وخطط الاستعادة على مستوى المملكة'),
    intro: L(
      'Your lead expert for grid operations. Ask anything about outages, substations, customers or restoration, and I bring in the right specialists from my team to work it out with you.',
      'خبيرك الرئيسي لعمليات الشبكة. اسأل عن الانقطاعات أو المحطات أو العملاء أو الاستعادة، وسأستدعي المختصين المناسبين من فريقي للعمل عليها معك.',
    ),
    greeting: L('Good afternoon. I am following the national network. What would you like to know?', 'مساء الخير. أتابع الشبكة الوطنية. ماذا تود أن تعرف؟'),
    team: ALL_STEPS,
    intents: 'all',
    historyDomains: 'all',
    starters: [
      L('What should I be concerned about right now?', 'بماذا يجب أن أقلق الآن؟'),
      L('Why did the transformer trip?', 'لماذا فصل المحول؟'),
      L('Which customers are affected?', 'من هم العملاء المتأثرون؟'),
      L('Compare options within SAR 5 million', 'قارن الخيارات ضمن 5 مليون ريال'),
      L('What should we do?', 'ماذا يجب أن نفعل؟'),
      L('Prepare my executive brief', 'أعد ملخصي التنفيذي'),
    ],
    skills: [L('outages', 'الانقطاعات'), L('substations', 'المحطات'), L('customers', 'العملاء'), L('restoration', 'الاستعادة'), L('brief', 'الملخص')],
    portrait: grid,
  },
  {
    id: 'asset',
    available: true,
    name: L('Asset Health Expert', 'خبيرة صحة الأصول'),
    persona: L('Noura', 'نورة'),
    category: 'assets',
    summary: L('Transformer condition, suspected causes and second-trip exposure', 'حالة المحولات والأسباب المشتبه بها وخطر الفصل الثاني'),
    intro: L(
      'I focus on the condition of transformers and substations: loading, temperatures, health index and what could trip next.',
      'أركز على حالة المحولات والمحطات: التحميل ودرجات الحرارة ومؤشر الصحة وما قد يفصل لاحقاً.',
    ),
    greeting: L('Hello. Which asset would you like me to look at?', 'مرحباً. أي أصل تود أن أفحصه؟'),
    team: ['orchestrator', 'diagnostics', 'topology'],
    intents: ['attention', 'substation_status', 'cause', 'second_trip', 'concern_now', 'rank', 'compare', 'metric_at_time', 'trend', 'asset_detail', 'count', 'visualize', 'history', ...ALWAYS],
    historyDomains: ['asset'],
    starters: [
      L('Which substations need attention?', 'أي المحطات تحتاج انتباهاً؟'),
      L('Why did the transformer trip?', 'لماذا فصل المحول؟'),
      L('What is the risk of a second trip?', 'ما خطر حدوث فصل ثانٍ؟'),
      L('What happened at this substation?', 'ما الذي حدث في هذه المحطة؟'),
    ],
    skills: [L('transformers', 'المحولات'), L('condition', 'الحالة'), L('health index', 'مؤشر الصحة'), L('second trip', 'الفصل الثاني')],
    portrait: asset,
  },
  {
    id: 'customer',
    available: true,
    name: L('Customer Impact Expert', 'خبير أثر العملاء'),
    persona: L('Omar', 'عمر'),
    category: 'customers',
    summary: L('Interrupted customers, critical facilities and restoration timing', 'العملاء المنقطعون والمنشآت الحرجة وتوقيت الاستعادة'),
    intro: L(
      'I track who is affected: interrupted connections, hospitals and other critical facilities, and when supply is expected back.',
      'أتابع من تأثر: التوصيلات المنقطعة والمستشفيات والمنشآت الحرجة الأخرى، ومتى يُتوقع عودة التغذية.',
    ),
    greeting: L('Hello. Shall we look at who is affected right now?', 'مرحباً. هل نبدأ بمن تأثر الآن؟'),
    team: ['orchestrator', 'customer', 'topology'],
    intents: ['customers', 'critical_facility', 'restoration_eta', 'region_impact', 'count', 'compare', 'rank', 'visualize', 'history', ...ALWAYS],
    historyDomains: ['customer', 'outages'],
    starters: [
      L('Which customers are affected?', 'من هم العملاء المتأثرون؟'),
      L('Is the hospital supplied?', 'هل المستشفى مغذى بالكهرباء؟'),
      L('Which region has the greatest outage impact?', 'أي منطقة لديها أكبر أثر للانقطاع؟'),
      L('When will customers be restored?', 'متى تعود الخدمة للعملاء؟'),
    ],
    skills: [L('customers', 'العملاء'), L('critical facilities', 'المنشآت الحرجة'), L('restoration time', 'زمن الاستعادة'), L('regions', 'المناطق')],
    portrait: customer,
  },
  {
    id: 'planning',
    available: true,
    name: L('Restoration Planning Expert', 'خبيرة تخطيط الاستعادة'),
    persona: L('Sarah', 'سارة'),
    category: 'planning',
    summary: L('Restoration options within budget, demand scenarios and the executive brief', 'خيارات الاستعادة ضمن الميزانية وسيناريوهات الطلب والملخص التنفيذي'),
    intro: L(
      'I compare restoration options within your budget and time window, test demand scenarios, and prepare a validated brief.',
      'أقارن خيارات الاستعادة ضمن ميزانيتك ونافذتك الزمنية، وأختبر سيناريوهات الطلب، وأعد ملخصاً تم التحقق منه.',
    ),
    greeting: L('Hello. What budget and time window are we working with?', 'مرحباً. ما الميزانية والنافذة الزمنية التي نعمل بها؟'),
    team: ['orchestrator', 'planning', 'validation', 'briefing'],
    intents: ['compare_options', 'budget_change', 'demand_scenario', 'restoration_eta', 'brief', 'recommend', 'visualize', 'history', ...ALWAYS],
    historyDomains: ['budget', 'demand'],
    starters: [
      L('Compare options within SAR 5 million', 'قارن الخيارات ضمن 5 مليون ريال'),
      L('What changes with SAR 7 million?', 'ما الذي يتغير مع 7 مليون ريال؟'),
      L('What if demand rises by 8%?', 'ماذا لو ارتفع الطلب 8%؟'),
      L('Prepare my executive brief', 'أعد ملخصي التنفيذي'),
    ],
    skills: [L('options', 'الخيارات'), L('budget', 'الميزانية'), L('demand', 'الطلب'), L('brief', 'الملخص')],
    portrait: planning,
  },
  {
    id: 'field',
    available: false,
    name: L('Field Operations Expert', 'خبير العمليات الميدانية'),
    persona: L('Khalid', 'خالد'),
    category: 'operations',
    summary: L('Crew coordination and work-order follow-up', 'تنسيق الفرق ومتابعة أوامر العمل'),
    intro: L('Available on request.', 'متاح عند الطلب.'),
    greeting: L('', ''),
    team: [],
    intents: [],
    historyDomains: [],
    starters: [],
    skills: [L('crews', 'الفرق'), L('work orders', 'أوامر العمل')],
    portrait: field,
  },
  {
    id: 'forecast',
    available: false,
    name: L('Demand Forecasting Expert', 'خبيرة توقع الطلب'),
    persona: L('Mei', 'مي'),
    category: 'planning',
    summary: L('Regional demand outlook and peak preparation', 'توقعات الطلب الإقليمي والاستعداد للذروة'),
    intro: L('Available on request.', 'متاح عند الطلب.'),
    greeting: L('', ''),
    team: [],
    intents: [],
    historyDomains: [],
    starters: [],
    skills: [L('demand', 'الطلب'), L('peak', 'الذروة'), L('forecast', 'التوقع')],
    portrait: forecast,
  },
]

export const OWNER = L('SE Grid & Operations', 'SE · الشبكة والعمليات')

export const expertById = (id?: string) => EXPERTS.find((e) => e.id === id) ?? EXPERTS[0]

export const CATEGORY_LABEL: Record<ExpertCategory, Bilingual> = {
  operations: L('Operations', 'العمليات'),
  assets: L('Assets', 'الأصول'),
  customers: L('Customers', 'العملاء'),
  planning: L('Planning', 'التخطيط'),
}
