import React, { useState } from 'react';
import { Loader2, MapPin, Navigation, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { auth } from '../../lib/firebase.ts';
import { extractLocalityHintFromAddress, sanitizeAddressText } from '../../../shared/marketplace.ts';
import { t } from '../../../shared/i18n.ts';
import type { AddressParts, AppLanguage, GeoCoords } from '../../../shared/types.ts';
import { triggerHaptic } from './DesignSystem.tsx';
import { VoiceTextarea } from './VoiceField.tsx';

export interface AddressFieldValue {
  address: string;
  addressParts?: AddressParts;
  localityHint?: string;
  coords?: GeoCoords | null;
}

interface AddressFieldProps {
  id?: string;
  value: AddressFieldValue;
  onChange: (next: AddressFieldValue) => void;
  city?: string;
  language: AppLanguage;
  variant?: 'light' | 'white';
  label?: string;
  helperText?: string;
  showGeolocation?: boolean;
}

export const AddressField: React.FC<AddressFieldProps> = ({
  id = 'full-address-field',
  value,
  onChange,
  city,
  language,
  variant = 'light',
  label,
  helperText,
  showGeolocation = true,
}) => {
  const [tidying, setTidying] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoStatus, setGeoStatus] = useState('');

  const handleTextChange = (nextText: string) => {
    const trimmedSlice = nextText.slice(0, 250);
    onChange({
      ...value,
      address: trimmedSlice,
      localityHint: extractLocalityHintFromAddress(trimmedSlice),
    });
  };

  const runTidyAddress = async (rawText: string) => {
    const sanitized = sanitizeAddressText(rawText);
    if (!sanitized) return;

    if (!auth.currentUser || sanitized.length < 5) {
      onChange({
        ...value,
        address: sanitized,
        localityHint: extractLocalityHintFromAddress(sanitized),
      });
      return;
    }

    setTidying(true);
    try {
      const res = await apiFetch<{
        tidiedAddress: string;
        addressParts: AddressParts;
        localityHint: string;
      }>('/api/address/tidy', {
        method: 'POST',
        body: JSON.stringify({
          text: sanitized,
          city,
          language,
        }),
      });
      onChange({
        ...value,
        address: res.tidiedAddress || sanitized,
        addressParts: res.addressParts,
        localityHint: res.localityHint || extractLocalityHintFromAddress(res.tidiedAddress || sanitized),
      });
    } catch {
      onChange({
        ...value,
        address: sanitized,
        localityHint: extractLocalityHintFromAddress(sanitized),
      });
    } finally {
      setTidying(false);
    }
  };

  const handleUseMyLocation = () => {
    triggerHaptic(14);
    setGeoStatus('');

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus(
        language === 'ur'
          ? 'اس ڈیوائس پر لوکیشن دستیاب نہیں — اوپر پتہ ٹائپ یا بولیں۔'
          : 'Location is unavailable on this device — please type or speak your address.'
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Round to ~100m accuracy (3 decimals) for privacy
        const roundedLat = Math.round(pos.coords.latitude * 1000) / 1000;
        const roundedLng = Math.round(pos.coords.longitude * 1000) / 1000;
        onChange({
          ...value,
          coords: { lat: roundedLat, lng: roundedLng },
        });
        setLocating(false);
        setGeoStatus(
          language === 'ur'
            ? 'تقریبی مقام محفوظ ہو گیا (~100m پرائیویسی تحفظ کے ساتھ)۔'
            : 'Approximate location pinned (~100m privacy rounding).'
        );
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoStatus(
            language === 'ur'
              ? 'لوکیشن کی اجازت نہیں ملی — کوئی بات نہیں، آپ پتہ لکھ یا بول سکتے ہیں۔'
              : 'Location permission declined — you can type or speak your address above.'
          );
        } else {
          setGeoStatus(
            language === 'ur'
              ? 'مقام حاصل نہیں ہو سکا، براہ کرم پتہ لکھیں یا بولیں۔'
              : 'Could not detect location. Please type or speak your address.'
          );
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  return (
    <div className="space-y-2">
      <VoiceTextarea
        id={id}
        rows={3}
        maxLength={250}
        variant={variant}
        language={language}
        value={value.address || ''}
        onChange={handleTextChange}
        onVoiceCommit={(raw) => {
          void runTidyAddress(raw);
        }}
        label={label || t('fullAddress', language)}
        placeholder={t('addressPlaceholder', language)}
      />

      <p className="type-micro text-[#292D3A]/60 px-1">
        {helperText || t('addressHelper', language)}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {value.address && value.address.trim().length >= 5 && (
          <button
            type="button"
            disabled={tidying}
            onClick={() => void runTidyAddress(value.address)}
            className="min-h-[42px] px-3.5 rounded-full bg-[#D7E8FA]/55 text-[#3B1EFF] type-micro font-medium inline-flex items-center gap-1.5 active:scale-[0.98]"
          >
            {tidying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{t('cleanAddress', language)}</span>
          </button>
        )}

        {showGeolocation && (
          <button
            type="button"
            disabled={locating}
            onClick={handleUseMyLocation}
            className={`min-h-[42px] px-3.5 rounded-full type-micro font-medium inline-flex items-center gap-1.5 border transition-all active:scale-[0.98] ${
              value.coords
                ? 'bg-[#5DF9C0]/30 text-[#292D3A] border-[#5DF9C0]'
                : 'bg-white text-[#292D3A] border-[#292D3A]/15'
            }`}
          >
            {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5 text-[#3B1EFF]" />}
            <span>{t('useMyLocation', language)}</span>
          </button>
        )}

        {value.coords && (
          <span className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-full bg-[#5DF9C0]/25 text-[#292D3A] type-micro font-medium">
            <MapPin className="w-3.5 h-3.5 text-[#3B1EFF]" />
            <span className="tabular-nums">
              {value.coords.lat.toFixed(3)}, {value.coords.lng.toFixed(3)}
            </span>
            <button
              type="button"
              onClick={() => {
                onChange({ ...value, coords: null });
                setGeoStatus('');
              }}
              aria-label="Clear location"
              className="text-[#292D3A]/60 hover:text-[#E5484D]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        )}
      </div>

      {value.localityHint && (
        <div className="type-micro text-[#292D3A]/65 px-1">
          {language === 'ur' ? `مختصر علاقائی اشارہ: ${value.localityHint}` : `Neighborhood preview: ${value.localityHint}`}
        </div>
      )}

      {geoStatus && (
        <div className="type-micro font-medium text-[#3B1EFF] px-1">{geoStatus}</div>
      )}
    </div>
  );
};
