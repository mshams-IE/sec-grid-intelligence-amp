import { SNAPSHOT } from '../../data/snapshot'
import { toMs } from '../../domain/time'
import type { Bilingual } from '../../domain/types'
import { askExpert, go, performExpertAction, startInvestigation } from '../../app/controllers'
import { useApp } from '../../app/store'

export interface StoryStep {
  title: Bilingual
  narration: Bilingual
  durationMs: number
  enter: () => void
  /** Autoplay waits for this before advancing. */
  ready?: () => boolean
  playUntilUtc?: string
  /** CSS selector of the element the step talks about. */
  spotlight?: string
}

export interface Story {
  id: 'riyadh' | 'jeddah' | 'abha'
  title: Bilingual
  summary: Bilingual
  steps: StoryStep[]
}

const t = (hhmm: string) => `2026-08-12T${hhmm}:00Z`
const later = (ms: number, fn: () => void) => setTimeout(fn, ms)
const lang = () => useApp.getState().locale

export const STORY: StoryStep[] = [
  {
    title: { en: 'National situation', ar: 'الوضع الوطني' },
    narration: {
      en: '12:55 in Riyadh on a peak summer day. Riyadh regional demand is 220 MW above forecast and available capacity is 380 MW lower. Jeddah is restoring a cable fault.',
      ar: 'الساعة 12:55 في الرياض في يوم ذروة صيفي. الطلب الإقليمي في الرياض أعلى من التوقع بـ 220 ميجاواط والسعة المتاحة أقل بـ 380 ميجاواط. جدة تستعيد عطل كابل.',
    },
    durationMs: 11000,
    spotlight: '[data-testid=kpi-row]',
    enter: () => {
      const s = useApp.getState()
      s.resetSession()
      s.setClock(toMs(t('09:55')))
      s.setLayer('outage')
      go('/overview')
    },
  },
  {
    title: { en: 'A transformer trips', ar: 'فصل محول' },
    narration: {
      en: 'At 13:05 the overtemperature protection on Riyadh North 247 transformer A operates. Six feeders lose supply, including a hospital feeder.',
      ar: 'الساعة 13:05 تعمل حماية الحرارة على المحول A في شمال الرياض 247. تنقطع التغذية عن ستة مغذيات من بينها مغذي مستشفى.',
    },
    durationMs: 12000,
    playUntilUtc: t('10:12'),
    spotlight: '#main [data-testid=grid-map]',
    enter: () => {
      const s = useApp.getState()
      go('/overview')
      s.backToKingdom()
      s.setClock(toMs(t('09:58')))
      s.setClockSpeed(60)
      s.setClockPlaying(true)
    },
  },
  {
    title: { en: 'Drill into Riyadh', ar: 'التعمق في الرياض' },
    narration: {
      en: 'Ninety minutes later the remaining transformer is above its alarm temperature. We move from the Kingdom to Riyadh and to the substation.',
      ar: 'بعد تسعين دقيقة تجاوز المحول المتبقي حرارة الإنذار. ننتقل من المملكة إلى الرياض ثم إلى المحطة.',
    },
    durationMs: 9000,
    spotlight: '#main [data-testid=grid-map]',
    enter: () => {
      const s = useApp.getState()
      s.setClockPlaying(false)
      s.setClock(toMs(SNAPSHOT.defaultClockUtc))
      go('/overview')
      s.selectRegion('riyadh')
      later(1900, () => useApp.getState().selectSubstation('SS-RYD-247'))
    },
  },
  {
    title: { en: 'Substation investigation', ar: 'التحقيق في المحطة' },
    narration: {
      en: 'Loading against limits, temperature trends, the one-line diagram and the timeline. The cause is a suspected driver until inspection confirms it.',
      ar: 'التحميل مقابل الحدود واتجاهات الحرارة والمخطط الأحادي والجدول الزمني. السبب مشتبه به حتى يؤكده الفحص.',
    },
    durationMs: 12000,
    enter: () => {
      const s = useApp.getState()
      if (s.substationId !== 'SS-RYD-247') s.selectSubstation('SS-RYD-247', { fly: false })
      go('/outages')
    },
  },
  {
    title: { en: 'Ask the expert', ar: 'اسأل الخبير' },
    narration: {
      en: 'The executive asks one question in their own language. The expert answers from the current scope and keeps the context for follow-ups.',
      ar: 'يطرح المسؤول سؤالاً واحداً بلغته. يجيب الخبير من النطاق الحالي ويحتفظ بالسياق لأسئلة المتابعة.',
    },
    durationMs: 9000,
    spotlight: 'aside [data-testid=expert-panel]',
    enter: () => {
      void askExpert(lang() === 'ar' ? 'بماذا يجب أن أقلق الآن؟' : 'What should I be concerned about right now?')
    },
  },
  {
    title: { en: 'The operations team investigates', ar: 'فريق العمليات يحقق' },
    narration: {
      en: 'Topology, diagnostics and customer specialists work in parallel, then planning, validation and briefing. Every result carries its tool inputs and evidence.',
      ar: 'يعمل متخصصو الطوبولوجيا والتشخيص وأثر العملاء بالتوازي، ثم التخطيط والتحقق والإحاطة. كل نتيجة تحمل مدخلات أداتها وأدلتها.',
    },
    durationMs: 20000,
    ready: () => {
      const s = useApp.getState()
      const run = s.activeRunId ? s.runs[s.activeRunId] : undefined
      return !!run && run.state !== 'running'
    },
    enter: () => {
      const s = useApp.getState()
      s.setPlanning({ budgetSarM: 5, demandGrowthPct: 0, windowHours: 12 })
      startInvestigation(lang() === 'ar' ? 'تحقيق في حادث شمال الرياض 247' : 'Investigate the Riyadh North 247 incident')
      useApp.getState().setAgentExpanded(true)
    },
  },
  {
    title: { en: 'Compare options within budget', ar: 'مقارنة الخيارات ضمن الميزانية' },
    narration: {
      en: 'SAR 5 million restores every interrupted customer within 12 hours. SAR 7 million restores no more customers, but removes the second-trip exposure on the remaining transformer.',
      ar: '5 ملايين ريال تستعيد جميع العملاء المنقطعين خلال 12 ساعة. 7 ملايين لا تستعيد عملاء أكثر لكنها تزيل خطر الفصل الثاني على المحول المتبقي.',
    },
    durationMs: 14000,
    spotlight: '[data-testid=plan-summary]',
    enter: () => {
      const s = useApp.getState()
      s.setAgentExpanded(false)
      go('/planning')
      later(5500, () => void askExpert(lang() === 'ar' ? 'ما الذي يتغير مع 7 مليون ريال؟' : 'What changes with SAR 7 million?'))
    },
  },
  {
    title: { en: 'What if the second transformer trips?', ar: 'ماذا لو فصل المحول الثاني؟' },
    narration: {
      en: 'The last in-service transformer carries 9,567 more connections, including the water pumping station. Raise the heat and demand and watch it approach its trip setting.',
      ar: 'المحول العامل الأخير يغذي 9,567 توصيلة إضافية بما فيها محطة ضخ المياه. ارفع الحرارة والطلب وشاهد اقترابه من إعداد الفصل.',
    },
    durationMs: 13000,
    spotlight: '[data-testid=whatif-card]',
    enter: () => {
      performExpertAction({ kind: 'simulate_second_trip', label: { en: '', ar: '' } })
      later(3500, () => useApp.getState().setWhatIf({ ambientDeltaC: 4 }))
      later(6500, () => useApp.getState().setPlanning({ demandGrowthPct: 8 }))
    },
  },
  {
    title: { en: 'Executive brief and action', ar: 'الملخص التنفيذي والإجراء' },
    narration: {
      en: 'A bilingual brief, ready to print or share, and a local action assigned for operational review. Nothing is switched or dispatched from this screen.',
      ar: 'ملخص ثنائي اللغة جاهز للطباعة أو المشاركة، وإجراء محلي محال للمراجعة التشغيلية. لا يتم أي تحويل أو إرسال من هذه الشاشة.',
    },
    durationMs: 12000,
    enter: () => {
      const s = useApp.getState()
      s.setAgentExpanded(false)
      s.setWhatIf({ secondTrip: false, ambientDeltaC: 0 })
      s.setPlanning({ demandGrowthPct: 0 })
      go('/briefs')
    },
  },
  {
    title: { en: 'How it works, on Cloudera', ar: 'كيف يعمل، على Cloudera' },
    narration: {
      en: 'The same trip, end to end: the breaker event is ingested, detected in seconds, stored once with lineage, and investigated by agents that call audited tools before the language model writes a word.',
      ar: 'الفصل نفسه من البداية إلى النهاية: يُستوعب حدث القاطع، ويُكتشف خلال ثوانٍ، ويُحفظ مرة واحدة مع تتبع الأصل، ويحقق فيه وكلاء يستدعون أدوات مدققة قبل أن يكتب النموذج اللغوي أي كلمة.',
    },
    durationMs: 16000,
    enter: () => {
      const s = useApp.getState()
      s.setAgentExpanded(false)
      go('/architecture')
      later(500, () => useApp.getState().requestArchTrace('incident'))
    },
  },
]

