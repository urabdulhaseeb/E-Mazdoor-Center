import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Send,
  Star,
  XCircle,
} from 'lucide-react';
import type { AppLanguage, ApplicationDoc, JobDoc } from '../../../shared/types.ts';
import { getLocalizedCityName, getSkillLabel, normalizeCityValue } from '../../../shared/taxonomy.ts';
import { updateApplicationStatusByContractor } from '../../lib/firestoreData.ts';
import {
  AvatarInitials,
  EmptyState,
  StatusChip,
  triggerHaptic,
} from '../ui/DesignSystem.tsx';
import { SkillBadgeList } from '../ui/SkillPicker.tsx';

interface ApplicantsViewProps {
  job: JobDoc;
  applications: ApplicationDoc[];
  language: AppLanguage;
  onMessageApplicant: (app: ApplicationDoc) => void | Promise<void>;
  onSendOffer: (app: ApplicationDoc) => void;
}

export const ApplicantsView: React.FC<ApplicantsViewProps> = ({
  job,
  applications,
  language,
  onMessageApplicant,
  onSendOffer,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cityFilter, setCityFilter] = useState<string>('all');

  const activeApps = useMemo(
    () =>
      applications
        .filter((a) => a.status !== 'withdrawn')
        .sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0)),
    [applications]
  );

  const applicantCities = useMemo(() => {
    const map = new Map<string, string>();
    for (const app of activeApps) {
      if (!app.workerCity) continue;
      const norm = normalizeCityValue(app.workerCity, app.workerProvince);
      const key = norm.cityId || app.workerCity.toLowerCase();
      if (!map.has(key)) {
        map.set(key, getLocalizedCityName(app.workerCity, language, app.workerProvince));
      }
    }
    return Array.from(map.entries());
  }, [activeApps, language]);

  const visibleApps = useMemo(() => {
    if (cityFilter === 'all') return activeApps;
    return activeApps.filter((a) => {
      const norm = normalizeCityValue(a.workerCity, a.workerProvince);
      return (norm.cityId || a.workerCity.toLowerCase()) === cityFilter;
    });
  }, [activeApps, cityFilter]);

  const jobCityLabel = getLocalizedCityName(job.city, language, job.province);

  const updateStatus = async (app: ApplicationDoc, status: 'shortlisted' | 'declined') => {
    setBusyId(app.id);
    try {
      await updateApplicationStatusByContractor(app.id, status);
      triggerHaptic(18);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4 animate-card-in">
      <div className="bg-white rounded-[20px] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="type-heading text-[#292D3A]">
            {language === 'ur' ? 'دلچسپی رکھنے والے مزدور' : 'Interested Workers'}
          </h2>
          <span className="px-3 py-1 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium tabular-nums">
            {activeApps.length}
          </span>
        </div>
        <p className="type-caption text-[#292D3A]/65">
          {job.title || `${getSkillLabel(job.skill, language)} — ${jobCityLabel}`} ·{' '}
          {language === 'ur'
            ? `${job.filledCount || 0}/${job.headcount} مزدور مکمل`
            : `${job.filledCount || 0}/${job.headcount} filled`}
        </p>

        {applicantCities.length >= 2 && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCityFilter('all')}
              className={`min-h-[38px] px-3.5 rounded-full type-caption font-medium ${
                cityFilter === 'all' ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
              }`}
            >
              {language === 'ur' ? 'سب شہر' : 'All cities'}
            </button>
            {applicantCities.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCityFilter(key)}
                className={`min-h-[38px] px-3.5 rounded-full type-caption font-medium ${
                  cityFilter === key ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {visibleApps.length === 0 ? (
        <EmptyState
          title={language === 'ur' ? 'ابھی کسی مزدور نے درخواست نہیں دی' : 'No applicants yet'}
          message={
            language === 'ur'
              ? 'جیسے ہی مزدور Explore میں آپ کا کام دیکھ کر دلچسپی ظاہر کریں گے، وہ یہاں نظر آئیں گے۔'
              : 'Workers who express interest from Explore will appear here with their match scores.'
          }
        />
      ) : (
        <div className="space-y-3">
          {visibleApps.map((app) => {
            const isBusy = busyId === app.id;
            const reason = language === 'ur' ? app.matchReasonUr : app.matchReasonEn;
            const wCityLabel = getLocalizedCityName(app.workerCity, language, app.workerProvince);
            const wLocation = app.workerLocalityHint ? `${app.workerLocalityHint}, ${wCityLabel}` : wCityLabel;
            return (
              <div key={app.id} className="bg-white rounded-[20px] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <AvatarInitials name={app.workerName} />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="type-heading text-[#292D3A] truncate">{app.workerName}</span>
                        <StatusChip status={app.status} language={language} />
                      </div>
                      <div className="flex flex-wrap items-center gap-3 type-caption text-[#292D3A]/65 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#3B1EFF]" strokeWidth={2} />
                          {wLocation} {app.distanceKm <= 60 ? `(~${app.distanceKm} km)` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 text-[#292D3A] fill-[#292D3A]" strokeWidth={2} />
                          {app.workerRating > 0 ? app.workerRating.toFixed(1) : language === 'ur' ? 'نیا' : 'New'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Briefcase className="w-3.5 h-3.5" strokeWidth={2} />
                          {app.workerJobsCompleted} {language === 'ur' ? 'کام' : 'jobs'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span className="px-3 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium tabular-nums shrink-0">
                    {app.matchScore}%
                  </span>
                </div>

                {/* Skills */}
                <SkillBadgeList
                  skills={app.workerSkills}
                  customSkills={app.workerCustomSkills}
                  language={language}
                  compact
                />

                {reason && (
                  <p className="type-caption text-[#292D3A]/75 bg-[#D7E8FA]/40 rounded-[14px] px-3.5 py-2.5">
                    {reason}
                  </p>
                )}

                {app.message && (
                  <div className="p-3.5 rounded-[14px] bg-[#292D3A]/5 text-[#292D3A] type-caption">
                    “{app.message}”
                  </div>
                )}

                {/* Actions */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onMessageApplicant(app)}
                    className="min-h-[48px] px-3 rounded-[14px] bg-[#D7E8FA]/70 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                  >
                    <MessageCircle className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
                    <span>{language === 'ur' ? 'پیغام' : 'Message'}</span>
                  </button>

                  {app.status !== 'shortlisted' && app.status !== 'offered' && app.status !== 'hired' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void updateStatus(app, 'shortlisted')}
                      className="min-h-[48px] px-3 rounded-[14px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
                      <span>{language === 'ur' ? 'شارٹ لسٹ' : 'Shortlist'}</span>
                    </button>
                  )}

                  {app.status !== 'declined' && app.status !== 'hired' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void updateStatus(app, 'declined')}
                      className="min-h-[48px] px-3 rounded-[14px] bg-white border border-[#E5484D]/35 text-[#E5484D] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <XCircle className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'مسترد' : 'Decline'}</span>
                    </button>
                  )}

                  {app.status !== 'hired' && app.status !== 'declined' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onSendOffer(app)}
                      className="min-h-[48px] px-3 rounded-[14px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <Send className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'آفر بھیجیں' : 'Send offer'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
