import React, { useEffect, useRef, useState } from 'react';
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
  Play,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Sunset,
  Upload,
  User,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { GlassCard } from '@/src/components/ui/GlassCard';
import { Avatar } from '@/src/components/ui/Avatar';
import { IOSToggleSwitch } from '@/src/components/ui/IOSToggleSwitch';
import { PWAInstallButton } from '@/src/components/ui/PWAInstallButton';
import { SolidPhoneSvgIcon } from '@/src/components/ui/TamiIcons';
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
  DEFAULT_CALL_RINGTONE_SETTINGS,
} from '@/src/lib/audio/callAudioManager';
import {
  inspectWebPushStatus,
  subscribeIncomingCallWebPush,
  unsubscribeIncomingCallWebPush,
  type WebPushCapabilityStatus,
} from '@/src/lib/call/pushManager';
import { getUserProfile } from '@/src/lib/firebase/authService';
import type {
  CallRingtonePresetId,
  CallRingtoneSettings,
  PresencePrivacy,
  UserProfile,
} from '@/src/types/tami';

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

  const [savedRingtoneSettings, setSavedRingtoneSettings] = useState<CallRingtoneSettings>(() =>
    callAudioManager.getSettings()
  );
  const [draftRingtoneSettings, setDraftRingtoneSettings] = useState<CallRingtoneSettings>(() =>
    callAudioManager.getSettings()
  );
  const [pendingCustomFile, setPendingCustomFile] = useState<File | null>(null);
  const [pendingCustomPreviewUrl, setPendingCustomPreviewUrl] = useState<string | null>(null);
  const [previewingSound, setPreviewingSound] = useState<string | null>(null);
  const [webPushStatus, setWebPushStatus] = useState<WebPushCapabilityStatus | null>(null);
  const [isPushBusy, setIsPushBusy] = useState(false);
  const customRingtoneInputRef = useRef<HTMLInputElement | null>(null);
  const [blockedProfilesMap, setBlockedProfilesMap] = useState<Record<string, UserProfile>>({});
  const [policyModalTab, setPolicyModalTab] = useState<PolicyDocumentId | null>(null);

  useEffect(() => {
    void inspectWebPushStatus().then(setWebPushStatus);
    return () => {
      callAudioManager.stopAll();
    };
  }, [notificationPermission]);

  useEffect(() => {
    return () => {
      if (pendingCustomPreviewUrl) {
        try {
          URL.revokeObjectURL(pendingCustomPreviewUrl);
        } catch {}
      }
    };
  }, [pendingCustomPreviewUrl]);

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
    if (typeof currentUser.protectProfileMedia === 'boolean') {
      return currentUser.protectProfileMedia;
    }
    try {
      return localStorage.getItem('tami_avatar_protection') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (typeof currentUser.protectProfileMedia === 'boolean') {
      setAvatarProtection(currentUser.protectProfileMedia);
      try {
        localStorage.setItem(
          'tami_avatar_protection',
          currentUser.protectProfileMedia ? 'true' : 'false'
        );
      } catch {}
    }
  }, [currentUser.protectProfileMedia]);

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
    void updateProfile({ protectProfileMedia: val });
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

  const handleCustomRingtonePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      pushToast('Vui lòng chọn tệp âm thanh hợp lệ (MP3, WAV, M4A, OGG...).', 'warning');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      pushToast('Tệp nhạc chuông tối đa 12MB để đảm bảo tải nhanh khi có cuộc gọi.', 'warning');
      return;
    }
    if (pendingCustomPreviewUrl) {
      try {
        URL.revokeObjectURL(pendingCustomPreviewUrl);
      } catch {}
    }
    const objUrl = URL.createObjectURL(file);
    setPendingCustomFile(file);
    setPendingCustomPreviewUrl(objUrl);
    setDraftRingtoneSettings((prev) => ({
      ...prev,
      selectedRingtoneId: 'custom',
      customRingtoneName: file.name,
    }));
    pushToast(`Đã tải "${file.name}". Nhấn "Nghe thử" hoặc "Lưu cài đặt nhạc chuông".`, 'info');
  };

  const handleSaveRingtoneSettings = async () => {
    let nextSettings = { ...draftRingtoneSettings };
    if (pendingCustomFile) {
      const saved = await callAudioManager.saveCustomRingtoneFile(pendingCustomFile);
      nextSettings = {
        ...nextSettings,
        selectedRingtoneId: 'custom',
        customRingtoneName: saved.name,
      };
      setPendingCustomFile(null);
      if (pendingCustomPreviewUrl) {
        try {
          URL.revokeObjectURL(pendingCustomPreviewUrl);
        } catch {}
        setPendingCustomPreviewUrl(null);
      }
    }
    const committed = callAudioManager.saveSettings(nextSettings);
    setSavedRingtoneSettings(committed);
    setDraftRingtoneSettings(committed);
    pushToast('Đã lưu cài đặt nhạc chuông và rung cuộc gọi.', 'success');
  };

  const handleResetRingtoneDefaults = async () => {
    callAudioManager.stopAll();
    setPreviewingSound(null);
    setPendingCustomFile(null);
    if (pendingCustomPreviewUrl) {
      try {
        URL.revokeObjectURL(pendingCustomPreviewUrl);
      } catch {}
      setPendingCustomPreviewUrl(null);
    }
    const defaults = await callAudioManager.resetDefaultSettings();
    setSavedRingtoneSettings(defaults);
    setDraftRingtoneSettings({ ...DEFAULT_CALL_RINGTONE_SETTINGS });
    pushToast('Đã khôi phục cài đặt nhạc chuông mặc định.', 'info');
  };

  const handlePreviewPreset = (presetId: CallRingtonePresetId) => {
    const key = `preset:${presetId}`;
    if (previewingSound === key) {
      callAudioManager.stopAll();
      setPreviewingSound(null);
      return;
    }
    setPreviewingSound(key);
    void callAudioManager.previewRingtoneConfig({
      presetId,
      volume: draftRingtoneSettings.volume,
      customPreviewUrl: presetId === 'custom' ? pendingCustomPreviewUrl : undefined,
      onEnded: () => setPreviewingSound(null),
    });
  };

  const handlePreviewToneCue = (
    cueId: 'busy' | 'rejected' | 'missed' | 'ended' | 'failed' | 'ringback'
  ) => {
    const key = `cue:${cueId}`;
    if (previewingSound === key) {
      callAudioManager.stopAll();
      setPreviewingSound(null);
      return;
    }
    setPreviewingSound(key);
    switch (cueId) {
      case 'busy':
        callAudioManager.playBusyTone();
        window.setTimeout(() => setPreviewingSound((p) => (p === key ? null : p)), 1400);
        break;
      case 'rejected':
        callAudioManager.playRejectedTone();
        window.setTimeout(() => setPreviewingSound((p) => (p === key ? null : p)), 850);
        break;
      case 'missed':
        callAudioManager.playMissedTone();
        window.setTimeout(() => setPreviewingSound((p) => (p === key ? null : p)), 950);
        break;
      case 'ended':
        callAudioManager.playEndedTone();
        window.setTimeout(() => setPreviewingSound((p) => (p === key ? null : p)), 700);
        break;
      case 'failed':
        callAudioManager.playFailedTone();
        window.setTimeout(() => setPreviewingSound((p) => (p === key ? null : p)), 1000);
        break;
      case 'ringback':
        callAudioManager.previewSound('unavailableWaiting');
        break;
    }
  };

  const hasUnsavedRingtoneChanges =
    Boolean(pendingCustomFile) ||
    draftRingtoneSettings.selectedRingtoneId !== savedRingtoneSettings.selectedRingtoneId ||
    Math.abs(draftRingtoneSettings.volume - savedRingtoneSettings.volume) > 0.001 ||
    draftRingtoneSettings.vibrationEnabled !== savedRingtoneSettings.vibrationEnabled ||
    draftRingtoneSettings.incomingSoundEnabled !== savedRingtoneSettings.incomingSoundEnabled;

  const handleToggleBrowserNotifications = async (next: boolean) => {
    setIsPushBusy(true);
    try {
      if (!next) {
        await unsubscribeIncomingCallWebPush();
        const st = await inspectWebPushStatus();
        setWebPushStatus(st);
        pushToast('Đã hủy đăng ký thông báo đẩy Web Push cho thiết bị này.', 'info');
        return;
      }
      const res = await requestBrowserNotifications();
      const pushRes = res === 'granted' ? await subscribeIncomingCallWebPush() : null;
      const st = await inspectWebPushStatus();
      setWebPushStatus(st);
      if (res === 'granted') {
        pushToast(
          pushRes?.ok
            ? 'Đã bật thông báo cuộc gọi đến & tin nhắn nền (Web Push).'
            : pushRes?.reason || dict.notifications.permissionEnableBtn,
          pushRes?.ok ? 'success' : 'info'
        );
      } else if (res === 'denied') {
        pushToast(dict.notifications.permissionPromptDesc, 'warning');
      } else if (res === 'unsupported') {
        pushToast(dict.calls.failedMsg, 'warning');
      }
    } finally {
      setIsPushBusy(false);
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
          {/* Avatar & Cover Anti-Capture Protection */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Bảo vệ ảnh đại diện & ảnh bìa (Mã hóa chống chụp màn hình)
              </p>
              <p className="text-xs text-[var(--tami-text-muted)] leading-relaxed">
                Khi bật, người khác bấm xem ảnh đại diện hoặc ảnh bìa trên trang cá nhân sẽ hiển thị khung mã hóa bảo vệ, ngăn chụp ảnh, quay màn hình và tải xuống.
              </p>
            </div>
            <IOSToggleSwitch
              checked={avatarProtection}
              onChange={toggleAvatarProtection}
              ariaLabel="Bảo vệ ảnh đại diện và ảnh bìa"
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

      {/* Mục 5: Âm thanh, Nhạc chuông cuộc gọi & Thông báo đẩy */}
      <GlassCard padding="md" className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--tami-text-primary)] flex items-center gap-2">
              <SolidPhoneSvgIcon size={16} className="w-4 h-4 text-[var(--tami-accent-text)]" />
              <span>5. {dict.settings.audioSectionTitle}</span>
            </h2>
            <p className="text-sm text-[var(--tami-text-secondary)] mt-0.5">
              Chọn nhạc chuông cuộc gọi đến, tải lên tệp âm thanh riêng, nghe thử và tùy chỉnh âm lượng · rung.
            </p>
          </div>
          <Volume2 className="w-5 h-5 text-[var(--tami-accent-text)] shrink-0" />
        </div>

        {/* Preset & Custom Ringtone Selector */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--tami-text-muted)]">
            Nhạc chuông cuộc gọi đến
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                {
                  id: 'rooftop' as CallRingtonePresetId,
                  title: 'Rooftop Lemonade (Mặc định)',
                  desc: 'Giai điệu êm ái hiện đại cho cuộc gọi đến',
                },
                {
                  id: 'classic' as CallRingtonePresetId,
                  title: 'Phone Ringing (Cổ điển)',
                  desc: 'Tiếng chuông điện thoại truyền thống rõ nét',
                },
                {
                  id: 'chime' as CallRingtonePresetId,
                  title: 'Clear Morning Chime',
                  desc: 'Âm chuông sáng thanh thoát',
                },
                {
                  id: 'amber' as CallRingtonePresetId,
                  title: 'Amber Morning Air',
                  desc: 'Nhịp điệu nhẹ nhàng, dễ nhận biết',
                },
              ] as const
            ).map((preset) => {
              const selected = draftRingtoneSettings.selectedRingtoneId === preset.id;
              const isPlaying = previewingSound === `preset:${preset.id}`;
              return (
                <div
                  key={preset.id}
                  className={`p-3 rounded-2xl flex items-center justify-between gap-2.5 transition-all ${
                    selected
                      ? 'bg-[var(--tami-canvas-elevated)] border-2 border-[#FF6500] shadow-sm'
                      : 'tami-glass-subtle border border-[var(--tami-glass-border)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setDraftRingtoneSettings((prev) => ({ ...prev, selectedRingtoneId: preset.id }))
                    }
                    className="flex-1 min-w-0 text-left min-h-[44px]"
                  >
                    <p className="text-xs font-bold text-[var(--tami-text-primary)] truncate">
                      {preset.title}
                    </p>
                    <p className="text-[11px] text-[var(--tami-text-muted)] truncate mt-0.5">
                      {preset.desc}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePreviewPreset(preset.id)}
                    aria-label={isPlaying ? `Dừng nghe thử ${preset.title}` : `Nghe thử ${preset.title}`}
                    className="min-h-[38px] px-3 rounded-full tami-glass-subtle text-xs font-bold inline-flex items-center gap-1.5 shrink-0 hover:bg-[var(--tami-glass)]"
                  >
                    {isPlaying ? (
                      <Square className="w-3.5 h-3.5 text-red-500" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>{isPlaying ? 'Dừng' : 'Nghe thử'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Upload custom ringtone */}
          <div
            className={`p-3 rounded-2xl flex flex-wrap items-center justify-between gap-3 ${
              draftRingtoneSettings.selectedRingtoneId === 'custom'
                ? 'bg-[var(--tami-canvas-elevated)] border-2 border-[#FF6500]'
                : 'tami-glass-subtle border border-[var(--tami-glass-border)]'
            }`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[var(--tami-text-primary)]">
                Nhạc chuông tự tải lên từ thiết bị
              </p>
              <p className="text-[11px] text-[var(--tami-text-muted)] truncate mt-0.5">
                {draftRingtoneSettings.customRingtoneName
                  ? `Đã chọn: ${draftRingtoneSettings.customRingtoneName}`
                  : 'Hỗ trợ MP3, WAV, M4A, OGG (lưu cục bộ trên thiết bị)'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={customRingtoneInputRef}
                type="file"
                accept="audio/*"
                onChange={handleCustomRingtonePick}
                className="hidden"
              />
              {draftRingtoneSettings.customRingtoneName && (
                <button
                  type="button"
                  onClick={() => handlePreviewPreset('custom')}
                  className="min-h-[38px] px-3 rounded-full tami-glass-subtle text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {previewingSound === 'preset:custom' ? (
                    <Square className="w-3.5 h-3.5 text-red-500" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{previewingSound === 'preset:custom' ? 'Dừng' : 'Nghe thử'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => customRingtoneInputRef.current?.click()}
                className="min-h-[38px] px-3.5 rounded-full tami-glass-subtle hover:bg-[var(--tami-glass)] text-xs font-bold text-[var(--tami-text-primary)] inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--tami-accent-text)]" />
                <span>Tải tệp âm thanh</span>
              </button>
            </div>
          </div>
        </div>

        {/* Volume Slider, Sound ON/OFF, Vibration ON/OFF */}
        <div className="pt-2 border-t border-[var(--tami-divider)] space-y-3.5">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="tami-ringtone-volume" className="font-semibold text-[var(--tami-text-primary)]">
                Âm lượng chuông & tín hiệu cuộc gọi
              </label>
              <span className="font-bold text-[var(--tami-accent-text)] tabular-nums">
                {Math.round(draftRingtoneSettings.volume * 100)}%
              </span>
            </div>
            <input
              id="tami-ringtone-volume"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(draftRingtoneSettings.volume * 100)}
              onChange={(e) =>
                setDraftRingtoneSettings((prev) => ({
                  ...prev,
                  volume: Number(e.target.value) / 100,
                }))
              }
              className="w-full accent-[#FF6500] cursor-pointer h-2 rounded-lg"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Phát âm thanh khi có cuộc gọi đến
              </p>
              <p className="text-xs text-[var(--tami-text-muted)]">
                Âm báo cuộc gọi riêng biệt hoàn toàn với âm thông báo tin nhắn.
              </p>
            </div>
            <IOSToggleSwitch
              checked={draftRingtoneSettings.incomingSoundEnabled}
              onChange={(val) =>
                setDraftRingtoneSettings((prev) => ({ ...prev, incomingSoundEnabled: val }))
              }
              ariaLabel="Bật hoặc tắt âm thanh cuộc gọi đến"
              size="md"
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Rung thiết bị khi có cuộc gọi đến
              </p>
              <p className="text-xs text-[var(--tami-text-muted)]">
                Tự động dừng rung ngay khi chấp nhận, từ chối hoặc cuộc gọi kết thúc (trên thiết bị hỗ trợ).
              </p>
            </div>
            <IOSToggleSwitch
              checked={draftRingtoneSettings.vibrationEnabled}
              onChange={(val) =>
                setDraftRingtoneSettings((prev) => ({ ...prev, vibrationEnabled: val }))
              }
              ariaLabel="Bật hoặc tắt rung cuộc gọi đến"
              size="md"
            />
          </div>

          {/* Save & Reset Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => void handleResetRingtoneDefaults()}
              className="min-h-[42px] px-4 rounded-full tami-glass-subtle hover:bg-[var(--tami-glass)] text-xs font-bold text-[var(--tami-text-secondary)] inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Khôi phục mặc định</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSaveRingtoneSettings()}
              className={`min-h-[42px] px-5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                hasUnsavedRingtoneChanges
                  ? 'tami-gradient text-white shadow-md hover:brightness-105'
                  : 'tami-glass-subtle text-[var(--tami-text-primary)]'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {hasUnsavedRingtoneChanges ? 'Lưu cài đặt nhạc chuông' : 'Đã lưu cài đặt'}
              </span>
            </button>
          </div>
        </div>

        {/* Distinct 6 Call-State Audio Cues Verification */}
        <div className="pt-3 border-t border-[var(--tami-divider)] space-y-2">
          <p className="text-xs font-bold text-[var(--tami-text-muted)]">
            Nghe thử các tín hiệu trạng thái cuộc gọi riêng biệt
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            {(
              [
                { id: 'ringback', label: 'Nhạc chờ gọi đi' },
                { id: 'busy', label: 'Âm báo máy bận' },
                { id: 'rejected', label: 'Bị từ chối' },
                { id: 'missed', label: 'Cuộc gọi nhỡ' },
                { id: 'ended', label: 'Kết thúc cuộc gọi' },
                { id: 'failed', label: 'Lỗi kết nối' },
              ] as const
            ).map((cue) => {
              const active = previewingSound === `cue:${cue.id}`;
              return (
                <button
                  key={cue.id}
                  type="button"
                  onClick={() => handlePreviewToneCue(cue.id)}
                  className="min-h-[38px] px-3 rounded-2xl tami-glass-subtle hover:bg-[var(--tami-glass)] flex items-center justify-between gap-2 font-semibold text-[var(--tami-text-primary)]"
                >
                  <span className="truncate">{cue.label}</span>
                  {active ? (
                    <Square className="w-3 h-3 text-red-500 shrink-0" />
                  ) : (
                    <Play className="w-3 h-3 text-[var(--tami-accent-text)] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Background Web Push Status */}
        <div className="pt-3 border-t border-[var(--tami-divider)] space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--tami-text-primary)]">
                Thông báo cuộc gọi nền (Web Push & Service Worker)
              </p>
              <p className="text-xs text-[var(--tami-text-muted)] mt-0.5 leading-relaxed">
                {webPushStatus?.subscribed
                  ? 'Thiết bị đã đăng ký nhận thông báo cuộc gọi đến khi ứng dụng chạy nền.'
                  : webPushStatus?.limitationNote ||
                    'Bật quyền thông báo để nhận cảnh báo cuộc gọi đến khi chuyển sang ứng dụng khác.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isPushBusy}
              onClick={() => void handleToggleBrowserNotifications(!webPushStatus?.subscribed)}
              className="min-h-[40px] px-4 rounded-full tami-glass-subtle hover:bg-[var(--tami-glass)] text-xs font-bold text-[var(--tami-text-primary)] shrink-0 disabled:opacity-50"
            >
              {isPushBusy
                ? 'Đang xử lý...'
                : webPushStatus?.subscribed
                  ? 'Hủy Push nền'
                  : 'Kích hoạt Push'}
            </button>
          </div>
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
