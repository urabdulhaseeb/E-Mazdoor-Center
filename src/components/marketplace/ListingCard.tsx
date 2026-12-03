import React from 'react';
import {
  Bookmark,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  ShieldCheck,
  Star,
  Users,
  Utensils,
  Car,
  Wrench,
  Home,
  Zap,
} from 'lucide-react';
import type { AppLanguage, JobDoc } from '../../../shared/types.ts';
import { getSkillLabel } from '../../../shared/taxonomy.ts';
import {
  formatDurationLabel,
  formatRelativeTime,
  formatWageRange,
  type ListingFitScore,
} from '../../../shared/marketplace.ts';
import { StatusChip } from '../ui/DesignSystem.tsx';

interface ListingCardProps {
  job: JobDoc;
  language: AppLanguage;
  fit?: ListingFitScore | null;
  isSaved?: boolean;
  hasApplied?: boolean;
  onToggleSave?: (e: React.MouseEvent) => void;
  onClick?: () => void;
  previewMode?: boolean;
}

export const ListingCard: React.FC<ListingCardProps> = ({
  job,
  language,
  fit,
  isSaved = false,
  hasApplied = false,
  onToggleSave,
  onClick,
  previewMode = false,
}) => {
  const skills = job.skills && job.skills.length > 0 ? job.skills : [job.skill];
  const title = job.title?.trim() || `${getSkillLabel(job.skill, language)} — ${job.area}`;
  const isUrgent = job.urgency === 'urgent';
  const remaining = Math.max(0, job.headcount - (job.filledCount || 0));

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      className={`bg-white rounded-[20px] p-5 space-y-3.5 transition-transform ${
        onClick ? 'cursor-pointer active:scale-[0.99]' : ''
      } ${isUrgent ? 'border-2 border-[#3B1EFF]' : 'border border-[#292D3A]/10'}`}
    >
      {/* Top Row: Urgency + Match / Applied + Bookmark */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {isUrgent && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#3B1EFF] text-white type-caption font-medium">
              <Zap className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>{language === 'ur' ? 'فوری (48 گھنٹے)' : 'Urgent'}</span>
            </span>
          )}
          {hasApplied && (
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.2} />
              <span>{language === 'ur' ? 'درخواست دی گئی' : 'Applied'}</span>
            </span>
          )}
          {fit && !hasApplied && (
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium tabular-nums">
              {fit.score}% {language === 'ur' ? 'میچ' : 'match'}
            </span>
          )}
          {job.editedAt && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#292D3A]/10 text-[#292D3A]/70 type-caption">
              {language === 'ur' ? 'تبدیل شدہ' : 'Edited'}
            </span>
          )}
          {previewMode && <StatusChip status={job.status} language={language} />}
        </div>

        {onToggleSave && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave(e);
            }}
            aria-label={isSaved ? 'Remove bookmark' : 'Save job'}
            className={`min-h-[44px] min-w-[44px] -mt-1 -me-1 rounded-full flex items-center justify-center transition-colors ${
              isSaved ? 'bg-[#3B1EFF]/10 text-[#3B1EFF]' : 'text-[#292D3A]/60 hover:bg-[#D7E8FA]/50'
            }`}
          >
            <Bookmark className="w-5 h-5" strokeWidth={2} fill={isSaved ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      {/* Main Content + Optional Cover Thumb */}
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0 flex-1">
          {/* Hero Pay Amount (Biggest thing on the card) */}
          <div className="type-title text-[#292D3A] tabular-nums leading-tight">
            {formatWageRange(job, language)}
          </div>
          <h3 className="type-heading text-[#292D3A] line-clamp-2">{title}</h3>
        </div>

        {job.coverThumb && (
          <img
            src={job.coverThumb}
            alt={title}
            loading="lazy"
            className="w-20 h-20 rounded-[14px] object-cover border border-[#292D3A]/10 shrink-0 bg-[#D7E8FA]/40"
          />
        )}
      </div>

      {/* Skills Chips */}
      <div className="flex flex-wrap gap-1.5">
        {skills.slice(0, 3).map((sk) => (
          <span
            key={sk}
            className="px-3 py-1 rounded-full bg-[#D7E8FA] text-[#292D3A] type-caption font-medium"
          >
            {getSkillLabel(sk, language)}
          </span>
        ))}
        {job.otherSkill && (
          <span className="px-3 py-1 rounded-full bg-[#D7E8FA] text-[#292D3A] type-caption font-medium">
            {job.otherSkill}
          </span>
        )}
      </div>

      {/* Key Meta Row */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 type-caption text-[#292D3A]/75 tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-[#3B1EFF] shrink-0" strokeWidth={2} />
          <span>
            {job.area}, {job.city}
            {fit && fit.distanceKm <= 60 ? ` · ~${fit.distanceKm} km` : ''}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="w-4 h-4 text-[#292D3A]/60 shrink-0" strokeWidth={2} />
          <span>{job.startDate || job.date}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-4 h-4 text-[#292D3A]/60 shrink-0" strokeWidth={2} />
          <span>{formatDurationLabel(job, language)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Users className="w-4 h-4 text-[#292D3A]/60 shrink-0" strokeWidth={2} />
          <span>
            {language === 'ur' ? `${remaining} خالی` : `${remaining} left`} ({job.filledCount || 0}/{job.headcount})
          </span>
        </span>
      </div>

      {/* Extras Badges */}
      {job.extras && (job.extras.meals || job.extras.transport || job.extras.tools || job.extras.accommodation) && (
        <div className="flex flex-wrap gap-2">
          {job.extras.meals && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#5DF9C0]/45 text-[#292D3A] type-caption">
              <Utensils className="w-3.5 h-3.5" strokeWidth={2} />
              <span>{language === 'ur' ? 'کھانا' : 'Meals'}</span>
            </span>
          )}
          {job.extras.transport && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#5DF9C0]/45 text-[#292D3A] type-caption">
              <Car className="w-3.5 h-3.5" strokeWidth={2} />
              <span>{language === 'ur' ? 'سواری' : 'Transport'}</span>
            </span>
          )}
          {job.extras.tools && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D7E8FA]/70 text-[#292D3A] type-caption">
              <Wrench className="w-3.5 h-3.5" strokeWidth={2} />
              <span>{language === 'ur' ? 'اوزار' : 'Tools'}</span>
            </span>
          )}
          {job.extras.accommodation && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D7E8FA]/70 text-[#292D3A] type-caption">
              <Home className="w-3.5 h-3.5" strokeWidth={2} />
              <span>{language === 'ur' ? 'رہائش' : 'Stay'}</span>
            </span>
          )}
        </div>
      )}

      {/* Footer: Contractor Info & Posted Time */}
      <div className="pt-3 border-t border-[#292D3A]/10 flex items-center justify-between gap-2 type-caption text-[#292D3A]/65">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-[#292D3A] truncate">{job.contractorName}</span>
          {job.contractorVerified && (
            <span className="inline-flex items-center gap-0.5 text-[#3B1EFF] shrink-0" title="Verified contractor">
              <ShieldCheck className="w-4 h-4" strokeWidth={2} />
            </span>
          )}
          {typeof job.contractorRating === 'number' && job.contractorRating > 0 && (
            <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0">
              <Star className="w-3.5 h-3.5 text-[#292D3A] fill-[#292D3A]" strokeWidth={2} />
              <span>{job.contractorRating.toFixed(1)}</span>
            </span>
          )}
        </div>
        <span className="shrink-0 tabular-nums">{formatRelativeTime(job.createdAt, language)}</span>
      </div>
    </div>
  );
};
