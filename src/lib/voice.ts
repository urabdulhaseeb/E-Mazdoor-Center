import { auth } from './firebase.ts';
import { apiFetch } from './api.ts';
import type { AppLanguage } from '../../shared/types.ts';

export type VoiceState = 'idle' | 'listening' | 'transcribing' | 'speaking' | 'error';

/**
 * Plays Urdu or English text aloud via Web Speech Synthesis.
 */
export function speakText(
  text: string,
  lang: AppLanguage = 'ur',
  callbacks?: { onStart?: () => void; onEnd?: () => void }
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    callbacks?.onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    if (lang === 'ur') {
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith('ur')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
        voices.find((v) => v.lang.toLowerCase().includes('pk'));
      if (preferred) utterance.voice = preferred;
      utterance.lang = preferred?.lang || 'ur-PK';
      utterance.rate = 0.96;
    } else {
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith('en-pk')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (preferred) utterance.voice = preferred;
      utterance.lang = preferred?.lang || 'en-US';
      utterance.rate = 1.0;
    }
    utterance.onstart = () => callbacks?.onStart?.();
    utterance.onend = () => callbacks?.onEnd?.();
    utterance.onerror = () => callbacks?.onEnd?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    callbacks?.onEnd?.();
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

// ================= URDU / ENGLISH SPOKEN NUMBER & PHONE PARSING =================

const URDU_DIGIT_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeDigits(raw: string): string {
  return raw.replace(/[۰-۹٠-٩]/g, (ch) => URDU_DIGIT_MAP[ch] ?? ch);
}

const SMALL_NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  sifr: 0,
  صفر: 0,
  ek: 1,
  aik: 1,
  one: 1,
  ایک: 1,
  do: 2,
  two: 2,
  دو: 2,
  teen: 3,
  three: 3,
  تین: 3,
  chaar: 4,
  char: 4,
  four: 4,
  چار: 4,
  paanch: 5,
  panch: 5,
  five: 5,
  پانچ: 5,
  chhe: 6,
  che: 6,
  chay: 6,
  six: 6,
  چھ: 6,
  saat: 7,
  sat: 7,
  seven: 7,
  سات: 7,
  aath: 8,
  ath: 8,
  eight: 8,
  آٹھ: 8,
  nau: 9,
  no: 9,
  nine: 9,
  نو: 9,
  das: 10,
  ten: 10,
  دس: 10,
  gyarah: 11,
  eleven: 11,
  گیارہ: 11,
  barah: 12,
  bara: 12,
  twelve: 12,
  بارہ: 12,
  terah: 13,
  thirteen: 13,
  تیرہ: 13,
  chaudah: 14,
  fourteen: 14,
  چودہ: 14,
  pandrah: 15,
  pandra: 15,
  fifteen: 15,
  پندرہ: 15,
  solah: 16,
  sixteen: 16,
  سولہ: 16,
  satrah: 17,
  seventeen: 17,
  سترہ: 17,
  atharah: 18,
  eighteen: 18,
  اٹھارہ: 18,
  unnees: 19,
  nineteen: 19,
  انیس: 19,
  bees: 20,
  twenty: 20,
  بیس: 20,
  pachees: 25,
  پچیس: 25,
  tees: 30,
  thirty: 30,
  تیس: 30,
  chaalees: 40,
  chalis: 40,
  forty: 40,
  چالیس: 40,
  pachaas: 50,
  pachas: 50,
  fifty: 50,
  پچاس: 50,
};

/**
 * Extracts a numeric value from Urdu, Roman Urdu, or English speech (e.g. "saarhe teen hazaar" -> 3500).
 */
