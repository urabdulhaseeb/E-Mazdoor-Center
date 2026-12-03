import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, PhoneCall, PhoneOff, Send, Square, Volume2 } from 'lucide-react';
import {
  GeminiLiveVoiceClient,
  isBrowserSpeechRecognitionSupported,
  speakText,
  startBrowserRecognition,
  stopSpeaking,
  type VoiceState,
} from '../lib/voice.ts';
import type { AppLanguage } from '../../shared/types.ts';
import { t } from '../../shared/i18n.ts';
import { SpeakButton } from './SpeakButton.tsx';
import { Soundbars, triggerHaptic } from './ui/DesignSystem.tsx';

export interface TranscriptLine {
  id: string;
  speaker: 'user' | 'agent';
  textUr: string;
  textEn?: string;
}

interface VoiceConsoleProps {
  mode: 'onboarding' | 'job_intake' | 'negotiation' | 'trust';
  language: AppLanguage;
  promptUr: string;
  promptEn: string;
  transcripts: TranscriptLine[];
  busy?: boolean;
  quickReplies?: Array<{ labelUr: string; labelEn: string; text: string }>;
  contextPrompt?: string;
  onUtterance: (text: string) => Promise<void> | void;
  autoSpeakLatest?: boolean;
  variant?: 'light' | 'dark';
  onOpenFallback?: () => void;
}

