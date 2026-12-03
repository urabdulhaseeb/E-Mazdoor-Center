import { GoogleGenAI } from '@google/genai';

export const TEXT_MODEL = 'gemini-4-hydrogen';
export const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      if (status === 400 || status === 401 || status === 403 || status === 404) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt - 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Parses common Urdu & Roman Urdu spoken numbers (e.g., "saarhe teen hazaar" -> 3500,
 * "do hazar paanch sau" -> 2500, "3,500", "3500") into safe integers.
 */
export function parseUrduNumber(raw: string): number | null {
  const normalized = raw
    .toLowerCase()
    .replace(/,/g, '')
    .replace(/rs\.?|pkr|rupay|rupees|rupee|روپے/gi, ' ')
    .trim();

  // Direct numeric match first
  const digitMatch = normalized.match(/\b(\d{3,6})\b/);
  if (digitMatch) {
    const n = Number.parseInt(digitMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }

  // Special fractional Urdu idioms
  if (/d[eh]a?i\s*haza+r|dhai\s*haza+r|ڈھائی\s*ہزار/.test(normalized)) return 2500;
  if (/d[ae]r?h\s*haza+r|dedh\s*haza+r|ڈیڑھ\s*ہزار/.test(normalized)) return 1500;

  const baseWords: Record<string, number> = {
    ek: 1, aik: 1, ایک: 1,
    do: 2, دو: 2,
    teen: 3, تین: 3,
    char: 4, chaar: 4, چار: 4,
    panch: 5, paanch: 5, پانچ: 5,
    che: 6, chay: 6, cheh: 6, چھ: 6,
    saat: 7, sat: 7, سات: 7,
    aath: 8, ath: 8, آٹھ: 8,
    nau: 9, no: 9, نو: 9,
    das: 10, دس: 10,
  };

  // "saarhe X hazaar" -> (X + 0.5) * 1000
  const saarheMatch = normalized.match(/(?:saarhe|sarhe|saade|sade|ساڑھے)\s+([a-z\u0600-\u06FF]+)\s+(?:haza+r|ہزار)/);
  if (saarheMatch && baseWords[saarheMatch[1]] !== undefined) {
    return Math.round((baseWords[saarheMatch[1]] + 0.5) * 1000);
  }

  // "X hazaar [Y sau]"
  const hazarMatch = normalized.match(/([a-z\u0600-\u06FF]+)\s+(?:haza+r|ہزار)(?:\s+([a-z\u0600-\u06FF]+)\s+(?:sau|so|سو))?/);
  if (hazarMatch && baseWords[hazarMatch[1]] !== undefined) {
    let total = baseWords[hazarMatch[1]] * 1000;
    if (hazarMatch[2] && baseWords[hazarMatch[2]] !== undefined) {
      total += baseWords[hazarMatch[2]] * 100;
    }
    return total;
  }

  return null;
}

/**
 * Resolves relative Urdu/English date words ("aaj", "kal", "parson", weekdays) to YYYY-MM-DD.
 */
export function resolveRelativeDate(input: string, baseDate = new Date()): string {
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  const d = new Date(baseDate.getTime());
  const format = (dt: Date) => dt.toISOString().slice(0, 10);

  if (/\b(aaj|today)\b|آج/.test(lower)) {
    return format(d);
  }
  if (/\b(kal|tomorrow)\b|کل/.test(lower)) {
    d.setDate(d.getDate() + 1);
    return format(d);
  }
  if (/\b(parson|parso|day after tomorrow)\b|پرسوں/.test(lower)) {
    d.setDate(d.getDate() + 2);
    return format(d);
  }

  const dayMap: Array<[RegExp, number]> = [
    [/sunday|itwar|اتوار/, 0],
    [/monday|peer|somwar|پیر/, 1],
    [/tuesday|mangal|منگل/, 2],
    [/wednesday|budh|بدھ/, 3],
    [/thursday|jumerat|جمعرات/, 4],
    [/friday|juma|jumma|جمعہ/, 5],
    [/saturday|hafta|ہفتہ/, 6],
  ];
  for (const [regex, targetDay] of dayMap) {
    if (regex.test(lower)) {
      const diff = (targetDay - d.getDay() + 7) % 7 || 7;
      d.setDate(d.getDate() + diff);
      return format(d);
    }
  }

  // Default to tomorrow if unparseable
  d.setDate(d.getDate() + 1);
  return format(d);
}
