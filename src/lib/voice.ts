import { auth } from './firebase.ts';
import type { AppLanguage } from '../../shared/types.ts';

export type VoiceState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';

/**
 * Plays Urdu or English instructions aloud via Web Speech Synthesis.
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
      utterance.rate = 0.95;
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

// ================= BROWSER SPEECH RECOGNITION FALLBACK =================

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
    onError: (messageUr: string, messageEn: string, denied?: boolean) => void;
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
      'اس براؤزر میں آواز کی سہولت دستیاب نہیں، براہ کرم نیچے ٹائپ کریں یا بٹن استعمال کریں۔',
      'Browser speech recognition is unavailable. Please type or use tap buttons below.'
    );
    return null;
  }

  const rec = new Ctor();
  rec.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let receivedFinal = false;

  rec.onstart = () => callbacks.onStart?.();

  rec.onresult = (event) => {
    let interim = '';
    let finalText = '';
    let confidence = 0.85;
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      if (res.isFinal) {
        finalText += res[0].transcript;
        confidence = res[0].confidence || 0.85;
      } else {
        interim += res[0].transcript;
      }
    }
    if (interim) callbacks.onInterim?.(interim.trim());
    if (finalText.trim()) {
      receivedFinal = true;
      callbacks.onFinal(finalText.trim(), confidence);
    }
  };

  rec.onerror = (ev) => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      callbacks.onError(
        'مائیک کی اجازت نہیں ملی۔ براہ کرم براؤزر سیٹنگ میں مائیک آن کریں یا نیچے بٹن سے کام جاری رکھیں۔',
        'Microphone permission denied. Please enable mic access or use the tap/text fallback below.',
        true
      );
    } else if (ev.error === 'no-speech') {
      callbacks.onError(
        'آواز سنائی نہیں دی۔ براہ کرم مائیک دبا کر دوبارہ بولیں۔',
        'No speech heard. Please tap the mic and speak clearly.'
      );
    } else {
      callbacks.onError(
        'آواز سننے میں دشواری آئی۔ براہ کرم دوبارہ بولیں یا نیچے لکھیں۔',
        `Voice capture issue (${ev.error}). Please retry or type below.`
      );
    }
  };

  rec.onend = () => {
    if (!receivedFinal) {
      callbacks.onEnd?.();
    } else {
      callbacks.onEnd?.();
    }
  };

  try {
    rec.start();
  } catch {
    callbacks.onError(
      'مائیک شروع نہیں ہو سکا۔ نیچے ٹائپ کر کے بھیجیں۔',
      'Could not start microphone. Please use the text box below.'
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

// ================= GEMINI LIVE API WEBSOCKET CLIENT (16kHz IN / 24kHz OUT) =================

function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pcm24kBase64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

export interface LiveSessionCallbacks {
  onStateChange: (state: VoiceState) => void;
  onUserTranscript: (text: string) => void;
  onAgentTranscript: (text: string) => void;
  onFallbackNeeded: (reason: string) => void;
}

export class GeminiLiveVoiceClient {
  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private nextStartTime = 0;
  private closed = false;

  async start(
    mode: 'onboarding' | 'job_intake' | 'negotiation' | 'trust',
    contextPrompt: string,
    callbacks: LiveSessionCallbacks
  ): Promise<boolean> {
    this.closed = false;
    callbacks.onStateChange('connecting');

    const user = auth.currentUser;
    if (!user) {
      callbacks.onFallbackNeeded('Not signed in');
      return false;
    }

    let token = '';
    try {
      token = await user.getIdToken(true);
    } catch {
      callbacks.onFallbackNeeded('Token unavailable');
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      callbacks.onFallbackNeeded('Microphone permission denied');
      return false;
    }

    return new Promise<boolean>((resolve) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live`);
      this.ws = ws;
      let resolved = false;

      const timeout = window.setTimeout(() => {
        if (!resolved) {
          resolved = true;
          this.stop();
          callbacks.onFallbackNeeded('Live voice timeout');
          resolve(false);
        }
      }, 6500);

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'init', token, mode, contextPrompt }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            text?: string;
            data?: string;
            error?: string;
            fallbackRecommended?: boolean;
          };
          if (msg.type === 'ready') {
            window.clearTimeout(timeout);
            if (!resolved) {
              resolved = true;
              this.beginAudioCapture();
              callbacks.onStateChange('listening');
              resolve(true);
            }
          } else if (msg.type === 'input_transcript' && msg.text) {
            callbacks.onUserTranscript(msg.text);
          } else if (msg.type === 'output_transcript' && msg.text) {
            callbacks.onAgentTranscript(msg.text);
          } else if (msg.type === 'audio' && msg.data) {
            callbacks.onStateChange('speaking');
            this.playOutputChunk(msg.data);
          } else if (msg.type === 'turn_complete') {
            callbacks.onStateChange('listening');
          } else if (msg.type === 'interrupted') {
            this.nextStartTime = 0;
          } else if (msg.type === 'error') {
            window.clearTimeout(timeout);
            this.stop();
            callbacks.onFallbackNeeded(msg.error || 'Live API unavailable');
            if (!resolved) {
              resolved = true;
              resolve(false);
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        this.stop();
        callbacks.onFallbackNeeded('Live WebSocket error');
        if (!resolved) {
          resolved = true;
          resolve(false);
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timeout);
        if (!this.closed && !resolved) {
          resolved = true;
          callbacks.onFallbackNeeded('Live connection closed');
          resolve(false);
        }
      };
    });
  }

  private beginAudioCapture() {
    if (!this.stream || !this.ws) return;
    this.inputCtx = new AudioContext({ sampleRate: 16000 });
    this.outputCtx = new AudioContext({ sampleRate: 24000 });
    const source = this.inputCtx.createMediaStreamSource(this.stream);
    this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
    source.connect(this.processor);
    this.processor.connect(this.inputCtx.destination);
    this.processor.onaudioprocess = (e) => {
      if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const pcmBase64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
      this.ws.send(JSON.stringify({ type: 'audio', data: pcmBase64 }));
    };
  }

  private playOutputChunk(base64Pcm: string) {
    if (!this.outputCtx) return;
    const samples = pcm24kBase64ToFloat32(base64Pcm);
    const buffer = this.outputCtx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);
    const source = this.outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputCtx.destination);
    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now) {
      this.nextStartTime = now + 0.04;
    }
    source.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;
  }

  stop() {
    this.closed = true;
    try {
      this.processor?.disconnect();
    } catch {
      // ignore
    }
    this.processor = null;
    try {
      this.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    this.stream = null;
    try {
      void this.inputCtx?.close();
    } catch {
      // ignore
    }
    try {
      void this.outputCtx?.close();
    } catch {
      // ignore
    }
    this.inputCtx = null;
    this.outputCtx = null;
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }
}
