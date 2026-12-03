export type SkillId =
  | 'mason'
  | 'painter'
  | 'electrician'
  | 'helper'
  | 'plumber'
  | 'carpenter'
  | 'welder'
  | 'tile_fixer';

export interface SkillDefinition {
  id: SkillId;
  labelUr: string;
  labelRoman: string;
  labelEn: string;
  synonyms: string[];
  typicalWageMin: number;
  typicalWageMax: number;
}

export const SKILL_TAXONOMY: SkillDefinition[] = [
  {
    id: 'mason',
    labelUr: 'راج مستری',
    labelRoman: 'Rajmistri',
    labelEn: 'Mason',
    synonyms: ['rajmistri', 'raj mistri', 'mistri', 'mason', 'راج مستری', 'مستری', 'chunaai', 'bricklayer', 'plaster'],
    typicalWageMin: 2500,
    typicalWageMax: 4500,
  },
  {
    id: 'painter',
    labelUr: 'رنگ ساز / پینٹر',
    labelRoman: 'Painter / Rang-saaz',
    labelEn: 'Painter',
    synonyms: ['painter', 'rang saaz', 'rang-saaz', 'rangsaaz', 'رنگ ساز', 'پینٹر', 'paint', 'distemper', 'putty'],
    typicalWageMin: 2000,
    typicalWageMax: 3800,
  },
  {
    id: 'electrician',
    labelUr: 'بجلی والا / الیکٹریشن',
    labelRoman: 'Bijli wala / Electrician',
    labelEn: 'Electrician',
    synonyms: ['electrician', 'bijli wala', 'bijliwala', 'bijli', 'بجلی والا', 'الیکٹریشن', 'wiring', 'wireman'],
    typicalWageMin: 2500,
    typicalWageMax: 4500,
  },
  {
    id: 'helper',
    labelUr: 'مزدور / ہیلپر / لوڈر',
    labelRoman: 'Mazdoor / Helper / Loader',
    labelEn: 'Helper / Loader',
    synonyms: ['mazdoor', 'helper', 'loader', 'labour', 'labor', 'مزدور', 'ہیلپر', 'لوڈر', 'beldar', 'daily wage', 'saathi'],
    typicalWageMin: 1500,
    typicalWageMax: 2500,
  },
  {
    id: 'plumber',
    labelUr: 'پلمبر / نلکا والا',
    labelRoman: 'Plumber / Nalka wala',
    labelEn: 'Plumber',
    synonyms: ['plumber', 'nalka wala', 'nalkawala', 'pipe fitter', 'پلمبر', 'نلکا والا', 'sanitary'],
    typicalWageMin: 2400,
    typicalWageMax: 4200,
  },
  {
    id: 'carpenter',
    labelUr: 'بڑھئی / کارپینٹر',
    labelRoman: 'Barhai / Carpenter',
    labelEn: 'Carpenter',
    synonyms: ['carpenter', 'barhai', 'tarkhan', 'lakri wala', 'بڑھئی', 'کارپینٹر', 'ترکھان', 'woodwork', 'shuttering'],
    typicalWageMin: 2500,
    typicalWageMax: 4500,
  },
  {
    id: 'welder',
    labelUr: 'ویلڈر',
    labelRoman: 'Welder',
    labelEn: 'Welder',
    synonyms: ['welder', 'welding', 'loha wala', 'ویلڈر', 'steel fixer', 'sariya'],
    typicalWageMin: 2400,
    typicalWageMax: 4000,
  },
  {
    id: 'tile_fixer',
    labelUr: 'ٹائل فکسر / ماربل مستری',
    labelRoman: 'Tile Fixer / Marble Mistri',
    labelEn: 'Tile & Marble Fixer',
    synonyms: ['tile', 'tile fixer', 'marble', 'marble mistri', 'ٹائل فکسر', 'ماربل مستری', 'granite'],
    typicalWageMin: 2800,
    typicalWageMax: 4800,
  },
];

export const SKILLS = SKILL_TAXONOMY;
export const VALID_SKILL_IDS: SkillId[] = SKILL_TAXONOMY.map((s) => s.id);

export function getSkillMeta(id: SkillId): {
  id: SkillId;
  ur: string;
  en: string;
  labelUr: string;
  labelEn: string;
  labelRoman: string;
} {
  const found = SKILL_TAXONOMY.find((s) => s.id === id) || SKILL_TAXONOMY[0];
  return {
    id: found.id,
    ur: found.labelUr,
    en: found.labelEn,
    labelUr: found.labelUr,
    labelEn: found.labelEn,
    labelRoman: found.labelRoman,
  };
}

export function normalizeSkill(raw: string): SkillId | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  for (const skill of SKILL_TAXONOMY) {
    if (skill.id === cleaned) return skill.id;
    if (skill.labelEn.toLowerCase() === cleaned) return skill.id;
    if (skill.labelRoman.toLowerCase() === cleaned) return skill.id;
    if (skill.labelUr === raw.trim()) return skill.id;
    if (skill.synonyms.some((syn) => cleaned.includes(syn.toLowerCase()) || syn.toLowerCase().includes(cleaned))) {
      return skill.id;
    }
  }
  return null;
}

export function getSkillLabel(id: SkillId, lang: 'ur' | 'en'): string {
  const found = SKILL_TAXONOMY.find((s) => s.id === id);
  if (!found) return id;
  return lang === 'ur' ? `${found.labelUr} (${found.labelRoman})` : found.labelEn;
}

