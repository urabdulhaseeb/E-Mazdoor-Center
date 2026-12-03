import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Clock,
  Image as ImageIcon,
  Minus,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  getLocalizedCityName,
  getSkillLabel,
  normalizeCityValue,
  type ProvinceId,
  type SkillId,
} from '../../../shared/taxonomy.ts';
import { t } from '../../../shared/i18n.ts';
import type {
  AddressParts,
  AppLanguage,
  CustomCityInfo,
  CustomSkillEntry,
  DurationUnit,
  GeoCoords,
  JobDoc,
  JobExtras,
  JobUrgency,
  WageType,
} from '../../../shared/types.ts';
import {
  computeDurationDays,
  computeMarketWageRange,
  extractLocalityHintFromAddress,
  isWithin48Hours,
  sanitizeAndMaskText,
} from '../../../shared/marketplace.ts';
import { apiFetch } from '../../lib/api.ts';
import {
  createNotification,
  listPublicWorkerDirectory,
  loadJobPrivateLocation,
  notifyApplicantsAboutListingUpdate,
  saveMarketplaceListing,
} from '../../lib/firestoreData.ts';
import { compressListingPhoto, type CompressedImageResult } from '../../lib/imageCompress.ts';
import { Soundbars, triggerHaptic } from '../ui/DesignSystem.tsx';
import { VoiceInput, VoiceTextarea } from '../ui/VoiceField.tsx';
import { CityPickerField } from '../ui/CityPicker.tsx';
import { SkillPicker } from '../ui/SkillPicker.tsx';
import { AddressField } from '../ui/AddressField.tsx';
import { ListingCard } from './ListingCard.tsx';

