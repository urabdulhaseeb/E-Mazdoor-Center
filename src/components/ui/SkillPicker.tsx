import React, { useState } from 'react';
import { Check, Loader2, Plus, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { auth } from '../../lib/firebase.ts';
import { upsertCustomSkillUsage } from '../../lib/firestoreData.ts';
import {
  getSkillLabel,
  heuristicMapCustomSkill,
  OTHER_SKILL_CHIP_ID,
  sanitizeCustomSkillInput,
  SKILL_TAXONOMY,
  type SkillId,
} from '../../../shared/taxonomy.ts';
import { t } from '../../../shared/i18n.ts';
import type { AppLanguage, CustomSkillEntry } from '../../../shared/types.ts';
import { triggerHaptic } from './DesignSystem.tsx';
import { VoiceInput } from './VoiceField.tsx';

export const SkillBadgeList: React.FC<{
  skills?: SkillId[];
  customSkills?: CustomSkillEntry[];
  otherSkill?: string;
  language: AppLanguage;
  onRemoveCustom?: (id: string) => void;
  compact?: boolean;
}> = ({ skills = [], customSkills = [], otherSkill, language, onRemoveCustom, compact = false }) => {
  const effectiveCustom: CustomSkillEntry[] = [
    ...customSkills,
    ...(otherSkill && !customSkills.some((c) => c.text.toLowerCase() === otherSkill.toLowerCase())
      ? [{ id: 'legacy_other', text: otherSkill, normalizedKey: otherSkill.toLowerCase(), isCustom: true as const }]
      : []),
  ];

  if (skills.length === 0 && effectiveCustom.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {skills.map((sid) => (
        <span
          key={sid}
          className={`inline-flex items-center rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] font-medium ${
            compact ? 'px-2.5 py-1 type-micro' : 'px-3 py-1.5 type-caption'
          }`}
        >
          {getSkillLabel(sid, language)}
        </span>
      ))}
      {effectiveCustom.map((cs) => (
        <span
          key={cs.id}
          className={`inline-flex items-center gap-1.5 rounded-full bg-[#5DF9C0]/30 text-[#292D3A] border border-[#292D3A]/10 font-medium ${
            compact ? 'px-2.5 py-1 type-micro' : 'px-3 py-1.5 type-caption'
          }`}
        >
          <span>{cs.text}</span>
          <span className="px-1.5 py-0.5 rounded-full bg-white/80 text-[#3B1EFF] text-[10px] font-semibold">
            {t('customSkillBadge', language)}
          </span>
          {onRemoveCustom && (
            <button
              type="button"
              onClick={() => onRemoveCustom(cs.id)}
              aria-label="Remove skill"
              className="text-[#292D3A]/60 hover:text-[#E5484D]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
};

interface SkillPickerProps {
  label?: string;
  mode?: 'multiple' | 'single';
  selectedSkills: SkillId[];
  onChangeSkills: (next: SkillId[]) => void;
  customSkills: CustomSkillEntry[];
  onChangeCustomSkills: (next: CustomSkillEntry[]) => void;
  maxCustom?: number;
  language: AppLanguage;
}

export const SkillPicker: React.FC<SkillPickerProps> = ({
  label,
  mode = 'multiple',
  selectedSkills,
  onChangeSkills,
  customSkills,
  onChangeCustomSkills,
  maxCustom = 3,
  language,
}) => {
  const [otherOpen, setOtherOpen] = useState(customSkills.length > 0);
  const [customDraft, setCustomDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmNote, setConfirmNote] = useState('');

  const toggleCoreSkill = (id: SkillId) => {
    triggerHaptic(12);
    setErrorMsg('');
    if (mode === 'single') {
      onChangeSkills([id]);
      return;
    }
    if (selectedSkills.includes(id)) {
      if (selectedSkills.length + customSkills.length <= 1) return;
      onChangeSkills(selectedSkills.filter((s) => s !== id));
    } else {
      onChangeSkills([...selectedSkills, id]);
    }
  };

  const commitCustomSkill = async (rawText: string) => {
    setErrorMsg('');
    setConfirmNote('');
    if (customSkills.length >= maxCustom) {
      setErrorMsg(
        language === 'ur'
          ? `آپ زیادہ سے زیادہ ${maxCustom} اضافی ہنر شامل کر سکتے ہیں۔`
          : `You can add up to ${maxCustom} custom skills.`
      );
      return;
    }

    const localCheck = sanitizeCustomSkillInput(rawText, selectedSkills, customSkills);
    if (!localCheck.ok) {
      setErrorMsg(language === 'ur' ? localCheck.reasonUr : localCheck.reasonEn);
      return;
    }

    setBusy(true);
    try {
      let entry: CustomSkillEntry;
      let msg = '';

      if (auth.currentUser) {
        const res = await apiFetch<{
          ok: true;
          entry: CustomSkillEntry;
          confirmationUr: string;
          confirmationEn: string;
        }>('/api/skills/normalize', {
          method: 'POST',
          body: JSON.stringify({
            text: localCheck.text,
            existingSkills: selectedSkills,
            existingCustomSkills: customSkills,
            language,
          }),
        });
        entry = res.entry;
        msg = language === 'ur' ? res.confirmationUr : res.confirmationEn;
        void upsertCustomSkillUsage(entry).catch(() => {});
      } else {
        entry = {
          id: localCheck.id,
          text: localCheck.text,
          normalizedKey: localCheck.normalizedKey,
          mappedSkillId: heuristicMapCustomSkill(localCheck.text),
          isCustom: true,
        };
        msg =
          language === 'ur'
            ? `میں نے '${entry.text}' لکھا ہے، ٹھیک ہے؟`
            : `Added '${entry.text}'.`;
      }

      onChangeCustomSkills([...customSkills, entry].slice(0, maxCustom));
      setCustomDraft('');
      setConfirmNote(msg);
      triggerHaptic(16);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add custom skill');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2.5">
      {label && (
        <label className="block type-caption font-medium text-[#292D3A]">{label}</label>
      )}

      <div className="flex flex-wrap gap-2">
        {SKILL_TAXONOMY.map((s) => {
          const active = selectedSkills.includes(s.id);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => toggleCoreSkill(s.id)}
              className={`min-h-[48px] px-4 rounded-[14px] type-caption font-medium border transition-all inline-flex items-center gap-1.5 active:scale-[0.98] ${
                active
                  ? 'bg-[#3B1EFF] text-white border-[#3B1EFF]'
                  : 'bg-[#D7E8FA]/40 text-[#292D3A] border-transparent hover:bg-[#D7E8FA]/70'
              }`}
            >
              {active && <Check className="w-4 h-4 shrink-0" strokeWidth={2.5} />}
              <span>{getSkillLabel(s.id, language)}</span>
            </button>
          );
        })}

        {/* "Other / دیگر" chip */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(12);
            setOtherOpen((v) => !v);
            setErrorMsg('');
          }}
          className={`min-h-[48px] px-4 rounded-[14px] type-caption font-medium border transition-all inline-flex items-center gap-1.5 active:scale-[0.98] ${
            otherOpen || customSkills.length > 0
              ? 'bg-[#5DF9C0] text-[#292D3A] border-[#5DF9C0]'
              : 'bg-white text-[#3B1EFF] border-[#3B1EFF]/30 hover:bg-[#D7E8FA]/40'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
          <span>{t('otherSkill', language)}</span>
        </button>
      </div>

      {/* Existing custom skill badges with remove */}
      {customSkills.length > 0 && (
        <SkillBadgeList
          customSkills={customSkills}
          language={language}
          onRemoveCustom={(id) => {
            if (selectedSkills.length === 0 && customSkills.length <= 1) return;
            onChangeCustomSkills(customSkills.filter((cs) => cs.id !== id));
          }}
        />
      )}

      {/* Inline text + voice custom skill entry */}
      {otherOpen && (
        <div className="p-3.5 rounded-[18px] bg-[#D7E8FA]/35 space-y-2.5 animate-card-in">
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption font-medium text-[#292D3A]">
              {t('addCustomSkillHint', language)}
            </span>
            <span className="type-micro text-[#292D3A]/60 tabular-nums">
              {customSkills.length}/{maxCustom}
            </span>
          </div>

          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <VoiceInput
                id={`custom-skill-input-${OTHER_SKILL_CHIP_ID}`}
                value={customDraft}
                onChange={(v) => {
                  setCustomDraft(v.slice(0, 40));
                  setErrorMsg('');
                }}
                onVoiceCommit={(_raw, formatted) => {
                  if (formatted.trim().length >= 2) {
                    void commitCustomSkill(formatted);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void commitCustomSkill(customDraft);
                  }
                }}
                language={language}
                variant="white"
                maxLength={40}
                disabled={busy || customSkills.length >= maxCustom}
                placeholder={language === 'ur' ? 'مثلاً: سولر فٹر، اے سی مستری' : 'e.g. Solar fitter, AC tech'}
              />
            </div>

            <button
              type="button"
              disabled={busy || !customDraft.trim() || customSkills.length >= maxCustom}
              onClick={() => void commitCustomSkill(customDraft)}
              className="min-h-[56px] px-4 rounded-[16px] bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>{t('addSkillBtn', language)}</span>
            </button>
          </div>

          {confirmNote && !errorMsg && (
            <div className="flex items-center gap-1.5 type-micro font-medium text-[#3B1EFF]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{confirmNote}</span>
            </div>
          )}

          {errorMsg && (
            <div className="type-micro font-medium text-[#E5484D]">{errorMsg}</div>
          )}
        </div>
      )}
    </div>
  );
};