function regionalStory(id: 'jeddah' | 'abha', regionId: string, substationId: string, title: Bilingual, summary: Bilingual, situation: Bilingual, questions: [Bilingual, Bilingual]): Story {
  return {
    id,
    title,
    summary,
    steps: [
      {
        title: { en: 'National situation', ar: 'الوضع الوطني' },
        narration: situation,
        durationMs: 9000,
        spotlight: '#main [data-testid=grid-map]',
        enter: () => {
          const s = useApp.getState()
          s.resetSession()
          s.setClock(toMs(SNAPSHOT.defaultClockUtc))
          go('/overview')
        },
      },
      {
        title: { en: `Drill into ${title.en}`, ar: `التعمق في ${title.ar}` },
        narration: { en: 'From the Kingdom to the region, then to the affected substation.', ar: 'من المملكة إلى المنطقة ثم إلى المحطة المتأثرة.' },
        durationMs: 8000,
        spotlight: '#main [data-testid=grid-map]',
        enter: () => {
          useApp.getState().selectRegion(regionId)
          later(1900, () => useApp.getState().selectSubstation(substationId))
        },
      },
      {
        title: { en: 'Substation investigation', ar: 'التحقيق في المحطة' },
        narration: { en: 'Feeders, timeline and the restoration estimate for this incident.', ar: 'المغذيات والجدول الزمني وتقدير الاستعادة لهذا الحادث.' },
        durationMs: 10000,
        enter: () => {
          const s = useApp.getState()
          if (s.substationId !== substationId) s.selectSubstation(substationId, { fly: false })
          go('/outages')
        },
      },
      {
        title: { en: 'Ask the expert', ar: 'اسأل الخبير' },
        narration: { en: 'Two questions an executive would ask, answered from the current scope.', ar: 'سؤالان قد يطرحهما المسؤول، والإجابة من النطاق الحالي.' },
        durationMs: 12000,
        spotlight: 'aside [data-testid=expert-panel]',
        enter: () => {
          void askExpert(questions[0][lang()]).then(() => later(4000, () => void askExpert(questions[1][lang()])))
        },
      },
    ],
  }
}

