import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { ThemeProvider } from '@/src/context/ThemeContext';
import { LanguageProvider } from '@/src/context/LanguageContext';
import { LiquidGlassProvider } from '@/src/context/LiquidGlassContext';
import { AppStateProvider, useAppState } from '@/src/context/AppStateContext';
import { AppShell } from '@/src/components/layout/AppShell';
import { TamiStatusBar } from '@/src/components/layout/TamiStatusBar';
import { ToastContainer } from '@/src/components/ui/ToastContainer';
import { CapabilityNoticeModal } from '@/src/components/ui/CapabilityNoticeModal';
import { TamiScrollbar } from '@/src/components/ui/TamiScrollbar';
import { OfflineIndicator } from '@/src/components/ui/OfflineIndicator';
import { TamiGlobalLoader } from '@/src/components/ui/TamiGlobalLoader';
import { ErrorBoundary } from '@/src/components/ui/ErrorBoundary';
import { TamiGradientSpinner } from '@/src/components/ui/TamiGradientSpinner';
import { AccountLifecycleGateModal } from '@/src/components/auth/AccountLifecycleGateModal';
import { MaintenanceSystemGate } from '@/src/components/maintenance/MaintenanceSystemGate';
import { detectPlatform } from '@/src/lib/platform/platformDetection';
import { ChatPage } from '@/src/pages/ChatPage';

const loadCallsPage = () => import('@/src/pages/CallsPage').then((m) => ({ default: m.CallsPage }));
const loadSettingsPage = () =>
  import('@/src/pages/SettingsPage').then((m) => ({ default: m.SettingsPage }));
const loadProfilePage = () =>
  import('@/src/pages/ProfilePage').then((m) => ({ default: m.ProfilePage }));
const loadNotificationsPage = () =>
  import('@/src/pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }));
const loadLoginPage = () => import('@/src/pages/AuthPages').then((m) => ({ default: m.LoginPage }));
const loadRegisterPage = () =>
  import('@/src/pages/AuthPages').then((m) => ({ default: m.RegisterPage }));

const CallsPage = lazy(loadCallsPage);
const SettingsPage = lazy(loadSettingsPage);
const ProfilePage = lazy(loadProfilePage);
const NotificationsPage = lazy(loadNotificationsPage);
const LoginPage = lazy(loadLoginPage);
const RegisterPage = lazy(loadRegisterPage);

function RouteSkeletonFallback() {
  return (
    <div className="w-full min-h-[240px] flex items-center justify-center py-12">
      <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-full tami-glass-subtle">
        <TamiGradientSpinner size={16} />
      </div>
    </div>
  );
}

function TamiRouter({ onChatReadyChange }: { onChatReadyChange?: (ready: boolean) => void }) {
  const { route, isAuthLoading } = useAppState();

  useEffect(() => {
    onChatReadyChange?.(route === 'chat' && !isAuthLoading);
  }, [route, isAuthLoading, onChatReadyChange]);

  // Warm secondary route chunks during browser idle time so opening Settings/Calls feels instant
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const prefetch = () => {
      void loadSettingsPage();
      void loadCallsPage();
      void loadProfilePage();
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 1400 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 600);
    return () => window.clearTimeout(timer);
  }, []);

  // Update window title on desktop computers when navigating secondary routes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isDesktop = detectPlatform().isDesktop;
    if (!isDesktop) return;
    const routeTitles: Record<string, string> = {
      calls: 'Cuộc gọi · Tami PC',
      settings: 'Cài đặt · Tami PC',
      profile: 'Hồ sơ · Tami PC',
      notifications: 'Thông báo · Tami PC',
      login: 'Đăng nhập · Tami PC',
      register: 'Đăng ký · Tami PC',
    };
    if (route !== 'chat' && routeTitles[route]) {
      document.title = routeTitles[route];
    }
  }, [route]);

  let page: React.ReactNode;
  switch (route) {
    case 'calls':
      page = <CallsPage />;
      break;
    case 'profile':
      page = <ProfilePage />;
      break;
    case 'notifications':
      page = <NotificationsPage />;
      break;
    case 'settings':
      page = <SettingsPage />;
      break;
    case 'login':
      page = <LoginPage />;
      break;
    case 'register':
      page = <RegisterPage />;
      break;
    case 'chat':
    default:
      page = <ChatPage />;
      break;
  }

  return (
    <ErrorBoundary scope="route" resetKey={route}>
      <Suspense fallback={<RouteSkeletonFallback />}>{page}</Suspense>
    </ErrorBoundary>
  );
}

function AccountLifecycleOverlay() {
  const { accountLifecycleGate, restoreAfterLifecycleGate, logoutSession } = useAppState();
  if (!accountLifecycleGate) return null;
  return (
    <AccountLifecycleGateModal
      lifecycle={accountLifecycleGate}
      onRestored={restoreAfterLifecycleGate}
      onSignOut={logoutSession}
    />
  );
}

export default function App() {
  const [introLoaded, setIntroLoaded] = useState(false);
  const [inReadyChat, setInReadyChat] = useState(false);
  const handleIntroComplete = useCallback(() => {
    setIntroLoaded(true);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <MaintenanceSystemGate canShowAnnouncement={introLoaded && inReadyChat}>
        <ThemeProvider>
          <LanguageProvider>
            <LiquidGlassProvider>
              <AppStateProvider>
                <div className="tami-ambient-canvas" aria-hidden="true">
                  <div className="tami-ambient-orb-1" />
                  <div className="tami-ambient-orb-2" />
                </div>
                <TamiStatusBar />
                <AppShell>
                  <TamiRouter onChatReadyChange={setInReadyChat} />
                </AppShell>
                <AccountLifecycleOverlay />
                <TamiScrollbar />
                <TamiGlobalLoader onComplete={handleIntroComplete} />
                <OfflineIndicator />
                <ToastContainer />
                <CapabilityNoticeModal />
              </AppStateProvider>
            </LiquidGlassProvider>
          </LanguageProvider>
        </ThemeProvider>
      </MaintenanceSystemGate>
    </MotionConfig>
  );
}
