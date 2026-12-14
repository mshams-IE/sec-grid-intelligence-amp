import type { Bilingual } from '../../domain/types'

/**
 * Organisation register: operating region, department, main office and office, with the customers each serves.
 * Feeder and substation counts follow from roughly 2,100 customers per distribution feeder.
 */

type RegisterRow = [region: string, department: string, mainOffice: string, office: string, customers: number]

const REGISTER_ROWS: RegisterRow[] = [
  ["Central", "Riyadh City", "Riyadh North", "Riyadh North", 475400],
  ["Central", "Riyadh City", "Riyadh East", "Riyadh East", 375200],
  ["Central", "Riyadh City", "Riyadh South", "Riyadh South", 591700],
  ["Central", "Riyadh City", "Khurais", "Riyadh Khurais", 655800],
  ["Central", "Riyadh City", "Diriyah", "Riyadh Diriyah", 172900],
  ["Central", "Qassim", "Buraidah", "Buraydah", 259800],
  ["Central", "Qassim", "Buraidah", "Uyun Aljawa", 20200],
  ["Central", "Qassim", "Buraidah", "Alasyah", 11700],
  ["Central", "Qassim", "Buraidah", "Al Shimasiyah", 4100],
  ["Central", "Qassim", "Buraidah", "Qubbah", 5000],
  ["Central", "Qassim", "Buraidah", "Al Qawarah", 3700],
  ["Central", "Qassim", "Unaizah", "Unayzah", 79700],
  ["Central", "Qassim", "AlRas", "Arrass", 54900],
  ["Central", "Qassim", "AlRas", "An Nabhaniyah", 14500],
  ["Central", "Qassim", "AlRas", "Uglat Asugour", 10300],
  ["Central", "Qassim", "AlRas", "Dukhnah", 5300],
  ["Central", "Qassim", "AlRas", "Darryah", 10500],
  ["Central", "Qassim", "Qassim West", "Albukayriyah", 37100],
  ["Central", "Qassim", "Qassim West", "Albadai", 27600],
  ["Central", "Qassim", "Qassim West", "Riyad Alkhabra", 11700],
  ["Central", "Qassim", "Qassim West", "Aldulimiyah", 8600],
  ["Central", "Qassim", "Qassim West", "Alkhabra", 9400],
  ["Central", "Qassim", "Muznab", "Al Midhnab", 18300],
  ["Central", "Qassim", "Muznab", "Alkarma", 7000],
  ["Central", "Kharj", "Kharj", "Alkharj", 151000],
  ["Central", "Kharj", "Wadi Dawaser", "Wadi Ad Dawser", 37100],
  ["Central", "Kharj", "Wadi Dawaser", "Alsulayyl", 17200],
  ["Central", "Kharj", "Layal Aflaj", "Layla Alfilaj", 20100],
  ["Central", "Kharj", "Layal Aflaj", "Alhmir In Alfilj", 2300],
  ["Central", "Kharj", "Layal Aflaj", "Albadi In Alfilj", 4300],
  ["Western", "Jeddah", "Jeddah Middle", "Jeddah", 544400],
  ["Western", "Jeddah", "Jeddah North", "Jeddah North", 298300],
  ["Western", "Jeddah", "Rabiq", "Rabigh", 47200],
  ["Western", "Jeddah", "Rabiq", "Thuwal", 8800],
  ["Western", "Jeddah", "Rabiq", "Sabar", 5800],
  ["Western", "Jeddah", "Rabiq", "Mastoorah", 7000],
  ["Western", "Jeddah", "Jeddah South", "South Jeddah", 306400],
  ["Western", "Makkah", "Makkah North", "Makkah", 413900],
  ["Western", "Makkah", "Khlais", "Khulays", 33300],
  ["Western", "Makkah", "Layth", "Allayth", 34400],
  ["Western", "Makkah", "Makkah North", "Bahrah", 29100],
  ["Western", "Makkah", "Al Jumum", "Aljmum", 36200],
  ["Western", "Makkah", "Khlais", "Alkhamel", 9600],
  ["Western", "Makkah", "Makkah South", "Makkah South", 391000],
  ["Western", "Almadinah", "Almadinah", "Almadinah", 658500],
  ["Western", "Almadinah", "Badr", "Badr", 16700],
  ["Western", "Almadinah", "Yanbu", "Yanbu", 88500],
  ["Western", "Almadinah", "AlUla", "Alula", 25700],
  ["Western", "Almadinah", "Badr", "Alfuraish", 6400],
  ["Western", "Almadinah", "Badr", "Almusayjd", 4500],
  ["Western", "Almadinah", "Badr", "Um Zyan", 1700],
  ["Western", "Almadinah", "Badr", "Alwastah", 1900],
  ["Western", "Almadinah", "Badr", "Alaliya", 800],
  ["Western", "Almadinah", "Badr", "Alfaria", 800],
  ["Western", "Almadinah", "Badr", "Aljadeed", 800],
  ["Eastern", "Dammam", "Dammam", "Ad Dammam", 285500],
  ["Eastern", "Dammam", "Khobar", "Al Khobar", 266800],
  ["Eastern", "Dammam", "Qatif", "Alqatif", 207800],
  ["Eastern", "Dammam", "Dammam", "Ad Dammam West", 204100],
  ["Eastern", "Alhasa", "Hofuf", "Alhufuf", 264100],
  ["Eastern", "Alhasa", "Al Munaizel", "Al Munaizlah", 101400],
  ["Eastern", "Alhasa", "Abqaiq", "Buqiq", 24800],
  ["Eastern", "Alhasa", "Al Munaizel", "Aluyun", 33700],
  ["Eastern", "Northern Region", "Jubail", "Jubail", 119400],
  ["Eastern", "Northern Region", "Hafr AlBatin", "Hafar Albatin", 152200],
  ["Eastern", "Northern Region", "Hafr AlBatin", "Alqaysumah", 13200],
  ["Eastern", "Northern Region", "Nariyah", "An Nuayriyah", 33200],
  ["Eastern", "Northern Region", "Nariyah", "Qaryat Al Ulya", 16900],
  ["Eastern", "Northern Region", "Khafji", "Alkhafji", 35200],
  ["Southern", "Asir", "Abha", "Ahadrufaidah", 51800],
  ["Southern", "Asir", "Abha", "Abha", 155100],
  ["Southern", "Asir", "Khamees", "Khamis Mushayt", 214300],
  ["Southern", "Asir", "Khamees", "Turaib", 28000],
  ["Southern", "Asir", "Sarat Obaid", "Sarat Abidah", 33600],
  ["Southern", "Asir", "Namas", "Balasmar", 18400],
  ["Southern", "Asir", "Tihamah", "Tihama", 99500],
  ["Southern", "Asir", "Bisha", "Tatlith", 15700],
  ["Southern", "Asir", "Sarat Obaid", "Dharan Al Janub", 15200],
  ["Southern", "Asir", "Bisha", "Bishah", 89100],
  ["Southern", "Asir", "Namas", "Sabt Al Alaya", 28900],
  ["Southern", "Asir", "Namas", "An Namas", 32600],
  ["Southern", "Asir", "Tihamah", "Almajardah", 24800],
  ["Southern", "Asir", "Tihamah", "Rijal Alma", 17900],
  ["Southern", "Asir", "Tihamah", "Bariq", 13800],
  ["Southern", "Albaha", "Qunfothah", "Alqunfidhah", 73400],
  ["Southern", "Albaha", "Albaha", "Albaha", 44900],
  ["Southern", "Albaha", "Mandaq", "Almandaq", 17000],
  ["Southern", "Albaha", "Baljarshi", "Biljurashi", 40800],
  ["Southern", "Albaha", "Albaha", "Alqara", 13800],
  ["Southern", "Albaha", "Albaha", "Alaqiq", 20400],
  ["Southern", "Albaha", "Muquwah", "Almukhwah", 32400],
  ["Southern", "Albaha", "Muquwah", "Qlwah", 26600],
  ["Southern", "Albaha", "Qunfothah", "Albriq", 13700],
  ["Southern", "Albaha", "Ardeyateen", "Alaridatain", 40700],
  ["Southern", "Albaha", "Qunfothah", "Sabt Aljarah", 13500],
  ["Central", "Dawadmi", "Dawadmi", "Dawadmi", 61200],
  ["Central", "Dawadmi", "Dawadmi", "Al Quwayiyah", 27400],
  ["Central", "Dawadmi", "Afif", "Afif", 33800],
  ["Central", "Dawadmi", "Rafaee", "Al Rafayaa", 6900],
  ["Central", "Dawadmi", "Rafaee", "Al Bijadiyah", 9800],
  ["Central", "Hail", "Hail", "Hail", 148600],
  ["Central", "Hail", "Shanan", "Al Shinan", 12700],
  ["Central", "Hail", "Baqaa", "Baqaa", 15300],
  ["Central", "Aljouf", "Sakaka", "Sakaka", 96400],
  ["Central", "Aljouf", "Dawmat Jandal", "Dumat Al Jandal", 21900],
  ["Central", "Aljouf", "Tabarjal", "Tabarjal", 18300],
  ["Central", "Aljouf", "Qurayyat", "Al Qurayyat", 58700],
  ["Central", "Northern Frontier", "Arar", "Arar", 83500],
  ["Central", "Northern Frontier", "Arar", "Al Uwayqilah", 7600],
  ["Central", "Northern Frontier", "Rafha", "Rafha", 31200],
  ["Central", "Northern Frontier", "Turaif", "Turaif", 16400],
  ["Western", "Taif", "Taif", "Taif", 247900],
  ["Western", "Taif", "Moiyah", "Al Muwayh", 11800],
  ["Western", "Taif", "Turabah", "Turabah", 19600],
  ["Western", "Taif", "Khurmah", "Al Khurmah", 14300],
  ["Western", "Tabuk", "Tabuk", "Tabuk", 189300],
  ["Western", "Tabuk", "Duba", "Duba", 17600],
  ["Western", "Tabuk", "Umluj", "Umluj", 13900],
  ["Western", "Tabuk", "Tayma", "Tayma", 12400],
  ["Southern", "Jazan", "Jazan", "Jazan", 121700],
  ["Southern", "Jazan", "Sabya", "Sabya", 68300],
  ["Southern", "Jazan", "Abu Arish", "Abu Arish", 59100],
  ["Southern", "Jazan", "Samtah", "Samtah", 36800],
  ["Southern", "Najran", "Najran", "Najran", 142500],
  ["Southern", "Najran", "Sharurah", "Sharurah", 29400],
]

