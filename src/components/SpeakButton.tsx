import React, { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { speakText, stopSpeaking } from '../lib/voice.ts';
import type { AppLanguage } from '../../shared/types.ts';
import { triggerHaptic } from './ui/DesignSystem.tsx';

interface SpeakButtonProps {
  text: string;
  language: AppLanguage;
  label?: string;
  compact?: boolean;
  onDark?: boolean;
}

export const SpeakButton: React.FC<SpeakButtonProps> = ({
  text,
  language,
  label,
  compact,
  onDark = false,
}) => {
  const [speaking, setSpeaking] = useState(false);

  const handleToggle = () => {
    triggerHaptic(12);
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
      return;
    }
    speakText(text, language, {
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
    });
  };

  const baseTone = speaking
    ? 'bg-[#5DF9C0] text-[#292D3A]'
    : onDark
      ? 'bg-white/12 text-white hover:bg-white/20'
      : 'bg-[#3B1EFF]/10 text-[#3B1EFF] hover:bg-[#3B1EFF]/15';

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={language === 'ur' ? 'آواز میں سنیں' : 'Read screen aloud'}
      aria-pressed={speaking}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-medium active:scale-[0.98] transition-all shrink-0 ${baseTone} ${
        compact ? 'min-h-[48px] min-w-[48px] px-3' : 'min-h-[48px] px-4 py-2 type-caption'
      }`}
    >
      {speaking ? (
        <VolumeX className="w-5 h-5 shrink-0" strokeWidth={2} />
      ) : (
        <Volume2 className="w-5 h-5 shrink-0" strokeWidth={2} />
      )}
      {!compact && <span>{label || (language === 'ur' ? 'سنیں' : 'Listen')}</span>}
    </button>
  );
};
