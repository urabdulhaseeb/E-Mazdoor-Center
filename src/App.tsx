/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Activity,
  Languages,
  LogOut,
  Menu,
  SplitSquareHorizontal,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthScreens } from './components/AuthScreens.tsx';
import { WorkerPortal } from './components/WorkerPortal.tsx';
import { ContractorPortal } from './components/ContractorPortal.tsx';
import { DemoSplitNegotiation } from './components/DemoSplitNegotiation.tsx';
import { AgentActivityPanel } from './components/AgentActivityPanel.tsx';
import { AdminConsole } from './components/AdminConsole.tsx';
import { NotificationCenter } from './components/marketplace/NotificationCenter.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls.tsx';
import {
  AvatarInitials,
  BottomSheet,
  Soundbars,
} from './components/ui/DesignSystem.tsx';
import { t } from '../shared/i18n.ts';
import type { OfferDoc } from '../shared/types.ts';

const AppRouter: React.FC = () => {
  const { firebaseUser, userDoc, loading, isAdmin, language, setLanguage, logout } = useAuth();

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [agentPanelOpen, setAgentPanelOpen] = useState(false);
  const [demoModeOpen, setDemoModeOpen] = useState(false);
  const [demoOffer, setDemoOffer] = useState<OfferDoc | null>(null);
  const [demoBudget, setDemoBudget] = useState<number | undefined>(undefined);

  // Enforce strict role-based URL route guards (unchanged)
  useEffect(() => {
    if (loading) return;
    const path = window.location.pathname;

    if (!firebaseUser) {
      if (path.startsWith('/worker') || path.startsWith('/contractor')) {
        window.history.replaceState({}, '', '/');
      }
      return;
    }

    if (isAdmin && (isAdminRoute || path.startsWith('/admin'))) {
      setIsAdminRoute(true);
      return;
    }

    if (userDoc?.role === 'worker') {
      setIsAdminRoute(false);
      if (path.startsWith('/contractor') || path.startsWith('/admin')) {
        window.history.replaceState({}, '', '/worker');
      }
    } else if (userDoc?.role === 'contractor') {
      setIsAdminRoute(false);
      if (path.startsWith('/worker') || path.startsWith('/admin')) {
        window.history.replaceState({}, '', '/contractor');
      }
    } else if (isAdmin) {
      setIsAdminRoute(true);
    }
  }, [loading, firebaseUser, userDoc?.role, isAdmin, isAdminRoute]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#D7E8FA] flex flex-col items-center justify-center gap-4 p-5">
        <Soundbars mode="loading" tone="ocean" size="lg" />
        <p className="type-body text-[#292D3A]">
          {language === 'ur' ? 'لوڈ ہو رہا ہے...' : 'Loading E Mazdoor Center...'}
        </p>
      </div>
    );
  }

  // Admin route (hidden /admin route protected by admin role)
  if (isAdminRoute && (!userDoc || isAdmin)) {
    return (
      <>
        <AdminConsole
          onExit={() => {
            setIsAdminRoute(false);
            window.history.replaceState({}, '', '/');
          }}
        />
        <OfflineIndicator language={language} />
      </>
    );
  }

  // Unauthenticated users can ONLY see Landing, Login, and Sign-up screens
  if (!firebaseUser || !userDoc) {
    return (
      <>
        <AuthScreens
          onOpenAdmin={() => {
            setIsAdminRoute(true);
            window.history.replaceState({}, '', '/admin');
          }}
        />
        <OfflineIndicator language={language} />
      </>
    );
  }

  const roleLabel =
    userDoc.role === 'worker'
      ? language === 'ur'
        ? 'مزدور'
        : 'Worker'
      : language === 'ur'
        ? 'ٹھیکیدار'
        : 'Contractor';

  return (
    <div className="min-h-screen bg-[#D7E8FA] flex flex-col">
      {/* Transparent 56px Top App Bar on Cool White */}
      <header className="sticky top-0 z-30 h-14 bg-[#D7E8FA]/95 backdrop-blur-sm px-5">
        <div className="max-w-4xl h-full mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Soundbars mode="idle" tone="ocean" size="sm" />
            <span className="type-heading text-[#292D3A] truncate whitespace-nowrap">
              {t('appName', language)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationCenter uid={userDoc.uid} language={language} />

            <button
              type="button"
              onClick={() => setAgentPanelOpen((v) => !v)}
              aria-label={t('agentActivity', language)}
              className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center active:scale-[0.98] transition-colors ${
                agentPanelOpen
                  ? 'bg-[#3B1EFF] text-white'
                  : 'bg-white text-[#292D3A] border border-[#292D3A]/10'
              }`}
            >
              <Activity className="w-5 h-5" strokeWidth={2} />
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Menu"
              className="min-h-[44px] min-w-[44px] rounded-full bg-white text-[#292D3A] border border-[#292D3A]/10 flex items-center justify-center active:scale-[0.98] transition-transform"
            >
              <Menu className="w-5 h-5" strokeWidth={2} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Role-Guarded Workspace */}
      <main className="flex-1">
        {demoModeOpen ? (
          <DemoSplitNegotiation
            language={language}
            currentUid={userDoc.uid}
            currentName={userDoc.name}
            initialOffer={demoOffer}
            initialBudget={demoBudget}
            onClose={() => {
              setDemoModeOpen(false);
              setDemoOffer(null);
            }}
          />
        ) : userDoc.role === 'worker' ? (
          <WorkerPortal />
        ) : (
          <ContractorPortal
            onLaunchDemoSplit={(offer, maxBudget) => {
              setDemoOffer(offer);
              setDemoBudget(maxBudget);
              setDemoModeOpen(true);
            }}
          />
        )}
      </main>

      {/* Menu Bottom Sheet (user info, language toggle, Demo Mode, Agent Activity, PWA Install, Logout in footer) */}
      <BottomSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={t('appName', language)}
        footer={
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setLogoutConfirmOpen(true);
            }}
            className="w-full min-h-[54px] px-4 rounded-[16px] bg-white border border-[#E5484D]/45 text-[#E5484D] type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98]"
          >
            <LogOut className="w-5 h-5 shrink-0" strokeWidth={2} />
            <span>{t('logout', language)}</span>
          </button>
        }
      >
        <div className="space-y-4">
          {/* User Identity Card */}
          <div className="flex items-center justify-between gap-3 p-4 rounded-[18px] bg-[#D7E8FA]/50">
            <div className="flex items-center gap-3 min-w-0">
              <AvatarInitials name={userDoc.name} />
              <div className="min-w-0">
                <div className="type-heading text-[#292D3A] truncate">{userDoc.name}</div>
                <div className="type-caption text-[#292D3A]/65 tabular-nums truncate">
                  {roleLabel} · {userDoc.phone}
                </div>
              </div>
            </div>

            {/* Small Language Toggle Pill inside Menu */}
            <button
              type="button"
              onClick={() => setLanguage(language === 'ur' ? 'en' : 'ur')}
              className="min-h-[42px] px-3.5 rounded-full bg-white border border-[#292D3A]/15 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1.5 shrink-0 active:scale-[0.98]"
            >
              <Languages className="w-4 h-4 shrink-0" strokeWidth={2} />
              <span>{language === 'ur' ? 'EN' : 'اردو'}</span>
            </button>
          </div>

          {userDoc.flagged && (
            <div className="p-3.5 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
              {language === 'ur' ? 'اکاؤنٹ فلیگ شدہ ہے' : 'Account flagged for review'}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setDemoModeOpen((v) => !v);
                setMenuOpen(false);
              }}
              className={`w-full min-h-[54px] px-4 rounded-[16px] type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98] transition-all ${
                demoModeOpen
                  ? 'bg-[#5DF9C0] text-[#292D3A]'
                  : 'bg-[#3B1EFF] text-white'
              }`}
            >
              <SplitSquareHorizontal className="w-5 h-5 shrink-0" strokeWidth={2} />
              <span>{t('demoMode', language)}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAgentPanelOpen((v) => !v);
                setMenuOpen(false);
              }}
              className="w-full min-h-[54px] px-4 rounded-[16px] bg-[#D7E8FA]/45 text-[#292D3A] type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98]"
            >
              <Activity className="w-5 h-5 text-[#3B1EFF] shrink-0" strokeWidth={2} />
              <span>{t('agentActivity', language)}</span>
            </button>

            <PWAInstallButton language={language} fullWidth />
          </div>
        </div>
      </BottomSheet>

      {/* Collapsible Agent Activity Bottom Sheet */}
      <AgentActivityPanel
        language={language}
        open={agentPanelOpen}
        onToggle={() => setAgentPanelOpen((v) => !v)}
      />

      {/* Logout Confirm Bottom Sheet */}
      <BottomSheet
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        title={t('logout', language)}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {t('cancel', language)}
            </button>
            <button
              type="button"
              onClick={async () => {
                setLogoutConfirmOpen(false);
                setDemoModeOpen(false);
                setAgentPanelOpen(false);
                await logout();
                window.history.replaceState({}, '', '/');
              }}
              className="min-h-[54px] rounded-[16px] bg-[#E5484D] text-white type-body font-medium active:scale-[0.98]"
            >
              {t('confirm', language)}
            </button>
          </div>
        }
      >
        <p className="type-body text-[#292D3A]/75">{t('logoutConfirm', language)}</p>
      </BottomSheet>

      <OfflineIndicator language={language} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
