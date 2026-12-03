import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import {
  extractSpokenPhone,
  parseSpokenNumber,
  speakText,
  startFastVoiceDictation,
  stopSpeaking,
} from '../../lib/voice.ts';
import { triggerHaptic } from './DesignSystem.tsx';
import type { AppLanguage } from '../../../shared/types.ts';

type VoiceMode = 'text' | 'number' | 'phone';
type FieldVariant = 'light' | 'white' | 'dark';

interface BaseVoiceFieldProps {
  id?: string;
  label?: string;
  promptText?: string;
  value: string;
  onChange: (value: string) => void;
  language: AppLanguage;
  speechLanguage?: AppLanguage;
  voiceMode?: VoiceMode;
  append?: boolean;
  variant?: FieldVariant;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  dir?: 'ltr' | 'rtl' | 'auto';
  maxLength?: number;
  fieldHint?: string;
  onVoiceCommit?: (rawTranscript: string, formattedValue: string) => void;
  className?: string;
}

interface VoiceInputProps extends BaseVoiceFieldProps {
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  min?: number;
  max?: number;
  step?: number;
  leadingIcon?: React.ReactNode;
  trailingAction?: React.ReactNode;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

interface VoiceTextareaProps extends BaseVoiceFieldProps {
  rows?: number;
}

function formatVoiceTranscript(
  transcript: string,
  voiceMode: VoiceMode,
  baseValue: string,
  append: boolean,
  maxLength?: number
): string {
  const cleaned = transcript.trim();
  if (!cleaned) return baseValue;

  if (voiceMode === 'number') {
    const parsed = parseSpokenNumber(cleaned);
    if (parsed !== null) return String(parsed);
    const digits = cleaned.replace(/[^\d]/g, '');
    return digits || baseValue;
  }

  if (voiceMode === 'phone') {
    const digits = extractSpokenPhone(cleaned);
    return digits || baseValue;
  }

  const next = append && baseValue.trim() ? `${baseValue.trim()} ${cleaned}` : cleaned;
  return maxLength ? next.slice(0, maxLength) : next;
}

function useInlineVoiceField(params: {
  value: string;
  onChange: (v: string) => void;
  language: AppLanguage;
  speechLanguage?: AppLanguage;
  voiceMode: VoiceMode;
  append: boolean;
  maxLength?: number;
  promptText?: string;
  label?: string;
  placeholder?: string;
  fieldHint?: string;
  onVoiceCommit?: (rawTranscript: string, formattedValue: string) => void;
}) {
  const [status, setStatus] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const [speaking, setSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  const handleRef = useRef<{ stop: () => void } | null>(null);
  const baseValueRef = useRef<string>('');
  const latestValueRef = useRef<string>(params.value);
  latestValueRef.current = params.value;

  useEffect(() => {
    return () => {
      handleRef.current?.stop();
    };
  }, []);

  const toggleMic = () => {
    triggerHaptic(16);
    setVoiceError('');

    if (status === 'listening') {
      handleRef.current?.stop();
      handleRef.current = null;
      setStatus('idle');
      return;
    }

    if (status === 'transcribing') return;

    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
    }

    baseValueRef.current = params.append ? latestValueRef.current : '';
    setStatus('listening');

    const speechLang = params.speechLanguage ?? params.language;
    handleRef.current = startFastVoiceDictation(speechLang, {
      fieldHint: params.fieldHint || params.label || params.placeholder,
      onStart: () => setStatus('listening'),
      onInterim: (interim) => {
        const nextVal = formatVoiceTranscript(
          interim,
          params.voiceMode,
          baseValueRef.current,
          params.append,
          params.maxLength
        );
        params.onChange(nextVal);
      },
      onTranscribing: () => setStatus('transcribing'),
      onFinal: (finalText) => {
        const nextVal = formatVoiceTranscript(
          finalText,
          params.voiceMode,
          baseValueRef.current,
          params.append,
          params.maxLength
        );
        params.onChange(nextVal);
        params.onVoiceCommit?.(finalText, nextVal);
        setStatus('idle');
        handleRef.current = null;
      },
      onError: (ur, en) => {
        setVoiceError(params.language === 'ur' ? ur : en);
        setStatus('idle');
        handleRef.current = null;
      },
      onEnd: () => {
        setStatus('idle');
        handleRef.current = null;
      },
    });
  };

  const toggleSpeak = () => {
    triggerHaptic(10);
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    if (status === 'listening') {
      handleRef.current?.stop();
      handleRef.current = null;
      setStatus('idle');
    }
    const textToSpeak =
      latestValueRef.current.trim() ||
      params.promptText ||
      params.label ||
      params.placeholder ||
      (params.language === 'ur' ? 'یہاں بول کر یا ٹائپ کر کے لکھیں' : 'Speak or type here');

    speakText(textToSpeak, params.language, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    });
  };

  return { status, speaking, voiceError, toggleMic, toggleSpeak };
}