export function parseSpokenNumber(raw: string): number | null {
  const normalized = normalizeDigits(raw).trim();
  if (!normalized) return null;

  // Direct numeric match like "3,500" or "2500" or "12"
  const directMatch = normalized.replace(/,/g, '').match(/\d+(?:\.\d+)?/);
  if (directMatch) {
    const val = Number(directMatch[0]);
    if (Number.isFinite(val)) {
      // Handle spoken hybrid like "3 hazaar 500" or "2.5 thousand"
      const lower = normalized.toLowerCase();
      if (val < 100 && /(hazaar|hazar|thousand|ہزار)/.test(lower)) {
        const rest = normalized.replace(directMatch[0], '');
        const secondMatch = rest.replace(/,/g, '').match(/\d+/);
        const extra = secondMatch ? Number(secondMatch[0]) : 0;
        const base = val * 1000;
        if (extra > 0 && extra < 1000) return Math.round(base + extra);
        if (/(paanch sau|panch sau|پانچ سو|500)/.test(lower)) return Math.round(base + 500);
        return Math.round(base);
      }
      if (val < 20 && /(sau|so|hundred|سو)/.test(lower)) {
        return Math.round(val * 100);
      }
      return Math.round(val);
    }
  }

  const lower = normalized.toLowerCase().replace(/[^\w\u0600-\u06FF\s]/g, ' ');
  const tokens = lower.split(/\s+/).filter(Boolean);

  // Common Pakistani wage shortcuts
  if (/(derh|dearh|ڈیڑھ)/.test(lower) && /(hazaar|hazar|ہزار)/.test(lower)) return 1500;
  if (/(dhaai|dhai|ڈھائی)/.test(lower) && /(hazaar|hazar|ہزار)/.test(lower)) return 2500;
  if (/(saarhe|sarhe|saade|sade|ساڑھے)/.test(lower)) {
    for (const tok of tokens) {
      const base = SMALL_NUMBER_WORDS[tok];
      if (base !== undefined && base >= 1 && base <= 20) {
        if (/(hazaar|hazar|thousand|ہزار)/.test(lower)) return Math.round((base + 0.5) * 1000);
        if (/(sau|hundred|سو)/.test(lower)) return Math.round((base + 0.5) * 100);
      }
    }
  }

  let total = 0;
  let current = 0;
  let found = false;

  for (const tok of tokens) {
    if (tok === 'hazaar' || tok === 'hazar' || tok === 'thousand' || tok === 'ہزار') {
      total += (current || 1) * 1000;
      current = 0;
      found = true;
    } else if (tok === 'sau' || tok === 'hundred' || tok === 'سو') {
      current = (current || 1) * 100;
      found = true;
    } else if (SMALL_NUMBER_WORDS[tok] !== undefined) {
      current += SMALL_NUMBER_WORDS[tok];
      found = true;
    }
  }

  return found ? total + current : null;
}

/**
 * Extracts phone digits from spoken digits (Urdu, Roman Urdu, or English).
 */
export function extractSpokenPhone(raw: string): string {
  const normalized = normalizeDigits(raw).toLowerCase();
  const tokens = normalized.replace(/[^\w\u0600-\u06FF\s+]/g, ' ').split(/\s+/).filter(Boolean);
  let out = '';

  for (const tok of tokens) {
    if (/^\+?\d+$/.test(tok)) {
      out += tok;
    } else if (SMALL_NUMBER_WORDS[tok] !== undefined && SMALL_NUMBER_WORDS[tok] <= 9) {
      out += String(SMALL_NUMBER_WORDS[tok]);
    } else if (tok === 'o' || tok === 'oh') {
      out += '0';
    } else if (tok === 'double' || tok === 'ڈبل') {
      // handled simply by repeating next digit if needed; keep fast
    }
  }

  if (!out) {
    out = normalized.replace(/[^\d+]/g, '');
  }
  return out.slice(0, 14);
}