const AR: Record<string, string> = {
  Central: 'الوسطى',
  Western: 'الغربية',
  Eastern: 'الشرقية',
  Southern: 'الجنوبية',
  'Riyadh City': 'مدينة الرياض',
  Kharj: 'الخرج',
  Qassim: 'القصيم',
  Jeddah: 'جدة',
  Makkah: 'مكة المكرمة',
  Almadinah: 'المدينة المنورة',
  Dammam: 'الدمام',
  Alhasa: 'الأحساء',
  'Northern Region': 'المنطقة الشمالية',
  Asir: 'عسير',
  Albaha: 'الباحة',
  Dawadmi: 'الدوادمي',
  Taif: 'الطائف',
  Hail: 'حائل',
  Aljouf: 'الجوف',
  'Northern Frontier': 'الحدود الشمالية',
  Tabuk: 'تبوك',
  Jazan: 'جازان',
  Najran: 'نجران',
  'Riyadh North': 'شمال الرياض',
  'Riyadh South': 'جنوب الرياض',
  'Riyadh East': 'شرق الرياض',
  'Makkah North': 'شمال مكة',
  'Makkah South': 'جنوب مكة',
  'Jeddah North': 'شمال جدة',
  'South Jeddah': 'جنوب جدة',
  Khobar: 'الخبر',
  'Al Khobar': 'الخبر',
  Buraidah: 'بريدة',
  Buraydah: 'بريدة',
  Alhufuf: 'الهفوف',
  Hofuf: 'الهفوف',
  'Ad Dammam': 'الدمام',
  'Al Shimasiyah': 'الشماسية',
  'Al Qawarah': 'القوارة',
  'Al Munaizel': 'المنيزلة',
  'Al Munaizlah': 'المنيزلة',
  Arar: 'عرعر',
  'Al Uwayqilah': 'العويقيلة',
  Rafha: 'رفحاء',
  Turaif: 'طريف',
  Sakaka: 'سكاكا',
  Tabarjal: 'طبرجل',
  'Dumat Al Jandal': 'دومة الجندل',
  'Al Qurayyat': 'القريات',
  'Al Bijadiyah': 'البجادية',
  Afif: 'عفيف',
  'Al Quwayiyah': 'القويعية',
  'Al Shinan': 'الشنان',
  Baqaa: 'بقعاء',
  'Al Muwayh': 'المويه',
  Turabah: 'تربة',
  'Al Khurmah': 'الخرمة',
  Duba: 'ضباء',
  Umluj: 'أملج',
  Tayma: 'تيماء',
  Sabya: 'صبيا',
  'Abu Arish': 'أبو عريش',
  Samtah: 'صامطة',
  Sharurah: 'شرورة',
  Unayzah: 'عنيزة',
  Alkharj: 'الخرج',
  Abha: 'أبها',
  Bisha: 'بيشة',
  Yanbu: 'ينبع',
  AlUla: 'العلا',
  Jubail: 'الجبيل',
  Khafji: 'الخفجي',
  'Hafr AlBatin': 'حفر الباطن',
  Qatif: 'القطيف',
  Abqaiq: 'بقيق',
  Rabigh: 'رابغ',
}

