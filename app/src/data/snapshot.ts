import type {
  AssetAlarm,
  CriticalFacility,
  CustomerGroup,
  CustomerInterruption,
  Feeder,
  FeederTie,
  Incident,
  MaintenanceRecord,
  OperationalSnapshot,
  Region,
  RestorationOption,
  ServiceCategory,
  Substation,
  Transformer,
} from '../domain/types'

/**
 * Reference operating snapshot for the executive workspace.
 * Asset names, coordinates and values are reference data for presentation,
 * not a verified SE operational inventory or live telemetry.
 */

const DAY = '2026-08-12'
const t = (hhmm: string, day = DAY) => `${day}T${hhmm}:00Z`

const regions: Region[] = [
  { id: 'riyadh', iso: 'SA-01', name: { en: 'Riyadh', ar: 'الرياض' }, peakDemandMw: 21180, availableCapacityMw: 22400 },
  { id: 'makkah', iso: 'SA-02', name: { en: 'Makkah', ar: 'مكة المكرمة' }, peakDemandMw: 13900, availableCapacityMw: 15100 },
  { id: 'madinah', iso: 'SA-03', name: { en: 'Almadinah', ar: 'المدينة المنورة' }, peakDemandMw: 4700, availableCapacityMw: 5400 },
  { id: 'eastern', iso: 'SA-04', name: { en: 'Eastern Province', ar: 'المنطقة الشرقية' }, peakDemandMw: 17800, availableCapacityMw: 19900 },
  { id: 'qassim', iso: 'SA-05', name: { en: 'Qassim', ar: 'القصيم' }, peakDemandMw: 3100, availableCapacityMw: 3600 },
  { id: 'hail', iso: 'SA-06', name: { en: 'Hail', ar: 'حائل' }, peakDemandMw: 1200, availableCapacityMw: 1450 },
  { id: 'tabuk', iso: 'SA-07', name: { en: 'Tabuk', ar: 'تبوك' }, peakDemandMw: 1300, availableCapacityMw: 1600 },
  { id: 'northern', iso: 'SA-08', name: { en: 'Northern Frontier', ar: 'الحدود الشمالية' }, peakDemandMw: 600, availableCapacityMw: 760 },
  { id: 'jazan', iso: 'SA-09', name: { en: 'Jazan', ar: 'جازان' }, peakDemandMw: 1700, availableCapacityMw: 1950 },
  { id: 'najran', iso: 'SA-10', name: { en: 'Najran', ar: 'نجران' }, peakDemandMw: 900, availableCapacityMw: 1080 },
  { id: 'bahah', iso: 'SA-11', name: { en: 'Albaha', ar: 'الباحة' }, peakDemandMw: 520, availableCapacityMw: 640 },
  { id: 'jawf', iso: 'SA-12', name: { en: 'Aljouf', ar: 'الجوف' }, peakDemandMw: 750, availableCapacityMw: 900 },
  { id: 'asir', iso: 'SA-14', name: { en: 'Asir', ar: 'عسير' }, peakDemandMw: 2600, availableCapacityMw: 3000 },
]

interface SubstationSpec {
  id: string
  en: string
  ar: string
  region: string
  at: [number, number]
  ratingMva: number
  /** Bus loading as a fraction of nameplate for buses A and B. */
  busPct: [number, number]
  feedersPerBus: number
  connectionsPerFeeder: number
  category?: ServiceCategory
  age: number
  dga?: 'normal' | 'caution'
}