// ================= FAST INLINE VOICE DICTATION (BROWSER STT + GEMINI FALLBACK) =================

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string; confidence: number } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startBrowserRecognition(
  lang: AppLanguage,
  callbacks: {
    onStart?: () => void;
    onInterim?: (text: string) => void;
    onFinal: (text: string, confidence: number) => void;
    onError: (messageUr: string, messageEn: string, denied?: boolean, code?: string) => void;
    onEnd?: () => void;
  }
): { stop: () => void } | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    callbacks.onError(
      'اس براؤزر میں براہ راست آواز دستیاب نہیں۔',
      'Browser speech recognition is unavailable.',
      false,
      'not-supported'
    );
    return null;
  }

  stopSpeaking();

  const rec = new Ctor();
  rec.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let latestTranscript = '';
  let sentFinal = false;

  rec.onstart = () => callbacks.onStart?.();

  rec.onresult = (event) => {
    let interim = '';
    let finalText = '';
    let confidence = 0.9;
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      if (res.isFinal) {
        finalText += res[0].transcript;
        confidence = res[0].confidence || 0.9;
      } else {
        interim += res[0].transcript;
      }
    }
    const combined = (finalText + ' ' + interim).trim();
    if (combined) {
      latestTranscript = combined;
      callbacks.onInterim?.(combined);
    }
    if (finalText.trim()) {
      sentFinal = true;
      callbacks.onFinal(finalText.trim(), confidence);
    }
  };

  rec.onerror = (ev) => {
    if (ev.error === 'not-allowed') {
      callbacks.onError(
        'مائیک کی اجازت نہیں ملی۔ براؤزر میں مائیک آن کریں یا ٹائپ کریں۔',
        'Microphone permission denied. Please enable mic access or type.',
        true,
        ev.error
      );
    } else if (ev.error === 'no-speech') {
      callbacks.onError(
        'آواز سنائی نہیں دی۔ دوبارہ مائیک دبا کر بولیں۔',
        'No speech heard. Tap the mic and speak clearly.',
        false,
        ev.error
      );
    } else if (ev.error === 'aborted') {
      // User intentionally tapped stop — commit any interim text if present
      if (!sentFinal && latestTranscript.trim()) {
        sentFinal = true;
        callbacks.onFinal(latestTranscript.trim(), 0.85);
      }
    } else {
      callbacks.onError(
        'آواز سننے میں دشواری آئی۔ دوبارہ کوشش کریں یا ٹائپ کریں۔',
        `Voice capture issue (${ev.error}). Please retry or type.`,
        false,
        ev.error
      );
    }
  };

  rec.onend = () => {
    if (!sentFinal && latestTranscript.trim()) {
      sentFinal = true;
      callbacks.onFinal(latestTranscript.trim(), 0.85);
    }
    callbacks.onEnd?.();
  };

  try {
    rec.start();
  } catch {
    callbacks.onError(
      'مائیک شروع نہیں ہو سکا۔ براہ کرم ٹائپ کریں۔',
      'Could not start microphone. Please type instead.',
      false,
      'start-failed'
    );
    return null;
  }

  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    },
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read audio'));
    reader.readAsDataURL(blob);
  });
}