export const placeName = (en: string): Bilingual => ({ en, ar: AR[en] ?? en })

/** Administrative region (ADM1 id in the map geometry) for each department. Departments do not follow provincial borders exactly. */
export const DEPARTMENT_ADM1: Record<string, string> = {
  'Riyadh City': 'riyadh',
  Kharj: 'riyadh',
  Dawadmi: 'riyadh',
  Qassim: 'qassim',
  Hail: 'hail',
  Aljouf: 'jawf',
  'Northern Frontier': 'northern',
  Jeddah: 'makkah',
  Makkah: 'makkah',
  Taif: 'makkah',
  Almadinah: 'madinah',
  Tabuk: 'tabuk',
  Dammam: 'eastern',
  Alhasa: 'eastern',
  'Northern Region': 'eastern',
  Asir: 'asir',
  Albaha: 'bahah',
  Jazan: 'jazan',
  Najran: 'najran',
}

const COASTAL_DEPARTMENTS = new Set(['Dammam', 'Jeddah', 'Northern Region'])
const COASTAL_OFFICES = new Set(['Yanbu', 'Rabigh', 'Jazan', 'Duba', 'Umluj', 'Qunfothah', 'Thuwal'])

export interface OpOffice {
  id: string
  region: string
  department: string
  mainOffice: string
  office: string
  customers: number
  feeders: number
  substations: number
  /** Short code used in substation and feeder identifiers. */
  code: string
  coastal: boolean
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const codes = new Set<string>()
function codeFor(name: string) {
  const letters = name.replace(/^(Al|Ad|As|Ar)\s+/i, '').replace(/[^A-Za-z]/g, '').toUpperCase()
  let c = letters.slice(0, 3)
  for (let i = 3; codes.has(c) && i < letters.length; i++) c = letters.slice(0, 2) + letters[i]
  for (let n = 2; codes.has(c); n++) c = letters.slice(0, 2) + n
  codes.add(c)
  return c
}

export const OFFICES: OpOffice[] = REGISTER_ROWS.map(([region, department, mainOffice, office, customers]) => {
  const feeders = Math.max(2, Math.round(customers / 2100))
  return {
    id: slug(`${department}-${office}`),
    region,
    department,
    mainOffice,
    office,
    customers,
    feeders,
    substations: Math.max(1, Math.round(feeders / 11)),
    code: codeFor(office),
    coastal: COASTAL_DEPARTMENTS.has(department) || COASTAL_OFFICES.has(office),
  }
})

export const OFFICE_BY_ID = new Map(OFFICES.map((o) => [o.id, o]))
export const officeByName = (office: string) => OFFICES.find((o) => o.office === office)
export const REGIONS = [...new Set(OFFICES.map((o) => o.region))]
export const DEPARTMENTS = [...new Set(OFFICES.map((o) => o.department))]
export const MAIN_OFFICES = [...new Set(OFFICES.map((o) => o.mainOffice))]
export const TOTAL_CUSTOMERS = OFFICES.reduce((s, o) => s + o.customers, 0)