const generated: SubstationSpec[] = [
  { id: 'SS-RYD-118', en: 'Olaya 118', ar: 'العليا 118', region: 'riyadh', at: [46.676, 24.7], ratingMva: 50, busPct: [0.64, 0.699], feedersPerBus: 4, connectionsPerFeeder: 2050, category: 'commercial', age: 14 },
  { id: 'SS-RYD-305', en: 'Riyadh East 305', ar: 'شرق الرياض 305', region: 'riyadh', at: [46.778, 24.734], ratingMva: 50, busPct: [0.72, 0.66], feedersPerBus: 4, connectionsPerFeeder: 2180, age: 11 },
  { id: 'SS-RYD-412', en: 'Riyadh South 412', ar: 'جنوب الرياض 412', region: 'riyadh', at: [46.734, 24.586], ratingMva: 50, busPct: [0.62, 0.6], feedersPerBus: 4, connectionsPerFeeder: 1960, age: 18 },
  { id: 'SS-KHJ-021', en: 'Alkharj 021', ar: 'الخرج 021', region: 'riyadh', at: [47.305, 24.152], ratingMva: 40, busPct: [0.58, 0.55], feedersPerBus: 3, connectionsPerFeeder: 1720, age: 21 },
  { id: 'SS-JED-133', en: 'Jeddah North 133', ar: 'شمال جدة 133', region: 'makkah', at: [39.152, 21.628], ratingMva: 50, busPct: [0.71, 0.68], feedersPerBus: 4, connectionsPerFeeder: 2010, age: 16 },
  { id: 'SS-JED-219', en: 'Jeddah Al-Safa 219', ar: 'جدة الصفا 219', region: 'makkah', at: [39.207, 21.585], ratingMva: 50, busPct: [0.6, 0.63], feedersPerBus: 4, connectionsPerFeeder: 1940, age: 9 },
  { id: 'SS-MKK-064', en: 'Makkah Al-Aziziyah 064', ar: 'مكة العزيزية 064', region: 'makkah', at: [39.862, 21.404], ratingMva: 50, busPct: [0.84, 0.82], feedersPerBus: 4, connectionsPerFeeder: 2230, age: 13 },
  { id: 'SS-TIF-038', en: 'Taif 038', ar: 'الطائف 038', region: 'makkah', at: [40.415, 21.27], ratingMva: 40, busPct: [0.57, 0.54], feedersPerBus: 3, connectionsPerFeeder: 1810, age: 19 },
  { id: 'SS-DMM-077', en: 'Ad Dammam 077', ar: 'الدمام 077', region: 'eastern', at: [50.103, 26.42], ratingMva: 50, busPct: [0.69, 0.66], feedersPerBus: 4, connectionsPerFeeder: 2240, age: 12 },
  { id: 'SS-KHB-052', en: 'Al Khobar 052', ar: 'الخبر 052', region: 'eastern', at: [50.205, 26.281], ratingMva: 50, busPct: [0.65, 0.62], feedersPerBus: 4, connectionsPerFeeder: 2080, age: 10 },
  { id: 'SS-JUB-019', en: 'Jubail Industrial 019', ar: 'الجبيل الصناعية 019', region: 'eastern', at: [49.63, 27.005], ratingMva: 67, busPct: [0.86, 0.83], feedersPerBus: 4, connectionsPerFeeder: 240, category: 'industrial', age: 15 },
  { id: 'SS-HOF-045', en: 'Alhufuf 045', ar: 'الأحساء 045', region: 'eastern', at: [49.59, 25.382], ratingMva: 40, busPct: [0.68, 0.64], feedersPerBus: 3, connectionsPerFeeder: 1890, age: 27, dga: 'caution' },
  { id: 'SS-MED-091', en: 'Almadinah Central 091', ar: 'وسط المدينة 091', region: 'madinah', at: [39.611, 24.468], ratingMva: 50, busPct: [0.66, 0.63], feedersPerBus: 4, connectionsPerFeeder: 1870, age: 14 },
  { id: 'SS-YNB-012', en: 'Yanbu 012', ar: 'ينبع 012', region: 'madinah', at: [38.063, 24.089], ratingMva: 40, busPct: [0.55, 0.52], feedersPerBus: 3, connectionsPerFeeder: 1500, age: 17 },
  { id: 'SS-BRD-033', en: 'Buraydah 033', ar: 'بريدة 033', region: 'qassim', at: [43.975, 26.327], ratingMva: 40, busPct: [0.61, 0.58], feedersPerBus: 3, connectionsPerFeeder: 1760, age: 15 },
  { id: 'SS-UNZ-008', en: 'Unayzah 008', ar: 'عنيزة 008', region: 'qassim', at: [43.993, 26.087], ratingMva: 40, busPct: [0.52, 0.5], feedersPerBus: 3, connectionsPerFeeder: 1430, age: 20 },
  { id: 'SS-ABH-027', en: 'Abha 027', ar: 'أبها 027', region: 'asir', at: [42.505, 18.217], ratingMva: 40, busPct: [0.6, 0.57], feedersPerBus: 3, connectionsPerFeeder: 1700, age: 22 },
  { id: 'SS-KMS-015', en: 'Khamis Mushayt 015', ar: 'خميس مشيط 015', region: 'asir', at: [42.729, 18.3], ratingMva: 40, busPct: [0.58, 0.55], feedersPerBus: 3, connectionsPerFeeder: 1650, age: 16 },
  { id: 'SS-TBK-024', en: 'Tabuk 024', ar: 'تبوك 024', region: 'tabuk', at: [36.566, 28.383], ratingMva: 40, busPct: [0.56, 0.53], feedersPerBus: 3, connectionsPerFeeder: 1620, age: 18 },
  { id: 'SS-HAL-017', en: 'Hail 017', ar: 'حائل 017', region: 'hail', at: [41.69, 27.521], ratingMva: 40, busPct: [0.54, 0.51], feedersPerBus: 3, connectionsPerFeeder: 1580, age: 19 },
  { id: 'SS-ARR-006', en: 'Arar 006', ar: 'عرعر 006', region: 'northern', at: [41.038, 30.975], ratingMva: 25, busPct: [0.5, 0.48], feedersPerBus: 3, connectionsPerFeeder: 1210, age: 23 },
  { id: 'SS-JZN-029', en: 'Jazan 029', ar: 'جازان 029', region: 'jazan', at: [42.551, 16.889], ratingMva: 40, busPct: [0.63, 0.6], feedersPerBus: 3, connectionsPerFeeder: 1690, age: 12 },
  { id: 'SS-NJR-011', en: 'Najran 011', ar: 'نجران 011', region: 'najran', at: [44.127, 17.493], ratingMva: 25, busPct: [0.55, 0.52], feedersPerBus: 3, connectionsPerFeeder: 1340, age: 20 },
  { id: 'SS-BAH-005', en: 'Albaha 005', ar: 'الباحة 005', region: 'bahah', at: [41.468, 20.012], ratingMva: 25, busPct: [0.49, 0.47], feedersPerBus: 3, connectionsPerFeeder: 1100, age: 24 },
  { id: 'SS-SKK-009', en: 'Sakaka 009', ar: 'سكاكا 009', region: 'jawf', at: [40.206, 29.97], ratingMva: 25, busPct: [0.52, 0.5], feedersPerBus: 3, connectionsPerFeeder: 1180, age: 21 },
]

const substations: Substation[] = []
const transformers: Transformer[] = []
const feeders: Feeder[] = []
const customerGroups: CustomerGroup[] = []

const PF = 0.95
const round1 = (v: number) => Math.round(v * 10) / 10

function serviceAreaPoint(origin: [number, number], index: number, count: number, radiusKm: number): [number, number] {
  const angle = (index / count) * Math.PI * 2 + 0.4
  const dLat = (radiusKm / 111) * Math.sin(angle)
  const dLng = (radiusKm / (111 * Math.cos((origin[1] * Math.PI) / 180))) * Math.cos(angle)
  return [Math.round((origin[0] + dLng) * 10000) / 10000, Math.round((origin[1] + dLat) * 10000) / 10000]
}

for (const spec of generated) {
  const busIds = ['A', 'B']
  const feederIds: string[] = []
  const txIds: string[] = []
  const totalFeeders = spec.feedersPerBus * 2
  busIds.forEach((bus, bi) => {
    const txId = `TX-${spec.id.slice(3)}-${bus}`
    txIds.push(txId)
    transformers.push({
      id: txId,
      substationId: spec.id,
      ratingMva: spec.ratingMva,
      plannedOutage: false,
      busSection: bus,
      policyLimitFraction: 0.9,
      topOilAlarmC: 90,
      topOilTripC: 105,
      ratedTopOilRiseK: 45,
      ageYears: spec.age,
      dga: bi === 0 && spec.dga ? spec.dga : 'normal',
      dgaSampledAtUtc: '2026-07-21T07:00:00Z',
      maintenanceOverdueDays: 0,
    })
    const busMw = spec.ratingMva * spec.busPct[bi] * PF
    const weights = Array.from({ length: spec.feedersPerBus }, (_, i) => 1 + ((i * 7 + bi * 3) % 5) * 0.04)
    const wSum = weights.reduce((a, b) => a + b, 0)
    weights.forEach((w, i) => {
      const n = bi * spec.feedersPerBus + i + 1
      const fid = `FD-${spec.id.slice(7)}-${String(n).padStart(2, '0')}`
      const gid = `CG-${spec.id.slice(7)}-${String(n).padStart(2, '0')}`
      const conn = Math.round(spec.connectionsPerFeeder * (0.88 + ((n * 13) % 9) * 0.03))
      customerGroups.push({ id: gid, connections: conn, category: spec.category ?? (n % 4 === 0 ? 'commercial' : 'residential') })
      feeders.push({
        id: fid,
        substationId: spec.id,
        busSection: bus,
        loadMw: round1((busMw * w) / wSum),
        powerFactor: PF,
        cableRatingMva: 9.5,
        customerGroupIds: [gid],
        serviceArea: serviceAreaPoint(spec.at, n - 1, totalFeeders, 3.2),
      })
      feederIds.push(fid)
    })
  })
  substations.push({
    id: spec.id,
    name: { en: spec.en, ar: spec.ar },
    regionId: spec.region,
    coordinates: spec.at,
    voltageLevelsKv: [132, 13.8],
    transformerIds: txIds,
    feederIds,
    mobileLaydownDeclared: false,
  })
}

