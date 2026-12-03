import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  HardHat,
  KeyRound,
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { t } from '../../shared/i18n.ts';
import { CITIES } from '../../shared/taxonomy.ts';
import { SpeakButton } from './SpeakButton.tsx';
import { PWAInstallButton } from './PWAControls.tsx';
import { PinBoxInput, Soundbars, triggerHaptic } from './ui/DesignSystem.tsx';
import { VoiceInput } from './ui/VoiceField.tsx';

type AuthScreenMode = 'landing' | 'worker_login' | 'worker_signup' | 'contractor_login' | 'contractor_signup';

export const AuthScreens: React.FC = () => {
  const {
    language,
    setLanguage,
    signUpWorker,
    loginWorker,
    signUpContractor,
    loginContractor,
    continueWithGoogle,
  } = useAuth();
  const [screen, setScreen] = useState<AuthScreenMode>('landing');

  // Shared form fields (unchanged)
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState<'Karachi' | 'Lahore'>('Karachi');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [showForgotInfo, setShowForgotInfo] = useState(false);
  const [error, setError] = useState('');

  const resetForm = () => {
    setError('');
    setShowForgotInfo(false);
  };

  const handleWorkerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await loginWorker({ phone, pin });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWorkerSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (pin.trim() !== confirmPin.trim()) {
      setError(language === 'ur' ? 'دونوں پن (PIN) ایک جیسے نہیں ہیں۔' : 'PINs do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await signUpWorker({ name, phone, pin });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign up failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleContractorLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await loginContractor({ phone, password });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleContractorSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError(language === 'ur' ? 'دونوں پاس ورڈ ایک جیسے نہیں ہیں۔' : 'Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await signUpContractor({ name, phone, businessName, city, password });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign up failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleContinue = async (role: 'worker' | 'contractor') => {
    triggerHaptic(16);
    setError('');
    setSubmitting(true);
    try {
      await continueWithGoogle({
        role,
        name,
        phone,
        businessName,
        city,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const BackArrow = language === 'ur' ? ArrowRight : ArrowLeft;
  const ForwardChevron = language === 'ur' ? ChevronLeft : ChevronRight;
  const isWorkerForm = screen === 'worker_login' || screen === 'worker_signup';
  const isContractorForm = screen === 'contractor_login' || screen === 'contractor_signup';

  return (
    <div className="min-h-screen bg-[#D7E8FA] flex flex-col">
      {/* Transparent 56px Top App Bar on Cool White */}
      {screen === 'landing' && (
        <header className="h-14 px-5 flex items-center justify-between max-w-3xl w-full mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <Soundbars mode="idle" tone="ocean" size="sm" />
            <span className="type-heading text-[#292D3A] truncate whitespace-nowrap">
              {t('appName', language)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton language={language} />
            <SpeakButton
              text={
                language === 'ur'
                  ? 'ای مزدور سینٹر میں خوش آمدید۔ اگر آپ مزدور ہیں تو سبز کارڈ مزدور ہوں دبائیں۔ اگر آپ ٹھیکیدار ہیں تو نیلا کارڈ ٹھیکیدار ہوں دبائیں۔'
                  : 'Welcome to E Mazdoor Center. Tap I am a Worker or I am a Contractor to begin.'
              }
              language={language}
              compact
            />
            <button
              type="button"
              onClick={() => setLanguage(language === 'ur' ? 'en' : 'ur')}
              className="min-h-[40px] px-3.5 rounded-full bg-white text-[#292D3A] type-caption font-medium border border-[#292D3A]/10 active:scale-[0.98] transition-transform whitespace-nowrap"
            >
              {language === 'ur' ? 'EN' : 'اردو'}
            </button>
          </div>
        </header>
      )}

      {/* ================= LANDING: STACKED OVERLAPPING ROLE CARDS ================= */}
      {screen === 'landing' && (
        <main className="flex-1 flex flex-col justify-between max-w-3xl w-full mx-auto px-5 pt-6 pb-8">
          <div className="space-y-2 max-w-xl animate-card-in">
            <h1 className="type-title text-[#292D3A] text-balance">
              {language === 'ur' ? 'بول کر کام پائیں یا مزدور بلائیں' : 'Speak once to find work or hire workers'}
            </h1>
            <p className="type-body text-[#292D3A]/65">{t('tagline', language)}</p>
          </div>

          {/* Stacked Card Motif: Worker (Mint) layered cleanly above overlapping Contractor (Ocean Blue) */}
          <div className="my-8 flex flex-col">
            {/* Top Stacked Role Card: Worker (Mint surface, Charcoal ink) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(16);
                resetForm();
                setScreen('worker_login');
              }}
              className="w-full min-h-[196px] rounded-t-[28px] rounded-b-[20px] bg-[#5DF9C0] text-[#292D3A] p-6 pb-12 text-start flex flex-col justify-between gap-6 active:scale-[0.98] transition-transform animate-card-in"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-14 h-14 rounded-full bg-[#292D3A]/10 flex items-center justify-center">
                  <HardHat className="w-7 h-7 text-[#292D3A]" strokeWidth={2} />
                </div>
                <div className="w-11 h-11 rounded-full bg-[#292D3A]/10 flex items-center justify-center">
                  <ForwardChevron className="w-6 h-6 text-[#292D3A]" strokeWidth={2} />
                </div>
              </div>
              <div className="space-y-1">
                <div className="type-title text-[#292D3A]">{t('workerRoleBtn', language)}</div>
                <p className="type-body text-[#292D3A]/75">{t('workerRoleSub', language)}</p>
              </div>
            </button>

            {/* Overlapping Second Stacked Role Card: Contractor (Ocean Blue fill, White ink) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(16);
                resetForm();
                setScreen('contractor_login');
              }}
              className="-mt-6 relative z-10 w-full min-h-[196px] rounded-[28px] bg-[#3B1EFF] text-white p-6 text-start flex flex-col justify-between gap-6 shadow-sheet active:scale-[0.98] transition-transform animate-card-in"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-14 h-14 rounded-full bg-white/15 flex items-center justify-center">
                  <Building2 className="w-7 h-7 text-white" strokeWidth={2} />
                </div>
                <div className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center">
                  <ForwardChevron className="w-6 h-6 text-white" strokeWidth={2} />
                </div>
              </div>
              <div className="space-y-1">
                <div className="type-title text-white">{t('contractorRoleBtn', language)}</div>
                <p className="type-body text-white/80">{t('contractorRoleSub', language)}</p>
              </div>
            </button>
          </div>

          {/* Quiet Footer Link */}
          <div className="flex items-center justify-center pt-2">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setScreen('worker_login');
              }}
              className="min-h-[44px] px-2 type-caption font-medium text-[#3B1EFF] hover:underline"
            >
              {language === 'ur' ? 'پہلے سے اکاؤنٹ ہے؟ لاگ ان کریں' : 'Already have an account? Login'}
            </button>
          </div>
        </main>
      )}

      {/* ================= WORKER & CONTRACTOR LOGIN / SIGN UP (ROLE BAND + STACKED WHITE SHEET) ================= */}
      {(isWorkerForm || isContractorForm) && (
        <div className="flex-1 flex flex-col max-w-xl w-full mx-auto sm:py-6">
          {/* Role-colored top band (Mint for worker, Ocean Blue for contractor) */}
          <div
            className={`px-5 pt-4 pb-12 sm:rounded-t-[28px] transition-colors ${
              isWorkerForm ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#3B1EFF] text-white'
            }`}
          >
            <div className="h-14 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setScreen('landing');
                }}
                aria-label={t('back', language)}
                className={`min-h-[48px] min-w-[48px] rounded-full flex items-center justify-center active:scale-[0.98] transition ${
                  isWorkerForm ? 'bg-[#292D3A]/10 text-[#292D3A]' : 'bg-white/15 text-white'
                }`}
              >
                <BackArrow className="w-5 h-5" strokeWidth={2} />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLanguage(language === 'ur' ? 'en' : 'ur')}
                  className={`min-h-[40px] px-3.5 rounded-full type-caption font-medium ${
                    isWorkerForm ? 'bg-[#292D3A]/10 text-[#292D3A]' : 'bg-white/15 text-white'
                  }`}
                >
                  {language === 'ur' ? 'EN' : 'اردو'}
                </button>
                <SpeakButton
                  text={
                    screen === 'worker_login'
                      ? 'مزدور لاگ ان۔ اپنا موبائل نمبر اور چار سے چھ ہندسوں کا پن لکھیں۔'
                      : screen === 'worker_signup'
                        ? 'مزدور نیا اکاؤنٹ۔ اپنا نام بولیں یا لکھیں، موبائل نمبر اور پن درج کریں۔'
                        : screen === 'contractor_login'
                          ? 'ٹھیکیدار لاگ ان۔ اپنا موبائل نمبر اور پاس ورڈ درج کریں۔'
                          : 'ٹھیکیدار نیا اکاؤنٹ۔ نام، موبائل نمبر، شہر اور پاس ورڈ لکھیں۔'
                  }
                  language={language}
                  compact
                  onDark={isContractorForm}
                />
              </div>
            </div>

            <div className="mt-4 flex items-center gap-4">
              <div
                className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 ${
                  isWorkerForm ? 'bg-[#292D3A]/10 text-[#292D3A]' : 'bg-white/15 text-white'
                }`}
              >
                {isWorkerForm ? (
                  <HardHat className="w-7 h-7" strokeWidth={2} />
                ) : (
                  <Building2 className="w-7 h-7" strokeWidth={2} />
                )}
              </div>
              <div className="min-w-0">
                <h1 className="type-title truncate">
                  {isWorkerForm ? t('workerRoleBtn', language) : t('contractorRoleBtn', language)}
                </h1>
                <p className={`type-caption ${isWorkerForm ? 'text-[#292D3A]/75' : 'text-white/80'}`}>
                  {screen === 'worker_login' &&
                    (language === 'ur' ? 'موبائل نمبر اور پن سے لاگ ان کریں' : 'Sign in with phone and PIN')}
                  {screen === 'worker_signup' &&
                    (language === 'ur' ? 'نیا مزدور اکاؤنٹ بنائیں' : 'Create your worker account')}
                  {screen === 'contractor_login' &&
                    (language === 'ur' ? 'موبائل نمبر اور پاس ورڈ سے لاگ ان کریں' : 'Sign in with phone and password')}
                  {screen === 'contractor_signup' &&
                    (language === 'ur' ? 'نیا ٹھیکیدار اکاؤنٹ بنائیں' : 'Create your contractor account')}
                </p>
              </div>
            </div>
          </div>

          {/* Stacked White Sheet overlapping the role band */}
          <div className="-mt-6 flex-1 bg-white rounded-t-[28px] sm:rounded-b-[28px] shadow-sheet px-5 py-6 space-y-6 animate-sheet-up">
            {error && (
              <div
                role="alert"
                className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium"
              >
                {error}
              </div>
            )}

            {/* WORKER FORMS */}
            {isWorkerForm && (
              <form
                onSubmit={screen === 'worker_login' ? handleWorkerLogin : handleWorkerSignup}
                className="space-y-5"
              >
                {screen === 'worker_signup' && (
                  <VoiceInput
                    id="worker-name"
                    label={t('fullName', language)}
                    promptText={language === 'ur' ? 'اپنا پورا نام بولیں یا لکھیں' : 'Speak or type your full name'}
                    value={name}
                    onChange={(v) => setName(v.replace(/^mera naam\s+/i, ''))}
                    language={language}
                    required
                    placeholder={language === 'ur' ? 'مثلاً محمد طارق' : 'e.g. Muhammad Tariq'}
                  />
                )}

                <VoiceInput
                  id="worker-phone"
                  label={t('phone', language)}
                  promptText={language === 'ur' ? 'اپنا پاکستانی موبائل نمبر بولیں یا لکھیں' : 'Speak or enter your Pakistani phone number'}
                  type="tel"
                  voiceMode="phone"
                  dir="ltr"
                  required
                  value={phone}
                  onChange={setPhone}
                  language={language}
                  placeholder="03001234567"
                />

                <PinBoxInput
                  id="worker-pin"
                  label={t('pin', language)}
                  value={pin}
                  onChange={setPin}
                  language={language}
                />

                {screen === 'worker_signup' && (
                  <>
                    <PinBoxInput
                      id="worker-pin-confirm"
                      label={t('confirmPin', language)}
                      value={confirmPin}
                      onChange={setConfirmPin}
                      language={language}
                    />

                    <div className="p-4 rounded-[16px] bg-[#D7E8FA]/45 flex items-start gap-3 type-caption text-[#292D3A]/65">
                      <ShieldCheck className="w-5 h-5 text-[#3B1EFF] shrink-0 mt-0.5" strokeWidth={2} />
                      <span>{t('privacyNote', language)}</span>
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform disabled:opacity-50"
                >
                  {submitting ? (
                    <Soundbars mode="loading" tone="white" size="sm" />
                  ) : screen === 'worker_login' ? (
                    <LogIn className="w-5 h-5" strokeWidth={2} />
                  ) : (
                    <UserPlus className="w-5 h-5" strokeWidth={2} />
                  )}
                  <span>{screen === 'worker_login' ? t('login', language) : t('signup', language)}</span>
                </button>
              </form>
            )}

            {/* CONTRACTOR FORMS */}
            {isContractorForm && (
              <form
                onSubmit={screen === 'contractor_login' ? handleContractorLogin : handleContractorSignup}
                className="space-y-5"
              >
                {screen === 'contractor_signup' && (
                  <>
                    <VoiceInput
                      id="contractor-name"
                      label={t('fullName', language)}
                      promptText={language === 'ur' ? 'اپنا پورا نام بولیں یا لکھیں' : 'Speak or enter your full name'}
                      required
                      value={name}
                      onChange={setName}
                      language={language}
                      placeholder={language === 'ur' ? 'مثلاً حاجی سلیم' : 'e.g. Haji Saleem'}
                    />

                    <VoiceInput
                      id="contractor-biz"
                      label={t('businessName', language)}
                      promptText={language === 'ur' ? 'اپنی کمپنی یا کاروبار کا نام بولیں یا لکھیں' : 'Speak or enter your business name'}
                      value={businessName}
                      onChange={setBusinessName}
                      language={language}
                      placeholder={language === 'ur' ? 'مثلاً المدینہ بلڈرز' : 'e.g. Al-Madina Builders'}
                    />

                    <div className="space-y-2">
                      <label className="block type-caption font-medium text-[#292D3A]">{t('city', language)}</label>
                      <div className="grid grid-cols-2 gap-3">
                        {CITIES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setCity(c)}
                            className={`min-h-[56px] rounded-[16px] type-body font-medium active:scale-[0.98] transition-all ${
                              city === c
                                ? 'bg-[#3B1EFF] text-white'
                                : 'bg-white border border-[#292D3A]/10 text-[#292D3A]'
                            }`}
                          >
                            {c === 'Karachi'
                              ? language === 'ur'
                                ? 'کراچی'
                                : 'Karachi'
                              : language === 'ur'
                                ? 'لاہور'
                                : 'Lahore'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                <VoiceInput
                  id="contractor-phone"
                  label={t('phone', language)}
                  promptText={language === 'ur' ? 'اپنا پاکستانی موبائل نمبر بولیں یا لکھیں' : 'Speak or enter your Pakistani phone number'}
                  type="tel"
                  voiceMode="phone"
                  dir="ltr"
                  required
                  value={phone}
                  onChange={setPhone}
                  language={language}
                  placeholder="03009876543"
                />

                <div className="space-y-2">
                  <label htmlFor="contractor-pass" className="block type-caption font-medium text-[#292D3A]">
                    {t('password', language)}
                  </label>
                  <input
                    id="contractor-pass"
                    type="password"
                    minLength={8}
                    required
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[56px] px-4 rounded-[16px] bg-[#D7E8FA]/45 text-[#292D3A] type-body placeholder:text-[#292D3A]/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF] transition-all"
                  />
                </div>

                {screen === 'contractor_signup' && (
                  <>
                    <div className="space-y-2">
                      <label htmlFor="contractor-pass-confirm" className="block type-caption font-medium text-[#292D3A]">
                        {t('confirmPassword', language)}
                      </label>
                      <input
                        id="contractor-pass-confirm"
                        type="password"
                        minLength={8}
                        required
                        dir="ltr"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full min-h-[56px] px-4 rounded-[16px] bg-[#D7E8FA]/45 text-[#292D3A] type-body placeholder:text-[#292D3A]/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF] transition-all"
                      />
                    </div>
                    <div className="p-4 rounded-[16px] bg-[#D7E8FA]/45 flex items-start gap-3 type-caption text-[#292D3A]/65">
                      <ShieldCheck className="w-5 h-5 text-[#3B1EFF] shrink-0 mt-0.5" strokeWidth={2} />
                      <span>{t('privacyNote', language)}</span>
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform disabled:opacity-50"
                >
                  {submitting ? (
                    <Soundbars mode="loading" tone="white" size="sm" />
                  ) : screen === 'contractor_login' ? (
                    <LogIn className="w-5 h-5" strokeWidth={2} />
                  ) : (
                    <UserPlus className="w-5 h-5" strokeWidth={2} />
                  )}
                  <span>{screen === 'contractor_login' ? t('login', language) : t('signup', language)}</span>
                </button>
              </form>
            )}

            {/* Instant Google Sign-In option (works out of the box with Firebase Auth) */}
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-[#292D3A]/10" />
                <span className="type-caption text-[#292D3A]/65">
                  {language === 'ur' ? 'یا' : 'or'}
                </span>
                <div className="flex-1 h-px bg-[#292D3A]/10" />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleGoogleContinue(isWorkerForm ? 'worker' : 'contractor')}
                className="w-full min-h-[56px] px-4 rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium flex items-center justify-center gap-3 active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#292D3A"
                    d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.69 4.34-5.27 4.34-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.1 12.17 3.1 7.1 3.1 3 7.2 3 12.25s4.1 9.15 9.17 9.15c5.29 0 8.8-3.72 8.8-8.95 0-.6-.07-1.06-.15-1.35z"
                  />
                </svg>
                <span>
                  {language === 'ur' ? 'Google سے جاری رکھیں' : 'Continue with Google'}
                </span>
              </button>
            </div>

            {/* Forgot Password (Contractor Login only) */}
            {screen === 'contractor_login' && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowForgotInfo((v) => !v)}
                  className="min-h-[44px] type-caption font-medium text-[#3B1EFF] inline-flex items-center gap-2 hover:underline"
                >
                  <KeyRound className="w-4 h-4" strokeWidth={2} />
                  <span>{t('forgotPassword', language)}</span>
                </button>
                {showForgotInfo && (
                  <div className="p-4 rounded-[16px] bg-[#D7E8FA]/60 text-[#292D3A] type-caption">
                    {t('forgotPasswordInfo', language)}
                  </div>
                )}
              </div>
            )}

            {/* Switch Login / Signup Link */}
            <div className="pt-2 border-t border-[#292D3A]/10 text-center">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  if (isWorkerForm) {
                    setScreen(screen === 'worker_login' ? 'worker_signup' : 'worker_login');
                  } else {
                    setScreen(screen === 'contractor_login' ? 'contractor_signup' : 'contractor_login');
                  }
                }}
                className="min-h-[56px] w-full type-body font-medium text-[#3B1EFF] hover:underline"
              >
                {screen === 'worker_login' || screen === 'contractor_login'
                  ? t('noAccount', language)
                  : t('haveAccount', language)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
