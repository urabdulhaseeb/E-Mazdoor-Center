import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, X } from 'lucide-react';
import type { AppLanguage } from '../../../shared/types.ts';

let openSheetLockCount = 0;

/**
 * Format daily wages consistently in Western tabular numerals:
 * English -> "PKR 3,500"
 * Urdu    -> "3,500 روپے"
 */
export function formatWage(amount: number, language: AppLanguage): string {
  const formatted = Math.round(amount).toLocaleString('en-US');
  return language === 'ur' ? `${formatted} روپے` : `PKR ${formatted}`;
}

/**
 * Subtle tactile haptic feedback where supported by device.
 */
export function triggerHaptic(pattern: number | number[] = 18): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore unsupported environments
  }
}

/**
 * Official E Mazdoor Center brand mark (/app-icon.png).
 */
export const AppBrandIcon: React.FC<{
  size?: 'xs' | 'sm' | 'md' | 'lg';
  withBackdrop?: boolean;
  className?: string;
}> = ({ size = 'sm', withBackdrop = false, className = '' }) => {
  const dim =
    size === 'lg'
      ? 'w-16 h-16'
      : size === 'md'
        ? 'w-11 h-11'
        : size === 'xs'
          ? 'w-6 h-6'
          : 'w-8 h-8';
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 ${
        withBackdrop ? 'rounded-[12px] bg-white p-1.5 shadow-sm' : ''
      } ${dim} ${className}`}
    >
      <img src="/app-icon.png" alt="E Mazdoor Center" className="w-full h-full object-contain" />
    </span>
  );
};

/**
 * Signature "Soundbar" motif: vertical rounded bars used for mic waveforms,
 * calm thinking/loading waves, and speaking indicators.
 */
export const Soundbars: React.FC<{
  mode?: 'idle' | 'listening' | 'thinking' | 'speaking' | 'loading';
  tone?: 'ocean' | 'mint' | 'charcoal' | 'white';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ mode = 'idle', tone = 'ocean', size = 'md', className = '' }) => {
  const heights = size === 'lg' ? [18, 32, 42, 26, 38, 22, 14] : size === 'sm' ? [8, 14, 18, 12, 16] : [12, 22, 30, 18, 26, 14];
  const barWidth = size === 'lg' ? 'w-[5px]' : size === 'sm' ? 'w-[3px]' : 'w-[4px]';
  const gap = size === 'lg' ? 'gap-[5px]' : size === 'sm' ? 'gap-[3px]' : 'gap-[4px]';

  const colorClass =
    tone === 'mint'
      ? 'bg-[#5DF9C0]'
      : tone === 'charcoal'
        ? 'bg-[#292D3A]'
        : tone === 'white'
          ? 'bg-white'
          : 'bg-[#3B1EFF]';

  const animClass =
    mode === 'listening'
      ? 'animate-bar-listen'
      : mode === 'thinking' || mode === 'loading' || mode === 'speaking'
        ? 'animate-bar-calm'
        : '';

  return (
    <div
      className={`inline-flex items-center justify-center ${gap} ${className}`}
      aria-hidden="true"
    >
      {heights.map((h, i) => (
        <span
          key={i}
          className={`${barWidth} rounded-full ${colorClass} ${animClass}`}
          style={{
            height: `${h}px`,
            animationDelay: animClass ? `${i * 95}ms` : undefined,
          }}
        />
      ))}
    </div>
  );
};

/**
 * Circular initials avatar on Ocean Blue 10% tint.
 */
export const AvatarInitials: React.FC<{
  name: string;
  size?: 'sm' | 'md' | 'lg';
  dark?: boolean;
}> = ({ name, size = 'md', dark = false }) => {
  const parts = (name || 'M').trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase()
      : (parts[0]?.slice(0, 2) || 'EM').toUpperCase();

  const sizeClass =
    size === 'lg'
      ? 'w-14 h-14 text-[20px]'
      : size === 'sm'
        ? 'w-10 h-10 text-[14px]'
        : 'w-12 h-12 text-[16px]';

  return (
    <div
      className={`${sizeClass} rounded-full flex items-center justify-center font-medium shrink-0 select-none ${
        dark ? 'bg-white/12 text-white' : 'bg-[#3B1EFF]/10 text-[#3B1EFF]'
      }`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
};

/**
 * Strictly tokenized status chip:
 * Open/Invited -> Ocean Blue 10% bg, Ocean Blue text
 * Negotiating/In Progress -> Charcoal 10% bg, Charcoal text
 * Confirmed/Accepted -> Mint bg, Charcoal text
 * Completed -> Charcoal 10% bg, Charcoal text
 * Cancelled/No deal/Declined/Disputed/Flagged -> Red 10% bg, Red text
 */
export const StatusChip: React.FC<{
  status: string;
  language: AppLanguage;
  onDark?: boolean;
}> = ({ status, language, onDark = false }) => {
  const normalized = (status || 'open').toLowerCase();

  let style = 'bg-[#3B1EFF]/10 text-[#3B1EFF]';
  let labelEn = status;
  let labelUr = status;

  if (
    normalized === 'confirmed' ||
    normalized === 'accepted' ||
    normalized === 'cleared' ||
    normalized === 'hired' ||
    normalized === 'filled'
  ) {
    style = 'bg-[#5DF9C0] text-[#292D3A]';
    labelEn =
      normalized === 'cleared'
        ? 'Cleared'
        : normalized === 'hired'
          ? 'Hired'
          : normalized === 'filled'
            ? 'Filled'
            : 'Confirmed';
    labelUr =
      normalized === 'cleared'
        ? 'کلیئر'
        : normalized === 'hired'
          ? 'منتخب'
          : normalized === 'filled'
            ? 'مکمل بھر گیا'
            : 'پکا ہو گیا';
  } else if (
    normalized === 'open' ||
    normalized === 'invited' ||
    normalized === 'matching' ||
    normalized === 'interested' ||
    normalized === 'shortlisted' ||
    normalized === 'offered'
  ) {
    style = onDark ? 'bg-[#3B1EFF] text-white' : 'bg-[#3B1EFF]/10 text-[#3B1EFF]';
    labelEn =
      normalized === 'invited'
        ? 'Invited'
        : normalized === 'interested'
          ? 'Interested'
          : normalized === 'shortlisted'
            ? 'Shortlisted'
            : normalized === 'offered'
              ? 'Offered'
              : 'Open';
    labelUr =
      normalized === 'invited'
        ? 'نیا آفر'
        : normalized === 'interested'
          ? 'دلچسپی'
          : normalized === 'shortlisted'
            ? 'شارٹ لسٹ'
            : normalized === 'offered'
              ? 'پیشکش'
              : 'کھلا';
  } else if (
    normalized === 'negotiating' ||
    normalized === 'active' ||
    normalized === 'in_progress' ||
    normalized === 'draft' ||
    normalized === 'paused' ||
    normalized === 'partially_filled' ||
    normalized === 'closed' ||
    normalized === 'expired' ||
    normalized === 'withdrawn' ||
    normalized === 'reviewed' ||
    normalized === 'dismissed'
  ) {
    style = onDark ? 'bg-white/15 text-white' : 'bg-[#292D3A]/10 text-[#292D3A]';
    labelEn =
      normalized === 'in_progress'
        ? 'In progress'
        : normalized === 'draft'
          ? 'Draft'
          : normalized === 'paused'
            ? 'Paused'
            : normalized === 'partially_filled'
              ? 'Partially filled'
              : normalized === 'closed'
                ? 'Closed'
                : normalized === 'expired'
                  ? 'Expired'
                  : normalized === 'withdrawn'
                    ? 'Withdrawn'
                    : normalized === 'reviewed'
                      ? 'Reviewed'
                      : normalized === 'dismissed'
                        ? 'Dismissed'
                        : 'Negotiating';
    labelUr =
      normalized === 'in_progress'
        ? 'جاری ہے'
        : normalized === 'draft'
          ? 'مسودہ'
          : normalized === 'paused'
            ? 'روکا ہوا'
            : normalized === 'partially_filled'
              ? 'جزوی مکمل'
              : normalized === 'closed'
                ? 'بند'
                : normalized === 'expired'
                  ? 'ختم شدہ'
                  : normalized === 'withdrawn'
                    ? 'واپس لیا'
                    : normalized === 'reviewed'
                      ? 'جائزہ مکمل'
                      : normalized === 'dismissed'
                        ? 'خارج'
                        : 'بات چیت';
  } else if (normalized === 'completed') {
    style = onDark ? 'bg-white/15 text-white' : 'bg-[#292D3A]/10 text-[#292D3A]';
    labelEn = 'Completed';
    labelUr = 'مکمل';
  } else if (
    normalized === 'cancelled' ||
    normalized === 'no_deal' ||
    normalized === 'declined' ||
    normalized === 'disputed' ||
    normalized === 'flagged' ||
    normalized === 'hidden' ||
    normalized === 'blocked'
  ) {
    style = onDark ? 'bg-[#E5484D]/25 text-white' : 'bg-[#E5484D]/10 text-[#E5484D]';
    labelEn =
      normalized === 'no_deal'
        ? 'No deal'
        : normalized === 'declined'
          ? 'Declined'
          : normalized === 'disputed'
            ? 'Dispute'
            : normalized === 'flagged'
              ? 'Flagged'
              : normalized === 'hidden'
                ? 'Hidden'
                : normalized === 'blocked'
                  ? 'Blocked'
                  : 'Cancelled';
    labelUr =
      normalized === 'no_deal'
        ? 'طے نہ ہوا'
        : normalized === 'declined'
          ? 'رد'
          : normalized === 'disputed'
            ? 'مسئلہ'
            : normalized === 'flagged'
              ? 'فلیگ شدہ'
              : normalized === 'hidden'
                ? 'چھپا ہوا'
                : normalized === 'blocked'
                  ? 'بلاک'
                  : 'منسوخ';
  }

  return (
    <span
      className={`inline-flex items-center px-3 py-1 rounded-full type-caption font-medium whitespace-nowrap shrink-0 ${style}`}
    >
      {language === 'ur' ? labelUr : labelEn}
    </span>
  );
};

/**
 * Separated 4–6 digit PIN box input for low-literacy workers.
 * Preserves the exact underlying string state (4 to 6 numeric digits) with show/hide toggle.
 */
export const PinBoxInput: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  language: AppLanguage;
  required?: boolean;
}> = ({ id, label, value, onChange, language, required = true }) => {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const digits = value.replace(/\D/g, '').slice(0, 6);
  const boxCount = 6;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="type-caption font-medium text-[#292D3A]">
          {label}
        </label>
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="min-h-[36px] px-2.5 rounded-full text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1.5 hover:bg-[#3B1EFF]/10 transition-colors"
          aria-label={visible ? 'Hide PIN' : 'Show PIN'}
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          <span>{visible ? (language === 'ur' ? 'چھپائیں' : 'Hide') : language === 'ur' ? 'دکھائیں' : 'Show'}</span>
        </button>
      </div>

      <div
        className="relative"
        onClick={() => inputRef.current?.focus()}
      >
        {/* Real accessible numeric input overlaid transparently for native keypad & autofill */}
        <input
          ref={inputRef}
          id={id}
          type={visible ? 'text' : 'password'}
          inputMode="numeric"
          pattern="\d{4,6}"
          maxLength={6}
          required={required}
          dir="ltr"
          value={digits}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          aria-label={label}
        />

        {/* Visual 6 separated boxes (4 required, 2 optional subtle) */}
        <div dir="ltr" className="grid grid-cols-6 gap-2">
          {Array.from({ length: boxCount }).map((_, idx) => {
            const char = digits[idx] || '';
            const isActive = idx === Math.min(digits.length, boxCount - 1);
            const isOptionalEmpty = idx >= 4 && !char;
            return (
              <div
                key={idx}
                className={`h-[56px] rounded-[16px] flex items-center justify-center text-[22px] font-medium tabular-nums transition-all ${
                  char
                    ? 'bg-white border-2 border-[#3B1EFF] text-[#292D3A]'
                    : isActive
                      ? 'bg-white border-2 border-[#3B1EFF]/60 text-[#292D3A]'
                      : isOptionalEmpty
                        ? 'bg-[#D7E8FA]/40 border border-dashed border-[#292D3A]/15 text-[#292D3A]/35'
                        : 'bg-[#D7E8FA]/55 border border-[#292D3A]/10 text-[#292D3A]/40'
                }`}
              >
                {char ? (visible ? char : '•') : isOptionalEmpty ? '' : ''}
              </div>
            );
          })}
        </div>
      </div>
      <p className="type-caption text-[#292D3A]/65">
        {language === 'ur' ? '4 سے 6 ہندسوں کا پن درج کریں' : 'Enter 4 to 6 digits'}
      </p>
    </div>
  );
};

/**
 * Stacked-card Bottom Sheet rendered via React Portal on document.body
 * so parent transforms, sticky headers, or backdrop-blur never clip or trap it.
 */
export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: string;
  trailing?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, trailing, footer, children }) => {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    openSheetLockCount += 1;
    if (openSheetLockCount === 1) {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      openSheetLockCount = Math.max(0, openSheetLockCount - 1);
      if (openSheetLockCount === 0) {
        document.body.style.overflow = '';
      }
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
      className="fixed inset-0 z-[100] bg-[#292D3A]/50 flex items-end sm:items-center justify-center p-0 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-[28px] sm:rounded-[28px] shadow-sheet max-h-[88dvh] flex flex-col animate-sheet-up overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Stacked sheet drag pill */}
        <div className="pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#292D3A]/15" />
        </div>

        {(title || trailing) && (
          <div className="px-5 py-3 flex items-center justify-between gap-3 border-b border-[#292D3A]/10 shrink-0">
            <h3 className="type-heading text-[#292D3A] min-w-0 flex-1 truncate py-0.5">{title}</h3>
            <div className="flex items-center gap-2 shrink-0">
              {trailing}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="min-h-[44px] min-w-[44px] rounded-full bg-[#D7E8FA]/45 flex items-center justify-center text-[#292D3A] hover:bg-[#D7E8FA]/80 active:scale-95 transition-all"
              >
                <X className="w-5 h-5" strokeWidth={2} />
              </button>
            </div>
          </div>
        )}

        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 ${footer ? '' : 'pb-6 pb-safe'}`}>
          {children}
        </div>

        {footer && (
          <div className="shrink-0 px-5 py-4 pb-safe border-t border-[#292D3A]/10 bg-white">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

/**
 * Minimal Empty State using Soundbars or single rounded line icon + 1 sentence + optional CTA.
 */
export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, message, actionLabel, onAction }) => (
  <div className="bg-white rounded-[20px] p-8 text-center space-y-4 animate-card-in">
    <div className="mx-auto w-14 h-14 rounded-full bg-[#D7E8FA] flex items-center justify-center text-[#3B1EFF]">
      {icon || <AppBrandIcon size="sm" />}
    </div>
    <div className="space-y-1 max-w-sm mx-auto">
      <h3 className="type-heading text-[#292D3A]">{title}</h3>
      {message && <p className="type-caption text-[#292D3A]/65">{message}</p>}
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="min-h-[56px] px-6 rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98] transition-transform inline-flex items-center justify-center"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

function formatReadableToast(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        if (/permission/i.test(parsed.error)) {
          return 'Database permission error. Please try again.';
        }
        return parsed.error;
      }
    } catch {
      // fall through
    }
  }
  return trimmed;
}

/**
 * Top Toast notification: Charcoal bg, white text, auto-hides after 4 seconds.
 * Portaled to document.body so it always floats cleanly above sheets and sticky headers.
 */
export const ToastBanner: React.FC<{
  message: string;
  onDone?: () => void;
}> = ({ message, onDone }) => {
  useEffect(() => {
    if (!message || !onDone) return;
    const timer = window.setTimeout(onDone, 4000);
    return () => window.clearTimeout(timer);
  }, [message, onDone]);

  if (!message || typeof document === 'undefined') return null;
  const readable = formatReadableToast(message);

  return createPortal(
    <div
      role="status"
      className="fixed top-4 inset-x-4 z-[110] max-w-md mx-auto bg-[#292D3A] text-white rounded-[16px] px-4 py-3.5 type-caption font-medium shadow-sheet animate-card-in flex items-center justify-between gap-3 overflow-hidden"
    >
      <span className="min-w-0 flex-1 break-words line-clamp-3">{readable}</span>
      {onDone && (
        <button
          type="button"
          onClick={onDone}
          aria-label="Dismiss"
          className="min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>,
    document.body
  );
};
