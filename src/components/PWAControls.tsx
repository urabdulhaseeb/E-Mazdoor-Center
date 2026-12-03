import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';
import type { AppLanguage } from '../../shared/types.ts';
import { t } from '../../shared/i18n.ts';
import { BottomSheet } from './ui/DesignSystem.tsx';

export const PWAInstallButton: React.FC<{ language: AppLanguage; fullWidth?: boolean }> = ({
  language,
  fullWidth = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`${fullWidth ? 'w-full min-h-[56px] rounded-[16px] justify-center type-body' : 'min-h-[44px] px-4 rounded-full type-caption'} bg-[#3B1EFF] text-white font-medium inline-flex items-center gap-2 active:scale-[0.98] transition-transform whitespace-nowrap shrink-0`}
      >
        <Download className="w-4 h-4 shrink-0" strokeWidth={2} />
        <span>{t('installApp', language)}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`${fullWidth ? 'w-full min-h-[56px] rounded-[16px] justify-center type-body' : 'min-h-[44px] px-4 rounded-full type-caption'} bg-white border border-[#292D3A]/15 text-[#292D3A] font-medium inline-flex items-center gap-2 active:scale-[0.98] transition-transform whitespace-nowrap shrink-0`}
        >
          <Download className="w-4 h-4 shrink-0" strokeWidth={2} />
          <span>{t('installApp', language)}</span>
        </button>

        <BottomSheet
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title={language === 'ur' ? 'آئی فون پر انسٹال کریں' : 'Install on iPhone / iPad'}
          footer={
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[56px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98] transition-transform"
            >
              {language === 'ur' ? 'سمجھ گیا' : 'Got it'}
            </button>
          }
        >
          <ol className="space-y-3 type-body text-[#292D3A]/80 list-decimal ps-5">
            <li>
              {language === 'ur'
                ? 'سفاری کے نیچے Share بٹن دبائیں۔'
                : 'Tap the Share button at the bottom of Safari.'}
            </li>
            <li>
              {language === 'ur'
                ? 'نیچے سکرول کر کے "Add to Home Screen" منتخب کریں۔'
                : 'Scroll down and tap "Add to Home Screen".'}
            </li>
          </ol>
        </BottomSheet>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ language: AppLanguage }> = ({ language }) => {
  const isOnline = useOnlineStatus();
  if (isOnline || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="status"
      className="fixed top-4 inset-x-4 z-[110] max-w-md mx-auto bg-[#292D3A] text-white rounded-[16px] px-4 py-3.5 flex items-center gap-3 shadow-sheet animate-card-in"
    >
      <WifiOff className="w-5 h-5 shrink-0 text-[#5DF9C0]" strokeWidth={2} />
      <span className="type-caption font-medium">{t('offlineBanner', language)}</span>
    </div>,
    document.body
  );
};