/* ---------- Riyadh North 247: the presentation incident substation ---------- */

const ss247: Substation = {
  id: 'SS-RYD-247',
  name: { en: 'Riyadh North 247', ar: 'شمال الرياض 247' },
  regionId: 'riyadh',
  coordinates: [46.627, 24.808],
  voltageLevelsKv: [132, 13.8],
  transformerIds: ['TX-RYD-247-A', 'TX-RYD-247-B', 'TX-RYD-247-C'],
  feederIds: [],
  mobileLaydownDeclared: true,
}
substations.unshift(ss247)

transformers.push(
  {
    id: 'TX-RYD-247-A',
    substationId: ss247.id,
    ratingMva: 50,
    plannedOutage: false,
    trippedAtUtc: t('10:05'),
    busSection: 'A',
    policyLimitFraction: 0.9,
    topOilAlarmC: 90,
    topOilTripC: 105,
    ratedTopOilRiseK: 45,
    ageYears: 24,
    dga: 'caution',
    dgaSampledAtUtc: '2026-07-28T06:30:00Z',
    maintenanceOverdueDays: 41,
    coolingFault: { fromUtc: t('09:20'), factor: 1.72 },
  },
  {
    id: 'TX-RYD-247-B',
    substationId: ss247.id,
    ratingMva: 50,
    plannedOutage: false,
    busSection: 'B',
    policyLimitFraction: 0.9,
    topOilAlarmC: 90,
    topOilTripC: 105,
    ratedTopOilRiseK: 56,
    ageYears: 24,
    dga: 'normal',
    dgaSampledAtUtc: '2026-07-28T06:30:00Z',
    maintenanceOverdueDays: 0,
  },
  {
    id: 'TX-RYD-247-C',
    substationId: ss247.id,
    ratingMva: 50,
    plannedOutage: true,
    busSection: 'C',
    policyLimitFraction: 0.9,
    topOilAlarmC: 90,
    topOilTripC: 105,
    ratedTopOilRiseK: 45,
    ageYears: 9,
    dga: 'normal',
    dgaSampledAtUtc: '2026-08-10T05:00:00Z',
    maintenanceOverdueDays: 0,
  },
)

const f247: [string, string, number, [string, number, ServiceCategory][]][] = [
  ['01', 'A', 7.6, [['CG-247-01', 2140, 'residential']]],
  ['02', 'A', 8.2, [['CG-247-02', 1980, 'residential'], ['CG-247-H1', 1, 'critical']]],
  ['03', 'A', 7.9, [['CG-247-03', 2260, 'residential'], ['CG-247-CD', 1, 'critical']]],
  ['04', 'A', 8.4, [['CG-247-04', 1320, 'commercial'], ['CG-247-04R', 1050, 'residential']]],
  ['05', 'A', 7.1, [['CG-247-05', 2410, 'residential'], ['CG-247-H1', 1, 'critical']]],
  ['06', 'A', 7.4, [['CG-247-06', 1870, 'residential']]],
  ['07', 'B', 7.2, [['CG-247-07', 2050, 'residential']]],
  ['08', 'B', 6.9, [['CG-247-08', 1940, 'residential'], ['CG-247-W1', 1, 'critical']]],
  ['09', 'B', 8.6, [['CG-247-09', 86, 'industrial']]],
  ['10', 'B', 7.0, [['CG-247-10', 2120, 'residential']]],
  ['11', 'B', 6.8, [['CG-247-11', 1610, 'commercial']]],
  ['12', 'B', 6.3, [['CG-247-12', 1760, 'residential']]],
]
const seenGroups = new Set<string>()
f247.forEach(([n, bus, mw, groups], idx) => {
  const fid = `FD-247-${n}`
  for (const [gid, conn, cat] of groups) {
    if (!seenGroups.has(gid)) {
      customerGroups.push({ id: gid, connections: conn, category: cat })
      seenGroups.add(gid)
    }
  }
  feeders.push({
    id: fid,
    substationId: ss247.id,
    busSection: bus,
    loadMw: mw,
    powerFactor: PF,
    cableRatingMva: 9.5,
    customerGroupIds: groups.map((g) => g[0]),
    serviceArea: serviceAreaPoint(ss247.coordinates, idx, f247.length, 3.6),
  })
  ss247.feederIds.push(fid)
})

const ties: FeederTie[] = [
  { id: 'TIE-247-118', fromFeederId: 'FD-247-02', toFeederId: 'FD-118-07', ratingMva: 9.5, normallyOpen: true },
  { id: 'TIE-247-305', fromFeederId: 'FD-247-05', toFeederId: 'FD-305-04', ratingMva: 9.5, normallyOpen: true },
  { id: 'TIE-247-412', fromFeederId: 'FD-247-11', toFeederId: 'FD-412-02', ratingMva: 9.5, normallyOpen: true },
  { id: 'TIE-133-219', fromFeederId: 'FD-133-04', toFeederId: 'FD-219-03', ratingMva: 9.5, normallyOpen: true },
  { id: 'TIE-027-015', fromFeederId: 'FD-027-03', toFeederId: 'FD-015-05', ratingMva: 9.5, normallyOpen: true },
]

/* Critical facilities on declared customer groups. */
const criticalFacilities: CriticalFacility[] = [
  {
    id: 'CF-RYD-H1',
    name: { en: 'North District Hospital', ar: 'مستشفى الحي الشمالي' },
    category: 'hospital',
    coordinates: [46.641, 24.823],
    customerGroupId: 'CG-247-H1',
    feederIds: ['FD-247-02', 'FD-247-05'],
    priority: 1,
    backupHours: 24,
  },
  {
    id: 'CF-RYD-CD',
    name: { en: 'North Civil Defence Station', ar: 'مركز الدفاع المدني الشمالي' },
    category: 'civil_defence',
    coordinates: [46.606, 24.826],
    customerGroupId: 'CG-247-CD',
    feederIds: ['FD-247-03'],
    priority: 1,
    backupHours: 12,
  },
  {
    id: 'CF-RYD-W1',
    name: { en: 'North Water Pumping Station', ar: 'محطة ضخ المياه الشمالية' },
    category: 'water',
    coordinates: [46.651, 24.79],
    customerGroupId: 'CG-247-W1',
    feederIds: ['FD-247-08'],
    priority: 1,
    backupHours: 6,
  },
  {
    id: 'CF-JED-CL',
    name: { en: 'North Jeddah Primary Clinic', ar: 'مركز الرعاية الأولية شمال جدة' },
    category: 'clinic',
    coordinates: [39.17, 21.64],
    customerGroupId: 'CG-133-CL',
    feederIds: ['FD-133-04'],
    priority: 2,
    backupHours: 8,
  },
  {
    id: 'CF-ABH-H2',
    name: { en: 'Abha Regional Hospital Annex', ar: 'ملحق مستشفى أبها الإقليمي' },
    category: 'hospital',
    coordinates: [42.517, 18.229],
    customerGroupId: 'CG-027-H2',
    feederIds: ['FD-027-02'],
    priority: 1,
    backupHours: 24,
  },
]