function getContainerClasses(variant: FieldVariant, listening: boolean): string {
  if (variant === 'dark') {
    return `bg-white/10 text-white border ${
      listening ? 'border-[#5DF9C0] ring-2 ring-[#5DF9C0]/40' : 'border-white/15 focus-within:border-[#5DF9C0]'
    }`;
  }
  if (variant === 'white') {
    return `bg-white text-[#292D3A] border ${
      listening
        ? 'border-[#3B1EFF] ring-2 ring-[#5DF9C0]/60'
        : 'border-[#292D3A]/15 focus-within:border-[#3B1EFF] focus-within:ring-2 focus-within:ring-[#3B1EFF]/20'
    }`;
  }
  return `bg-[#D7E8FA]/45 text-[#292D3A] border ${
    listening
      ? 'bg-white border-[#3B1EFF] ring-2 ring-[#5DF9C0]/70'
      : 'border-transparent focus-within:bg-white focus-within:border-[#3B1EFF] focus-within:ring-2 focus-within:ring-[#3B1EFF]/20'
  }`;
}

export const VoiceInput: React.FC<VoiceInputProps> = ({
  id,
  label,
  promptText,
  value,
  onChange,
  language,
  speechLanguage,
  voiceMode = 'text',
  append = false,
  variant = 'light',
  type = 'text',
  inputMode,
  placeholder,
  required,
  disabled,
  dir,
  maxLength,
  min,
  max,
  step,
  fieldHint,
  leadingIcon,
  trailingAction,
  onKeyDown,
  onVoiceCommit,
  className = '',
}) => {
  const { status, speaking, voiceError, toggleMic, toggleSpeak } = useInlineVoiceField({
    value,
    onChange,
    language,
    speechLanguage,
    voiceMode,
    append,
    maxLength,
    promptText,
    label,
    placeholder,
    fieldHint,
    onVoiceCommit,
  });

  const isListening = status === 'listening';
  const isTranscribing = status === 'transcribing';

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className={`block type-caption font-medium ${
            variant === 'dark' ? 'text-white/80' : 'text-[#292D3A]'
          }`}
        >
          {label}
        </label>
      )}

      <div
        className={`flex items-center gap-1.5 min-h-[56px] px-2 rounded-[16px] transition-all ${getContainerClasses(
          variant,
          isListening
        )}`}
      >
        {/* Inline Mic Toggle right in front of the input */}
        <button
          type="button"
          onClick={toggleMic}
          disabled={disabled || isTranscribing}
          aria-label={
            isListening
              ? language === 'ur'
                ? 'بولنا بند کریں'
                : 'Stop listening'
              : language === 'ur'
                ? 'بول کر لکھیں'
                : 'Speak to fill'
          }
          title={language === 'ur' ? 'بول کر لکھیں' : 'Tap to speak'}
          className={`min-h-[44px] min-w-[44px] rounded-[12px] flex items-center justify-center shrink-0 active:scale-[0.96] transition-all ${
            isListening
              ? 'bg-[#5DF9C0] text-[#292D3A] shadow-sm animate-pulse'
              : isTranscribing
                ? 'bg-[#3B1EFF] text-white'
                : variant === 'dark'
                  ? 'bg-[#5DF9C0]/20 text-[#5DF9C0] hover:bg-[#5DF9C0]/30'
                  : 'bg-[#3B1EFF]/10 text-[#3B1EFF] hover:bg-[#3B1EFF]/15'
          }`}
        >
          {isTranscribing ? (
            <Loader2 className="w-5 h-5 animate-spin" strokeWidth={2} />
          ) : isListening ? (
            <Square className="w-4 h-4 fill-current" strokeWidth={2} />
          ) : (
            <Mic className="w-5 h-5" strokeWidth={2} />
          )}
        </button>

        {leadingIcon && <div className="shrink-0 text-[#292D3A]/45 px-0.5">{leadingIcon}</div>}

        <input
          id={id}
          type={type}
          inputMode={inputMode || (voiceMode === 'number' ? 'numeric' : voiceMode === 'phone' ? 'tel' : undefined)}
          required={required}
          disabled={disabled}
          dir={dir}
          min={min}
          max={max}
          step={step}
          maxLength={maxLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={
            isListening
              ? language === 'ur'
                ? 'سن رہا ہے... بولیں'
                : 'Listening... speak now'
              : isTranscribing
                ? language === 'ur'
                  ? 'لکھا جا رہا ہے...'
                  : 'Transcribing...'
                : placeholder
          }
          className={`flex-1 min-w-0 bg-transparent px-1.5 py-2.5 type-body focus:outline-none ${
            voiceMode === 'number' || voiceMode === 'phone' ? 'tabular-nums' : ''
          } ${
            variant === 'dark'
              ? 'text-white placeholder:text-white/45'
              : 'text-[#292D3A] placeholder:text-[#292D3A]/40'
          }`}
        />

        {/* Inline Speaker Button to read the answer/field aloud */}
        <button
          type="button"
          onClick={toggleSpeak}
          disabled={disabled}
          aria-label={language === 'ur' ? 'سنیں' : 'Read aloud'}
          title={language === 'ur' ? 'سنیں' : 'Listen'}
          className={`min-h-[44px] min-w-[44px] rounded-[12px] flex items-center justify-center shrink-0 active:scale-[0.96] transition-all ${
            speaking
              ? 'bg-[#3B1EFF] text-white'
              : variant === 'dark'
                ? 'bg-white/10 text-white/80 hover:bg-white/15'
                : 'bg-[#292D3A]/[0.06] text-[#292D3A]/70 hover:bg-[#292D3A]/10'
          }`}
        >
          <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse' : ''}`} strokeWidth={2} />
        </button>

        {trailingAction && <div className="shrink-0">{trailingAction}</div>}
      </div>

      {isListening && (
        <div className={`type-micro font-medium px-1 ${variant === 'dark' ? 'text-[#5DF9C0]' : 'text-[#3B1EFF]'}`}>
          {language === 'ur'
            ? 'مائیک آن ہے — بولیں، متن خودبخود لکھا جائے گا (بند کرنے کے لیے دوبارہ دبائیں)'
            : 'Mic on — speak now, text fills automatically (tap again to stop)'}
        </div>
      )}

      {voiceError && (
        <div className="type-micro text-[#E5484D] font-medium px-1">{voiceError}</div>
      )}
    </div>
  );
};

