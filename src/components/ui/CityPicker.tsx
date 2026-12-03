import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Globe, MapPin, Plus, Search, X } from 'lucide-react';
import {
  getCitiesByProvince,
  getCityByIdOrName,
  getLocalizedCityName,
  getProvinceLabel,
  normalizeCityValue,
  normalizeCustomCityName,
  PAKISTAN_CITIES,
  POPULAR_CITIES,
  PROVINCES,
  resolveCityFromTextOrSpeech,
  searchCities,
  type CityEntry,
  type ProvinceId,
} from '../../../shared/cities.ts';
import { t } from '../../../shared/i18n.ts';
import type { AppLanguage, CustomCityInfo, WillingToWorkIn } from '../../../shared/types.ts';
import { BottomSheet, triggerHaptic } from './DesignSystem.tsx';
import { VoiceInput } from './VoiceField.tsx';

export interface CitySelectionValue {
  city: string; // empty string allowed only when "All Pakistan" filter is selected
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
}

const LAST_CITY_STORAGE_KEY = 'emazdoor_last_city_v1';

export function readLastUsedCity(): CitySelectionValue | null {
  try {
    const raw = localStorage.getItem(LAST_CITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CitySelectionValue;
    if (parsed && parsed.city) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function writeLastUsedCity(val: CitySelectionValue): void {
  if (!val.city || val.city === 'ALL') return;
  try {
    localStorage.setItem(LAST_CITY_STORAGE_KEY, JSON.stringify(val));
  } catch {
    // ignore storage quota
  }
}

interface CityPickerSheetProps {
  open: boolean;
  onClose: () => void;
  value?: CitySelectionValue | null;
  onSelect: (next: CitySelectionValue) => void;
  language: AppLanguage;
  title?: string;
  allowAllPakistan?: boolean;
  excludedCityIds?: string[];
}

export const CityPickerSheet: React.FC<CityPickerSheetProps> = ({
  open,
  onClose,
  value,
  onSelect,
  language,
  title,
  allowAllPakistan = false,
  excludedCityIds = [],
}) => {
  const [query, setQuery] = useState('');
  const [spokenConfirmCity, setSpokenConfirmCity] = useState<CityEntry | null>(null);
  const [customMode, setCustomMode] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customProvince, setCustomProvince] = useState<ProvinceId>('punjab');
  const [customError, setCustomError] = useState('');

  const lastUsed = useMemo(() => (open ? readLastUsedCity() : null), [open]);

  const pinnedCity: CityEntry | null = useMemo(() => {
    const candidate = value?.city || lastUsed?.city;
    if (!candidate || candidate === 'ALL') return null;
    return getCityByIdOrName(candidate, value?.province || lastUsed?.province);
  }, [value?.city, value?.province, lastUsed?.city, lastUsed?.province]);

  const filteredCities = useMemo(() => {
    const hits = searchCities(query);
    if (excludedCityIds.length === 0) return hits;
    return hits.filter((c) => !excludedCityIds.includes(c.id));
  }, [query, excludedCityIds]);

  const popularFiltered = useMemo(
    () => POPULAR_CITIES.filter((c) => !excludedCityIds.includes(c.id)),
    [excludedCityIds]
  );

  const resetAndClose = () => {
    setQuery('');
    setSpokenConfirmCity(null);
    setCustomMode(false);
    setCustomName('');
    setCustomError('');
    onClose();
  };

  const commitCityEntry = (entry: CityEntry) => {
    triggerHaptic(14);
    const next: CitySelectionValue = {
      city: entry.en,
      cityId: entry.id,
      province: entry.province,
      customCity: null,
    };
    writeLastUsedCity(next);
    onSelect(next);
    resetAndClose();
  };

  const handleVoiceSearchCommit = (raw: string) => {
    const resolved = resolveCityFromTextOrSpeech(raw);
    if (resolved.city) {
      setSpokenConfirmCity(resolved.city);
      setQuery(language === 'ur' ? resolved.city.ur : resolved.city.en);
    } else if (raw.trim().length >= 2) {
      setSpokenConfirmCity(null);
      setCustomName(normalizeCustomCityName(raw));
    }
  };

  const handleSaveCustomCity = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeCustomCityName(customName);
    if (cleaned.length < 2) {
      setCustomError(
        language === 'ur' ? 'براہ کرم کم از کم 2 حروف کا شہر کا نام لکھیں۔' : 'Please enter a valid city name (min 2 letters).'
      );
      return;
    }

    // Automatically de-duplicate if it actually matches an existing city on the master list
    const existingMatch = getCityByIdOrName(cleaned, customProvince);
    if (existingMatch && existingMatch.province === customProvince) {
      commitCityEntry(existingMatch);
      return;
    }

    const norm = normalizeCityValue(cleaned, customProvince);
    const next: CitySelectionValue = {
      city: norm.city,
      cityId: norm.cityId,
      province: norm.province,
      customCity: norm.customCity || {
        name: norm.city,
        province: norm.province,
        normalizedKey: `${norm.city.toLowerCase().replace(/\s+/g, '_')}_${norm.province}`,
      },
    };
    triggerHaptic(16);
    writeLastUsedCity(next);
    onSelect(next);
    resetAndClose();
  };

  const renderCityRow = (c: CityEntry, keyPrefix: string) => {
    const selected = value?.cityId ? value.cityId === c.id : value?.city?.toLowerCase() === c.en.toLowerCase();
    return (
      <button
        key={`${keyPrefix}_${c.id}`}
        type="button"
        onClick={() => commitCityEntry(c)}
        className={`w-full min-h-[60px] px-4 py-3 rounded-[16px] flex items-center justify-between gap-3 text-start transition-all active:scale-[0.99] ${
          selected
            ? 'bg-[#3B1EFF] text-white'
            : 'bg-[#D7E8FA]/35 hover:bg-[#D7E8FA]/65 text-[#292D3A]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="type-body font-medium truncate">
            {language === 'ur' ? c.ur : c.en}
          </div>
          <div className={`type-caption truncate ${selected ? 'text-white/80' : 'text-[#292D3A]/60'}`}>
            {language === 'ur' ? c.en : c.ur} · {getProvinceLabel(c.province, language)}
          </div>
        </div>
        {selected && <Check className="w-5 h-5 text-[#5DF9C0] shrink-0" strokeWidth={2.5} />}
      </button>
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={resetAndClose}
      title={title || t('selectCity', language)}
      footer={
        customMode ? (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setCustomMode(false);
                setCustomError('');
              }}
              className="min-h-[52px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium"
            >
              {t('back', language)}
            </button>
            <button
              type="submit"
              form="custom-city-form"
              className="min-h-[52px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium"
            >
              {t('confirm', language)}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setCustomMode(true);
              if (query.trim() && !customName) {
                setCustomName(normalizeCustomCityName(query));
              }
            }}
            className="w-full min-h-[52px] px-4 rounded-[16px] bg-[#D7E8FA]/55 text-[#3B1EFF] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.99]"
          >
            <Plus className="w-5 h-5" strokeWidth={2} />
            <span>{t('myCityNotListed', language)}</span>
          </button>
        )
      }
    >
      {customMode ? (
        <form id="custom-city-form" onSubmit={handleSaveCustomCity} className="space-y-4">
          <VoiceInput
            id="custom-city-input"
            label={t('enterCityName', language)}
            value={customName}
            onChange={(v) => {
              setCustomName(v);
              setCustomError('');
            }}
            language={language}
            maxLength={60}
            placeholder={language === 'ur' ? 'مثلاً: ٹیکسلا یا صادق آباد' : 'e.g. Taxila or Pasni'}
          />

          <div className="space-y-2">
            <label className="block type-caption font-medium text-[#292D3A]">
              {t('province', language)}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PROVINCES.map((prov) => {
                const active = customProvince === prov.id;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => setCustomProvince(prov.id)}
                    className={`min-h-[52px] px-4 py-2.5 rounded-[14px] text-start type-caption font-medium border transition-all ${
                      active
                        ? 'bg-[#3B1EFF] text-white border-[#3B1EFF]'
                        : 'bg-[#D7E8FA]/35 text-[#292D3A] border-transparent hover:border-[#292D3A]/15'
                    }`}
                  >
                    {language === 'ur' ? prov.ur : prov.en}
                  </button>
                );
              })}
            </div>
          </div>

          {customError && (
            <div className="p-3 rounded-[14px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
              {customError}
            </div>
          )}
        </form>
      ) : (
        <div className="space-y-4">
          {/* Voice + keyboard search bar */}
          <VoiceInput
            id="city-search-input"
            value={query}
            onChange={(next) => {
              setQuery(next);
              if (!next.trim()) setSpokenConfirmCity(null);
            }}
            onVoiceCommit={handleVoiceSearchCommit}
            language={language}
            variant="white"
            leadingIcon={<Search className="w-4 h-4" strokeWidth={2} />}
            placeholder={t('searchCityHint', language)}
            trailingAction={
              query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSpokenConfirmCity(null);
                  }}
                  aria-label="Clear"
                  className="min-h-[38px] min-w-[38px] rounded-[10px] flex items-center justify-center text-[#292D3A]/60 hover:bg-[#D7E8FA]/50"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : undefined
            }
          />

          {/* Voice spoken city confirmation banner */}
          {spokenConfirmCity && (
            <div className="p-4 rounded-[18px] bg-[#5DF9C0]/25 border border-[#5DF9C0] space-y-2.5 animate-card-in">
              <div className="type-body font-medium text-[#292D3A]">
                {language === 'ur'
                  ? `کیا آپ کا شہر ${spokenConfirmCity.ur} ہے؟`
                  : `Is your city ${spokenConfirmCity.en}?`}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => commitCityEntry(spokenConfirmCity)}
                  className="flex-1 min-h-[48px] px-4 rounded-[14px] bg-[#3B1EFF] text-white type-caption font-medium"
                >
                  {language === 'ur' ? 'ہاں، یہی شہر ہے' : 'Yes, select city'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSpokenConfirmCity(null);
                    setQuery('');
                  }}
                  className="min-h-[48px] px-4 rounded-[14px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium"
                >
                  {language === 'ur' ? 'نہیں' : 'No'}
                </button>
              </div>
            </div>
          )}

          {/* Optional All Pakistan filter choice */}
          {allowAllPakistan && !query.trim() && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(14);
                onSelect({ city: '', cityId: '', province: undefined, customCity: null });
                resetAndClose();
              }}
              className={`w-full min-h-[58px] px-4 py-3 rounded-[16px] flex items-center justify-between gap-3 transition-all ${
                !value?.city
                  ? 'bg-[#3B1EFF] text-white'
                  : 'bg-[#D7E8FA]/60 text-[#292D3A]'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Globe className="w-5 h-5 shrink-0" strokeWidth={2} />
                <span className="type-body font-medium">{t('allPakistan', language)}</span>
              </div>
              {!value?.city && <Check className="w-5 h-5 text-[#5DF9C0]" strokeWidth={2.5} />}
            </button>
          )}

          {query.trim() ? (
            <div className="space-y-2">
              {filteredCities.length > 0 ? (
                filteredCities.map((c) => renderCityRow(c, 'search'))
              ) : (
                <div className="p-6 rounded-[18px] bg-[#D7E8FA]/35 text-center space-y-3">
                  <p className="type-body text-[#292D3A]">
                    {language === 'ur'
                      ? `"${query}" فہرست میں نہیں ملا۔`
                      : `No match found for "${query}".`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomName(normalizeCustomCityName(query));
                      setCustomMode(true);
                    }}
                    className="min-h-[48px] px-5 rounded-[14px] bg-[#3B1EFF] text-white type-caption font-medium"
                  >
                    {t('myCityNotListed', language)}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Pinned current or last-used city */}
              {pinnedCity && !excludedCityIds.includes(pinnedCity.id) && (
                <div className="space-y-2">
                  <div className="type-caption font-medium text-[#3B1EFF]">
                    {language === 'ur' ? 'آپ کا موجودہ / آخری شہر' : 'Current / Last used'}
                  </div>
                  {renderCityRow(pinnedCity, 'pinned')}
                </div>
              )}

              {/* Popular cities */}
              <div className="space-y-2">
                <div className="type-caption font-medium text-[#292D3A]/65">
                  {t('popularCities', language)} ({popularFiltered.length})
                </div>
                <div className="space-y-2">
                  {popularFiltered.map((c) => renderCityRow(c, 'pop'))}
                </div>
              </div>

              {/* Grouped by Province / Region */}
              {PROVINCES.map((prov) => {
                const provCities = getCitiesByProvince(prov.id).filter((c) => !excludedCityIds.includes(c.id));
                if (provCities.length === 0) return null;
                return (
                  <div key={prov.id} className="space-y-2">
                    <div className="type-caption font-medium text-[#292D3A]/65 pt-1 border-t border-[#292D3A]/10">
                      {language === 'ur' ? prov.ur : prov.en} ({provCities.length})
                    </div>
                    <div className="space-y-2">
                      {provCities.map((c) => renderCityRow(c, `prov_${prov.id}`))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
};

interface CityPickerFieldProps {
  label?: string;
  value: CitySelectionValue;
  onChange: (next: CitySelectionValue) => void;
  language: AppLanguage;
  required?: boolean;
  allowAllPakistan?: boolean;
  placeholder?: string;
  variant?: 'light' | 'white';
}

export const CityPickerField: React.FC<CityPickerFieldProps> = ({
  label,
  value,
  onChange,
  language,
  required = false,
  allowAllPakistan = false,
  placeholder,
  variant = 'light',
}) => {
  const [open, setOpen] = useState(false);

  const displayTitle = value.city
    ? getLocalizedCityName(value.city, language, value.province)
    : allowAllPakistan
      ? t('allPakistan', language)
      : placeholder || t('selectCity', language);

  const displayProv = value.city && value.province ? getProvinceLabel(value.province, language) : '';

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block type-caption font-medium text-[#292D3A]">
          {label} {required && <span className="text-[#E5484D]">*</span>}
        </label>
      )}
      <button
        type="button"
        onClick={() => {
          triggerHaptic(12);
          setOpen(true);
        }}
        className={`w-full min-h-[56px] px-4 py-2.5 rounded-[16px] flex items-center justify-between gap-3 text-start border transition-all active:scale-[0.99] ${
          variant === 'white'
            ? 'bg-white border-[#292D3A]/15 text-[#292D3A]'
            : 'bg-[#D7E8FA]/45 border-transparent hover:bg-[#D7E8FA]/70 text-[#292D3A]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <MapPin className="w-5 h-5 text-[#3B1EFF] shrink-0" strokeWidth={2} />
          <div className="min-w-0">
            <div className="type-body font-medium truncate">
              {displayTitle}
            </div>
            {displayProv && (
              <div className="type-micro text-[#292D3A]/60 truncate">
                {displayProv}
              </div>
            )}
          </div>
        </div>
        <ChevronDown className="w-5 h-5 text-[#292D3A]/55 shrink-0" strokeWidth={2} />
      </button>

      <CityPickerSheet
        open={open}
        onClose={() => setOpen(false)}
        value={value}
        onSelect={onChange}
        language={language}
        allowAllPakistan={allowAllPakistan}
      />
    </div>
  );
};

interface WillingToWorkSelectorProps {
  homeCity: string;
  homeProvince?: ProvinceId;
  value: WillingToWorkIn;
  onChange: (next: WillingToWorkIn) => void;
  language: AppLanguage;
}

export const WillingToWorkSelector: React.FC<WillingToWorkSelectorProps> = ({
  homeCity,
  homeProvince,
  value,
  onChange,
  language,
}) => {
  const [addingCityOpen, setAddingCityOpen] = useState(false);
  const homeNorm = normalizeCityValue(homeCity, homeProvince);
  const homeCityId = homeNorm.cityId;
  const currentCities = value?.cities || [];
  const excludedIds = [
    homeCityId,
    ...currentCities.map((c) => normalizeCityValue(c, homeNorm.province).cityId),
  ];

  const handleScopeSelect = (scope: WillingToWorkIn['scope']) => {
    triggerHaptic(12);
    if (scope === 'cities') {
      onChange({ scope: 'cities', cities: currentCities });
      if (currentCities.length === 0) setAddingCityOpen(true);
    } else {
      onChange({ scope, cities: scope === 'home_only' ? [] : currentCities });
    }
  };

  return (
    <div className="space-y-2.5">
      <label className="block type-caption font-medium text-[#292D3A]">
        {t('alsoWillingToWorkIn', language)}
      </label>

      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { id: 'home_only', label: t('onlyHomeCity', language) },
            { id: 'cities', label: t('selectedCitiesUpTo3', language) },
            { id: 'province', label: t('anywhereInProvince', language) },
            { id: 'pakistan', label: t('anywhereInPakistan', language) },
          ] as const
        ).map((opt) => {
          const active = (value?.scope || 'home_only') === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleScopeSelect(opt.id)}
              className={`min-h-[48px] px-3 py-2 rounded-[14px] text-start type-caption font-medium border transition-all ${
                active
                  ? 'bg-[#3B1EFF] text-white border-[#3B1EFF]'
                  : 'bg-[#D7E8FA]/35 text-[#292D3A] border-transparent'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {value?.scope === 'cities' && (
        <div className="p-3 rounded-[16px] bg-[#D7E8FA]/35 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            {currentCities.map((cName) => (
              <span
                key={cName}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-full bg-white text-[#292D3A] type-caption font-medium border border-[#292D3A]/10"
              >
                <span>{getLocalizedCityName(cName, language)}</span>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      scope: 'cities',
                      cities: currentCities.filter((x) => x !== cName),
                    })
                  }
                  aria-label="Remove city"
                  className="text-[#292D3A]/60 hover:text-[#E5484D]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}

            {currentCities.length < 3 && (
              <button
                type="button"
                onClick={() => setAddingCityOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-[#3B1EFF] text-white type-caption font-medium"
              >
                <Plus className="w-4 h-4" />
                <span>{language === 'ur' ? 'شہر شامل کریں' : 'Add city'} ({currentCities.length}/3)</span>
              </button>
            )}
          </div>

          <CityPickerSheet
            open={addingCityOpen}
            onClose={() => setAddingCityOpen(false)}
            value={null}
            excludedCityIds={excludedIds}
            language={language}
            title={t('selectedCitiesUpTo3', language)}
            onSelect={(picked) => {
              if (!picked.city || currentCities.length >= 3) return;
              if (currentCities.some((c) => c.toLowerCase() === picked.city.toLowerCase())) return;
              onChange({
                scope: 'cities',
                cities: [...currentCities, picked.city].slice(0, 3),
              });
            }}
          />
        </div>
      )}
    </div>
  );
};