function startRecorderFallback(
  lang: AppLanguage,
  fieldHint: string | undefined,
  callbacks: {
    onStart?: () => void;
    onTranscribing?: () => void;
    onFinal: (text: string) => void;
    onError: (messageUr: string, messageEn: string, denied?: boolean) => void;
    onEnd?: () => void;
  }
): { stop: () => void } {
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let autoStopTimer: number | null = null;
  let stopped = false;

  const cleanupStream = () => {
    if (autoStopTimer !== null) {
      window.clearTimeout(autoStopTimer);
      autoStopTimer = null;
    }
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };

  void (async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      callbacks.onError(
        'اس براؤزر میں مائیک ریکارڈنگ دستیاب نہیں، براہ کرم ٹائپ کریں۔',
        'Voice recording is unavailable in this browser. Please type.',
        false
      );
      callbacks.onEnd?.();
      return;
    }

    try {
      stopSpeaking();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopped) {
        cleanupStream();
        callbacks.onEnd?.();
        return;
      }

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        const mimeType = recorder?.mimeType || preferredMime || 'audio/webm';
        cleanupStream();
        if (chunks.length === 0) {
          callbacks.onEnd?.();
          return;
        }
        callbacks.onTranscribing?.();
        try {
          const blob = new Blob(chunks, { type: mimeType });
          const audioBase64 = await blobToBase64(blob);
          const resp = await apiFetch<{ text: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({ audioBase64, mimeType, language: lang, fieldHint }),
          });
          if (resp.text?.trim()) {
            callbacks.onFinal(resp.text.trim());
          } else {
            callbacks.onError(
              'آواز صاف سمجھ نہیں آئی، دوبارہ بولیں۔',
              'Could not clearly hear speech. Please try again.'
            );
          }
        } catch {
          callbacks.onError(
            'آواز پروسیس نہیں ہو سکی، براہ کرم دوبارہ کوشش کریں یا ٹائپ کریں۔',
            'Voice transcription failed. Please retry or type.'
          );
        } finally {
          callbacks.onEnd?.();
        }
      };

      recorder.start();
      callbacks.onStart?.();

      // Auto-stop after 10 seconds so recording stays snappy
      autoStopTimer = window.setTimeout(() => {
        if (recorder && recorder.state === 'recording') {
          recorder.stop();
        }
      }, 10000);
    } catch {
      cleanupStream();
      callbacks.onError(
        'مائیک کی اجازت نہیں ملی۔ براؤزر میں مائیک آن کریں یا ٹائپ کریں۔',
        'Microphone permission denied. Please enable mic access or type.',
        true
      );
      callbacks.onEnd?.();
    }
  })();

  return {
    stop: () => {
      stopped = true;
      if (recorder && recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          cleanupStream();
          callbacks.onEnd?.();
        }
      } else {
        cleanupStream();
      }
    },
  };
}

/**
 * Unified fast voice dictation for inline form fields:
 * 1) Uses instant browser SpeechRecognition with real-time interim streaming into the field.
 * 2) Automatically falls back to MediaRecorder + /api/voice/transcribe (Gemini) when browser STT
 *    is unsupported or fails with a service/network error (for authenticated sessions).
 */
export function startFastVoiceDictation(
  lang: AppLanguage,
  callbacks: {
    fieldHint?: string;
    onStart?: () => void;
    onInterim?: (text: string) => void;
    onTranscribing?: () => void;
    onFinal: (text: string) => void;
    onError: (messageUr: string, messageEn: string, denied?: boolean) => void;
    onEnd?: () => void;
  }
): { stop: () => void } {
  let activeHandle: { stop: () => void } | null = null;
  let switchedToFallback = false;

  const canUseServerFallback = () => Boolean(auth.currentUser);

  if (!isBrowserSpeechRecognitionSupported()) {
    if (canUseServerFallback()) {
      activeHandle = startRecorderFallback(lang, callbacks.fieldHint, callbacks);
      return { stop: () => activeHandle?.stop() };
    }
    callbacks.onError(
      'اس براؤزر میں آواز دستیاب نہیں، براہ کرم ٹائپ کریں۔',
      'Voice input is unavailable in this browser. Please type.'
    );
    callbacks.onEnd?.();
    return { stop: () => {} };
  }

  activeHandle = startBrowserRecognition(lang, {
    onStart: callbacks.onStart,
    onInterim: callbacks.onInterim,
    onFinal: (text) => callbacks.onFinal(text),
    onError: (ur, en, denied, code) => {
      const shouldFallback =
        !denied &&
        canUseServerFallback() &&
        (code === 'service-not-allowed' || code === 'network' || code === 'not-supported' || code === 'start-failed');
      if (shouldFallback && !switchedToFallback) {
        switchedToFallback = true;
        activeHandle = startRecorderFallback(lang, callbacks.fieldHint, callbacks);
        return;
      }
      callbacks.onError(ur, en, denied);
    },
    onEnd: () => {
      if (!switchedToFallback) {
        callbacks.onEnd?.();
      }
    },
  });

  return {
    stop: () => activeHandle?.stop(),
  };
}