export const VoiceTextarea: React.FC<VoiceTextareaProps> = ({
  id,
  label,
  promptText,
  value,
  onChange,
  language,
  speechLanguage,
  voiceMode = 'text',
  append = true,
  variant = 'light',
  rows = 4,
  placeholder,
  required,
  disabled,
  dir,
  maxLength,
  fieldHint,
  onVoiceCommit,
  className = '',
}) => {
  const { status, speaking, voiceError, toggleMic, toggleSpeak } = useInlineVoiceField({
    value,
    onChange,
    language,
    speechLanguage,
    voiceMode,
    append,
    maxLength,
    promptText,
    label,
    placeholder,
    fieldHint,
    onVoiceCommit,
  });

  const isListening = status === 'listening';
  const isTranscribing = status === 'transcribing';

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        {label ? (
          <label
            htmlFor={id}
            className={`block type-caption font-medium ${
              variant === 'dark' ? 'text-white/80' : 'text-[#292D3A]'
            }`}
          >
            {label}
          </label>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleMic}
            disabled={disabled || isTranscribing}
            aria-label={
              isListening
                ? language === 'ur'
                  ? 'بولنا بند کریں'
                  : 'Stop listening'
                : language === 'ur'
                  ? 'بول کر لکھیں'
                  : 'Speak to fill'
            }
            className={`min-h-[40px] px-3 rounded-full type-micro font-medium inline-flex items-center gap-1.5 active:scale-[0.97] transition-all ${
              isListening
                ? 'bg-[#5DF9C0] text-[#292D3A] animate-pulse'
                : isTranscribing
                  ? 'bg-[#3B1EFF] text-white'
                  : variant === 'dark'
                    ? 'bg-[#5DF9C0]/20 text-[#5DF9C0]'
                    : 'bg-[#3B1EFF]/10 text-[#3B1EFF]'
            }`}
          >
            {isTranscribing ? (
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2} />
            ) : isListening ? (
              <Square className="w-3.5 h-3.5 fill-current" strokeWidth={2} />
            ) : (
              <Mic className="w-4 h-4" strokeWidth={2} />
            )}
            <span>
              {isTranscribing
                ? language === 'ur'
                  ? 'لکھ رہا...'
                  : 'Writing...'
                : isListening
                  ? language === 'ur'
                    ? 'روکیں'
                    : 'Stop'
                  : speechLanguage === 'ur' && language !== 'ur'
                    ? 'Speak Urdu'
                    : language === 'ur'
                      ? 'بولیں'
                      : 'Speak'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleSpeak}
            disabled={disabled}
            aria-label={language === 'ur' ? 'سنیں' : 'Read aloud'}
            className={`min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center active:scale-[0.97] transition-all ${
              speaking
                ? 'bg-[#3B1EFF] text-white'
                : variant === 'dark'
                  ? 'bg-white/10 text-white/80'
                  : 'bg-[#292D3A]/[0.06] text-[#292D3A]/70'
            }`}
          >
            <Volume2 className={`w-4 h-4 ${speaking ? 'animate-pulse' : ''}`} strokeWidth={2} />
          </button>
        </div>
      </div>

      <div className={`rounded-[16px] transition-all ${getContainerClasses(variant, isListening)}`}>
        <textarea
          id={id}
          rows={rows}
          required={required}
          disabled={disabled}
          dir={dir}
          maxLength={maxLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            isListening
              ? language === 'ur'
                ? 'سن رہا ہے... بولیں'
                : 'Listening... speak now'
              : placeholder
          }
          className={`w-full p-4 bg-transparent type-body resize-none focus:outline-none ${
            variant === 'dark'
              ? 'text-white placeholder:text-white/45'
              : 'text-[#292D3A] placeholder:text-[#292D3A]/40'
          }`}
        />
      </div>

      {voiceError && (
        <div className="type-micro text-[#E5484D] font-medium px-1">{voiceError}</div>
      )}
    </div>
  );
};