function addGroupToFeeder(feederId: string, group: CustomerGroup) {
  customerGroups.push(group)
  const f = feeders.find((x) => x.id === feederId)
  if (!f) throw new Error(`Unknown feeder ${feederId}`)
  f.customerGroupIds.push(group.id)
}
addGroupToFeeder('FD-133-04', { id: 'CG-133-04B', connections: 1460, category: 'residential' })
addGroupToFeeder('FD-133-04', { id: 'CG-133-CL', connections: 1, category: 'critical' })
addGroupToFeeder('FD-027-02', { id: 'CG-027-H2', connections: 1, category: 'critical' })

/* ---------- Incidents ---------- */

const incidents: Incident[] = [
  {
    id: 'INC-RYD-0812-01',
    title: { en: 'Transformer overtemperature trip — Riyadh North 247', ar: 'فصل المحول بسبب ارتفاع الحرارة — شمال الرياض 247' },
    substationId: 'SS-RYD-247',
    assetIds: ['TX-RYD-247-A'],
    feederIds: ['FD-247-01', 'FD-247-02', 'FD-247-03', 'FD-247-04', 'FD-247-05', 'FD-247-06'],
    severity: 'critical',
    eventAtUtc: t('10:05'),
    detectedAtUtc: t('10:07'),
    suspectedDriver: {
      en: 'Thermal overload of TX-RYD-247-A during peak demand while TX-RYD-247-C is on planned outage, aggravated by a cooling fan group failure.',
      ar: 'حمل حراري زائد على المحول TX-RYD-247-A خلال ذروة الطلب أثناء الصيانة المخططة للمحول TX-RYD-247-C، تفاقم بعطل مجموعة مراوح التبريد.',
    },
    driverConfirmed: false,
    evidence: [
      { en: 'Cooling fan group 2 failure alarm at 12:20 AST', ar: 'إنذار عطل مجموعة مراوح التبريد 2 الساعة 12:20' },
      { en: 'Top-oil temperature exceeded 90 °C alarm at 12:30 AST and reached the 105 °C trip setting at 13:00 AST', ar: 'تجاوزت حرارة الزيت العلوي حد الإنذار 90 °م الساعة 12:30 ووصلت لحد الفصل 105 °م الساعة 13:00' },
      { en: 'Loading at 98% of nameplate before trip with N-1 margin unavailable', ar: 'التحميل 98% من القدرة الاسمية قبل الفصل مع عدم توفر هامش N-1' },
      { en: 'DGA sample 28 Jul shows rising acetylene trend (caution)', ar: 'عينة تحليل الغازات 28 يوليو تظهر اتجاه ارتفاع الأسيتيلين (تحذير)' },
    ],
    uncertainty: {
      en: 'An internal winding fault is not excluded until inspection and DGA re-sampling are complete.',
      ar: 'لا يمكن استبعاد عطل داخلي في الملفات حتى اكتمال الفحص وإعادة تحليل الغازات.',
    },
    estimatedRestoration: {
      fromHours: 36,
      toHours: 60,
      basis: { en: 'TX-A return after inspection and repair, no intervention', ar: 'عودة المحول A بعد الفحص والإصلاح دون تدخل' },
    },
    timeline: [
      { atUtc: t('09:20'), kind: 'observation', text: { en: 'Cooling fan group 2 failure on TX-RYD-247-A', ar: 'عطل مجموعة مراوح التبريد 2 على TX-RYD-247-A' }, evidenceRef: 'ALM-247-A-0920' },
      { atUtc: t('09:30'), kind: 'observation', text: { en: 'Top-oil temperature above 90 °C alarm', ar: 'حرارة الزيت العلوي فوق حد الإنذار 90 °م' }, evidenceRef: 'ALM-247-A-0930' },
      { atUtc: t('10:05'), kind: 'observation', text: { en: 'Overtemperature protection tripped TX-RYD-247-A; bus A de-energised', ar: 'حماية الحرارة فصلت TX-RYD-247-A؛ انقطاع القضيب A' }, evidenceRef: 'ALM-247-A-1005' },
      { atUtc: t('10:07'), kind: 'detection', text: { en: 'Incident registered by control centre; 6 feeders interrupted', ar: 'تسجيل الحادث في مركز التحكم؛ انقطاع 6 مغذيات' }, evidenceRef: 'OMS-INC-RYD-0812-01' },
      { atUtc: t('10:40'), kind: 'response', text: { en: 'Hospital confirmed on backup generation', ar: 'تأكيد تشغيل المستشفى على المولدات الاحتياطية' }, evidenceRef: 'CF-RYD-H1-STATUS' },
    ],
  },
  {
    id: 'INC-JED-0812-02',
    title: { en: 'Underground cable fault — Jeddah North 133, FD-133-04', ar: 'عطل كابل أرضي — شمال جدة 133، المغذي FD-133-04' },
    substationId: 'SS-JED-133',
    assetIds: ['FD-133-04'],
    feederIds: ['FD-133-04'],
    severity: 'major',
    eventAtUtc: t('08:40'),
    detectedAtUtc: t('08:43'),
    suspectedDriver: {
      en: 'Cable joint failure at J-14 on FD-133-04; upstream section restored after sectionalising.',
      ar: 'عطل في الوصلة J-14 على المغذي FD-133-04؛ استعادة الجزء العلوي بعد العزل.',
    },
    driverConfirmed: true,
    evidence: [
      { en: 'Fault locator confirmed joint J-14', ar: 'جهاز تحديد الأعطال أكد الوصلة J-14' },
      { en: 'Joint J-14 previously repaired in 2025', ar: 'تم إصلاح الوصلة J-14 سابقاً في 2025' },
    ],
    uncertainty: { en: 'Repair duration depends on excavation permit.', ar: 'مدة الإصلاح تعتمد على تصريح الحفر.' },
    estimatedRestoration: { fromHours: 24, toHours: 36, basis: { en: 'Repair under normal crew scheduling', ar: 'الإصلاح وفق جدولة الفرق الاعتيادية' } },
    timeline: [
      { atUtc: t('08:40'), kind: 'observation', text: { en: 'Feeder protection operated on FD-133-04', ar: 'عمل حماية المغذي FD-133-04' }, evidenceRef: 'ALM-133-04-0840' },
      { atUtc: t('08:43'), kind: 'detection', text: { en: 'Incident registered', ar: 'تسجيل الحادث' }, evidenceRef: 'OMS-INC-JED-0812-02' },
      { atUtc: t('09:35'), kind: 'response', text: { en: 'Upstream section re-energised after sectionalising', ar: 'إعادة تغذية الجزء العلوي بعد العزل' }, evidenceRef: 'OMS-SW-133-0935' },
    ],
  },
  {
    id: 'INC-ABH-0812-03',
    title: { en: 'Overhead line faults after dust storm — Abha 027', ar: 'أعطال خطوط هوائية بعد عاصفة ترابية — أبها 027' },
    substationId: 'SS-ABH-027',
    assetIds: ['FD-027-02', 'FD-027-03'],
    feederIds: ['FD-027-02', 'FD-027-03'],
    severity: 'major',
    eventAtUtc: t('10:48'),
    detectedAtUtc: t('10:50'),
    suspectedDriver: {
      en: 'Flashover on contaminated insulators during dust storm on two overhead feeders.',
      ar: 'تفريغ كهربائي على العوازل الملوثة خلال العاصفة الترابية على مغذيين هوائيين.',
    },
    driverConfirmed: false,
    evidence: [{ en: 'Regional weather advisory for dust storm 13:30–15:00 AST', ar: 'تنبيه طقس إقليمي لعاصفة ترابية 13:30–15:00' }],
    uncertainty: { en: 'Line patrol has not yet confirmed fault locations.', ar: 'لم يؤكد فريق التفتيش مواقع الأعطال بعد.' },
    estimatedRestoration: { fromHours: 12, toHours: 20, basis: { en: 'Normal storm patrol queue', ar: 'قائمة التفتيش الاعتيادية بعد العواصف' } },
    timeline: [
      { atUtc: t('10:48'), kind: 'observation', text: { en: 'Two feeder breakers tripped during dust storm', ar: 'فصل قاطعي مغذيين أثناء العاصفة الترابية' }, evidenceRef: 'ALM-027-1048' },
      { atUtc: t('10:50'), kind: 'detection', text: { en: 'Incident registered', ar: 'تسجيل الحادث' }, evidenceRef: 'OMS-INC-ABH-0812-03' },
    ],
  },
  {
    id: 'INC-DMM-0812-04',
    title: { en: 'Feeder protection operation — Ad Dammam 077', ar: 'عمل حماية مغذٍ — الدمام 077' },
    substationId: 'SS-DMM-077',
    assetIds: ['FD-077-05'],
    feederIds: ['FD-077-05'],
    severity: 'minor',
    eventAtUtc: t('06:10'),
    detectedAtUtc: t('06:11'),
    resolvedAtUtc: t('06:52'),
    suspectedDriver: { en: 'Transient fault cleared; feeder restored after patrol.', ar: 'عطل عابر؛ أعيدت تغذية المغذي بعد التفتيش.' },
    driverConfirmed: true,
    evidence: [{ en: 'Patrol found no permanent damage', ar: 'لم يجد التفتيش أضراراً دائمة' }],
    uncertainty: { en: 'None', ar: 'لا يوجد' },
    timeline: [
      { atUtc: t('06:10'), kind: 'observation', text: { en: 'Feeder protection operated', ar: 'عمل حماية المغذي' }, evidenceRef: 'ALM-077-0610' },
      { atUtc: t('06:52'), kind: 'response', text: { en: 'Feeder restored', ar: 'استعادة المغذي' }, evidenceRef: 'OMS-SW-077-0652' },
    ],
  },
  {
    id: 'INC-MED-0811-05',
    title: { en: 'Breaker failure — Almadinah Central 091', ar: 'عطل قاطع — وسط المدينة 091' },
    substationId: 'SS-MED-091',
    assetIds: ['FD-091-03'],
    feederIds: ['FD-091-03'],
    severity: 'minor',
    eventAtUtc: '2026-08-11T19:20:00Z',
    detectedAtUtc: '2026-08-11T19:22:00Z',
    resolvedAtUtc: '2026-08-11T20:40:00Z',
    suspectedDriver: { en: 'Breaker mechanism failure; load restored by bus transfer.', ar: 'عطل آلية القاطع؛ استعادة الحمل بتحويل القضيب.' },
    driverConfirmed: true,
    evidence: [{ en: 'Breaker replaced', ar: 'تم استبدال القاطع' }],
    uncertainty: { en: 'None', ar: 'لا يوجد' },
    timeline: [
      { atUtc: '2026-08-11T19:20:00Z', kind: 'observation', text: { en: 'Breaker failed to close', ar: 'فشل إغلاق القاطع' }, evidenceRef: 'ALM-091-1920' },
      { atUtc: '2026-08-11T20:40:00Z', kind: 'response', text: { en: 'Load restored', ar: 'استعادة الحمل' }, evidenceRef: 'OMS-SW-091-2040' },
    ],
  },
]