export interface AreaLocation {
  city: 'Karachi' | 'Lahore';
  area: string;
  areaUr: string;
  lat: number;
  lng: number;
}

export const PAKISTAN_AREAS: AreaLocation[] = [
  // Karachi
  { city: 'Karachi', area: 'Gulshan-e-Iqbal', areaUr: 'گلشن اقبال', lat: 24.918, lng: 67.097 },
  { city: 'Karachi', area: 'Gulistan-e-Johar', areaUr: 'گلستان جوہر', lat: 24.9204, lng: 67.1344 },
  { city: 'Karachi', area: 'North Nazimabad', areaUr: 'نارتھ ناظم آباد', lat: 24.9372, lng: 67.0423 },
  { city: 'Karachi', area: 'Korangi', areaUr: 'کورنگی', lat: 24.8355, lng: 67.1319 },
  { city: 'Karachi', area: 'PECHS', areaUr: 'پی ای سی ایچ ایس', lat: 24.8719, lng: 67.0593 },
  { city: 'Karachi', area: 'Clifton', areaUr: 'کلفٹن', lat: 24.8138, lng: 67.03 },
  { city: 'Karachi', area: 'DHA Karachi', areaUr: 'ڈی ایچ اے کراچی', lat: 24.8048, lng: 67.0643 },
  { city: 'Karachi', area: 'Saddar', areaUr: 'صدر', lat: 24.8607, lng: 67.0291 },
  { city: 'Karachi', area: 'Malir', areaUr: 'ملیر', lat: 24.8937, lng: 67.1965 },
  { city: 'Karachi', area: 'Orangi Town', areaUr: 'اورنگی ٹاؤن', lat: 24.9462, lng: 66.9896 },
  { city: 'Karachi', area: 'Lyari', areaUr: 'لیاری', lat: 24.8716, lng: 66.9999 },
  // Lahore
  { city: 'Lahore', area: 'Gulberg', areaUr: 'گلبرگ', lat: 31.5112, lng: 74.3514 },
  { city: 'Lahore', area: 'DHA Lahore', areaUr: 'ڈی ایچ اے لاہور', lat: 31.4724, lng: 74.4071 },
  { city: 'Lahore', area: 'Model Town', areaUr: 'ماڈل ٹاؤن', lat: 31.4839, lng: 74.3257 },
  { city: 'Lahore', area: 'Johar Town', areaUr: 'جوہر ٹاؤن', lat: 31.4697, lng: 74.2728 },
  { city: 'Lahore', area: 'Bahria Town', areaUr: 'بحریہ ٹاؤن', lat: 31.3676, lng: 74.1806 },
  { city: 'Lahore', area: 'Wapda Town', areaUr: 'واپڈا ٹاؤن', lat: 31.4316, lng: 74.2647 },
  { city: 'Lahore', area: 'Shahdara', areaUr: 'شاہدرہ', lat: 31.622, lng: 74.2896 },
  { city: 'Lahore', area: 'Samanabad', areaUr: 'سمن آباد', lat: 31.5396, lng: 74.3033 },
  { city: 'Lahore', area: 'Iqbal Town', areaUr: 'علامہ اقبال ٹاؤن', lat: 31.5126, lng: 74.2845 },
];

export const CITIES: Array<'Karachi' | 'Lahore'> = ['Karachi', 'Lahore'];

export function normalizeCity(raw: string): 'Karachi' | 'Lahore' {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('lahore') || lower.includes('لاہور') || lower.includes('lhr')) {
    return 'Lahore';
  }
  return 'Karachi';
}

export function normalizeArea(rawArea: string, city?: string): AreaLocation {
  const cleaned = rawArea.trim().toLowerCase();
  const exact = PAKISTAN_AREAS.find(
    (a) =>
      a.area.toLowerCase() === cleaned ||
      a.areaUr === rawArea.trim() ||
      a.area.toLowerCase().includes(cleaned) ||
      cleaned.includes(a.area.toLowerCase())
  );
  if (exact) return exact;
  const targetCity = city ? normalizeCity(city) : 'Karachi';
  return PAKISTAN_AREAS.find((a) => a.city === targetCity) || PAKISTAN_AREAS[0];
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 10) / 10;
}

export function estimateDistanceKm(areaA: string, cityA: string, areaB: string, cityB: string): number {
  const locA = normalizeArea(areaA, cityA);
  const locB = normalizeArea(areaB, cityB);
  if (locA.area === locB.area && locA.city === locB.city) return 1.0;
  return haversineKm(locA, locB);
}

export function normalizePakistanPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('03')) {
    return `+92${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('923')) {
    return `+${digits}`;
  }
  if (digits.length === 10 && digits.startsWith('3')) {
    return `+92${digits}`;
  }
  if (digits.length >= 10 && digits.length <= 13) {
    return digits.startsWith('92') ? `+${digits}` : `+92${digits.replace(/^0+/, '')}`;
  }
  return null;
}

export function buildSyntheticEmail(normalizedPhone: string, role: 'worker' | 'contractor'): string {
  const digits = normalizedPhone.replace(/\D/g, '');
  return `${digits}@${role}.emazdoor.app`;
}

export function padWorkerPin(pin: string): string {
  return `EMZ#${pin.trim()}!pk92`;
}