export const STORIES: Story[] = [
  {
    id: 'riyadh',
    title: { en: 'Riyadh transformer trip', ar: 'فصل محول الرياض' },
    summary: { en: 'Full journey: trip, investigation, options, what-if, brief and architecture', ar: 'الرحلة الكاملة: الفصل والتحقيق والخيارات وماذا لو والملخص والبنية' },
    steps: STORY,
  },
  regionalStory(
    'jeddah',
    'makkah',
    'SS-JED-133',
    { en: 'Jeddah cable fault', ar: 'عطل كابل جدة' },
    { en: 'Underground cable fault in restoration', ar: 'عطل كابل أرضي قيد الاستعادة' },
    { en: 'Jeddah North 133 lost a feeder to an underground cable fault this morning; crews are restoring it.', ar: 'فقدت محطة شمال جدة 133 مغذياً بسبب عطل كابل أرضي صباح اليوم، والفرق تعمل على الاستعادة.' },
    [
      { en: 'Which customers are affected?', ar: 'من هم العملاء المتأثرون؟' },
      { en: 'When will customers be restored?', ar: 'متى تعود الخدمة للعملاء؟' },
    ],
  ),
  regionalStory(
    'abha',
    'asir',
    'SS-ABH-027',
    { en: 'Abha dust storm', ar: 'عاصفة أبها الترابية' },
    { en: 'Overhead line faults after a dust storm', ar: 'أعطال خطوط هوائية بعد عاصفة ترابية' },
    { en: 'A dust storm over Asir tripped two overhead feeders at Abha 027 shortly before 14:00.', ar: 'تسببت عاصفة ترابية فوق عسير في فصل مغذيين هوائيين في أبها 027 قبيل الساعة 14:00.' },
    [
      { en: 'Why did the feeders trip?', ar: 'لماذا فصلت المغذيات؟' },
      { en: 'When will customers be restored?', ar: 'متى تعود الخدمة للعملاء؟' },
    ],
  ),
]