/* ---------- Customer interruptions (one record per group per feeder path) ---------- */

const interruptions: CustomerInterruption[] = []
let seq = 1
function interrupt(incidentId: string, feederId: string, startUtc: string, endUtc?: string, onlyGroups?: string[]) {
  const f = feeders.find((x) => x.id === feederId)
  if (!f) throw new Error(`Unknown feeder ${feederId}`)
  for (const gid of onlyGroups ?? f.customerGroupIds) {
    interruptions.push({ id: `INT-${String(seq++).padStart(4, '0')}`, incidentId, customerGroupId: gid, feederId, startUtc, endUtc })
  }
}
for (const fid of incidents[0].feederIds) interrupt('INC-RYD-0812-01', fid, t('10:05'))
interrupt('INC-JED-0812-02', 'FD-133-04', t('08:40'), t('09:35'), ['CG-133-04'])
interrupt('INC-JED-0812-02', 'FD-133-04', t('08:40'), undefined, ['CG-133-04B', 'CG-133-CL'])
interrupt('INC-ABH-0812-03', 'FD-027-02', t('10:48'))
interrupt('INC-ABH-0812-03', 'FD-027-03', t('10:48'))
interrupt('INC-DMM-0812-04', 'FD-077-05', t('06:10'), t('06:52'))
interrupt('INC-MED-0811-05', 'FD-091-03', '2026-08-11T19:20:00Z', '2026-08-11T20:40:00Z')