interface CreateListingWizardProps {
  contractorId: string;
  contractorName: string;
  contractorCity: string;
  contractorProvince?: ProvinceId;
  contractorCustomCity?: CustomCityInfo | null;
  contractorRating: number;
  contractorJobsCompleted: number;
  activeOpenCount: number;
  editingJob?: JobDoc | null;
  duplicateFrom?: JobDoc | null;
  language: AppLanguage;
  onCancel: () => void;
  onSaved: (saved: JobDoc, mode: 'published' | 'draft' | 'edited') => void;
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export const CreateListingWizard: React.FC<CreateListingWizardProps> = ({
  contractorId,
  contractorName,
  contractorCity,
  contractorProvince,
  contractorCustomCity,
  contractorRating,
  contractorJobsCompleted,
  activeOpenCount,
  editingJob,
  duplicateFrom,
  language,
  onCancel,
  onSaved,
}) => {
  const source = editingJob || duplicateFrom || null;
  const isEditing = Boolean(editingJob);

  const initialCityInfo = normalizeCityValue(
    source?.city || contractorCity || 'Karachi',
    source?.province || contractorProvince,
    source?.customCity ?? contractorCustomCity
  );

  const [step, setStep] = useState<number>(1); // 1..5 + 6 Preview
  const [title, setTitle] = useState(source?.title || '');
  const [skills, setSkills] = useState<SkillId[]>(
    source?.skills?.length ? source.skills : source?.skill ? [source.skill] : ['mason']
  );
  const [customSkills, setCustomSkills] = useState<CustomSkillEntry[]>(() => {
    if (source?.customSkills?.length) return source.customSkills.slice(0, 2);
    if (source?.otherSkill?.trim()) {
      return [
        {
          id: 'legacy_other',
          text: source.otherSkill.trim(),
          normalizedKey: source.otherSkill.trim().toLowerCase().replace(/\s+/g, '_'),
          isCustom: true,
        },
      ];
    }
    return [];
  });
  const [headcount, setHeadcount] = useState<number>(source?.headcount || 1);

  const [durationUnit, setDurationUnit] = useState<DurationUnit>(source?.durationUnit || 'day');
  const [durationValue, setDurationValue] = useState<number>(source?.durationValue || source?.durationDays || 2);
  const [startDate, setStartDate] = useState<string>(
    editingJob ? editingJob.startDate || editingJob.date : isoDateOffset(1)
  );
  const [startTime, setStartTime] = useState<string>(source?.startTime || '08:00');
  const [city, setCity] = useState<string>(initialCityInfo.city);
  const [cityId, setCityId] = useState<string>(source?.cityId || initialCityInfo.cityId);
  const [province, setProvince] = useState<ProvinceId>(source?.province || initialCityInfo.province);
  const [customCity, setCustomCity] = useState<CustomCityInfo | null>(
    source?.customCity ?? initialCityInfo.customCity ?? null
  );
  const [address, setAddress] = useState<string>(source?.address || '');
  const [addressParts, setAddressParts] = useState<AddressParts | undefined>(source?.addressParts);
  const [localityHint, setLocalityHint] = useState<string>(source?.localityHint || '');
  const [coords, setCoords] = useState<GeoCoords | null>(null);
  const [showFullAddressPublic, setShowFullAddressPublic] = useState<boolean>(
    Boolean(source?.showFullAddressPublic)
  );
  const [landmark, setLandmark] = useState<string>(source?.landmark || '');

  const [wageType, setWageType] = useState<WageType>(source?.wageType || 'daily');
  const [wageMin, setWageMin] = useState<number>(source?.wageMin || source?.offeredWage || 2800);
  const [wageMax, setWageMax] = useState<number>(source?.wageMax || source?.offeredWage || 3500);
  const [extras, setExtras] = useState<JobExtras>(
    source?.extras || { meals: false, transport: false, tools: false, accommodation: false }
  );

  const [urgency, setUrgency] = useState<JobUrgency>(source?.urgency || 'standard');
  const [description, setDescription] = useState<string>(source?.description || source?.notes || '');
  const [photos, setPhotos] = useState<CompressedImageResult[]>([]);
  const [compressing, setCompressing] = useState(false);

  const [draftHint, setDraftHint] = useState<{
    hintUr: string;
    hintEn: string;
    warningsUr: string[];
    warningsEn: string[];
    suggestedFix?: { wageMin?: number; wageMax?: number; urgency?: JobUrgency };
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load private full address when editing/duplicating if not already in public job doc
  useEffect(() => {
    if (!source?.id || source.isDemo) return;
    if (source.address) return;
    void loadJobPrivateLocation(source.id).then((priv) => {
      if (priv) {
        if (priv.address) setAddress(priv.address);
        if (priv.addressParts) setAddressParts(priv.addressParts);
        if (priv.localityHint && !localityHint) setLocalityHint(priv.localityHint);
        if (priv.coords) setCoords(priv.coords);
      }
    });
  }, [source?.id]);

  const primarySkill: SkillId = skills[0] || customSkills[0]?.mappedSkillId || 'helper';
  const customSkillLabel = customSkills[0]?.text;
  const durationDays = computeDurationDays(durationValue, durationUnit);

  const localMarket = useMemo(
    () => computeMarketWageRange(primarySkill, city, wageType, durationDays, customSkillLabel),
    [primarySkill, city, wageType, durationDays, customSkillLabel]
  );

  // Query Listing Assistant Agent for live market hint & validation when on Step 3 or 4
  useEffect(() => {
    if (step !== 3 && step !== 4) return;
    const timer = window.setTimeout(() => {
      void apiFetch<{
        hintUr: string;
        hintEn: string;
        warningsUr: string[];
        warningsEn: string[];
        suggestedFix?: { wageMin?: number; wageMax?: number; urgency?: JobUrgency };
      }>('/api/agents/listing-assistant', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'draft_check',
          language,
          draft: {
            skills,
            customSkills,
            city,
            province,
            wageType,
            wageMin,
            wageMax,
            durationValue,
            durationUnit,
            startDate,
            startTime,
            urgency,
            headcount,
          },
        }),
      })
        .then((res) => setDraftHint(res))
        .catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [step, skills, customSkills, city, province, wageType, wageMin, wageMax, durationValue, durationUnit, startDate, startTime, urgency, headcount, language]);

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError('');
    setCompressing(true);
    try {
      const remaining = Math.max(0, 4 - photos.length);
      const selected = files.slice(0, remaining);
      const compressed: CompressedImageResult[] = [];
      for (const f of selected) {
        compressed.push(await compressListingPhoto(f, 1280, 250_000));
      }
      setPhotos((prev) => [...prev, ...compressed].slice(0, 4));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo compression failed');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const validateStep = (targetStep: number): boolean => {
    setError('');
    if (targetStep >= 2) {
      if (!title.trim()) {
        setError(language === 'ur' ? 'کام کا مختصر عنوان لکھیں۔' : 'Please enter a short job title.');
        return false;
      }
      if (skills.length === 0 && customSkills.length === 0) {
        setError(language === 'ur' ? 'کم از کم ایک مہارت منتخب کریں۔' : 'Please select at least one skill.');
        return false;
      }
    }
    if (targetStep >= 3) {
      if (!city.trim() || !startDate) {
        setError(language === 'ur' ? 'شہر اور شروع ہونے کی تاریخ منتخب کریں۔' : 'Please select city and start date.');
        return false;
      }
    }
    if (targetStep >= 4) {
      if (wageMin <= 0 || wageMax <= 0 || wageMin > wageMax) {
        setError(
          language === 'ur'
            ? 'صحیح اجرت درج کریں (کم از کم رقم زیادہ سے زیادہ سے کم ہو)۔'
            : 'Please enter a valid pay range (minimum must be <= maximum and > 0).'
        );
        return false;
      }
    }
    if (targetStep >= 5) {
      if (urgency === 'urgent' && !isWithin48Hours(startDate, startTime)) {
        setError(
          language === 'ur'
            ? 'فوری اشتہار کے لیے شروع ہونے کی تاریخ 48 گھنٹوں کے اندر ہونی چاہیے۔'
            : 'Urgent listings must have a start date within 48 hours.'
        );
        return false;
      }
    }
    return true;
  };

  const effectiveLocalityHint = (localityHint || extractLocalityHintFromAddress(address)).trim();
  const cityLabel = getLocalizedCityName(city, language, province);
  const otherSkillStr = customSkills.map((c) => c.text).join(', ');

  const previewJob: JobDoc = {
    id: editingJob?.id || 'preview',
    contractorId,
    contractorName,
    contractorRating,
    contractorJobsCompleted,
    contractorVerified: contractorJobsCompleted >= 3,
    title: title.trim() || `${getSkillLabel(primarySkill, language)} — ${cityLabel}`,
    description: description.trim(),
    skill: primarySkill,
    skills: skills.length > 0 ? skills : [primarySkill],
    customSkills,
    otherSkill: otherSkillStr,
    headcount,
    filledCount: editingJob?.filledCount || 0,
    city,
    cityId,
    province,
    customCity,
    address: showFullAddressPublic ? address.trim() : '',
    localityHint: effectiveLocalityHint,
    showFullAddressPublic,
    landmark: landmark.trim(),
    date: startDate,
    startDate,
    startTime,
    durationDays,
    durationValue,
    durationUnit,
    offeredWage: Math.round((wageMin + wageMax) / 2),
    wageType,
    wageMin,
    wageMax,
    extras,
    urgency,
    imageCount: photos.length || editingJob?.imageCount || 0,
    coverThumb: photos[0]?.thumbDataUrl || editingJob?.coverThumb || '',
    notes: description.trim(),
    invitedWorkerIds: editingJob?.invitedWorkerIds || [],
    status: 'open',
    createdAt: new Date().toISOString(),
  };

  const handleSubmit = async (asDraft: boolean) => {
    setError('');
    if (!asDraft && !validateStep(5)) return;
    setSaving(true);

    try {
      let cleanTitle = title.trim() || `${getSkillLabel(primarySkill, language)} — ${cityLabel}`;
      let cleanDesc = description.trim();
      let riskFlag: 'none' | 'low' | 'medium' | 'high' = 'none';
      let riskReason = '';
      let finalStatus: JobDoc['status'] = asDraft ? 'draft' : 'open';

      if (!asDraft) {
        if (!isEditing) {
          try {
            await apiFetch('/api/marketplace/check-rate-limit', {
              method: 'POST',
              body: JSON.stringify({ action: 'publish_listing', currentOpenCount: activeOpenCount }),
            });
          } catch (rlErr) {
            const msg = rlErr instanceof Error ? rlErr.message : '';
            if (/limit|too many|429|حد/i.test(msg)) {
              throw rlErr;
            }
          }
        }

        // Run Trust Agent scan before publishing (with resilient local fallback if server is transiently unreachable)
        try {
          const trust = await apiFetch<{
            cleanTitle: string;
            cleanDescription: string;
            riskFlag: 'none' | 'low' | 'medium' | 'high';
            riskReason: string;
            shouldHide: boolean;
          }>('/api/agents/trust/scan-listing', {
            method: 'POST',
            body: JSON.stringify({
              jobId: editingJob?.id || 'new_listing',
              title: cleanTitle,
              description: cleanDesc,
              wageMin,
              wageMax,
              wageType,
              actorName: contractorName,
            }),
          });
          cleanTitle = trust.cleanTitle || cleanTitle;
          cleanDesc = trust.cleanDescription || cleanDesc;
          riskFlag = trust.riskFlag;
          riskReason = trust.riskReason;
          if (trust.shouldHide) {
            finalStatus = 'hidden';
          }
        } catch {
          const maskedTitle = sanitizeAndMaskText(cleanTitle, true);
          const maskedDesc = sanitizeAndMaskText(cleanDesc, true);
          cleanTitle = maskedTitle.cleaned || cleanTitle;
          cleanDesc = maskedDesc.cleaned;
        }
      }

      const effectiveSkills: SkillId[] = skills.length > 0 ? skills : [primarySkill];
      const saved = await saveMarketplaceListing({
        existingJobId: editingJob?.id,
        contractorId,
        contractorName,
        contractorRating,
        contractorJobsCompleted,
        title: cleanTitle,
        description: cleanDesc,
        skills: effectiveSkills,
        customSkills,
        otherSkill: otherSkillStr,
        headcount,
        durationValue,
        durationUnit,
        startDate,
        startTime,
        city,
        province,
        customCity,
        address,
        addressParts,
        localityHint: effectiveLocalityHint,
        coords,
        showFullAddressPublic,
        landmark,
        wageType,
        wageMin,
        wageMax,
        extras,
        urgency,
        status: finalStatus,
        riskFlag,
        riskReason,
        images: photos,
        existingImageCount: editingJob?.imageCount,
        existingCoverThumb: editingJob?.coverThumb,
      });

      triggerHaptic([18, 24, 30]);

      // Notify existing applicants if wage or start date changed on edit
      if (isEditing && editingJob && finalStatus === 'open') {
        const payOrDateChanged =
          editingJob.wageMin !== wageMin ||
          editingJob.wageMax !== wageMax ||
          (editingJob.startDate || editingJob.date) !== startDate;
        if (payOrDateChanged) {
          void notifyApplicantsAboutListingUpdate(saved, contractorId, 'edited');
        }
      }

      // Trigger background match alerts to top matching workers when newly published
      if (!isEditing && finalStatus === 'open') {
        void (async () => {
          try {
            const directory = await listPublicWorkerDirectory();
            const matchRes = await apiFetch<{ candidates: Array<{ worker: { uid: string; isDemo?: boolean } }> }>(
              '/api/agents/matching',
              {
                method: 'POST',
                body: JSON.stringify({
                  jobId: saved.id,
                  job: {
                    skill: primarySkill,
                    customSkills,
                    city,
                    province,
                    localityHint: effectiveLocalityHint,
                    date: startDate,
                    headcount: urgency === 'urgent' ? 20 : 10,
                    offeredWage: Math.round((wageMin + wageMax) / 2),
                  },
                  firestoreWorkers: directory,
                }),
              }
            );
            const cap = urgency === 'urgent' ? 20 : 10;
            const realTargets = (matchRes.candidates || [])
              .filter((m) => !m.worker.isDemo && m.worker.uid !== contractorId)
              .slice(0, cap);
            const locSummaryUr = effectiveLocalityHint
              ? `${effectiveLocalityHint}، ${getLocalizedCityName(city, 'ur', province)}`
              : getLocalizedCityName(city, 'ur', province);
            const locSummaryEn = effectiveLocalityHint ? `${effectiveLocalityHint}, ${city}` : city;
            await Promise.all(
              realTargets.map((m) =>
                createNotification({
                  toUid: m.worker.uid,
                  fromUid: contractorId,
                  type: urgency === 'urgent' ? 'urgent_job' : 'offer',
                  titleUr: urgency === 'urgent' ? 'فوری کام کا اعلان!' : 'آپ کے لیے نیا کام!',
                  titleEn: urgency === 'urgent' ? 'Urgent Job Near You!' : 'New Matching Job!',
                  messageUr: `${cleanTitle} (${locSummaryUr}) — ${wageMin.toLocaleString()}–${wageMax.toLocaleString()} روپے`,
                  messageEn: `${cleanTitle} in ${locSummaryEn} — PKR ${wageMin.toLocaleString()}–${wageMax.toLocaleString()}`,
                  relatedId: saved.id,
                }).catch(() => {})
              )
            );
          } catch {
            // background notification best-effort
          }
        })();
      }

      onSaved(saved, asDraft ? 'draft' : isEditing ? 'edited' : 'published');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save listing');
    } finally {
      setSaving(false);
    }
  };

  const totalSteps = 6;
  const stepLabels =
    language === 'ur'
      ? ['کیا کام', 'کب اور کہاں', 'اجرت', 'ترجیح', 'تفصیل', 'پیش نظارہ']
      : ['What', 'When & Where', 'Pay', 'Priority', 'Details', 'Preview'];

  return (
    <div className="space-y-4 animate-card-in">
      {/* Header + Progress Bar + Save Draft */}
      <div className="bg-white rounded-[20px] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-3.5 rounded-full bg-[#D7E8FA]/60 text-[#292D3A] type-caption font-medium inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" strokeWidth={2} />
            <span>{language === 'ur' ? 'واپس' : 'Back'}</span>
          </button>

          <span className="type-caption font-medium text-[#292D3A]/65 tabular-nums">
            {step}/{totalSteps} · {stepLabels[step - 1]}
          </span>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit(true)}
            className="min-h-[44px] px-3.5 rounded-full bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium inline-flex items-center gap-1.5"
          >
            <Save className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
            <span>{language === 'ur' ? 'ڈرافٹ' : 'Save draft'}</span>
          </button>
        </div>

        {/* 6-Segment Progress Bar */}
        <div className="grid grid-cols-6 gap-1.5">
          {Array.from({ length: totalSteps }).map((_, idx) => (
            <div
              key={idx}
              className={`h-2 rounded-full transition-colors ${
                idx + 1 <= step ? 'bg-[#3B1EFF]' : 'bg-[#D7E8FA]'
              }`}
            />
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} />
          <span>{error}</span>
        </div>
      )}

      {/* ================= STEP 1: WHAT ================= */}
      {step === 1 && (
        <div className="bg-white rounded-[20px] p-5 space-y-5">
          <VoiceInput
            id="listing-title"
            label={language === 'ur' ? 'کام کا عنوان' : 'Job Title'}
            promptText={language === 'ur' ? 'کام کا مختصر عنوان بولیں یا لکھیں، مثلاً دو کمروں کا پلاسٹر' : 'Speak or type a short job title'}
            maxLength={140}
            value={title}
            onChange={setTitle}
            language={language}
            placeholder={language === 'ur' ? 'مثلاً: 2 کمروں کا پلاسٹر اور مرمت' : 'e.g., 2-Room Plaster & Wall Repair'}
          />

          <SkillPicker
            label={language === 'ur' ? 'کون سے کاریگر چاہئیں؟' : 'Skills Needed'}
            mode="multiple"
            selectedSkills={skills}
            onChangeSkills={setSkills}
            customSkills={customSkills}
            onChangeCustomSkills={setCustomSkills}
            maxCustom={2}
            language={language}
          />

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-[#292D3A]/10">
              <div>
                <div className="type-body font-medium text-[#292D3A]">
                  {language === 'ur' ? 'کتنے مزدور چاہئیں؟' : 'Workers Needed'}
                </div>
                <div className="type-caption text-[#292D3A]/65">1 – 50</div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setHeadcount((h) => Math.max(1, h - 1))}
                  className="w-12 h-12 rounded-full bg-[#D7E8FA] text-[#292D3A] flex items-center justify-center active:scale-95"
                  aria-label="Decrease workers"
                >
                  <Minus className="w-5 h-5" strokeWidth={2} />
                </button>
                <span className="type-title text-[#292D3A] tabular-nums min-w-[36px] text-center">
                  {headcount}
                </span>
                <button
                  type="button"
                  onClick={() => setHeadcount((h) => Math.min(50, h + 1))}
                  className="w-12 h-12 rounded-full bg-[#3B1EFF] text-white flex items-center justify-center active:scale-95"
                  aria-label="Increase workers"
                >
                  <Plus className="w-5 h-5" strokeWidth={2} />
                </button>
              </div>
            </div>
        </div>
      )}

      {/* ================= STEP 2: WHEN & WHERE ================= */}
      {step === 2 && (
        <div className="bg-white rounded-[20px] p-5 space-y-5">
          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'کام کی مدت' : 'Contract Duration'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                { id: 'one_day', ur: 'صرف 1 دن', en: 'One day only' },
                { id: 'day', ur: 'دن', en: 'Days' },
                { id: 'week', ur: 'ہفتے', en: 'Weeks' },
                { id: 'month', ur: 'مہینے', en: 'Months' },
              ] as const).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setDurationUnit(u.id);
                    if (u.id === 'one_day') setDurationValue(1);
                  }}
                  className={`min-h-[48px] px-3 rounded-[14px] type-caption font-medium ${
                    durationUnit === u.id ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {language === 'ur' ? u.ur : u.en}
                </button>
              ))}
            </div>
            {durationUnit !== 'one_day' && (
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setDurationValue((v) => Math.max(1, v - 1))}
                  className="w-11 h-11 rounded-full bg-[#D7E8FA] text-[#292D3A] flex items-center justify-center"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="type-heading text-[#292D3A] tabular-nums min-w-[32px] text-center">
                  {durationValue}
                </span>
                <button
                  type="button"
                  onClick={() => setDurationValue((v) => Math.min(30, v + 1))}
                  className="w-11 h-11 rounded-full bg-[#3B1EFF] text-white flex items-center justify-center"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'شروع ہونے کی تاریخ' : 'Start Date'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { offset: 0, ur: 'آج', en: 'Today' },
                { offset: 1, ur: 'کل', en: 'Kal' },
                { offset: 2, ur: 'پرسوں', en: 'Parson' },
              ].map((p) => {
                const val = isoDateOffset(p.offset);
                return (
                  <button
                    key={p.offset}
                    type="button"
                    onClick={() => setStartDate(val)}
                    className={`min-h-[48px] rounded-[14px] type-caption font-medium ${
                      startDate === val ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                    }`}
                  >
                    {language === 'ur' ? p.ur : p.en}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="min-h-[52px] px-3.5 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="min-h-[52px] px-3.5 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
              />
            </div>
          </div>

          <div className="space-y-4">
            <CityPickerField
              label={t('city', language)}
              required
              value={{ city, cityId, province, customCity }}
              onChange={(picked) => {
                setCity(picked.city);
                setCityId(picked.cityId || '');
                if (picked.province) setProvince(picked.province);
                setCustomCity(picked.customCity || null);
              }}
              language={language}
            />

            <AddressField
              id="listing-address"
              city={city}
              value={{ address, addressParts, localityHint, coords }}
              onChange={(addrVal) => {
                setAddress(addrVal.address);
                setAddressParts(addrVal.addressParts);
                if (addrVal.localityHint !== undefined) setLocalityHint(addrVal.localityHint);
                if (addrVal.coords !== undefined) setCoords(addrVal.coords);
              }}
              language={language}
              showGeolocation
            />

            <button
              type="button"
              role="switch"
              aria-checked={showFullAddressPublic}
              onClick={() => setShowFullAddressPublic((v) => !v)}
              className="w-full min-h-[52px] px-4 py-2.5 rounded-[16px] bg-[#D7E8FA]/35 flex items-center justify-between gap-3 text-start"
            >
              <span className="type-caption font-medium text-[#292D3A]">
                {t('showFullAddressPublic', language)}
              </span>
              <span
                className={`px-3 py-1 rounded-full text-[12px] font-medium shrink-0 ${
                  showFullAddressPublic ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#292D3A]/15 text-[#292D3A]/70'
                }`}
              >
                {showFullAddressPublic ? (language === 'ur' ? 'آن' : 'On') : language === 'ur' ? 'بند' : 'Off'}
              </span>
            </button>

            <VoiceInput
              id="listing-landmark"
              maxLength={140}
              value={landmark}
              onChange={setLandmark}
              language={language}
              promptText={language === 'ur' ? 'سائٹ کے قریب کوئی مشہور جگہ بولیں یا لکھیں' : 'Speak or type a nearby landmark'}
              placeholder={language === 'ur' ? 'قریبی مشہور جگہ (اختیاری)' : 'Nearby landmark (optional)'}
            />
          </div>
        </div>
      )}

      {/* ================= STEP 3: PAY + LIVE MARKET HINT ================= */}
      {step === 3 && (
        <div className="bg-white rounded-[20px] p-5 space-y-5">
          <div className="space-y-2">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'اجرت کی قسم' : 'Pay Type'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'daily', ur: 'روزانہ', en: 'Per day' },
                { id: 'hourly', ur: 'فی گھنٹہ', en: 'Per hour' },
                { id: 'fixed', ur: 'مکمل ٹھیکہ', en: 'Fixed total' },
              ] as const).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setWageType(w.id)}
                  className={`min-h-[48px] rounded-[14px] type-caption font-medium ${
                    wageType === w.id ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {language === 'ur' ? w.ur : w.en}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <VoiceInput
              id="listing-wage-min"
              label={language === 'ur' ? 'کم از کم اجرت (PKR)' : 'Minimum Pay (PKR)'}
              promptText={language === 'ur' ? 'کم از کم اجرت روپے میں بولیں یا لکھیں' : 'Speak or enter minimum pay in rupees'}
              type="text"
              voiceMode="number"
              dir="ltr"
              value={wageMin > 0 ? String(wageMin) : ''}
              onChange={(v) => {
                const digits = v.replace(/[^\d]/g, '');
                setWageMin(digits ? Math.min(500000, Number(digits)) : 0);
              }}
              language={language}
              placeholder="2800"
            />
            <VoiceInput
              id="listing-wage-max"
              label={language === 'ur' ? 'زیادہ سے زیادہ اجرت (PKR)' : 'Maximum Pay (PKR)'}
              promptText={language === 'ur' ? 'زیادہ سے زیادہ اجرت روپے میں بولیں یا لکھیں' : 'Speak or enter maximum pay in rupees'}
              type="text"
              voiceMode="number"
              dir="ltr"
              value={wageMax > 0 ? String(wageMax) : ''}
              onChange={(v) => {
                const digits = v.replace(/[^\d]/g, '');
                setWageMax(digits ? Math.min(500000, Number(digits)) : 0);
              }}
              language={language}
              placeholder="3500"
            />
          </div>

          {/* Live Market Hint Card */}
          <div className="p-4 rounded-[16px] bg-[#D7E8FA]/55 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="type-caption font-medium text-[#3B1EFF] inline-flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" strokeWidth={2} />
                <span>{language === 'ur' ? 'مارکیٹ ریٹ مشورہ' : 'Market Hint'}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setWageMin(localMarket.min);
                  setWageMax(localMarket.max);
                }}
                className="px-3 py-1 rounded-full bg-white text-[#3B1EFF] type-caption font-medium"
              >
                {language === 'ur' ? 'یہ ریٹ لگائیں' : 'Apply range'}
              </button>
            </div>
            <p className="type-caption text-[#292D3A]">
              {language === 'ur' ? draftHint?.hintUr || localMarket.hintUr : draftHint?.hintEn || localMarket.hintEn}
            </p>
            {(language === 'ur' ? draftHint?.warningsUr : draftHint?.warningsEn)?.map((w, i) => (
              <p key={i} className="type-caption text-[#E5484D] font-medium">
                {w}
              </p>
            ))}
          </div>

          {/* Optional Extras */}
          <div className="space-y-2.5 pt-2 border-t border-[#292D3A]/10">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'اضافی سہولیات (اختیاری)' : 'Included Extras (optional)'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {([
                { key: 'meals', ur: 'کھانا ملے گا', en: 'Meals provided' },
                { key: 'transport', ur: 'سواری / کرایہ', en: 'Transport provided' },
                { key: 'tools', ur: 'اوزار مہیا', en: 'Tools provided' },
                { key: 'accommodation', ur: 'رہائش مہیا', en: 'Accommodation' },
              ] as const).map((item) => {
                const on = extras[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setExtras((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                    className={`min-h-[52px] px-3.5 rounded-[14px] type-caption font-medium flex items-center justify-between ${
                      on ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#D7E8FA]/45 text-[#292D3A]'
                    }`}
                  >
                    <span>{language === 'ur' ? item.ur : item.en}</span>
                    {on && <Check className="w-4 h-4" strokeWidth={2.4} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 4: PRIORITY ================= */}
      {step === 4 && (
        <div className="bg-white rounded-[20px] p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="type-heading text-[#292D3A]">
              {language === 'ur' ? 'کام کی ترجیح منتخب کریں' : 'Select Listing Priority'}
            </h3>
            <p className="type-caption text-[#292D3A]/65">
              {language === 'ur'
                ? 'فوری کام 48 گھنٹوں کے اندر شروع ہوتا ہے اور سب سے اوپر دکھائی دیتا ہے۔'
                : 'Urgent listings rank first in Explore and notify top matching workers immediately.'}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <button
              type="button"
              onClick={() => setUrgency('standard')}
              className={`p-5 rounded-[18px] text-start border-2 transition-colors space-y-1.5 ${
                urgency === 'standard'
                  ? 'border-[#3B1EFF] bg-[#3B1EFF]/5'
                  : 'border-[#292D3A]/10 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="type-heading text-[#292D3A] inline-flex items-center gap-2">
                  <Clock className="w-5 h-5 text-[#3B1EFF]" strokeWidth={2} />
                  <span>{language === 'ur' ? 'عام اشتہار (Standard)' : 'Standard'}</span>
                </span>
                {urgency === 'standard' && <Check className="w-5 h-5 text-[#3B1EFF]" strokeWidth={2.4} />}
              </div>
              <p className="type-caption text-[#292D3A]/65">
                {language === 'ur'
                  ? '14 دن تک Explore میں لائیو رہے گا۔ کسی بھی تاریخ کے لیے موزوں۔'
                  : 'Active for 14 days in Explore. Best for planned work.'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setUrgency('urgent')}
              className={`p-5 rounded-[18px] text-start border-2 transition-colors space-y-1.5 ${
                urgency === 'urgent'
                  ? 'border-[#3B1EFF] bg-[#3B1EFF]/5'
                  : 'border-[#292D3A]/10 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="type-heading text-[#292D3A] inline-flex items-center gap-2">
                  <Zap className="w-5 h-5 text-[#3B1EFF]" strokeWidth={2} />
                  <span>{language === 'ur' ? 'فوری ضرورت (Urgent — 48 گھنٹے)' : 'Urgent (within 48h)'}</span>
                </span>
                {urgency === 'urgent' && <Check className="w-5 h-5 text-[#3B1EFF]" strokeWidth={2.4} />}
              </div>
              <p className="type-caption text-[#292D3A]/65">
                {language === 'ur'
                  ? 'سب سے اوپر بولٹ بیج کے ساتھ نظر آئے گا اور قریبی مزدوروں کو فوری اطلاع ملے گی۔'
                  : 'Shows a bolt badge, ranks first in Explore, and alerts top matching workers instantly.'}
              </p>
            </button>
          </div>

          {urgency === 'urgent' && !isWithin48Hours(startDate, startTime) && (
            <div className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium flex flex-wrap items-center justify-between gap-2">
              <span>
                {language === 'ur'
                  ? 'فوری اشتہار کے لیے شروع ہونے کی تاریخ 48 گھنٹوں کے اندر ہونی چاہیے۔'
                  : 'Urgent listings must start within 48 hours.'}
              </span>
              <button
                type="button"
                onClick={() => setStartDate(isoDateOffset(1))}
                className="px-3 py-1.5 rounded-full bg-white text-[#292D3A] type-caption font-medium"
              >
                {language === 'ur' ? 'کل کی تاریخ سیٹ کریں' : 'Set to Tomorrow'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= STEP 5: DETAILS + COMPRESSED SITE PHOTOS ================= */}
      {step === 5 && (
        <div className="bg-white rounded-[20px] p-5 space-y-5">
          <div className="space-y-1.5">
            <VoiceTextarea
              id="listing-desc"
              rows={5}
              maxLength={1000}
              value={description}
              onChange={setDescription}
              language={language}
              label={language === 'ur' ? 'کام کی تفصیل' : 'Job Description'}
              promptText={language === 'ur' ? 'کام کی نوعیت، سامان اور اوقات کے بارے میں بولیں یا لکھیں' : 'Speak or describe site tasks, materials, and expectations'}
              placeholder={
                language === 'ur'
                  ? 'کام کی نوعیت، سامان اور اوقات کے بارے میں مختصر تفصیل لکھیں یا بولیں...'
                  : 'Describe site tasks, materials provided, and expectations...'
              }
            />
            <div className="text-end type-caption text-[#292D3A]/55 tabular-nums">
              {description.length}/1000
            </div>
          </div>

          {/* Site Photos (up to 4, compressed on device <= 250KB) */}
          <div className="space-y-3 pt-2 border-t border-[#292D3A]/10">
            <div className="flex items-center justify-between">
              <div>
                <div className="type-caption font-medium text-[#292D3A]">
                  {language === 'ur' ? 'سائٹ کی تصاویر (زیادہ سے زیادہ 4)' : 'Project Photos (up to 4)'}
                </div>
                <div className="type-caption text-[#292D3A]/55">
                  {language === 'ur' ? 'خودکار طور پر کم سائز ہو کر محفوظ ہوں گی' : 'Auto-compressed on device (<=250KB each)'}
                </div>
              </div>
              {photos.length < 4 && (
                <button
                  type="button"
                  disabled={compressing}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-full bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" strokeWidth={2} />
                  <span>{compressing ? '...' : language === 'ur' ? 'تصویر شامل کریں' : 'Add photo'}</span>
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => void handleAddPhotos(e)}
                className="hidden"
              />
            </div>

            {photos.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {photos.map((p, idx) => (
                  <div key={idx} className="relative rounded-[14px] overflow-hidden border border-[#292D3A]/10 aspect-square bg-[#D7E8FA]/40">
                    <img src={p.thumbDataUrl} alt={`Site ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove photo"
                      className="absolute top-1.5 end-1.5 w-8 h-8 rounded-full bg-[#292D3A] text-white flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={2} />
                    </button>
                    <span className="absolute bottom-1.5 start-1.5 px-2 py-0.5 rounded-full bg-[#292D3A]/80 text-white text-[11px] tabular-nums">
                      {Math.round(p.byteSize / 1024)} KB
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-[16px] bg-[#D7E8FA]/35 text-center type-caption text-[#292D3A]/60 flex items-center justify-center gap-2">
                <ImageIcon className="w-4 h-4" strokeWidth={2} />
                <span>{language === 'ur' ? 'اختیاری — سائٹ کی تصویر سے مزدور جلدی سمجھتے ہیں' : 'Optional — site photos attract faster responses'}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= STEP 6: PREVIEW & PUBLISH ================= */}
      {step === 6 && (
        <div className="space-y-4">
          <div className="bg-white rounded-[20px] p-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="type-heading text-[#292D3A]">
                {language === 'ur' ? 'مزدوروں کو اشتہار ایسا نظر آئے گا' : 'Worker Preview'}
              </h3>
              <p className="type-caption text-[#292D3A]/65">
                {language === 'ur' ? 'پبلش کرنے سے پہلے ہر تفصیل چیک کر لیں۔' : 'Review how your listing looks before publishing live.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[40px] px-3.5 rounded-full bg-[#D7E8FA]/60 text-[#3B1EFF] type-caption font-medium"
            >
              {language === 'ur' ? 'تبدیل کریں' : 'Edit'}
            </button>
          </div>

          <ListingCard job={previewJob} language={language} previewMode />

          {description.trim() && (
            <div className="bg-white rounded-[20px] p-5 space-y-1.5">
              <div className="type-caption font-medium text-[#292D3A]/65">
                {language === 'ur' ? 'تفصیل' : 'Description'}
              </div>
              <p className="type-body text-[#292D3A] whitespace-pre-line">{description.trim()}</p>
            </div>
          )}
        </div>
      )}

      {/* Bottom Wizard Navigation Bar */}
      <div className="flex items-center gap-3 pt-1">
        {step > 1 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="min-h-[60px] px-5 rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <ArrowLeft className="w-5 h-5 rtl:rotate-180" strokeWidth={2} />
            <span>{language === 'ur' ? 'پچھلا' : 'Back'}</span>
          </button>
        )}

        {step < 6 ? (
          <button
            type="button"
            onClick={() => {
              if (validateStep(step + 1)) setStep((s) => Math.min(6, s + 1));
            }}
            className="flex-1 min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <span>{step === 5 ? (language === 'ur' ? 'پیش نظارہ دیکھیں' : 'Review Preview') : language === 'ur' ? 'آگے بڑھیں' : 'Next'}</span>
            <ArrowRight className="w-5 h-5 rtl:rotate-180" strokeWidth={2} />
          </button>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit(false)}
            className="flex-1 min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-60"
          >
            {saving ? (
              <Soundbars mode="loading" tone="charcoal" size="sm" />
            ) : (
              <Check className="w-5 h-5" strokeWidth={2.4} />
            )}
            <span>
              {isEditing
                ? language === 'ur'
                  ? 'تبدیلیاں محفوظ کریں'
                  : 'Save Changes'
                : language === 'ur'
                  ? 'ابھی پبلش کریں'
                  : 'Publish Live'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
