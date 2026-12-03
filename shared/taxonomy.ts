import type { AppLanguage, CustomSkillEntry } from './types.ts';
import {
  PAKISTAN_CITIES,
  POPULAR_CITIES,
  PROVINCES,
  estimateCityDistanceKm,
  getCitiesByProvince,
  getCityByIdOrName,
  getCityCoords,
  getCityWageMultiplier,
  getLocalizedCityName,
  getProvinceLabel,
  getProvinceMeta,
  haversineKm,
  normalizeCityValue,
  normalizeCustomCityName,
  resolveCityFromTextOrSpeech,
  searchCities,
  type CityEntry,
  type ProvinceId,
  type ProvinceMeta,
} from './cities.ts';

export {
  PAKISTAN_CITIES,
  POPULAR_CITIES,
  PROVINCES,
  estimateCityDistanceKm,
  getCitiesByProvince,
  getCityByIdOrName,
  getCityCoords,
  getCityWageMultiplier,
  getLocalizedCityName,
  getProvinceLabel,
  getProvinceMeta,
  haversineKm,
  normalizeCityValue,
  normalizeCustomCityName,
  resolveCityFromTextOrSpeech,
  searchCities,
};
export type { CityEntry, ProvinceId, ProvinceMeta };

export type SkillId =
  | 'mason'
  | 'painter'
  | 'electrician'
  | 'helper'
  | 'plumber'
  | 'carpenter'
  | 'welder'
  | 'tile_fixer';

export const OTHER_SKILL_CHIP_ID = 'other' as const;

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

export function getSkillLabel(id: SkillId, lang: AppLanguage): string {
  const found = SKILL_TAXONOMY.find((s) => s.id === id);
  if (!found) return id;
  return lang === 'ur' ? `${found.labelUr} (${found.labelRoman})` : found.labelEn;
}

// ================= CUSTOM SKILLS SANITIZATION & NORMALIZATION =================

const CUSTOM_SKILL_OFFENSIVE = [
  'harami',
  'kamina',
  'kutta',
  'bharwa',
  'idiot',
  'stupid',
  'bitch',
  'bastard',
  'fuck',
  'shit',
  'scam',
  'fraud',
  'porn',
  'drugs',
  'weapon',
  'gun',
  'حرامی',
  'بدمعاش',
  'بدتمیز',
  'کمینہ',
];

const CUSTOM_SKILL_PHONE_REGEX = /(?:\+92|0092|92|0)?[\s\-./]*3\d{2}[\s\-./]*\d{3}[\s\-./]*\d{4}|\b\d{7,15}\b/g;
const CUSTOM_SKILL_URL_REGEX = /(?:https?:\/\/|www\.|wa\.me\/|t\.me\/)[^\s]+|\b[a-z0-9\-]+\.(?:com|pk|net|org|io|app)\b/gi;