/* ---------- Restoration options (declared candidate measures) ---------- */

const review = true
const options: RestorationOption[] = [
  {
    id: 'OPT-RYD-T118',
    incidentId: 'INC-RYD-0812-01',
    kind: 'transfer',
    title: { en: 'Prepare load transfer FD-247-02 → Olaya 118', ar: 'تحضير نقل حمل FD-247-02 إلى العليا 118' },
    measures: [
      { en: 'Field verification of normally-open point on TIE-247-118', ar: 'التحقق الميداني من نقطة الفتح الطبيعي على TIE-247-118' },
      { en: 'Switching crew standby for operational review', ar: 'جاهزية فريق التحويل للمراجعة التشغيلية' },
    ],
    prerequisites: [
      { id: 'tie', text: { en: 'Declared tie TIE-247-118 (9.5 MVA)', ar: 'ربط معلن TIE-247-118 (9.5 م.ف.أ)' } },
      { id: 'headroom', text: { en: 'Receiving transformer headroom within 90% policy limit', ar: 'هامش المحول المستقبل ضمن حد السياسة 90%' } },
    ],
    constraints: [{ en: 'Indicative calculation — not an AC power-flow study or authorised switching plan', ar: 'حساب استرشادي — ليس دراسة تدفق أحمال ولا خطة تحويل معتمدة' }],
    costSarM: 0.45,
    costBasis: { en: 'Crew standby, field verification, protection review', ar: 'جاهزية الفرق والتحقق الميداني ومراجعة الحماية' },
    durationHours: [1.5, 3],
    tieId: 'TIE-247-118',
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-RYD-T305',
    incidentId: 'INC-RYD-0812-01',
    kind: 'transfer',
    title: { en: 'Prepare load transfer FD-247-05 → Riyadh East 305', ar: 'تحضير نقل حمل FD-247-05 إلى شرق الرياض 305' },
    measures: [{ en: 'Field verification of TIE-247-305 and protection settings', ar: 'التحقق الميداني من TIE-247-305 وإعدادات الحماية' }],
    prerequisites: [
      { id: 'tie', text: { en: 'Declared tie TIE-247-305 (9.5 MVA)', ar: 'ربط معلن TIE-247-305 (9.5 م.ف.أ)' } },
      { id: 'headroom', text: { en: 'Receiving transformer headroom within 90% policy limit', ar: 'هامش المحول المستقبل ضمن حد السياسة 90%' } },
    ],
    constraints: [{ en: 'Indicative calculation — not an AC power-flow study or authorised switching plan', ar: 'حساب استرشادي — ليس دراسة تدفق أحمال ولا خطة تحويل معتمدة' }],
    costSarM: 0.45,
    costBasis: { en: 'Crew standby, field verification, protection review', ar: 'جاهزية الفرق والتحقق الميداني ومراجعة الحماية' },
    durationHours: [1.5, 3],
    tieId: 'TIE-247-305',
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-RYD-MSS',
    incidentId: 'INC-RYD-0812-01',
    kind: 'mobile',
    title: { en: 'Deploy mobile substation MSS-02 to Riyadh North 247', ar: 'نشر المحطة المتنقلة MSS-02 إلى شمال الرياض 247' },
    measures: [
      { en: 'Transport MSS-02 (40 MVA) from Alkharj depot to declared laydown area', ar: 'نقل MSS-02 (40 م.ف.أ) من مستودع الخرج إلى منطقة التركيب المعلنة' },
      { en: 'Connect to bus A and re-energise prioritised feeders', ar: 'التوصيل بالقضيب A وإعادة تغذية المغذيات ذات الأولوية' },
    ],
    prerequisites: [
      { id: 'mobile', text: { en: 'MSS-02 available in resource registry', ar: 'توفر MSS-02 في سجل الموارد' } },
      { id: 'laydown', text: { en: 'Declared laydown area at substation', ar: 'منطقة تركيب معلنة في المحطة' } },
    ],
    constraints: [{ en: 'Usable capacity limited to 90% of 40 MVA rating', ar: 'السعة القابلة للاستخدام محدودة بـ 90% من 40 م.ف.أ' }],
    costSarM: 3.9,
    costBasis: { en: 'Heavy transport, connection works, commissioning tests', ar: 'نقل ثقيل وأعمال توصيل واختبارات تشغيل' },
    durationHours: [8, 11],
    capacityMva: 40,
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-RYD-TXC',
    incidentId: 'INC-RYD-0812-01',
    kind: 'expedite_return',
    title: { en: 'Expedite return of TX-RYD-247-C from planned maintenance', ar: 'تسريع عودة المحول TX-RYD-247-C من الصيانة المخططة' },
    measures: [{ en: 'Additional shifts for oil processing and pre-energisation tests', ar: 'ورديات إضافية لمعالجة الزيت واختبارات ما قبل التشغيل' }],
    prerequisites: [{ id: 'maint', text: { en: 'Maintenance stage permits expedited completion (WO-247-1201)', ar: 'مرحلة الصيانة تسمح بالإنجاز المعجل (WO-247-1201)' } }],
    constraints: [{ en: 'Completion after 18–30 h restores N-1 security, not immediate supply', ar: 'الإنجاز بعد 18–30 ساعة يعيد أمان N-1 وليس التغذية الفورية' }],
    costSarM: 1.4,
    costBasis: { en: 'Overtime crews, oil processing plant hire', ar: 'فرق عمل إضافي واستئجار وحدة معالجة الزيت' },
    durationHours: [18, 30],
    capacityMva: 50,
    targetTransformerId: 'TX-RYD-247-C',
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-RYD-INSP',
    incidentId: 'INC-RYD-0812-01',
    kind: 'inspection',
    title: { en: 'Targeted inspection and DGA re-sampling of TX-RYD-247-A', ar: 'فحص مستهدف وإعادة تحليل الغازات للمحول TX-RYD-247-A' },
    measures: [{ en: 'Thermal imaging, DGA re-sample, winding resistance test', ar: 'تصوير حراري وإعادة تحليل الغازات واختبار مقاومة الملفات' }],
    prerequisites: [{ id: 'access', text: { en: 'Transformer isolated and earthed', ar: 'عزل وتأريض المحول' } }],
    constraints: [{ en: 'Confirms or excludes internal fault; does not restore supply by itself', ar: 'يؤكد أو يستبعد العطل الداخلي؛ لا يعيد التغذية بمفرده' }],
    costSarM: 0.25,
    costBasis: { en: 'Specialist test crew and laboratory analysis', ar: 'فريق اختبار متخصص وتحليل مختبري' },
    durationHours: [3, 5],
    conditional: {
      en: 'Re-energising TX-A is possible only if inspection excludes an internal fault.',
      ar: 'إعادة تشغيل المحول A ممكنة فقط إذا استبعد الفحص وجود عطل داخلي.',
    },
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-RYD-DR',
    incidentId: 'INC-RYD-0812-01',
    kind: 'demand_response',
    title: { en: 'Activate demand-response agreements on bus B', ar: 'تفعيل اتفاقيات الاستجابة للطلب على القضيب B' },
    measures: [{ en: 'Industrial curtailment on FD-247-09 and commercial pre-cooling on FD-247-11', ar: 'خفض الحمل الصناعي على FD-247-09 والتبريد المسبق التجاري على FD-247-11' }],
    prerequisites: [{ id: 'dr', text: { en: 'Active demand-response agreements on bus B feeders', ar: 'اتفاقيات استجابة للطلب فعالة على مغذيات القضيب B' } }],
    constraints: [{ en: 'Reduction of 4.2 MW sustained for up to 6 h', ar: 'خفض 4.2 ميجاواط لمدة تصل إلى 6 ساعات' }],
    costSarM: 0.35,
    costBasis: { en: 'Contracted curtailment payments', ar: 'دفعات الخفض التعاقدية' },
    durationHours: [0.5, 1],
    reductionMw: 4.2,
    targetTransformerId: 'TX-RYD-247-B',
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-RYD-PROC',
    incidentId: 'INC-RYD-0812-01',
    kind: 'procurement',
    title: { en: 'Replacement transformer procurement planning (50 MVA)', ar: 'تخطيط شراء محول بديل (50 م.ف.أ)' },
    measures: [{ en: 'Reserve strategic spare and initiate procurement', ar: 'حجز محول احتياطي استراتيجي وبدء الشراء' }],
    prerequisites: [{ id: 'spare', text: { en: 'Strategic spare pool availability', ar: 'توفر مخزون المحولات الاحتياطية' } }],
    constraints: [{ en: 'Lead time 10–14 weeks; no benefit within restoration window', ar: 'مدة التوريد 10–14 أسبوعاً؛ لا فائدة ضمن نافذة الاستعادة' }],
    costSarM: 6.8,
    costBasis: { en: 'Transformer unit, transport, installation', ar: 'وحدة المحول والنقل والتركيب' },
    durationHours: [1680, 2352],
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-JED-T219',
    incidentId: 'INC-JED-0812-02',
    kind: 'transfer',
    title: { en: 'Prepare load transfer FD-133-04 → Jeddah Al-Safa 219', ar: 'تحضير نقل حمل FD-133-04 إلى جدة الصفا 219' },
    measures: [{ en: 'Verify downstream isolation and tie TIE-133-219', ar: 'التحقق من عزل الجزء السفلي والربط TIE-133-219' }],
    prerequisites: [
      { id: 'tie', text: { en: 'Declared tie TIE-133-219 (9.5 MVA)', ar: 'ربط معلن TIE-133-219 (9.5 م.ف.أ)' } },
      { id: 'headroom', text: { en: 'Receiving transformer headroom within 90% policy limit', ar: 'هامش المحول المستقبل ضمن حد السياسة 90%' } },
    ],
    constraints: [{ en: 'Indicative calculation — operational review required', ar: 'حساب استرشادي — يتطلب مراجعة تشغيلية' }],
    costSarM: 0.2,
    costBasis: { en: 'Switching crew and verification', ar: 'فريق التحويل والتحقق' },
    durationHours: [1, 2],
    tieId: 'TIE-133-219',
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-JED-CREW',
    incidentId: 'INC-JED-0812-02',
    kind: 'crew',
    title: { en: 'Cable jointing crew for joint J-14', ar: 'فريق وصل الكابلات للوصلة J-14' },
    measures: [{ en: 'Excavation, joint replacement, cable testing', ar: 'الحفر واستبدال الوصلة واختبار الكابل' }],
    prerequisites: [{ id: 'permit', text: { en: 'Excavation permit', ar: 'تصريح الحفر' } }],
    constraints: [{ en: 'Permit timing may extend duration', ar: 'توقيت التصريح قد يطيل المدة' }],
    costSarM: 0.32,
    costBasis: { en: 'Crew, materials, testing', ar: 'الفريق والمواد والاختبار' },
    durationHours: [5, 8],
    restoresFeederIds: ['FD-133-04'],
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-ABH-CREW2',
    incidentId: 'INC-ABH-0812-03',
    kind: 'crew',
    title: { en: 'Line patrol and repair FD-027-02 (hospital feeder)', ar: 'تفتيش وإصلاح الخط FD-027-02 (مغذي المستشفى)' },
    measures: [{ en: 'Patrol, insulator washing, repair', ar: 'التفتيش وغسل العوازل والإصلاح' }],
    prerequisites: [{ id: 'weather', text: { en: 'Safe working conditions after storm', ar: 'ظروف عمل آمنة بعد العاصفة' } }],
    constraints: [{ en: 'Visibility-dependent', ar: 'يعتمد على الرؤية' }],
    costSarM: 0.18,
    costBasis: { en: 'Line crew and equipment', ar: 'فريق الخطوط والمعدات' },
    durationHours: [3, 6],
    restoresFeederIds: ['FD-027-02'],
    requiresOperationalReview: review,
  },
  {
    id: 'OPT-ABH-T015',
    incidentId: 'INC-ABH-0812-03',
    kind: 'transfer',
    title: { en: 'Prepare load transfer FD-027-03 → Khamis Mushayt 015', ar: 'تحضير نقل حمل FD-027-03 إلى خميس مشيط 015' },
    measures: [{ en: 'Verify tie TIE-027-015 after fault isolation', ar: 'التحقق من الربط TIE-027-015 بعد عزل العطل' }],
    prerequisites: [
      { id: 'tie', text: { en: 'Declared tie TIE-027-015 (9.5 MVA)', ar: 'ربط معلن TIE-027-015 (9.5 م.ف.أ)' } },
      { id: 'headroom', text: { en: 'Receiving transformer headroom within 90% policy limit', ar: 'هامش المحول المستقبل ضمن حد السياسة 90%' } },
    ],
    constraints: [{ en: 'Only valid once the faulted section is isolated', ar: 'صالح فقط بعد عزل الجزء المعطل' }],
    costSarM: 0.15,
    costBasis: { en: 'Switching crew', ar: 'فريق التحويل' },
    durationHours: [1.5, 2.5],
    tieId: 'TIE-027-015',
    requiresOperationalReview: review,
  },
]