export const VoiceConsole: React.FC<VoiceConsoleProps> = ({
  mode,
  language,
  promptUr,
  promptEn,
  transcripts,
  busy = false,
  quickReplies = [],
  contextPrompt = '',
  onUtterance,
  autoSpeakLatest = true,
  variant = 'light',
  onOpenFallback,
}) => {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [liveMode, setLiveMode] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [showTextFallback, setShowTextFallback] = useState(false);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState(0);

  const recRef = useRef<{ stop: () => void } | null>(null);
  const liveClientRef = useRef<GeminiLiveVoiceClient | null>(null);
  const lastSpokenIdRef = useRef<string>('');
  const textInputRef = useRef<HTMLInputElement | null>(null);

  const isDark = variant === 'dark';

  // Auto-speak the latest agent reply when not in Live Audio mode (exact original behavior)
  useEffect(() => {
    if (!autoSpeakLatest || liveMode || transcripts.length === 0) return;
    const latest = transcripts[transcripts.length - 1];
    if (latest.speaker === 'agent' && latest.id !== lastSpokenIdRef.current) {
      lastSpokenIdRef.current = latest.id;
      const toRead = language === 'ur' ? latest.textUr : latest.textEn || latest.textUr;
      speakText(toRead, language, {
        onStart: () => setVoiceState('speaking'),
        onEnd: () => setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev)),
      });
    }
  }, [transcripts, language, autoSpeakLatest, liveMode]);

  useEffect(() => {
    return () => {
      recRef.current?.stop();
      liveClientRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  const activePrompt = language === 'ur' ? promptUr : promptEn;
  const promptSentences = activePrompt
    .split(/(?<=[.!?؟۔])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Subtle sentence highlight progression while agent is speaking
  useEffect(() => {
    if (voiceState !== 'speaking' || promptSentences.length <= 1) {
      setActiveSentenceIdx(0);
      return;
    }
    setActiveSentenceIdx(0);
    const stepMs = Math.max(1800, Math.round((activePrompt.length * 55) / promptSentences.length));
    const timer = window.setInterval(() => {
      setActiveSentenceIdx((i) => (i + 1 < promptSentences.length ? i + 1 : i));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [voiceState, activePrompt, promptSentences.length]);

  const handleBrowserMicToggle = () => {
    setVoiceError('');
    if (voiceState === 'listening') {
      triggerHaptic(14);
      recRef.current?.stop();
      setVoiceState('idle');
      return;
    }

    triggerHaptic(22);
    stopSpeaking();
    setInterimText('');

    if (!isBrowserSpeechRecognitionSupported()) {
      setVoiceError(
        language === 'ur'
          ? 'آپ کے براؤزر میں آواز کی سہولت دستیاب نہیں۔ براہ کرم نیچے لکھ کر بھیجیں یا بٹن دبائیں۔'
          : 'Speech recognition is unavailable in this browser. Please type or use buttons instead.'
      );
      return;
    }

    recRef.current = startBrowserRecognition(language, {
      onStart: () => {
        setVoiceState('listening');
      },
      onInterim: (text) => setInterimText(text),
      onFinal: async (finalText, confidence) => {
        setInterimText('');
        setVoiceState('thinking');
        if (confidence > 0 && confidence < 0.35 && finalText.length < 3) {
          setVoiceError(
            language === 'ur'
              ? 'شور کی وجہ سے آواز صاف نہیں آئی، براہ کرم دوبارہ بولیں یا لکھیں۔'
              : 'Low audio clarity due to background noise. Please repeat or type instead.'
          );
          setVoiceState('idle');
          return;
        }
        try {
          await onUtterance(finalText);
        } finally {
          setVoiceState('idle');
        }
      },
      onError: (ur, en) => {
        setVoiceError(language === 'ur' ? ur : en);
        setVoiceState('idle');
      },
      onEnd: () => {
        setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
      },
    });
  };

  const handleToggleGeminiLive = async () => {
    triggerHaptic(18);
    setVoiceError('');
    if (liveMode) {
      liveClientRef.current?.stop();
      liveClientRef.current = null;
      setLiveMode(false);
      setVoiceState('idle');
      return;
    }

    stopSpeaking();
    const client = new GeminiLiveVoiceClient();
    liveClientRef.current = client;

    const ok = await client.start(mode, contextPrompt || promptEn, {
      onStateChange: (st) => setVoiceState(st),
      onUserTranscript: (text) => {
        if (text.trim().length > 1) {
          setInterimText(text);
          void onUtterance(text);
        }
      },
      onAgentTranscript: (text) => {
        setInterimText(text);
      },
      onFallbackNeeded: (reason) => {
        setLiveMode(false);
        setVoiceState('idle');
        setVoiceError(
          language === 'ur'
            ? `لائیو آڈیو دستیاب نہیں (${reason}) — اب نیچے والا مائیک بٹن استعمال کریں۔`
            : `Gemini Live unavailable (${reason}) — switched to standard voice + TTS mode.`
        );
      },
    });
    if (ok) {
      setLiveMode(true);
    }
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text || busy) return;
    setTypedInput('');
    setVoiceError('');
    await onUtterance(text);
  };

  const openTypeInstead = () => {
    setShowTextFallback(true);
    setTimeout(() => textInputRef.current?.focus(), 60);
  };

  const effectiveState: VoiceState = busy ? 'thinking' : voiceState;

  const stateLabel =
    effectiveState === 'listening'
      ? language === 'ur'
        ? 'سن رہا ہوں...'
        : 'Listening...'
      : effectiveState === 'thinking'
        ? language === 'ur'
          ? 'سوچ رہا ہوں...'
          : 'Thinking...'
        : effectiveState === 'speaking'
          ? language === 'ur'
            ? 'ایجنٹ بول رہا ہے...'
            : 'Agent speaking...'
          : effectiveState === 'connecting'
            ? language === 'ur'
              ? 'رابطہ ہو رہا ہے...'
              : 'Connecting live voice...'
            : language === 'ur'
              ? 'بولنے کے لیے مائیک دبائیں'
              : 'Tap mic to speak';

  return (
    <div className="space-y-4">
      {/* Screen reader status live region */}
      <span className="sr-only" aria-live="polite">
        {stateLabel}
      </span>

      {/* AGENT SPEAKING / PROMPT CARD */}
      <div
        className={`rounded-[20px] p-5 space-y-3 transition-all animate-card-in ${
          isDark
            ? 'bg-white/8 border border-white/10 text-white'
            : 'bg-white text-[#292D3A]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-h-[28px]">
            {effectiveState === 'speaking' ? (
              <Soundbars mode="speaking" tone={isDark ? 'mint' : 'ocean'} size="sm" />
            ) : effectiveState === 'thinking' ? (
              <Soundbars mode="thinking" tone={isDark ? 'mint' : 'ocean'} size="sm" />
            ) : (
              <Soundbars mode="idle" tone={isDark ? 'mint' : 'ocean'} size="sm" />
            )}
            <span
              className={`type-caption font-medium ${
                isDark ? 'text-white/75' : 'text-[#292D3A]/65'
              }`}
            >
              {stateLabel}
            </span>
          </div>
          <SpeakButton text={activePrompt} language={language} compact onDark={isDark} />
        </div>

        <p
          className={`type-heading urdu-primary ${
            language === 'ur' ? 'text-right' : 'text-left'
          } ${isDark ? 'text-white' : 'text-[#292D3A]'}`}
        >
          {promptSentences.length > 1
            ? promptSentences.map((sentence, idx) => (
                <span
                  key={idx}
                  className={
                    effectiveState === 'speaking' && idx === activeSentenceIdx
                      ? isDark
                        ? 'bg-[#5DF9C0] text-[#292D3A] px-1.5 rounded-[8px] transition-colors'
                        : 'bg-[#3B1EFF]/10 text-[#3B1EFF] px-1.5 rounded-[8px] transition-colors'
                      : 'transition-colors'
                  }
                >
                  {sentence}{' '}
                </span>
              ))
            : activePrompt}
        </p>
      </div>

      {/* LIVE TRANSCRIPT AREA (shown prominently while listening / interim speech) */}
      {interimText && (
        <div
          className={`rounded-[20px] p-5 animate-card-in ${
            isDark ? 'bg-white/10 text-white' : 'bg-white text-[#292D3A]'
          }`}
        >
          <div className={`type-caption mb-1 ${isDark ? 'text-[#5DF9C0]' : 'text-[#3B1EFF]'}`}>
            {language === 'ur' ? 'آپ بول رہے ہیں' : 'Live transcript'}
          </div>
          <p className={`type-body ${language === 'ur' ? 'text-right' : 'text-left'}`}>
            {interimText}
          </p>
        </div>
      )}

      {/* VOICE ERROR / NO MIC PERMISSION: Charcoal Card + Big "Type instead" CTA */}
      {voiceError && (
        <div
          role="alert"
          className="rounded-[20px] bg-[#292D3A] text-white p-5 space-y-4 border border-white/10 animate-card-in"
        >
          <p className="type-body text-white">{voiceError}</p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={openTypeInstead}
              className="flex-1 min-h-[56px] px-5 rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <Keyboard className="w-5 h-5" strokeWidth={2} />
              <span>{language === 'ur' ? 'لکھ کر بتائیں' : 'Type instead'}</span>
            </button>
            {onOpenFallback && (
              <button
                type="button"
                onClick={onOpenFallback}
                className="min-h-[56px] px-5 rounded-[16px] bg-white/12 text-white type-body font-medium active:scale-[0.98] transition-transform"
              >
                {language === 'ur' ? 'بٹن فارم کھولیں' : 'Open tap form'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* HERO 96px MICROPHONE SECTION */}
      <div
        className={`rounded-[20px] px-5 py-6 flex flex-col items-center gap-4 ${
          isDark ? 'bg-transparent' : 'bg-white'
        }`}
      >
        {/* Live waveform above mic when listening or thinking */}
        <div className="h-11 flex items-center justify-center">
          {effectiveState === 'listening' ? (
            <Soundbars mode="listening" tone={isDark ? 'mint' : 'ocean'} size="lg" />
          ) : effectiveState === 'thinking' ? (
            <div className="flex flex-col items-center gap-1.5">
              <Soundbars mode="thinking" tone={isDark ? 'mint' : 'ocean'} size="md" />
              <span className={`type-caption font-medium ${isDark ? 'text-white/80' : 'text-[#292D3A]/65'}`}>
                {language === 'ur' ? 'سوچ رہا ہوں...' : 'Thinking...'}
              </span>
            </div>
          ) : (
            <Soundbars mode="idle" tone={isDark ? 'white' : 'charcoal'} size="sm" className="opacity-30" />
          )}
        </div>

        {/* 96px Circular Mic Hero */}
        <div className="relative flex items-center justify-center">
          {effectiveState === 'listening' && (
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full bg-[#5DF9C0] animate-mic-ring pointer-events-none"
            />
          )}
          <button
            type="button"
            disabled={busy || liveMode}
            onClick={handleBrowserMicToggle}
            aria-label={
              effectiveState === 'listening'
                ? language === 'ur'
                  ? 'سننا روکیں'
                  : 'Stop listening'
                : language === 'ur'
                  ? 'بولیے'
                  : 'Speak'
            }
            aria-pressed={effectiveState === 'listening'}
            className={`relative z-10 w-24 h-24 rounded-full flex items-center justify-center active:scale-[0.96] transition-all disabled:opacity-50 ${
              effectiveState === 'listening'
                ? 'bg-[#5DF9C0] text-[#292D3A]'
                : 'bg-[#3B1EFF] text-white'
            }`}
          >
            {effectiveState === 'listening' ? (
              <Square className="w-8 h-8 fill-current" strokeWidth={2} />
            ) : (
              <Mic className="w-10 h-10" strokeWidth={2} />
            )}
          </button>
        </div>

        {/* Label & Short Hint Beneath Mic */}
        <div className="text-center space-y-0.5">
          <div className={`type-heading ${isDark ? 'text-white' : 'text-[#292D3A]'}`}>
            {effectiveState === 'listening'
              ? language === 'ur'
                ? 'روکنے کے لیے دبائیں'
                : 'Tap to stop'
              : t('speak', language)}
          </div>
          <p className={`type-caption ${isDark ? 'text-white/65' : 'text-[#292D3A]/65'}`}>
            {language === 'ur'
              ? 'ایک بار دبائیں اور آرام سے اردو میں بولیں'
              : 'Tap once to speak, tap again to stop'}
          </p>
        </div>

        {/* Secondary Actions Row: Gemini Live Call + Type Fallback toggle */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleToggleGeminiLive()}
            className={`min-h-[48px] px-4 rounded-full type-caption font-medium inline-flex items-center gap-2 active:scale-[0.98] transition-all ${
              liveMode
                ? 'bg-[#5DF9C0] text-[#292D3A]'
                : isDark
                  ? 'bg-white/10 text-white border border-white/15'
                  : 'bg-[#D7E8FA]/60 text-[#292D3A]'
            }`}
          >
            {liveMode ? (
              <PhoneOff className="w-4 h-4" strokeWidth={2} />
            ) : (
              <PhoneCall className="w-4 h-4" strokeWidth={2} />
            )}
            <span>
              {liveMode
                ? language === 'ur'
                  ? 'لائیو کال بند کریں'
                  : 'End Live Call'
                : language === 'ur'
                  ? 'لائیو وائس کال'
                  : 'Live Voice Call'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowTextFallback((v) => !v);
              if (!showTextFallback) {
                setTimeout(() => textInputRef.current?.focus(), 60);
              }
            }}
            className={`min-h-[48px] px-4 rounded-full type-caption font-medium inline-flex items-center gap-2 active:scale-[0.98] transition-all ${
              isDark
                ? 'bg-white/10 text-white border border-white/15'
                : 'bg-white border border-[#292D3A]/10 text-[#292D3A]'
            }`}
          >
            <Keyboard className="w-4 h-4" strokeWidth={2} />
            <span>{language === 'ur' ? 'لکھ کر بتائیں' : 'Type instead'}</span>
          </button>
        </div>
      </div>

      {/* QUICK-TAP VOICE PHRASE PILLS */}
      {quickReplies.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {quickReplies.map((q) => (
            <button
              key={q.text}
              type="button"
              disabled={busy}
              onClick={() => {
                triggerHaptic(12);
                void onUtterance(q.text);
              }}
              className={`min-h-[48px] px-4 py-2 rounded-full type-caption font-medium active:scale-[0.98] transition-all disabled:opacity-50 ${
                isDark
                  ? 'bg-white/10 text-white border border-white/15 hover:bg-white/15'
                  : 'bg-white text-[#292D3A] border border-[#292D3A]/10 hover:border-[#3B1EFF]'
              }`}
            >
              {language === 'ur' ? q.labelUr : q.labelEn}
            </button>
          ))}
        </div>
      )}

      {/* TEXT INPUT FALLBACK (always reachable — expanded when user taps "Type instead" or on light onboarding/intake) */}
      {(showTextFallback || !isDark) && (
        <form onSubmit={handleTextSubmit} className="flex gap-2">
          <input
            ref={textInputRef}
            type="text"
            value={typedInput}
            onChange={(e) => setTypedInput(e.target.value)}
            disabled={busy}
            aria-label={language === 'ur' ? 'لکھ کر بھیجیں' : 'Type a message'}
            placeholder={
              language === 'ur'
                ? 'یہاں اردو یا رومن اردو میں لکھیں...'
                : 'Type in Urdu, Roman Urdu, or English...'
            }
            className={`flex-1 min-h-[56px] px-4 rounded-[16px] type-body focus:outline-none focus:ring-2 focus:ring-[#3B1EFF] transition-all ${
              isDark
                ? 'bg-white/10 text-white placeholder:text-white/45'
                : 'bg-white text-[#292D3A] placeholder:text-[#292D3A]/45'
            }`}
          />
          <button
            type="submit"
            disabled={busy || !typedInput.trim()}
            aria-label="Send"
            className="min-h-[56px] min-w-[56px] px-4 rounded-[16px] bg-[#3B1EFF] text-white font-medium flex items-center justify-center active:scale-[0.98] transition-transform disabled:opacity-40"
          >
            <Send className="w-5 h-5" strokeWidth={2} />
          </button>
        </form>
      )}

      {/* CONVERSATION TRANSCRIPT HISTORY */}
      {transcripts.length > 0 && (
        <div
          className={`space-y-2 max-h-56 overflow-y-auto pt-2 ${
            isDark ? 'border-t border-white/10' : 'border-t border-[#292D3A]/10'
          }`}
        >
          {transcripts.slice(-6).map((line) => (
            <div
              key={line.id}
              className={`p-3.5 rounded-[16px] type-caption flex items-start justify-between gap-3 ${
                line.speaker === 'agent'
                  ? isDark
                    ? 'bg-white/8 text-white'
                    : 'bg-white text-[#292D3A]'
                  : isDark
                    ? 'bg-[#3B1EFF]/30 text-white'
                    : 'bg-[#3B1EFF]/10 text-[#292D3A]'
              }`}
            >
              <div className="min-w-0">
                <span
                  className={`font-medium me-1.5 ${
                    line.speaker === 'agent'
                      ? isDark
                        ? 'text-[#5DF9C0]'
                        : 'text-[#3B1EFF]'
                      : isDark
                        ? 'text-white/75'
                        : 'text-[#292D3A]/65'
                  }`}
                >
                  {line.speaker === 'agent'
                    ? language === 'ur'
                      ? 'ایجنٹ:'
                      : 'Agent:'
                    : language === 'ur'
                      ? 'آپ:'
                      : 'You:'}
                </span>
                <span>{language === 'ur' ? line.textUr : line.textEn || line.textUr}</span>
              </div>
              {line.speaker === 'agent' && (
                <button
                  type="button"
                  onClick={() => speakText(language === 'ur' ? line.textUr : line.textEn || line.textUr, language)}
                  className={`min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center shrink-0 ${
                    isDark ? 'text-[#5DF9C0] hover:bg-white/10' : 'text-[#3B1EFF] hover:bg-[#3B1EFF]/10'
                  }`}
                  aria-label="Replay"
                >
                  <Volume2 className="w-4 h-4" strokeWidth={2} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
