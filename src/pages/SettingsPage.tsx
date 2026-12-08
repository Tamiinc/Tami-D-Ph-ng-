import React, { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  Check,
  ChevronRight,
  Eye,
  FileText,
  Languages,
  LogIn,
  LogOut,
  MessageSquare,
  Moon,
  PhoneCall,
  Play,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Sunset,
  User,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { GlassCard } from '@/src/components/ui/GlassCard';
import { Avatar } from '@/src/components/ui/Avatar';
import { IOSToggleSwitch } from '@/src/components/ui/IOSToggleSwitch';
import { PWAInstallButton } from '@/src/components/ui/PWAInstallButton';
import { AccountVerificationSection } from '@/src/components/settings/AccountVerificationSection';
import { AccountLifecycleSection } from '@/src/components/settings/AccountLifecycleSection';
import { TamiOsVersionCard } from '@/src/components/settings/TamiOsVersionCard';
import { PolicyModal } from '@/src/components/legal/PolicyModal';
import type { PolicyDocumentId } from '@/src/data/policies';
import { useTheme } from '@/src/context/ThemeContext';
import { useLanguage } from '@/src/context/LanguageContext';
import { SUPPORTED_LANGUAGES } from '@/src/i18n/translations';
import { useAppState } from '@/src/context/AppStateContext';
import {
  callAudioManager,
  type IncomingRingtonePreference,
} from '@/src/lib/audio/callAudioManager';
import { getUserProfile } from '@/src/lib/firebase/authService';
import type { PresencePrivacy, UserProfile } from '@/src/types/tami';

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, dict } = useLanguage();
  const {
    currentUser,
    isAuthenticated,
    unreadNotificationsCount,
    notificationPermission,
    requestBrowserNotifications,
    navigate,
    openUserProfile,
    logoutSession,
    updateProfile,
    compactFeed,
    setCompactFeed,
    blockedUserIds,
    unblockUserAccount,
    resolveDisplayName,
    pushToast,
  } = useAppState();

  const [ringtonePref, setRingtonePref] = useState<IncomingRingtonePreference>(() =>
    callAudioManager.getIncomingPreference()
  );
  const [previewingSound, setPreviewingSound] = useState<string | null>(null);
  const [blockedProfilesMap, setBlockedProfilesMap] = useState<Record<string, UserProfile>>({});
  const [policyModalTab, setPolicyModalTab] = useState<PolicyDocumentId | null>(null);

  useEffect(() => {
    if (blockedUserIds.length === 0) return;
    let cancelled = false;
    Promise.all(
      blockedUserIds.map(async (uid) => {
        if (blockedProfilesMap[uid]) return blockedProfilesMap[uid];
        return getUserProfile(uid);
      })
    ).then((profiles) => {
      if (cancelled) return;
      const next: Record<string, UserProfile> = {};
      for (const p of profiles) {
        if (p) next[p.id] = p;
      }
      setBlockedProfilesMap((prev) => ({ ...prev, ...next }));
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [blockedUserIds]);

  const [avatarProtection, setAvatarProtection] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tami_avatar_protection') !== 'false';
    } catch {
      return true;
    }
  });

  const [enterToSend, setEnterToSend] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tami_enter_to_send') !== 'false';
    } catch {
      return true;
    }
  });

  const [autoDownload, setAutoDownload] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tami_auto_download') !== 'false';
    } catch {
      return true;
    }
  });

  const [defaultDisappearingSec, setDefaultDisappearingSec] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('tami_default_disappearing') || '0');
    } catch {
      return 0;
    }
  });

  const toggleAvatarProtection = (val: boolean) => {
    setAvatarProtection(val);
    try {
      localStorage.setItem('tami_avatar_protection', val ? 'true' : 'false');
    } catch {}
    pushToast(
      val
        ? 'Đã bật bảo vệ ảnh đại diện (hạn chế sao chép & tải về).'
        : 'Đã tắt bảo vệ ảnh đại diện.',
      'info'
    );
  };

  const toggleEnterToSend = (val: boolean) => {
    setEnterToSend(val);
    try {
      localStorage.setItem('tami_enter_to_send', val ? 'true' : 'false');
    } catch {}
  };

  const toggleAutoDownload = (val: boolean) => {
    setAutoDownload(val);
    try {
      localStorage.setItem('tami_auto_download', val ? 'true' : 'false');
    } catch {}
  };

  const selectDefaultDisappearing = (sec: number) => {
    setDefaultDisappearingSec(sec);
    try {
      localStorage.setItem('tami_default_disappearing', String(sec));
    } catch {}
    pushToast(
      sec > 0
        ? `Đã đặt thời gian tự hủy mặc định: ${sec === 86400 ? '24 giờ' : sec === 604800 ? '7 ngày' : '30 ngày'}.`
        : 'Đã tắt tự hủy tin nhắn mặc định.',
      'success'
    );
  };

  const handleRingtoneSelect = (pref: IncomingRingtonePreference) => {
    setRingtonePref(pref);
    callAudioManager.setIncomingPreference(pref);
    pushToast(
      pref === 'rooftop'
        ? 'Đã chọn nhạc chuông cuộc gọi đến: Rooftop Lemonade.'
        : 'Đã chọn nhạc chuông cuộc gọi đến: Chuông điện thoại.',
      'success'
    );
  };

  const handlePreview = (
    key: 'incomingMelodic' | 'callerWaiting' | 'incomingPhoneRing' | 'unavailableWaiting'
  ) => {
    if (previewingSound === key) {
      callAudioManager.stopAll();
      setPreviewingSound(null);
      return;
    }
    setPreviewingSound(key);
    callAudioManager.previewSound(key);
  };

  const handleToggleBrowserNotifications = async (next: boolean) => {
    if (!next) {
      pushToast(dict.settings.notificationSwitchLabel, 'info');
      return;
    }
    const res = await requestBrowserNotifications();
    if (res === 'granted') {
      pushToast(dict.notifications.permissionEnableBtn, 'success');
    } else if (res === 'denied') {
      pushToast(dict.notifications.permissionPromptDesc, 'warning');
    } else if (res === 'unsupported') {
      pushToast(dict.calls.failedMsg, 'warning');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-3xl mx-auto space-y-5 pb-32 sm:pb-36"
    >
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--tami-text-primary)]">
          {dict.settings.title}
        </h1>
        <p className="text-sm text-[var(--tami-text-secondary)] mt-1">
          {dict.settings.subtitle}
        </p>
      </div>

      {/* TamiOS 27.0 Version & Real Update Check Card */}
      <TamiOsVersionCard />

      {/* 1. Tài khoản & Hồ sơ cá nhân (Account) */}
      <GlassCard padding="md" className="space-y-4">
        <div className="border-b border-[var(--tami-divider)] pb-2.5">
          <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
            <User className="w-4 h-4 text-[var(--tami-accent-text)]" />
            <span>1. {dict.settings.accountSectionTitle}</span>
          </h2>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <Avatar src={currentUser.avatarUrl} name={currentUser.name} size="md" />
            <div className="min-w-0">
              <p className="text-base font-bold text-[var(--tami-text-primary)] truncate">
                {isAuthenticated
                  ? currentUser.name
                  : dict.brandName}
              </p>
              <p className="text-xs text-[var(--tami-text-muted)] truncate">
                {isAuthenticated
                  ? `@${currentUser.username}`
                  : dict.auth.loginSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => openUserProfile(currentUser.id)}
                  className="min-h-[40px] px-4 rounded-full tami-glass-subtle text-xs font-bold text-[var(--tami-text-primary)] hover:bg-[var(--tami-glass)] inline-flex items-center gap-1.5 transition-colors"
                >
                  <User className="w-3.5 h-3.5 text-[var(--tami-accent-text)]" />
                  <span>{dict.nav.profile}</span>
                </button>
                <button
                  type="button"
                  onClick={logoutSession}
                  className="min-h-[40px] px-4 rounded-full tami-glass-subtle text-xs font-bold text-[var(--tami-text-secondary)] hover:text-red-500 inline-flex items-center gap-1.5 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{dict.nav.logout}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('login')}
                  className="min-h-[40px] px-4 rounded-full tami-gradient text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-105 transition-all"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{dict.nav.login}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('register')}
                  className="min-h-[40px] px-4 rounded-full tami-glass-subtle text-xs font-bold text-[var(--tami-text-primary)] hover:bg-[var(--tami-glass)] inline-flex items-center gap-1.5 transition-colors"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[var(--tami-accent-text)]" />
                  <span>{dict.auth.switchToRegister}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Real-time Push / Browser Notifications Row */}
        <div className="pt-3 border-t border-[var(--tami-divider)] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
              {dict.settings.notificationSwitchLabel}
            </p>
            <p className="text-xs text-[var(--tami-text-muted)] leading-relaxed mt-0.5">
              {notificationPermission === 'granted'
                ? dict.common.onLabel
                : notificationPermission === 'denied'
                  ? dict.notifications.permissionPromptDesc
                  : dict.notifications.permissionPromptTitle}
            </p>
          </div>
          <IOSToggleSwitch
            checked={notificationPermission === 'granted'}
            onChange={(val) => void handleToggleBrowserNotifications(val)}
            ariaLabel={dict.settings.notificationSwitchLabel}
            size="md"
          />
        </div>

        <div className="pt-3 border-t border-[var(--tami-divider)] flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => navigate('notifications')}
            className="min-h-[42px] px-4 rounded-full tami-glass-subtle hover:bg-[var(--tami-glass)] text-xs font-bold text-[var(--tami-text-primary)] inline-flex items-center gap-2 transition-colors"
          >
            <Bell className="w-4 h-4 text-[var(--tami-accent-text)]" />
            <span>{dict.nav.notifications}</span>
            {unreadNotificationsCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full tami-gradient text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </span>
            )}
            <ChevronRight className="w-3.5 h-3.5 text-[var(--tami-text-muted)]" />
          </button>

          <PWAInstallButton compact />
        </div>
      </GlassCard>

      {/* Mục 2: Quyền riêng tư & bảo mật (Privacy & Security) */}
      <GlassCard padding="md" className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--tami-accent-text)]" />
            <span>2. {dict.settings.privacySectionTitle}</span>
          </h2>
          <p className="text-sm text-[var(--tami-text-secondary)] mt-0.5">
            Bảo vệ danh tính cá nhân, ảnh đại diện và quyền riêng tư trong ứng dụng.
          </p>
        </div>

        <div className="divide-y divide-[var(--tami-divider)]">
          {/* Avatar Anti-copy Protection */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Bảo vệ ảnh đại diện (Chống sao chép & tải xuống)
              </p>
              <p className="text-xs text-[var(--tami-text-muted)] leading-relaxed">
                Ngăn chặn nhấp chuột phải, kéo thả và tải ảnh đại diện của bạn về máy trái phép.
              </p>
            </div>
            <IOSToggleSwitch
              checked={avatarProtection}
              onChange={toggleAvatarProtection}
              ariaLabel="Bảo vệ ảnh đại diện"
              size="md"
            />
          </div>

          {/* 3-Tier Presence Privacy */}
          <div className="py-3 space-y-2.5">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)] flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-[var(--tami-accent-text)]" />
                <span>Ai có thể xem trạng thái hoạt động & truy cập gần nhất</span>
              </p>
              <p className="text-xs text-[var(--tami-text-muted)] leading-relaxed mt-0.5">
                Kiểm soát quyền xem chấm trạng thái trực tuyến, bận và thời điểm hoạt động gần nhất của bạn.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: 'everyone' as PresencePrivacy, label: 'Mọi người', desc: 'Tất cả người dùng' },
                  { id: 'followers' as PresencePrivacy, label: 'Người theo dõi', desc: 'Chỉ người bạn kết nối' },
                  { id: 'nobody' as PresencePrivacy, label: 'Không ai', desc: 'Ẩn hoàn toàn' },
                ] as const
              ).map((tier) => {
                const currentTier: PresencePrivacy =
                  currentUser.presencePrivacy ||
                  (currentUser.showLastSeen === false ? 'nobody' : 'everyone');
                const active = currentTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      void updateProfile({
                        presencePrivacy: tier.id,
                        showLastSeen: tier.id !== 'nobody',
                      });
                      pushToast(`Đã cập nhật quyền xem trạng thái: ${tier.label}.`, 'success');
                    }}
                    className={`min-h-[48px] px-3 py-2 rounded-2xl text-left transition-all ${
                      active
                        ? 'tami-gradient text-white shadow-sm'
                        : 'tami-glass-subtle text-[var(--tami-text-secondary)] hover:text-[var(--tami-text-primary)]'
                    }`}
                  >
                    <p className="text-xs font-bold">{tier.label}</p>
                    <p className={`text-[10px] ${active ? 'text-white/85' : 'text-[var(--tami-text-muted)]'}`}>
                      {tier.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Email Search */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Cho phép tìm kiếm tài khoản bằng Email
              </p>
              <p className="text-xs text-[var(--tami-text-muted)] leading-relaxed">
                Khi bật, người dùng khác có thể tìm thấy tài khoản của bạn qua email đăng ký.
              </p>
            </div>
            <IOSToggleSwitch
              checked={currentUser.allowEmailSearch ?? false}
              onChange={(val) => updateProfile({ allowEmailSearch: val })}
              ariaLabel="Cho phép tìm kiếm tài khoản bằng Email"
              size="md"
            />
          </div>

          {/* Blocked Users Management */}
          <div className="pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-[var(--tami-text-primary)] flex items-center gap-1.5">
                  <Ban className="w-4 h-4 text-red-500" />
                  <span>Danh sách người dùng đã chặn ({blockedUserIds.length})</span>
                </p>
                <p className="text-xs text-[var(--tami-text-muted)] leading-relaxed mt-0.5">
                  Người bị chặn sẽ không thể nhắn tin, gọi điện hoặc xem trạng thái hoạt động của bạn.
                </p>
              </div>
            </div>

            {blockedUserIds.length === 0 ? (
              <p className="text-xs text-[var(--tami-text-muted)] italic py-1">
                Bạn chưa chặn tài khoản nào.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {blockedUserIds.map((uid) => {
                  const prof = blockedProfilesMap[uid];
                  const label = resolveDisplayName(uid, prof?.name || uid);
                  return (
                    <div
                      key={uid}
                      className="px-3 py-2 rounded-2xl tami-glass-subtle flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={prof?.avatarUrl} name={label} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--tami-text-primary)] truncate">
                            {label}
                          </p>
                          <p className="text-[11px] text-[var(--tami-text-muted)] truncate">
                            {prof?.username ? `@${prof.username}` : uid}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void unblockUserAccount(uid)}
                        className="min-h-[32px] px-3.5 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-500 text-xs font-bold shrink-0 transition-colors"
                      >
                        Bỏ chặn
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </GlassCard>

      {/* Mục 3: Cài đặt tin nhắn (Chat Settings) */}
      <GlassCard padding="md" className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[var(--tami-accent-text)]" />
            <span>3. {dict.settings.chatSectionTitle}</span>
          </h2>
          <p className="text-sm text-[var(--tami-text-secondary)] mt-0.5">
            Quản lý hành vi trò chuyện, thời gian tự xóa và phương tiện tải về.
          </p>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="text-sm font-semibold text-[var(--tami-text-primary)] block mb-1">
              Thời gian tự hủy tin nhắn mặc định
            </label>
            <p className="text-xs text-[var(--tami-text-muted)] mb-2.5">
              Áp dụng thời gian tự xóa mặc định cho các cuộc trò chuyện mới.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { sec: 0, label: 'Tắt' },
                { sec: 86400, label: '24 giờ' },
                { sec: 604800, label: '7 ngày' },
                { sec: 2592000, label: '30 ngày' },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => selectDefaultDisappearing(opt.sec)}
                  className={`min-h-[38px] px-3 rounded-full text-xs font-bold transition-all ${
                    defaultDisappearingSec === opt.sec
                      ? 'tami-gradient text-white shadow-sm'
                      : 'tami-glass-subtle text-[var(--tami-text-secondary)] hover:text-[var(--tami-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--tami-divider)] flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Nhấn Enter để gửi tin nhắn
              </p>
              <p className="text-xs text-[var(--tami-text-muted)]">
                Tự động gửi khi nhấn Enter, Shift + Enter để xuống dòng.
              </p>
            </div>
            <IOSToggleSwitch
              checked={enterToSend}
              onChange={toggleEnterToSend}
              ariaLabel="Nhấn Enter để gửi tin nhắn"
              size="md"
            />
          </div>

          <div className="pt-2 border-t border-[var(--tami-divider)] flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Tự động tải phương tiện (Hình ảnh & Video)
              </p>
              <p className="text-xs text-[var(--tami-text-muted)]">
                Tải ảnh và video tự động khi có kết nối mạng ổn định.
              </p>
            </div>
            <IOSToggleSwitch
              checked={autoDownload}
              onChange={toggleAutoDownload}
              ariaLabel="Tự động tải phương tiện"
              size="md"
            />
          </div>
        </div>
      </GlassCard>

      {/* Mục 4: Giao diện & hiển thị (Appearance & Display) */}
      <GlassCard padding="md" className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--tami-accent-text)]" />
            <span>4. {dict.settings.appearanceTitle}</span>
          </h2>
          <p className="text-sm text-[var(--tami-text-secondary)] mt-0.5">
            {dict.settings.appearanceDesc}
          </p>
        </div>

        {/* 3 Theme Modes: Dark, Light, Night Mode */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Dark Mode */}
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`min-h-[56px] p-3.5 rounded-3xl flex flex-col justify-between text-left transition-all ${
              theme === 'dark'
                ? 'bg-[var(--tami-canvas-elevated)] border-2 border-amber-500 shadow-md'
                : 'tami-glass-subtle hover:bg-[var(--tami-glass)] border border-[var(--tami-glass-border)]'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="flex items-center gap-2 text-sm font-bold text-[var(--tami-text-primary)]">
                <Moon className={`w-4 h-4 ${theme === 'dark' ? 'text-amber-400' : ''}`} />
                <span>{dict.settings.darkLabel}</span>
              </span>
              {theme === 'dark' && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
            </div>
            <p className="text-[11px] text-[var(--tami-text-muted)] mt-1">
              Nền tối hiện đại, tương phản sắc nét
            </p>
          </button>

          {/* Light Mode */}
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`min-h-[56px] p-3.5 rounded-3xl flex flex-col justify-between text-left transition-all ${
              theme === 'light'
                ? 'bg-[var(--tami-canvas-elevated)] border-2 border-amber-500 shadow-md'
                : 'tami-glass-subtle hover:bg-[var(--tami-glass)] border border-[var(--tami-glass-border)]'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="flex items-center gap-2 text-sm font-bold text-[var(--tami-text-primary)]">
                <Sun className={`w-4 h-4 ${theme === 'light' ? 'text-amber-500' : ''}`} />
                <span>{dict.settings.lightLabel}</span>
              </span>
              {theme === 'light' && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
            </div>
            <p className="text-[11px] text-[var(--tami-text-muted)] mt-1">
              Giao diện nền sáng trang nhã
            </p>
          </button>

          {/* Night Mode (Eye-care) */}
          <button
            type="button"
            onClick={() => setTheme('night')}
            className={`min-h-[56px] p-3.5 rounded-3xl flex flex-col justify-between text-left transition-all ${
              theme === 'night'
                ? 'bg-[var(--tami-canvas-elevated)] border-2 border-amber-500 shadow-md'
                : 'tami-glass-subtle hover:bg-[var(--tami-glass)] border border-[var(--tami-glass-border)]'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <span className="flex items-center gap-2 text-sm font-bold text-[var(--tami-text-primary)]">
                <Sunset className={`w-4 h-4 ${theme === 'night' ? 'text-amber-400' : ''}`} />
                <span>{dict.settings.nightLabel}</span>
              </span>
              {theme === 'night' && <Check className="w-4 h-4 text-amber-500 shrink-0" />}
            </div>
            <p className="text-[11px] text-[var(--tami-text-muted)] mt-1">
              Tông ấm dịu mắt, giảm ánh sáng xanh
            </p>
          </button>
        </div>

        <div className="pt-2 border-t border-[var(--tami-divider)] flex items-center justify-between gap-4 min-h-[44px]">
          <div>
            <p className="text-sm font-medium text-[var(--tami-text-primary)]">
              {dict.settings.compactFeedLabel}
            </p>
            <p className="text-xs text-[var(--tami-text-muted)]">
              Thu gọn khoảng cách giữa các bài đăng trên bảng tin.
            </p>
          </div>
          <IOSToggleSwitch
            checked={compactFeed}
            onChange={setCompactFeed}
            ariaLabel={dict.settings.compactFeedLabel}
            size="md"
          />
        </div>
      </GlassCard>

      {/* Call Audio & Ringtone Settings (3 Provided MP3 Files) */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
              <PhoneCall className="w-4 h-4 text-[var(--tami-accent-text)]" />
              <span>5. {dict.settings.audioSectionTitle}</span>
            </h2>
            <p className="text-sm text-[var(--tami-text-secondary)] mt-0.5">
              Tách biệt rõ âm thanh cuộc gọi đến, nhạc chuông đổ chuông và nhạc chờ của người gọi.
            </p>
          </div>
          <Volume2 className="w-5 h-5 text-[var(--tami-accent-text)] shrink-0" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleRingtoneSelect('rooftop')}
            className={`min-h-[52px] px-4 py-2.5 rounded-2xl text-left text-xs font-bold transition-all ${
              ringtonePref === 'rooftop'
                ? 'bg-[var(--tami-canvas-elevated)] text-[var(--tami-text-primary)] border border-[var(--tami-glass-specular)] shadow-sm'
                : 'tami-glass-subtle text-[var(--tami-text-secondary)]'
            }`}
          >
            <p>Cuộc gọi đến: Rooftop Lemonade</p>
            <p className="text-[11px] font-normal text-[var(--tami-text-muted)] mt-0.5">
              Âm thanh mặc định khi có cuộc gọi thoại / video đến
            </p>
          </button>
          <button
            type="button"
            onClick={() => handleRingtoneSelect('classic')}
            className={`min-h-[52px] px-4 py-2.5 rounded-2xl text-left text-xs font-bold transition-all ${
              ringtonePref === 'classic'
                ? 'bg-[var(--tami-canvas-elevated)] text-[var(--tami-text-primary)] border border-[var(--tami-glass-specular)] shadow-sm'
                : 'tami-glass-subtle text-[var(--tami-text-secondary)]'
            }`}
          >
            <p>Chuông đổ chuông: Phone Ringing</p>
            <p className="text-[11px] font-normal text-[var(--tami-text-muted)] mt-0.5">
              Âm chuông điện thoại truyền thống khi đổ chuông
            </p>
          </button>
        </div>

        <div className="divide-y divide-[var(--tami-divider)] text-xs">
          {[
            { key: 'incomingMelodic' as const, label: 'Âm thanh 1 — Cuộc gọi đến (rooftop_lemonade.mp3)' },
            { key: 'callerWaiting' as const, label: 'Âm thanh 2 — Nhạc chờ dự phòng (amber_morning_air.mp3)' },
            { key: 'incomingPhoneRing' as const, label: 'Âm thanh 3 — Nhạc chuông đổ chuông (phone-ringing.mp3)' },
            { key: 'unavailableWaiting' as const, label: 'Âm thanh 4 — Nhạc chờ người nhận ngoại tuyến (clear_morning_chime.mp3)' },
          ].map((track) => {
            const playing = previewingSound === track.key;
            return (
              <div key={track.key} className="py-2.5 flex items-center justify-between gap-3">
                <span className="font-semibold text-[var(--tami-text-primary)] truncate">
                  {track.label}
                </span>
                <button
                  type="button"
                  onClick={() => handlePreview(track.key)}
                  className="min-h-[34px] px-3.5 rounded-full tami-glass-subtle text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  {playing ? <Square className="w-3.5 h-3.5 text-red-500" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{playing ? 'Dừng' : 'Nghe thử'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </GlassCard>

      {/* Mục 6: Xác minh tài khoản & Doanh nghiệp (QR Tami + Kiểm duyệt) */}
      <AccountVerificationSection />

      {/* System-Wide Multi-Language Selector (9 Languages) */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--tami-text-primary)]">
              {dict.settings.languageTitle}
            </h2>
            <p className="text-sm text-[var(--tami-text-secondary)] mt-0.5">
              {dict.settings.languageDesc}
            </p>
          </div>
          <Languages className="w-5 h-5 text-[var(--tami-accent-text)] shrink-0" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {SUPPORTED_LANGUAGES.map((item) => {
            const active = language === item.code;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => {
                  setLanguage(item.code);
                  pushToast(`${dict.common.languageLabel}: ${item.nativeName}`, 'success');
                }}
                className={`min-h-[52px] px-3.5 py-2.5 rounded-2xl text-left flex items-center justify-between gap-2 transition-all ${
                  active
                    ? 'bg-[var(--tami-canvas-elevated)] text-[var(--tami-text-primary)] border-2 border-[#FF6500] shadow-sm'
                    : 'tami-glass-subtle text-[var(--tami-text-secondary)] hover:text-[var(--tami-text-primary)] border border-[var(--tami-glass-border)]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--tami-text-primary)] truncate">
                    {item.nativeName}
                  </p>
                  <p className="text-[10px] text-[var(--tami-text-muted)] truncate">
                    {item.englishName}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                    active
                      ? 'tami-gradient text-white'
                      : 'bg-black/10 dark:bg-white/10 text-[var(--tami-text-muted)]'
                  }`}
                >
                  {item.shortCode}
                </span>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Legal, Terms of Service & Privacy Policy (v27.0) */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--tami-accent-text)] shrink-0" />
              <span>7. {dict.settings.legalSectionTitle}</span>
            </h2>
            <p className="text-xs text-[var(--tami-text-muted)] mt-1">
              Phiên bản 27.0 – Official Release · Hiệu lực 05/12/2026 · Hệ sinh thái TamiOS 27.0 · TimeSO™
            </p>
          </div>
          <ShieldCheck className="w-5 h-5 text-[var(--tami-accent-text)] shrink-0" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setPolicyModalTab('terms')}
            className="min-h-[56px] p-3.5 rounded-3xl tami-glass-subtle hover:bg-[var(--tami-glass)] border border-[var(--tami-glass-border)] text-left flex items-center justify-between gap-3 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--tami-text-primary)]">
                Điều khoản dịch vụ & Chính sách sử dụng
              </p>
              <p className="text-[11px] text-[var(--tami-text-muted)] mt-0.5">
                Chương I–XII · Điều 1–39 · Phiên bản 27.0
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--tami-text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setPolicyModalTab('privacy')}
            className="min-h-[56px] p-3.5 rounded-3xl tami-glass-subtle hover:bg-[var(--tami-glass)] border border-[var(--tami-glass-border)] text-left flex items-center justify-between gap-3 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--tami-text-primary)]">
                Chính sách quyền riêng tư
              </p>
              <p className="text-[11px] text-[var(--tami-text-muted)] mt-0.5">
                Chương I–XIII · Điều 1–29 · Bảo mật TimeSO™
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--tami-text-muted)] shrink-0" />
          </button>
        </div>

        <p className="text-xs text-[var(--tami-text-muted)] pt-1 border-t border-[var(--tami-divider)]">
          Đơn vị phát triển: Tami Inc. · Hỗ trợ chính thức: tami.inc.os@gmail.com
        </p>
      </GlassCard>

      {/* Mục 8 (Cuối Cài đặt): Tài khoản và bảo mật → Vô hiệu hóa hoặc xóa tài khoản */}
      <AccountLifecycleSection />

      <PolicyModal
        open={policyModalTab !== null}
        initialTab={policyModalTab ?? 'terms'}
        onClose={() => setPolicyModalTab(null)}
      />
    </motion.div>
  );
}