const maintenance: MaintenanceRecord[] = [
  { id: 'WO-247-1183', assetId: 'TX-RYD-247-A', atUtc: '2026-07-02T06:00:00Z', status: 'deferred', text: { en: 'Cooling fan group 2 bearing replacement deferred — 41 days overdue', ar: 'تأجيل استبدال محامل مجموعة مراوح التبريد 2 — متأخر 41 يوماً' } },
  { id: 'DGA-247-A-0728', assetId: 'TX-RYD-247-A', atUtc: '2026-07-28T06:30:00Z', status: 'open', text: { en: 'DGA: rising acetylene trend, re-sample recommended within 30 days', ar: 'تحليل الغازات: اتجاه ارتفاع الأسيتيلين، يوصى بإعادة العينة خلال 30 يوماً' } },
  { id: 'WO-247-1201', assetId: 'TX-RYD-247-C', atUtc: '2026-08-10T05:00:00Z', status: 'open', text: { en: 'Planned major maintenance: oil processing stage, scheduled completion 15 Aug', ar: 'صيانة رئيسية مخططة: مرحلة معالجة الزيت، الإنجاز المقرر 15 أغسطس' } },
  { id: 'WO-133-0877', assetId: 'FD-133-04', atUtc: '2025-11-19T08:00:00Z', status: 'closed', text: { en: 'Joint J-14 repaired after previous failure', ar: 'إصلاح الوصلة J-14 بعد عطل سابق' } },
  { id: 'DGA-045-A-0721', assetId: 'TX-HOF-045-A', atUtc: '2026-07-21T07:00:00Z', status: 'open', text: { en: 'DGA caution: elevated ethylene, monitor monthly', ar: 'تحذير تحليل الغازات: ارتفاع الإيثيلين، مراقبة شهرية' } },
]