export function normalizeCustomSkillKey(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function sanitizeCustomSkillInput(
  raw: string,
  existingSkills: SkillId[] = [],
  existingCustomSkills: CustomSkillEntry[] = []
): { ok: true; text: string; normalizedKey: string; id: string } | { ok: false; reasonUr: string; reasonEn: string } {
  const cleaned = (raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(CUSTOM_SKILL_URL_REGEX, ' ')
    .replace(CUSTOM_SKILL_PHONE_REGEX, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[!?~@#$%^*=+|<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();

  if (cleaned.length < 2) {
    return {
      ok: false,
      reasonUr: 'براہ کرم کم از کم 2 حروف کا ہنر لکھیں یا بولیں۔',
      reasonEn: 'Please enter a valid skill name (2 to 40 characters).',
    };
  }

  const lower = cleaned.toLowerCase();
  if (CUSTOM_SKILL_OFFENSIVE.some((kw) => lower.includes(kw))) {
    return {
      ok: false,
      reasonUr: 'براہ کرم مناسب اور پیشہ ورانہ ہنر کا نام لکھیں۔',
      reasonEn: 'Please enter an appropriate skill name.',
    };
  }

  const normalizedKey = normalizeCustomSkillKey(cleaned);
  if (!normalizedKey) {
    return {
      ok: false,
      reasonUr: 'براہ کرم درست الفاظ میں ہنر لکھیں۔',
      reasonEn: 'Please use valid letters for the skill name.',
    };
  }

  // Reject duplicates across selected custom skills (case-insensitive & Urdu/English)
  if (
    existingCustomSkills.some(
      (cs) => cs.normalizedKey === normalizedKey || cs.text.toLowerCase() === lower
    )
  ) {
    return {
      ok: false,
      reasonUr: 'یہ ہنر پہلے سے شامل ہے۔',
      reasonEn: 'This skill is already added.',
    };
  }

  // Reject exact duplicates with already-selected taxonomy skills (both Urdu & English)
  for (const sid of existingSkills) {
    const meta = getSkillMeta(sid);
    const def = SKILL_TAXONOMY.find((s) => s.id === sid);
    const names = [
      meta.id,
      meta.en.toLowerCase(),
      meta.ur,
      meta.labelRoman.toLowerCase(),
      ...(def?.synonyms.map((s) => s.toLowerCase()) || []),
    ];
    if (names.some((n) => n === lower || n === cleaned)) {
      return {
        ok: false,
        reasonUr: `یہ ہنر (${meta.ur}) پہلے سے منتخب ہے۔`,
        reasonEn: `${meta.en} is already selected above.`,
      };
    }
  }

  return {
    ok: true,
    text: cleaned,
    normalizedKey,
    id: `custom_${normalizedKey}`,
  };
}

/**
 * Deterministic fallback mapping for common Pakistani trades not in the core 8 chips
 * (server endpoint /api/skills/normalize enriches this with Gemini when available).
 */
export function heuristicMapCustomSkill(text: string): SkillId | undefined {
  const lower = (text || '').toLowerCase();
  if (/solar|سولر|ups|inverter|ac\b|اے سی|fridge|فرج|motor|موٹر|wire|وائر/.test(lower)) return 'electrician';
  if (/marble|ماربل|granite|گرینائٹ|floor|فرش|ceramic|سیرامک|chip/.test(lower)) return 'tile_fixer';
  if (/plaster|پلستر|cement|سیمنٹ|stone|پتھر|wall|دیوار|waterproof|واٹر پروف|roof/.test(lower)) return 'mason';
  if (/ceiling|سیلنگ|false ceiling|pop|gypsum|جپسم|polish|پالش|varnish|wallpaper/.test(lower)) return 'painter';
  if (/steel|اسٹیل|iron|لوہا|grill|گرل|gate|گیٹ|shutter|sariya|سریا|aluminium|ایلومینیم|glass/.test(lower)) return 'welder';
  if (/pipe|پائپ|boring|بورنگ|tank|ٹینکی|sanitary|سینٹری|gutter|گٹر/.test(lower)) return 'plumber';
  if (/wood|لکڑی|door|دروازہ|cabinet|کیبنٹ|kitchen|کچن|furniture|فرنیچر|shuttering|شٹرنگ/.test(lower)) return 'carpenter';
  if (/clean|صفائی|shift|شفٹنگ|dig|کھدائی|garden|مالی|watchman|چوکیدار|guard|driver/.test(lower)) return 'helper';
  return normalizeSkill(text) || undefined;
}

export function fuzzyCustomSkillSimilarity(a: string, b: string): number {
  const na = normalizeCustomSkillKey(a).replace(/_/g, ' ');
  const nb = normalizeCustomSkillKey(b).replace(/_/g, ' ');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;
  const tokA = new Set(na.split(' ').filter((t) => t.length >= 2));
  const tokB = new Set(nb.split(' ').filter((t) => t.length >= 2));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let overlap = 0;
  for (const t of tokA) {
    if (tokB.has(t)) overlap += 1;
  }
  return overlap / Math.max(tokA.size, tokB.size);
}

export function formatCombinedSkillLabels(
  skills: SkillId[] | undefined,
  customSkills: CustomSkillEntry[] | undefined,
  language: AppLanguage,
  maxItems = 4
): string {
  const baseLabels = (skills || []).map((s) => getSkillLabel(s, language));
  const customLabels = (customSkills || []).map((c) => c.text);
  return [...baseLabels, ...customLabels].slice(0, maxItems).join(' · ');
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