const alarms: AssetAlarm[] = [
  { id: 'ALM-247-A-0920', assetId: 'TX-RYD-247-A', atUtc: t('09:20'), severity: 'warning', text: { en: 'Cooling fan group 2 failure', ar: 'عطل مجموعة مراوح التبريد 2' } },
  { id: 'ALM-247-A-0930', assetId: 'TX-RYD-247-A', atUtc: t('09:30'), severity: 'alarm', text: { en: 'Top-oil temperature above 90 °C', ar: 'حرارة الزيت العلوي فوق 90 °م' } },
  { id: 'ALM-247-A-1005', assetId: 'TX-RYD-247-A', atUtc: t('10:05'), severity: 'alarm', text: { en: 'Overtemperature trip', ar: 'فصل بسبب ارتفاع الحرارة' } },
  { id: 'ALM-247-B-1035', assetId: 'TX-RYD-247-B', atUtc: t('10:35'), severity: 'alarm', text: { en: 'Top-oil temperature above 90 °C', ar: 'حرارة الزيت العلوي فوق 90 °م' } },
  { id: 'ALM-027-1048', assetId: 'FD-027-02', atUtc: t('10:48'), severity: 'alarm', text: { en: 'Feeder breaker trip', ar: 'فصل قاطع المغذي' } },
]

export const SNAPSHOT: OperationalSnapshot = {
  version: 'OPS-2026.08.12-1430',
  source: { en: 'Local operating snapshot (reference data)', ar: 'لقطة تشغيل محلية (بيانات مرجعية)' },
  defaultClockUtc: t('11:30'),
  replayStartUtc: t('09:00'),
  replayEndUtc: t('12:30'),
  regions,
  stressEvents: [
    {
      id: 'STRESS-RYD-0812',
      regionId: 'riyadh',
      startsAtUtc: t('09:30'),
      demandIncreaseMw: 220,
      capacityReductionMw: 380,
      description: {
        en: 'Regional demand 220 MW above forecast at 47 °C and 380 MW reduction in available regional capacity (upstream generation derating).',
        ar: 'طلب إقليمي أعلى من التوقع بـ 220 ميجاواط عند 47 °م وانخفاض السعة الإقليمية المتاحة بـ 380 ميجاواط (تخفيض توليد).',
      },
    },
  ],
  substations,
  transformers,
  feeders,
  ties,
  customerGroups,
  criticalFacilities,
  incidents,
  interruptions,
  options,
  mobileResources: [
    { id: 'MSS-02', name: { en: 'Mobile substation MSS-02', ar: 'المحطة المتنقلة MSS-02' }, ratingMva: 40, depot: { en: 'Alkharj depot', ar: 'مستودع الخرج' }, available: true, travelHours: 3 },
  ],
  maintenance,
  alarms,
  cities: [
    { name: { en: 'Riyadh', ar: 'الرياض' }, coordinates: [46.716, 24.688], rank: 1 },
    { name: { en: 'Jeddah', ar: 'جدة' }, coordinates: [39.173, 21.543], rank: 1 },
    { name: { en: 'Makkah', ar: 'مكة' }, coordinates: [39.826, 21.389], rank: 1 },
    { name: { en: 'Almadinah', ar: 'المدينة' }, coordinates: [39.61, 24.524], rank: 1 },
    { name: { en: 'Dammam', ar: 'الدمام' }, coordinates: [50.103, 26.392], rank: 1 },
    { name: { en: 'Al Khobar', ar: 'الخبر' }, coordinates: [50.208, 26.217], rank: 2 },
    { name: { en: 'Jubail', ar: 'الجبيل' }, coordinates: [49.661, 27.004], rank: 2 },
    { name: { en: 'Alhufuf', ar: 'الهفوف' }, coordinates: [49.586, 25.364], rank: 2 },
    { name: { en: 'Taif', ar: 'الطائف' }, coordinates: [40.416, 21.27], rank: 2 },
    { name: { en: 'Buraydah', ar: 'بريدة' }, coordinates: [43.975, 26.359], rank: 2 },
    { name: { en: 'Abha', ar: 'أبها' }, coordinates: [42.505, 18.216], rank: 2 },
    { name: { en: 'Tabuk', ar: 'تبوك' }, coordinates: [36.566, 28.383], rank: 2 },
    { name: { en: 'Hail', ar: 'حائل' }, coordinates: [41.69, 27.521], rank: 2 },
    { name: { en: 'Arar', ar: 'عرعر' }, coordinates: [41.038, 30.975], rank: 2 },
    { name: { en: 'Jazan', ar: 'جازان' }, coordinates: [42.551, 16.889], rank: 2 },
    { name: { en: 'Najran', ar: 'نجران' }, coordinates: [44.127, 17.493], rank: 2 },
    { name: { en: 'Sakaka', ar: 'سكاكا' }, coordinates: [40.206, 29.97], rank: 2 },
    { name: { en: 'Yanbu', ar: 'ينبع' }, coordinates: [38.063, 24.089], rank: 2 },
  ],
}
