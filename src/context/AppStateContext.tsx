import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db, testConnection } from '@/src/lib/firebase/config';
import { deleteStorageObjectByPath } from '@/src/lib/firebase/storageService';
import { deleteCloudinaryMediaAsset } from '@/src/lib/firebase/mediaService';
import { detectPlatform } from '@/src/lib/platform/platformDetection';
import {
  signInWithEmail,
  signUpWithEmail,
  signInWithGoogle,
  signInWithGithub,
  signOutUser,
  resetUserPassword,
  getUserProfile,
  upsertUserProfile,
  updateUserProfile as updateFirebaseUserProfile,
  type MutableProfilePatch,
} from '@/src/lib/firebase/authService';
import { fetchAccountLifecycleStatus } from '@/src/lib/firebase/accountLifecycleService';
import {
  subscribeUserConversations,
  subscribeConversationMessages,
  createOrOpenDirectConversation,
  createOrOpenSecretConversation,
  createGroupConversation,
  sendFirestoreMessage,
  editFirestoreMessage,
  recallAuthorizedMessagesInConversation,
  purgeExpiredMessagesInConversation,
  setConversationDisappearingTimer,
  setConversationLockedForUser,
  markConversationMessagesDelivered,
  markConversationMessagesRead,
  clearConversationUnreadCount,
  toggleMessageReaction,
  setConversationE2EEState,
  setConversationWallpaper,
  setConversationBubbleStyle,
  subscribeUserConversationPrefs,
  updateUserConversationPref,
  subscribeHiddenChatPinConfig,
  saveHiddenChatPin,
  verifyHiddenChatPin,
  type HiddenChatPinConfig,
  type SendMessagePayload,
} from '@/src/lib/firebase/chatService';
import {
  loadUserChatSecurityConfig,
  registerChatLockBiometric,
  saveUserChatLockPin,
  type ChatLockSecurityConfig,
} from '@/src/lib/security/chatLock';
import {
  ackCallDelivered,
  initiateCall,
  parseCallError,
  subscribeIncomingCalls,
  subscribeCallHistory,
  updateCallStatus,
} from '@/src/lib/firebase/callService';
import {
  blockUser,
  markUserOffline,
  startPresenceTracking,
  subscribeBlockedByOthersIds,
  subscribeMyBlockedIds,
  unblockUser,
  updatePresenceInCall,
} from '@/src/lib/firebase/presenceService';
import {
  removeContactAlias,
  setContactAlias,
  subscribeContactAliases,
} from '@/src/lib/firebase/aliasService';
import {
  callGroupsApi,
  canUserSendMessageInGroup,
  subscribeCommunities,
} from '@/src/lib/firebase/groupCommunityService';
import { callAudioManager } from '@/src/lib/audio/callAudioManager';
import { callSignalingClient } from '@/src/lib/call/signalingClient';
import {
  ensurePushServiceWorkerRegistration,
  subscribeIncomingCallWebPush,
  verifyIncomingCallLiveStatus,
} from '@/src/lib/call/pushManager';
import {
  subscribeFeedPosts,
  subscribeFollowingIds,
  subscribeUserNotifications,
  createFirestorePost,
  updateFirestorePost,
  deleteFirestorePost,
  setFirestorePostPinState,
  toggleFirestorePostLike,
  toggleFirestoreBookmark,
  addFirestorePostComment,
  deleteFirestorePostComment,
  incrementFirestorePostShare,
  followUser,
  unfollowUser,
  markFirestoreNotificationRead,
  markAllFirestoreNotificationsRead,
} from '@/src/lib/firebase/socialService';
import {
  decryptMessage,
  deriveSharedE2EEKey,
  encryptMessage,
  ensureDeviceIdentity,
  loadLocalConversationKey,
  saveLocalConversationKey,
} from '@/src/lib/crypto/e2ee';
import {
  defaultProfile,
  initialCommunities,
  initialConversations,
  initialNotifications,
} from '@/src/data/seedData';
import { useLanguage } from '@/src/context/LanguageContext';
import type {
  AccountLifecycleState,
  AccountLifecycleStatus,
  CallHistoryItem,
  CallSession,
  ChatConversation,
  ChatMessage,
  CommunityGroup,
  ContactAlias,
  FutureCapabilityKey,
  NotificationItem,
  PostItem,
  PostMediaItem,
  PostPrivacy,
  PresencePrivacy,
  RouteId,
  ToastItem,
  UserConversationPref,
  UserProfile,
  UserVerificationSummary,
} from '@/src/types/tami';

const VALID_ROUTES: RouteId[] = [
  'chat',
  'calls',
  'notifications',
  'profile',
  'settings',
  'login',
  'register',
];

function parseHashRoute(): RouteId {
  if (typeof window === 'undefined') return 'chat';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase().split('?')[0] as RouteId;
  return VALID_ROUTES.includes(raw) ? raw : 'chat';
}

function parseHashProfileUid(): string | null {
  if (typeof window === 'undefined') return null;
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
  const [pathPart, queryPart] = rawHash.split('?');
  if ((pathPart || '').toLowerCase() !== 'profile' || !queryPart) return null;
  const params = new URLSearchParams(queryPart);
  const uid = params.get('uid')?.trim() || '';
  return uid || null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`TIMEOUT:${label}`));
    }, ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

interface AppStateContextValue {
  route: RouteId;
  navigate: (next: RouteId) => void;
  viewedProfileId: string | null;
  openUserProfile: (uid: string) => void;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  accountLifecycleGate: AccountLifecycleState | null;
  restoreAfterLifecycleGate: () => Promise<void>;
  currentUser: UserProfile;
  loginSession: (email: string) => void;
  registerSession: (payload: { name: string; username: string; email: string }) => void;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  registerWithEmail: (payload: {
    name: string;
    username: string;
    email: string;
    pass: string;
  }) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginWithGithub: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logoutSession: () => Promise<void>;
  verifiedUsersMap: Record<string, UserVerificationSummary>;
  refreshCurrentUserProfile: () => Promise<UserProfile | null>;
  updateProfile: (patch: MutableProfilePatch) => Promise<void>;
  blockedUserIds: string[];
  blockedByUserIds: string[];
  isUserBlocked: (uid: string | undefined | null) => boolean;
  blockUserAccount: (targetUid: string, targetName?: string) => Promise<void>;
  unblockUserAccount: (targetUid: string) => Promise<void>;
  contactAliases: Record<string, ContactAlias>;
  resolveDisplayName: (uid: string | undefined | null, fallbackName: string) => string;
  setAliasForContact: (targetUid: string, alias: string, originalName?: string) => Promise<void>;
  removeAliasForContact: (targetUid: string) => Promise<void>;
  posts: PostItem[];
  isLoadingFeed: boolean;
  feedPermissionWarning: string | null;
  refreshFeed: () => void;
  createPost: (
    content: string,
    communityId?: string,
    privacy?: PostPrivacy,
    media?: PostMediaItem[],
    targetAuthorId?: string
  ) => Promise<void>;
  editPost: (
    postId: string,
    patch: { content: string; privacy: PostPrivacy; media?: PostMediaItem[]; isPinned?: boolean; isFeatured?: boolean }
  ) => Promise<void>;
  togglePinPost: (post: PostItem) => Promise<void>;
  removePost: (postId: string) => Promise<void>;
  toggleLikePost: (postId: string) => Promise<void>;
  toggleSavePost: (postId: string) => Promise<void>;
  addCommentToPost: (
    postId: string,
    content: string,
    parentId?: string,
    replyToName?: string
  ) => Promise<void>;
  deleteCommentFromPost: (post: PostItem, commentId: string) => Promise<void>;
  sharePost: (post: PostItem) => Promise<void>;
  followingIds: string[];
  toggleFollowUser: (targetUid: string) => Promise<void>;
  communities: CommunityGroup[];
  toggleJoinCommunity: (communityId: string) => Promise<void>;
  focusedCommunityId: string | null;
  setFocusedCommunityId: (id: string | null) => void;
  openCommunity: (communityId: string) => void;
  conversations: ChatConversation[];
  activeConversationId: string;
  setActiveConversationId: (id: string) => void;
  openConversation: (id: string) => void;
  startDirectConversation: (peer: UserProfile) => Promise<string>;
  startSecretConversation: (peer: UserProfile) => Promise<string>;
  startGroupConversation: (groupName: string, members: UserProfile[]) => Promise<string>;
  sendChatMessage: (
    conversationId: string,
    content: string,
    extra?: Partial<Omit<SendMessagePayload, 'conversationId' | 'sender' | 'content'>>
  ) => Promise<void>;
  editChatMessage: (conversationId: string, messageId: string, newContent: string) => Promise<void>;
  forwardChatMessage: (params: {
    sourceConversationId: string;
    targetConversationIds: string[];
    message: ChatMessage;
  }) => Promise<number>;
  isChatThreadOpen: boolean;
  setIsChatThreadOpen: (open: boolean) => void;
  toggleReaction: (conversationId: string, messageId: string, emoji: string) => Promise<void>;
  toggleConversationE2EE: (conversationId: string, enabled: boolean) => Promise<void>;
  setChatWallpaper: (conversationId: string, wallpaperUrl: string | null) => Promise<void>;
  setChatBubbleStyle: (conversationId: string, style: 'gradient' | 'emerald' | 'indigo' | 'amber' | 'glass') => Promise<void>;
  getConversationE2EEKey: (conversation: ChatConversation) => Promise<CryptoKey | null>;
  chatSecurityConfig: ChatLockSecurityConfig | null;
  unlockedLockedChatIds: string[];
  isConversationLocked: (conv: ChatConversation | null | undefined) => boolean;
  isConversationAccessBlocked: (conv: ChatConversation | null | undefined) => boolean;
  setupChatLockSecurity: (pin: string, enableBiometric: boolean) => Promise<void>;
  unlockConversationInSession: (conversationId: string) => void;
  relockConversation: (conversationId: string) => void;
  lockConversationForMe: (conversationId: string) => Promise<void>;
  removeConversationLockForMe: (conversationId: string) => Promise<void>;
  setDisappearingTimer: (conversationId: string, seconds: number) => Promise<void>;
  toggleHideConversation: (conversationId: string, hidden?: boolean) => Promise<void>;
  togglePinConversation: (conversationId: string, pinned?: boolean) => Promise<void>;
  toggleFavoriteConversation: (conversationId: string, favorite?: boolean) => Promise<void>;
  deleteConversationForMe: (conversationId: string) => Promise<void>;
  deleteConversationForEveryone: (conversationId: string) => Promise<{ recalledCount: number }>;
  removeFriendFromConversation: (targetUid: string, targetName?: string) => Promise<void>;
  markConversationAsRead: (conversationId: string) => Promise<void>;
  toggleMuteConversation: (conversationId: string, muted?: boolean) => Promise<void>;
  hasHiddenChatPin: boolean;
  isHiddenFolderUnlocked: boolean;
  setupHiddenChatPin: (pin: string) => Promise<void>;
  unlockHiddenFolderWithPin: (pin: string) => Promise<boolean>;
  lockHiddenFolder: () => void;
  notificationPermission: 'default' | 'granted' | 'denied' | 'unsupported';
  requestBrowserNotifications: () => Promise<'default' | 'granted' | 'denied' | 'unsupported'>;
  notifications: NotificationItem[];
  unreadNotificationsCount: number;
  unreadChatsCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  toasts: ToastItem[];
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  activeCapabilityNotice: FutureCapabilityKey | null;
  openCapabilityNotice: (key: FutureCapabilityKey) => void;
  closeCapabilityNotice: () => void;
  activeCall: CallSession | null;
  callHistory: CallHistoryItem[];
  startCall: (
    calleeId: string,
    calleeName: string,
    isVideo: boolean,
    conversationId?: string,
    calleeAvatar?: string
  ) => Promise<void>;
  endCall: () => void;
  compactFeed: boolean;
  setCompactFeed: (value: boolean) => void;
  isAiProcessing: boolean;
  setIsAiProcessing: (value: boolean) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const { dict } = useLanguage();
  const [route, setRoute] = useState<RouteId>(() => parseHashRoute());
  const [viewedProfileId, setViewedProfileId] = useState<string | null>(() => parseHashProfileUid());
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [accountLifecycleGate, setAccountLifecycleGate] = useState<AccountLifecycleState | null>(
    null
  );
  const [currentUser, setCurrentUser] = useState<UserProfile>(defaultProfile);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [isLoadingFeed, setIsLoadingFeed] = useState(true);
  const [feedPermissionWarning, setFeedPermissionWarning] = useState<string | null>(null);
  const [feedRefreshSeed, setFeedRefreshSeed] = useState(0);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [communities, setCommunities] = useState<CommunityGroup[]>(initialCommunities);
  const [focusedCommunityId, setFocusedCommunityId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>(initialConversations);
  const [activeMessagesMap, setActiveMessagesMap] = useState<Record<string, ChatMessage[]>>({});
  const [activeConversationId, setActiveConversationId] = useState<string>(() => {
    if (typeof window !== 'undefined' && detectPlatform().isDesktop) {
      return '';
    }
    return initialConversations[0]?.id ?? '';
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>(initialNotifications);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeCapabilityNotice, setActiveCapabilityNotice] =
    useState<FutureCapabilityKey | null>(null);
  const [compactFeed, setCompactFeed] = useState(false);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const activeCallRef = useRef<CallSession | null>(null);
  activeCallRef.current = activeCall;
  const ackedCallIdsRef = useRef<Set<string>>(new Set());
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());
  const isStartingCallRef = useRef<boolean>(false);
  const lastToastTimestampsRef = useRef<Map<string, number>>(new Map());
  const [callHistory, setCallHistory] = useState<CallHistoryItem[]>([]);
  const [chatSecurityConfig, setChatSecurityConfig] = useState<ChatLockSecurityConfig | null>(null);
  const [unlockedLockedChatIds, setUnlockedLockedChatIds] = useState<string[]>([]);
  const [expiryTickMs, setExpiryTickMs] = useState<number>(() => Date.now());
  const [verifiedUsersMap, setVerifiedUsersMap] = useState<Record<string, UserVerificationSummary>>({});
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [blockedByUserIds, setBlockedByUserIds] = useState<string[]>([]);
  const [contactAliases, setContactAliases] = useState<Record<string, ContactAlias>>({});
  const [conversationPrefs, setConversationPrefs] = useState<Record<string, UserConversationPref>>({});
  const conversationPrefsRef = useRef<Record<string, UserConversationPref>>({});
  conversationPrefsRef.current = conversationPrefs;
  const [hiddenChatPinConfig, setHiddenChatPinConfig] = useState<HiddenChatPinConfig>({ hasPin: false });
  const [isHiddenFolderUnlocked, setIsHiddenFolderUnlocked] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<
    'default' | 'granted' | 'denied' | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [isChatThreadOpen, setIsChatThreadOpen] = useState(false);

  const routeRef = useRef<RouteId>(route);
  routeRef.current = route;
  const activeConversationIdRef = useRef<string>(activeConversationId);
  activeConversationIdRef.current = activeConversationId;
  const dictRef = useRef(dict);
  dictRef.current = dict;
  const convHydratedOnceRef = useRef(false);
  const lastConvNotifiedStampRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (route !== 'chat') {
      setIsChatThreadOpen(false);
    }
  }, [route]);

  const requestBrowserNotifications = useCallback(async (): Promise<
    'default' | 'granted' | 'denied' | 'unsupported'
  > => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      if (result === 'granted' && auth.currentUser) {
        void subscribeIncomingCallWebPush();
      }
      return result;
    } catch {
      const current = Notification.permission;
      setNotificationPermission(current);
      return current;
    }
  }, []);

  // Register push service worker cleanly and attempt notification permission if 'default'
  useEffect(() => {
    void ensurePushServiceWorkerRegistration();
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }
    setNotificationPermission(Notification.permission);
    if (Notification.permission === 'default') {
      void requestBrowserNotifications();
    }
  }, [requestBrowserNotifications]);

  const evaluateAccountLifecycle = useCallback(
    async (
      firebaseUser: FirebaseUser,
      profile: UserProfile | null
    ): Promise<{ allowed: boolean; status: AccountLifecycleStatus }> => {
      let authTimeMs = 0;
      try {
        const tokenRes = await firebaseUser.getIdTokenResult();
        if (tokenRes?.authTime) {
          const parsed = Date.parse(tokenRes.authTime);
          if (Number.isFinite(parsed)) authTimeMs = parsed;
        }
      } catch {
        // Non-fatal
      }

      let serverState: AccountLifecycleState | null = null;
      try {
        serverState = await withTimeout(fetchAccountLifecycleStatus(false), 3500, 'accountStatus');
      } catch {
        serverState = null;
      }

      const profileStatus: AccountLifecycleStatus = profile?.account_status || 'active';
      const effectiveStatus: AccountLifecycleStatus =
        serverState?.account_status || profileStatus || 'active';

      const revokedAtMs = profile?.sessionRevokedAtMs ?? null;
      const isRevokedByDoc = Boolean(
        revokedAtMs && authTimeMs > 0 && authTimeMs < revokedAtMs - 1000
      );
      const isSessionRevoked = Boolean(serverState?.sessionRevoked || isRevokedByDoc);

      if (isSessionRevoked) {
        setAccountLifecycleGate(null);
        setIsAuthenticated(false);
        setCurrentUser(defaultProfile);
        try {
          await signOutUser();
        } catch {}
        return { allowed: false, status: effectiveStatus };
      }

      if (effectiveStatus !== 'active') {
        const deadlineMs =
          profile?.recovery_deadlineMs ??
          (serverState?.recovery_deadline ? Date.parse(serverState.recovery_deadline) : null);
        const recoveryEligible =
          serverState?.recoveryEligible ??
          Boolean(
            effectiveStatus === 'deletion_pending' &&
              deadlineMs &&
              Number.isFinite(deadlineMs) &&
              Date.now() <= deadlineMs
          );

        setIsAuthenticated(false);
        setAccountLifecycleGate({
          account_id: firebaseUser.uid,
          account_status: effectiveStatus,
          emailVerified: serverState?.emailVerified ?? Boolean(firebaseUser.emailVerified),
          maskedEmail: serverState?.maskedEmail || firebaseUser.email || null,
          deactivated_at: serverState?.deactivated_at ?? profile?.deactivated_at ?? null,
          deletion_requested_at:
            serverState?.deletion_requested_at ?? profile?.deletion_requested_at ?? null,
          deletion_scheduled_at:
            serverState?.deletion_scheduled_at ?? profile?.deletion_scheduled_at ?? null,
          deletion_completed_at:
            serverState?.deletion_completed_at ?? profile?.deletion_completed_at ?? null,
          recovery_deadline: serverState?.recovery_deadline ?? profile?.recovery_deadline ?? null,
          recoveryEligible,
          sessionRevoked: false,
          updated_at: serverState?.updated_at ?? profile?.updated_at ?? null,
        });
        return { allowed: false, status: effectiveStatus };
      }

      setAccountLifecycleGate(null);
      return { allowed: true, status: 'active' };
    },
    []
  );

  // Initialize Firestore connection check and Firebase Auth listener
  useEffect(() => {
    testConnection();
    let mounted = true;
    let authSyncSeq = 0;

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      const seq = ++authSyncSeq;
      if (firebaseUser) {
        void (async () => {
          try {
            let profile = await withTimeout(
              getUserProfile(firebaseUser.uid),
              8000,
              'getUserProfile'
            );
            if (!profile) {
              profile = await withTimeout(
                upsertUserProfile(firebaseUser),
                8000,
                'upsertUserProfile'
              );
            }
            if (!mounted || seq !== authSyncSeq) return;

            const gateCheck = await evaluateAccountLifecycle(firebaseUser, profile);
            if (!mounted || seq !== authSyncSeq) return;

            if (!gateCheck.allowed) {
              setIsAuthLoading(false);
              return;
            }

            setCurrentUser(profile);
            setIsAuthenticated(true);
            setIsAuthLoading(false);
            void ensureDeviceIdentity(firebaseUser.uid);
            loadUserChatSecurityConfig(firebaseUser.uid)
              .then((cfg) => {
                if (mounted && seq === authSyncSeq) setChatSecurityConfig(cfg);
              })
              .catch(() => {});
          } catch (err: any) {
            if (!mounted || seq !== authSyncSeq) return;
            console.warn('[Firebase Auth state sync warning]:', err);
            const fallbackUsername =
              firebaseUser.email?.split('@')[0]?.toLowerCase() || firebaseUser.uid.slice(0, 8);
            const fallbackProfile: UserProfile = {
              ...defaultProfile,
              id: firebaseUser.uid,
              name: firebaseUser.displayName || fallbackUsername || defaultProfile.name,
              username: fallbackUsername,
              email: firebaseUser.email || '',
              avatarUrl: firebaseUser.photoURL || defaultProfile.avatarUrl,
              showLastSeen: true,
            };
            const gateCheck = await evaluateAccountLifecycle(firebaseUser, fallbackProfile);
            if (!mounted || seq !== authSyncSeq) return;
            if (gateCheck.allowed) {
              setCurrentUser(fallbackProfile);
              setIsAuthenticated(true);
            }
            setIsAuthLoading(false);
            const isPerm =
              err?.code === 'permission-denied' ||
              String(err?.message || '').includes('PERMISSION_DENIED') ||
              String(err?.message || '').includes('permission-denied');
            if (isPerm) {
              pushToast(
                'Quyền Firestore bị từ chối. Hãy xuất bản Firestore Rules trên Firebase Console.',
                'warning'
              );
            }
          }
        })();
      } else {
        setIsAuthenticated(false);
        setAccountLifecycleGate(null);
        setCurrentUser(defaultProfile);
        setFollowingIds([]);
        setConversations(initialConversations);
        setActiveConversationId(initialConversations[0]?.id ?? '');
        setCallHistory([]);
        setNotifications(initialNotifications);
        setChatSecurityConfig(null);
        setUnlockedLockedChatIds([]);
        setActiveMessagesMap({});
        setConversationPrefs({});
        setHiddenChatPinConfig({ hasPin: false });
        setIsHiddenFolderUnlocked(false);
        setIsAuthLoading(false);
      }
    });

    const authFallbackTimer = window.setTimeout(() => {
      if (mounted) setIsAuthLoading(false);
    }, 4000);

    return () => {
      mounted = false;
      window.clearTimeout(authFallbackTimer);
      unsubscribe();
    };
  }, [evaluateAccountLifecycle]);

  // Real-time multi-device session revocation & lifecycle listener
  useEffect(() => {
    if (!isAuthenticated || !currentUser.id || currentUser.id.startsWith('user-')) return;
    const activeFbUser = auth.currentUser;
    if (!activeFbUser || activeFbUser.uid !== currentUser.id) return;

    let cancelled = false;
    let sessionAuthTimeMs = 0;

    void activeFbUser
      .getIdTokenResult()
      .then((res) => {
        if (!cancelled && res?.authTime) {
          const parsed = Date.parse(res.authTime);
          if (Number.isFinite(parsed)) sessionAuthTimeMs = parsed;
        }
      })
      .catch(() => {});

    const unsubDoc = onSnapshot(
      doc(db, 'users', currentUser.id),
      (snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data();
        const nextStatus = (data?.account_status as AccountLifecycleStatus) || 'active';
        const revokedAtMs =
          typeof data?.sessionRevokedAtMs === 'number' ? data.sessionRevokedAtMs : null;
        const tokenWasRevoked = Boolean(
          revokedAtMs && sessionAuthTimeMs > 0 && sessionAuthTimeMs < revokedAtMs - 1000
        );

        if (nextStatus !== 'active' || tokenWasRevoked) {
          void (async () => {
            try {
              await markUserOffline(currentUser.id, 'nobody');
            } catch {}
            try {
              await signOutUser();
            } catch {}
            if (cancelled) return;
            setActiveCall(null);
            activeCallRef.current = null;
            setIsAuthenticated(false);
            setAccountLifecycleGate(null);
            setCurrentUser(defaultProfile);
            setConversations(initialConversations);
            setActiveMessagesMap({});
            pushToast(
              'Phiên đăng nhập đã kết thúc do tài khoản bị vô hiệu hóa hoặc đã đăng xuất khỏi tất cả thiết bị.',
              'warning'
            );
            navigate('login');
          })();
        }
      },
      () => {}
    );

    return () => {
      cancelled = true;
      unsubDoc();
    };
  }, [isAuthenticated, currentUser.id]);

  // Install global user-gesture audio unlocker & real-time presence tracking (RTDB + Firestore)
  useEffect(() => {
    callAudioManager.installGestureUnlocker();
  }, []);

  const effectivePresencePrivacy: PresencePrivacy = useMemo(() => {
    if (
      currentUser.presencePrivacy === 'everyone' ||
      currentUser.presencePrivacy === 'followers' ||
      currentUser.presencePrivacy === 'nobody'
    ) {
      return currentUser.presencePrivacy;
    }
    return currentUser.showLastSeen === false ? 'nobody' : 'everyone';
  }, [currentUser.presencePrivacy, currentUser.showLastSeen]);

  useEffect(() => {
    if (!isAuthenticated || !currentUser.id) return;
    return startPresenceTracking(currentUser.id, effectivePresencePrivacy);
  }, [isAuthenticated, currentUser.id, effectivePresencePrivacy]);

  // Sync busy-in-call presence flag cleanly whenever activeCall changes
  useEffect(() => {
    if (!isAuthenticated || !currentUser.id) return;
    const isBusyInCall = Boolean(
      activeCall &&
        ['initiating', 'ringing', 'unavailable', 'connecting', 'connected', 'reconnecting'].includes(
          activeCall.status
        )
    );
    void updatePresenceInCall(currentUser.id, isBusyInCall, effectivePresencePrivacy);
  }, [isAuthenticated, currentUser.id, effectivePresencePrivacy, activeCall?.id, activeCall?.status]);

  // Real-time following relationships, user notifications, blocks, aliases, and communities
  useEffect(() => {
    if (!isAuthenticated || !currentUser.id) {
      setFollowingIds([]);
      setBlockedUserIds([]);
      setBlockedByUserIds([]);
      setContactAliases({});
      setCommunities(initialCommunities);
      return;
    }

    const unsubFollows = subscribeFollowingIds(currentUser.id, setFollowingIds);
    const unsubNotifs = subscribeUserNotifications(currentUser.id, setNotifications);
    const unsubBlocked = subscribeMyBlockedIds(currentUser.id, setBlockedUserIds);
    const unsubBlockedBy = subscribeBlockedByOthersIds(currentUser.id, setBlockedByUserIds);
    const unsubAliases = subscribeContactAliases(currentUser.id, setContactAliases);
    const unsubConvPrefs = subscribeUserConversationPrefs(currentUser.id, setConversationPrefs);
    const unsubHiddenPin = subscribeHiddenChatPinConfig(currentUser.id, setHiddenChatPinConfig);
    const unsubCommunities = subscribeCommunities(currentUser.id, (list) => {
      if (list.length > 0) {
        setCommunities(list);
      } else {
        setCommunities(initialCommunities);
      }
    });
    const unsubVerified = onSnapshot(
      query(collection(db, 'public_profiles'), where('verificationStatus', '==', 'verified')),
      (snap) => {
        const next: Record<string, UserVerificationSummary> = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          next[d.id] = {
            verificationStatus: data.verificationStatus || 'verified',
            verificationType: data.verificationType || 'personal',
            verifiedAtMs: typeof data.verifiedAtMs === 'number' ? data.verifiedAtMs : undefined,
            businessLegalName:
              typeof data.businessLegalName === 'string' ? data.businessLegalName : undefined,
          };
        });
        setVerifiedUsersMap(next);
      },
      () => {}
    );
    return () => {
      unsubFollows();
      unsubNotifs();
      unsubBlocked();
      unsubBlockedBy();
      unsubAliases();
      unsubConvPrefs();
      unsubHiddenPin();
      unsubCommunities();
      unsubVerified();
    };
  }, [isAuthenticated, currentUser.id]);

  const effectiveVerifiedUsersMap = useMemo(() => {
    if (currentUser.verificationStatus === 'verified' && currentUser.id) {
      return {
        ...verifiedUsersMap,
        [currentUser.id]: {
          verificationStatus: 'verified' as const,
          verificationType: currentUser.verificationType || 'personal',
          verifiedAtMs: currentUser.verifiedAtMs,
          businessLegalName: currentUser.businessLegalName,
        },
      };
    }
    return verifiedUsersMap;
  }, [
    verifiedUsersMap,
    currentUser.id,
    currentUser.verificationStatus,
    currentUser.verificationType,
    currentUser.verifiedAtMs,
    currentUser.businessLegalName,
  ]);

  const refreshCurrentUserProfile = useCallback(async () => {
    await auth.authStateReady();
    const uid = auth.currentUser?.uid;
    if (!uid) return null;
    try {
      const fresh = await getUserProfile(uid);
      if (fresh) {
        setCurrentUser(fresh);
        return fresh;
      }
    } catch {
      // Ignore transient error
    }
    return null;
  }, []);

  // Real-time Firestore Feed Posts subscription (public + own + followed authors)
  useEffect(() => {
    setIsLoadingFeed(true);
    setFeedPermissionWarning(null);
    const activeUid = isAuthenticated && currentUser.id ? currentUser.id : null;
    const unsub = subscribeFeedPosts(
      activeUid,
      followingIds,
      (list) => {
        setPosts(list);
        setIsLoadingFeed(false);
      },
      (warning) => {
        setFeedPermissionWarning(warning);
        setIsLoadingFeed(false);
      }
    );

    const fallbackStop = window.setTimeout(() => setIsLoadingFeed(false), 1800);
    return () => {
      window.clearTimeout(fallbackStop);
      unsub();
    };
  }, [isAuthenticated, currentUser.id, followingIds, feedRefreshSeed]);

  // Real-time Firestore conversations, incoming calls, and call history
  useEffect(() => {
    if (!isAuthenticated || !currentUser.id) return;
    convHydratedOnceRef.current = false;
    lastConvNotifiedStampRef.current = {};

    const dispatchIncomingMessageNotification = async (conv: ChatConversation) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      const pref = conversationPrefsRef.current[conv.id];
      if (pref?.muted || pref?.hidden) return;
      const viewingThisChat =
        document.visibilityState === 'visible' &&
        routeRef.current === 'chat' &&
        activeConversationIdRef.current === conv.id;
      if (viewingThisChat) return;

      const title = `${dictRef.current.notifications.newMessagePrefix} ${conv.participantName}`;
      const body = conv.lastMessage || '...';
      const options: NotificationOptions = {
        body,
        icon: conv.participantAvatar || '/pwa-192x192.png',
        tag: `tami-msg-${conv.id}`,
      };
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(title, options);
            return;
          }
        }
        const n = new Notification(title, options);
        n.onclick = () => {
          window.focus();
          setActiveConversationId(conv.id);
          setIsChatThreadOpen(true);
          navigate('chat');
          n.close();
        };
      } catch {
        // Ignore platform notification restriction
      }
    };

    const unsubChats = subscribeUserConversations(currentUser.id, (list) => {
      if (!convHydratedOnceRef.current) {
        convHydratedOnceRef.current = true;
        for (const c of list) {
          lastConvNotifiedStampRef.current[c.id] = c.updatedAtMs || 0;
        }
      } else {
        for (const c of list) {
          const prevStamp = lastConvNotifiedStampRef.current[c.id] || 0;
          const nextStamp = c.updatedAtMs || 0;
          if (nextStamp > prevStamp) {
            lastConvNotifiedStampRef.current[c.id] = nextStamp;
            if (c.unreadCount > 0) {
              void dispatchIncomingMessageNotification(c);
            }
          }
        }
      }

      if (list.length > 0) {
        setConversations(list);
        setActiveConversationId((prev) =>
          list.some((c) => c.id === prev) ? prev : list[0].id
        );
        for (const c of list) {
          if (c.unreadCount > 0) {
            void markConversationMessagesDelivered(c.id, currentUser.id);
          }
        }
      } else {
        setConversations([]);
        setActiveConversationId((prev) => (prev.startsWith('dm_') ? prev : ''));
      }
    });

    const showBackgroundCallNotification = async (call: CallSession) => {
      if (notifiedCallIdsRef.current.has(call.id)) return;
      const dmId =
        call.callerId && currentUser.id
          ? `dm_${[currentUser.id, call.callerId].sort().join('_')}`
          : '';
      const isMutedCall = Boolean(
        (call.conversationId && conversationPrefsRef.current[call.conversationId]?.muted) ||
          (dmId && conversationPrefsRef.current[dmId]?.muted)
      );
      if (isMutedCall) return;
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      if (document.visibilityState === 'visible') return;
      notifiedCallIdsRef.current.add(call.id);

      const title = call.isVideo ? 'Cuộc gọi Video đến · Tami Chat' : 'Cuộc gọi Thoại đến · Tami Chat';
      const body = `${call.callerName} đang gọi cho bạn`;
      const options: NotificationOptions = {
        body,
        icon: call.callerAvatar || '/pwa-192x192.png',
        tag: `tami-call-${call.id}`,
        requireInteraction: true,
      };
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(title, options);
            return;
          }
        }
        const n = new Notification(title, options);
        n.onclick = () => {
          window.focus();
          n.close();
        };
      } catch {
        // Ignore platform notification restriction
      }
    };

    const acknowledgeIfNeeded = (call: CallSession) => {
      if (
        (call.status === 'initiating' || call.status === 'unavailable') &&
        typeof navigator !== 'undefined' &&
        navigator.onLine !== false &&
        !ackedCallIdsRef.current.has(call.id)
      ) {
        ackedCallIdsRef.current.add(call.id);
        void ackCallDelivered(call.id);
      }
      if (!ackedCallIdsRef.current.has(`sio-ring:${call.id}`)) {
        ackedCallIdsRef.current.add(`sio-ring:${call.id}`);
        callSignalingClient.sendRinging(call.id);
      }
    };

    const LIVE_STATUSES = [
      'initiating',
      'ringing',
      'unavailable',
      'accepted',
      'connecting',
      'connected',
      'reconnecting',
    ];

    const handleIncomingCandidates = (incomingList: CallSession[]) => {
      if (incomingList.length === 0) return;

      const prev = activeCallRef.current;
      const prevIsLive = Boolean(prev && LIVE_STATUSES.includes(prev.status));

      if (prevIsLive && prev) {
        for (const inc of incomingList) {
          if (inc.id === prev.id) {
            acknowledgeIfNeeded(inc);
            continue;
          }
          // Handle simultaneous outgoing + incoming calls between the same two accounts
          if (
            prev.callerId === currentUser.id &&
            (prev.status === 'initiating' ||
              prev.status === 'ringing' ||
              prev.status === 'unavailable') &&
            inc.callerId === prev.calleeId
          ) {
            const incMs = inc.createdAtMs || 0;
            const prevMs =
              prev.createdAtMs || (typeof prev.createdAt === 'number' ? prev.createdAt : Date.now());
            const incWins =
              incMs < prevMs - 50 || (Math.abs(incMs - prevMs) <= 50 && inc.callerId < currentUser.id);
            if (incWins) {
              void updateCallStatus(prev.id, 'ended', { endedAtMs: Date.now() });
              callSignalingClient.endCall(prev.id, 0, 'ended');
              activeCallRef.current = inc;
              setActiveCall(inc);
              acknowledgeIfNeeded(inc);
              void showBackgroundCallNotification(inc);
            }
            continue;
          }
          // Third-party concurrent call while already in a call -> reply busy
          void updateCallStatus(inc.id, 'busy', { endedAtMs: Date.now() });
          callSignalingClient.rejectCall(inc.id, 'busy');
        }
        return;
      }

      const [primary, ...extras] = incomingList;
      for (const extra of extras) {
        void updateCallStatus(extra.id, 'busy', { endedAtMs: Date.now() });
      }
      activeCallRef.current = primary;
      setActiveCall(primary);
      acknowledgeIfNeeded(primary);
      void showBackgroundCallNotification(primary);
    };

    const unsubCalls = subscribeIncomingCalls(currentUser.id, handleIncomingCandidates);

    // Connect Node.js + Socket.IO Real-Time Call Signaling Server
    void callSignalingClient.connect(currentUser.id);

    // Register Web Push automatically if notification permission is already granted
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      void subscribeIncomingCallWebPush();
    }

    const unsubSocketIncoming = callSignalingClient.on('call:incoming', (inc) => {
      if (!inc?.id || inc.callerId === currentUser.id) return;
      handleIncomingCandidates([inc]);
    });

    const unsubSocketReady = callSignalingClient.on('signaling:ready', async () => {
      const synced = await callSignalingClient.syncActiveCalls();
      const incoming = synced.filter(
        (c) =>
          c.callerId !== currentUser.id &&
          (c.status === 'initiating' || c.status === 'ringing' || c.status === 'unavailable')
      );
      if (incoming.length > 0) {
        handleIncomingCandidates(incoming);
      }
    });

    const unsubAnsweredElsewhere = callSignalingClient.on('call:answered-elsewhere', ({ callId }) => {
      if (activeCallRef.current?.id === callId) {
        callAudioManager.stopAll();
        setActiveCall(null);
        activeCallRef.current = null;
        pushToast('Cuộc gọi đã được nhận trên thiết bị khác.', 'info');
      }
    });

    // Verify notification/URL-opened incoming call live status before showing modal
    const handleNotificationCallLaunch = async (callId: string, action: string) => {
      if (!callId) return;
      const verified = await verifyIncomingCallLiveStatus(callId);
      if (!verified.active || !verified.call) {
        pushToast('Cuộc gọi này đã kết thúc hoặc bị hủy.', 'info');
        return;
      }
      const liveCall = verified.call as CallSession;
      if (action === 'reject') {
        await updateCallStatus(callId, 'rejected', { endedAtMs: Date.now() });
        callSignalingClient.rejectCall(callId, 'rejected_from_notification');
        return;
      }
      if (action === 'accept' && liveCall.callerId !== currentUser.id) {
        liveCall.status = 'accepted';
      }
      activeCallRef.current = liveCall;
      setActiveCall(liveCall);
    };

    const rawHash = window.location.hash || '';
    const qIdx = rawHash.indexOf('?');
    if (qIdx !== -1) {
      const params = new URLSearchParams(rawHash.slice(qIdx + 1));
      const incId = params.get('incomingCallId')?.trim() || '';
      const incAction = params.get('action')?.trim() || 'open';
      if (incId) {
        window.history.replaceState(null, '', '#/calls');
        void handleNotificationCallLaunch(incId, incAction);
      }
    }

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'TAMI_CALL_NOTIFICATION_ACTION' && event.data?.callId) {
        void handleNotificationCallLaunch(
          String(event.data.callId),
          String(event.data.action || 'open')
        );
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    const unsubHistory = subscribeCallHistory(currentUser.id, (items) => {
      setCallHistory(items);
    });

    return () => {
      unsubChats();
      unsubCalls();
      unsubSocketIncoming();
      unsubSocketReady();
      unsubAnsweredElsewhere();
      unsubHistory();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      callSignalingClient.disconnect();
    };
  }, [isAuthenticated, currentUser.id]);

  // Resolve or derive AES-GCM 256 conversation key for E2EE threads
  const getConversationE2EEKey = async (
    conversation: ChatConversation
  ): Promise<CryptoKey | null> => {
    if (!isAuthenticated || !currentUser.id) return null;
    const cached = await loadLocalConversationKey(currentUser.id, conversation.id);
    if (cached) return cached;

    if (!conversation.isGroup) {
      const peerUid = conversation.participantIds?.find((id) => id !== currentUser.id);
      if (peerUid && !peerUid.startsWith('conv-') && !peerUid.startsWith('user-')) {
        try {
          await ensureDeviceIdentity(currentUser.id);
          const peerProfile = await getUserProfile(peerUid);
          if (peerProfile?.publicKeyJwk) {
            const derived = await deriveSharedE2EEKey(currentUser.id, peerProfile.publicKeyJwk);
            await saveLocalConversationKey(currentUser.id, conversation.id, derived);
            return derived;
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  };

  const isConversationLocked = useCallback(
    (conv: ChatConversation | null | undefined): boolean => {
      if (!conv || !currentUser.id) return false;
      return Boolean(conv.lockedByUsers?.[currentUser.id]);
    },
    [currentUser.id]
  );

  const isConversationAccessBlocked = useCallback(
    (conv: ChatConversation | null | undefined): boolean => {
      if (!conv) return false;
      return isConversationLocked(conv) && !unlockedLockedChatIds.includes(conv.id);
    },
    [isConversationLocked, unlockedLockedChatIds]
  );

  // Subscribe to messages subcollection ONLY when unlocked; purge expired disappearing messages
  useEffect(() => {
    if (!isAuthenticated || !currentUser.id || !activeConversationId) return;
    if (activeConversationId.startsWith('conv-')) return;

    const currentConv = conversations.find((c) => c.id === activeConversationId);
    if (isConversationAccessBlocked(currentConv)) {
      return;
    }

    const unsub = subscribeConversationMessages(activeConversationId, currentUser.id, async (rawMsgs) => {
      let convKey: CryptoKey | null = null;
      if (currentConv && rawMsgs.some((m) => m.isEncrypted)) {
        convKey = await getConversationE2EEKey(currentConv);
      }

      const hydrated = await Promise.all(
        rawMsgs.map(async (msg) => {
          if (msg.isEncrypted && msg.encryptedPayload) {
            if (convKey) {
              try {
                const plain = await decryptMessage(msg.encryptedPayload, convKey);
                return { ...msg, content: plain };
              } catch {
                return { ...msg, content: 'Không thể giải mã tin nhắn trên thiết bị này.' };
              }
            }
            return { ...msg, content: 'Tin nhắn được mã hóa đầu cuối (Chưa có khóa)' };
          }
          return msg;
        })
      );

      setActiveMessagesMap((prev) => ({
        ...prev,
        [activeConversationId]: hydrated,
      }));

      // Trigger real Firestore & Storage cleanup for any expired disappearing messages
      if (hydrated.some((m) => m.isDisappearing && m.expiresAtMs && m.expiresAtMs <= Date.now())) {
        void purgeExpiredMessagesInConversation(activeConversationId, currentUser.id, hydrated);
      }

      if (route === 'chat' && document.visibilityState === 'visible') {
        void markConversationMessagesRead(activeConversationId, currentUser.id);
      } else {
        void markConversationMessagesDelivered(activeConversationId, currentUser.id);
      }
    });

    return () => unsub();
  }, [isAuthenticated, currentUser.id, activeConversationId, route, unlockedLockedChatIds, conversations.length]);

  const hasAnyDisappearingMessages = useMemo(() => {
    for (const c of conversations) {
      if (
        c.messages.some(
          (m) => m.isDisappearing === true && typeof m.expiresAtMs === 'number'
        )
      ) {
        return true;
      }
    }
    for (const list of Object.values(activeMessagesMap)) {
      if (
        list.some(
          (m) => m.isDisappearing === true && typeof m.expiresAtMs === 'number'
        )
      ) {
        return true;
      }
    }
    return false;
  }, [conversations, activeMessagesMap]);

  // Periodic sweep + reactive UI timer ONLY when disappearing messages actually exist
  useEffect(() => {
    if (!isAuthenticated || !currentUser.id || !hasAnyDisappearingMessages) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setExpiryTickMs(now);

      if (!activeConversationId || activeConversationId.startsWith('conv-')) return;
      const list = activeMessagesMap[activeConversationId];
      if (!list || list.length === 0) return;

      const hasExpired = list.some(
        (m) => m.isDisappearing === true && typeof m.expiresAtMs === 'number' && m.expiresAtMs <= now
      );
      if (hasExpired) {
        void purgeExpiredMessagesInConversation(activeConversationId, currentUser.id, list);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [isAuthenticated, currentUser.id, activeConversationId, activeMessagesMap, hasAnyDisappearingMessages]);

  // Mark active thread as read when tab becomes visible again (ONLY if unlocked)
  useEffect(() => {
    const onVisChange = () => {
      const activeConv = conversations.find((c) => c.id === activeConversationId);
      if (
        document.visibilityState === 'visible' &&
        route === 'chat' &&
        isAuthenticated &&
        activeConversationId &&
        !activeConversationId.startsWith('conv-') &&
        !isConversationAccessBlocked(activeConv)
      ) {
        void markConversationMessagesRead(activeConversationId, currentUser.id);
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, [route, isAuthenticated, activeConversationId, currentUser.id, conversations, unlockedLockedChatIds]);

  // Merge subcollection messages, apply per-user visibility/cutoff/mute preferences, strip expired items, and mask locked conversations
  const hydratedConversations = useMemo(() => {
    return conversations
      .map((conv): ChatConversation | null => {
        const pref = conversationPrefs[conv.id];
        const deletedAtMs = pref?.deletedAtMs || 0;
        const clearedAtMs = pref?.clearedAtMs || 0;
        const isDeletedForMe = Boolean(deletedAtMs > 0 && (conv.updatedAtMs || 0) <= deletedAtMs);
        if (isDeletedForMe) {
          return null;
        }
        const isHidden = Boolean(pref?.hidden);
        const isMuted = Boolean(pref?.muted);
        const isPinned = Boolean(pref?.pinned);
        const pinnedAtMs = pref?.pinnedAtMs || undefined;
        const isFavorite = Boolean(pref?.favorite);
        const favoriteAtMs = pref?.favoriteAtMs || undefined;
        const isSecret = Boolean(conv.isSecret || conv.id.startsWith('sec_'));
        const markedReadAtMs = pref?.markedReadAtMs || 0;
        const effectiveUnreadCount =
          markedReadAtMs > 0 && (conv.updatedAtMs || 0) <= markedReadAtMs ? 0 : conv.unreadCount;

        const blocked =
          Boolean(conv.lockedByUsers?.[currentUser.id]) && !unlockedLockedChatIds.includes(conv.id);
        if (blocked) {
          return {
            ...conv,
            unreadCount: effectiveUnreadCount,
            isHidden,
            isMuted,
            isPinned,
            pinnedAtMs,
            isFavorite,
            favoriteAtMs,
            isSecret,
            clearedAtMs,
            lastMessage: 'Đoạn chat đã khóa · Xác thực để xem',
            messages: [],
          };
        }

        const rawMessages = activeMessagesMap[conv.id] ?? conv.messages;
        const activeOnly = rawMessages.filter((m) => {
          if (clearedAtMs > 0 && (m.createdAtMs || 0) <= clearedAtMs) return false;
          if (
            m.isDisappearing === true &&
            typeof m.expiresAtMs === 'number' &&
            m.expiresAtMs <= expiryTickMs
          ) {
            return false;
          }
          return true;
        });
        return {
          ...conv,
          unreadCount: effectiveUnreadCount,
          isHidden,
          isMuted,
          isPinned,
          pinnedAtMs,
          isFavorite,
          favoriteAtMs,
          isSecret,
          clearedAtMs,
          messages: activeOnly,
        };
      })
      .filter((c): c is ChatConversation => Boolean(c));
  }, [
    conversations,
    activeMessagesMap,
    conversationPrefs,
    currentUser.id,
    unlockedLockedChatIds,
    expiryTickMs,
  ]);

  useEffect(() => {
    if (!activeConversationId) return;
    const stillVisible = hydratedConversations.some((c) => c.id === activeConversationId);
    if (!stillVisible) {
      const nextVisible = hydratedConversations.find((c) => !c.isHidden) ?? hydratedConversations[0];
      setActiveConversationId(nextVisible?.id || '');
    }
  }, [activeConversationId, hydratedConversations]);

  const pushToast = useCallback((message: string, tone: ToastItem['tone'] = 'info', durationMs = 3200) => {
    if (!message || !message.trim()) return;
    const cleanMsg = message.trim();
    const now = Date.now();
    const lastTime = lastToastTimestampsRef.current.get(cleanMsg);

    // Drop duplicate toast messages appearing within a 3.0 second window
    if (lastTime && now - lastTime < 3000) {
      return;
    }
    lastToastTimestampsRef.current.set(cleanMsg, now);

    const id = `toast-${now}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => {
      // Never show duplicate identical messages at the same time
      const filtered = prev.filter((item) => item.message !== cleanMsg);
      // Strictly max 2 toasts displayed simultaneously to prevent UI clutter and never cover critical components
      return [...filtered.slice(-1), { id, message: cleanMsg, tone }];
    });

    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
      lastToastTimestampsRef.current.delete(cleanMsg);
    }, durationMs);
  }, []);

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  const isUserBlocked = useCallback(
    (uid: string | undefined | null): boolean => {
      if (!uid) return false;
      return blockedUserIds.includes(uid) || blockedByUserIds.includes(uid);
    },
    [blockedUserIds, blockedByUserIds]
  );

  const resolveDisplayName = useCallback(
    (uid: string | undefined | null, fallbackName: string): string => {
      if (uid && uid !== currentUser.id && contactAliases[uid]?.alias) {
        return contactAliases[uid].alias;
      }
      return fallbackName;
    },
    [contactAliases, currentUser.id]
  );

  const setAliasForContact = async (
    targetUid: string,
    alias: string,
    originalName?: string
  ) => {
    if (!isAuthenticated || !currentUser.id || currentUser.id.startsWith('user-')) {
      pushToast('Vui lòng đăng nhập tài khoản thật để đặt tên gợi nhớ.', 'warning');
      return;
    }
    const saved = await setContactAlias(currentUser.id, targetUid, alias, originalName);
    setContactAliases((prev) => ({ ...prev, [targetUid]: saved }));
    pushToast('Đã lưu tên gợi nhớ riêng cho liên hệ này.', 'success');
  };

  const removeAliasForContact = async (targetUid: string) => {
    if (!isAuthenticated || !currentUser.id || currentUser.id.startsWith('user-')) return;
    await removeContactAlias(currentUser.id, targetUid);
    setContactAliases((prev) => {
      const next = { ...prev };
      delete next[targetUid];
      return next;
    });
    pushToast('Đã khôi phục tên hiển thị gốc của liên hệ.', 'info');
  };

  const blockUserAccount = async (targetUid: string, targetName?: string) => {
    if (!isAuthenticated || !currentUser.id || currentUser.id.startsWith('user-')) {
      pushToast('Vui lòng đăng nhập tài khoản thật để chặn người dùng.', 'warning');
      return;
    }
    await blockUser(currentUser.id, targetUid);
    setBlockedUserIds((prev) => (prev.includes(targetUid) ? prev : [...prev, targetUid]));
    pushToast(
      targetName ? `Đã chặn ${targetName}. Trạng thái hoạt động và tin nhắn đã được ẩn hai chiều.` : 'Đã chặn người dùng.',
      'info'
    );
  };

  const unblockUserAccount = async (targetUid: string) => {
    if (!isAuthenticated || !currentUser.id || currentUser.id.startsWith('user-')) return;
    await unblockUser(currentUser.id, targetUid);
    setBlockedUserIds((prev) => prev.filter((id) => id !== targetUid));
    pushToast('Đã bỏ chặn người dùng.', 'success');
  };

  const startCall = async (
    calleeId: string,
    calleeName: string,
    isVideo: boolean,
    conversationId?: string,
    calleeAvatar?: string
  ) => {
    // Prevent duplicate calls caused by double-clicking or rapid clicking
    if (isStartingCallRef.current) {
      console.warn('[StartCall]: Ignored duplicate invocation while call initiation is in progress.');
      return;
    }

    if (!isAuthenticated || !auth.currentUser) {
      pushToast('Vui lòng đăng nhập để thực hiện cuộc gọi.', 'warning');
      navigate('login');
      return;
    }

    const currentUid = auth.currentUser.uid;
    const cleanCalleeId = (calleeId || '').trim();

    if (!cleanCalleeId || cleanCalleeId === currentUid || cleanCalleeId === currentUser.id) {
      pushToast('Không thể tự gọi cho tài khoản của chính bạn.', 'warning');
      return;
    }
    if (cleanCalleeId.startsWith('conv-') || cleanCalleeId.startsWith('user-')) {
      pushToast('Tài khoản mẫu chưa liên kết Firebase. Hãy chọn một thành viên thực để gọi.', 'warning');
      return;
    }
    if (blockedByUserIds.includes(cleanCalleeId)) {
      pushToast('Không thể thực hiện cuộc gọi tới liên hệ này.', 'warning');
      return;
    }
    if (blockedUserIds.includes(cleanCalleeId)) {
      pushToast('Bạn đã chặn tài khoản này. Vui lòng bỏ chặn trước khi thực hiện cuộc gọi.', 'warning');
      return;
    }
    if (
      activeCall &&
      ['initiating', 'ringing', 'unavailable', 'connecting', 'connected', 'reconnecting'].includes(
        activeCall.status
      )
    ) {
      pushToast('Bạn đang ở trong một cuộc gọi khác. Vui lòng kết thúc trước khi gọi mới.', 'warning');
      return;
    }

    isStartingCallRef.current = true;
    try {
      const session = await initiateCall({
        callerId: currentUid,
        callerName: currentUser.name || auth.currentUser.displayName || 'Thành viên Tami',
        callerAvatar: currentUser.avatarUrl || auth.currentUser.photoURL || undefined,
        calleeId: cleanCalleeId,
        calleeName: resolveDisplayName(cleanCalleeId, calleeName),
        calleeAvatar,
        conversationId,
        isVideo,
      });
      // Authoritatively set active call only when Firestore confirms document creation
      setActiveCall(session);
    } catch (err: any) {
      console.error('[Start Call Error Details]:', err);
      const parsed = parseCallError(err);
      pushToast(parsed.message, 'error');
    } finally {
      window.setTimeout(() => {
        isStartingCallRef.current = false;
      }, 450);
    }
  };

  const endCall = () => {
    setActiveCall(null);
  };

  useEffect(() => {
    const onHashChange = () => {
      const nextRoute = parseHashRoute();
      setRoute(nextRoute);
      if (nextRoute === 'profile') {
        const uid = parseHashProfileUid();
        setViewedProfileId(uid && uid !== currentUser.id ? uid : null);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [currentUser.id]);

  const navigate = (next: RouteId) => {
    if (next === 'profile') {
      setViewedProfileId(null);
    }
    setRoute(next);
    const targetHash = `#/${next}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openUserProfile = (uid: string) => {
    if (!uid || uid.startsWith('user-')) {
      pushToast('Hồ sơ này thuộc tài khoản mẫu chưa liên kết Firebase.', 'info');
      return;
    }
    const isSelf = uid === currentUser.id;
    setViewedProfileId(isSelf ? null : uid);
    setRoute('profile');
    const targetHash = isSelf ? '#/profile' : `#/profile?uid=${encodeURIComponent(uid)}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loginWithEmail = async (email: string, pass: string) => {
    const user = await signInWithEmail(email, pass);
    let resolvedProfile: UserProfile;
    try {
      resolvedProfile = await upsertUserProfile(user);
    } catch (err: any) {
      const isPerm =
        err?.code === 'permission-denied' ||
        String(err?.message || '').includes('PERMISSION_DENIED') ||
        String(err?.message || '').includes('permission-denied') ||
        String(err?.message || '').includes('Missing or insufficient permissions');
      if (isPerm) {
        pushToast(
          'Quyền Firestore bị từ chối khi đồng bộ hồ sơ. Hãy xuất bản Firestore Rules trên Firebase Console.',
          'warning'
        );
      }
      resolvedProfile = {
        ...defaultProfile,
        id: user.uid,
        name: user.displayName || user.email?.split('@')[0] || defaultProfile.name,
        username: user.email?.split('@')[0] || user.uid.slice(0, 8),
        email: user.email || '',
        avatarUrl: user.photoURL || defaultProfile.avatarUrl,
        showLastSeen: true,
      };
    }

    const gateCheck = await evaluateAccountLifecycle(user, resolvedProfile);
    if (!gateCheck.allowed) {
      return;
    }

    setCurrentUser(resolvedProfile);
    setIsAuthenticated(true);
    pushToast(dict.auth.loginSuccessToast, 'success');
    navigate('chat');
  };

  const registerWithEmail = async (payload: {
    name: string;
    username: string;
    email: string;
    pass: string;
  }) => {
    const profile = await signUpWithEmail(
      payload.email,
      payload.pass,
      payload.name,
      payload.username
    );
    setAccountLifecycleGate(null);
    setCurrentUser(profile);
    setIsAuthenticated(true);
    pushToast(dict.auth.registerSuccessToast, 'success');
    navigate('chat');
  };

  const loginWithGoogle = async () => {
    const { user, profile } = await signInWithGoogle();
    const gateCheck = await evaluateAccountLifecycle(user, profile);
    if (!gateCheck.allowed) {
      return;
    }
    setCurrentUser(profile);
    setIsAuthenticated(true);
    pushToast(dict.auth.loginSuccessToast, 'success');
    navigate('chat');
  };

  const loginWithGithub = async () => {
    const { user, profile } = await signInWithGithub();
    const gateCheck = await evaluateAccountLifecycle(user, profile);
    if (!gateCheck.allowed) {
      return;
    }
    setCurrentUser(profile);
    setIsAuthenticated(true);
    pushToast(dict.auth.loginSuccessToast, 'success');
    navigate('chat');
  };

  const restoreAfterLifecycleGate = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    try {
      await fbUser.getIdToken(true);
    } catch {}
    const freshProfile = await getUserProfile(fbUser.uid).catch(() => null);
    if (freshProfile) {
      setCurrentUser(freshProfile);
    }
    setAccountLifecycleGate(null);
    setIsAuthenticated(true);
    pushToast('Tài khoản đã được khôi phục và kích hoạt lại thành công.', 'success');
    navigate('chat');
  };

  const sendPasswordReset = async (email: string) => {
    await resetUserPassword(email);
    pushToast('Đã gửi liên kết đặt lại mật khẩu tới email của bạn.', 'success');
  };

  const loginSession = (email: string) => {
    const derivedName = email.split('@')[0] || defaultProfile.name;
    setCurrentUser((prev) => ({
      ...prev,
      email,
      name: prev.id === defaultProfile.id ? prev.name : derivedName,
    }));
    setIsAuthenticated(true);
    pushToast(dict.auth.loginSuccessToast, 'success');
    navigate('chat');
  };

  const registerSession = (payload: { name: string; username: string; email: string }) => {
    setCurrentUser((prev) => ({
      ...prev,
      id: `user-${Date.now()}`,
      name: payload.name.trim(),
      username: payload.username.trim().toLowerCase(),
      email: payload.email.trim(),
      bio: prev.bio,
      postsCount: 0,
      followersCount: 0,
      followingCount: 0,
    }));
    setIsAuthenticated(true);
    pushToast(dict.auth.registerSuccessToast, 'success');
    navigate('chat');
  };

  const logoutSession = async () => {
    try {
      if (currentUser.id && auth.currentUser?.uid === currentUser.id) {
        await markUserOffline(currentUser.id, effectivePresencePrivacy);
      }
      await signOutUser();
    } catch {
      // Non-fatal
    }
    setActiveCall(null);
    activeCallRef.current = null;
    setIsAuthenticated(false);
    setAccountLifecycleGate(null);
    setCurrentUser(defaultProfile);
    setViewedProfileId(null);
    setActiveMessagesMap({});
    setChatSecurityConfig(null);
    setUnlockedLockedChatIds([]);
    setBlockedUserIds([]);
    setBlockedByUserIds([]);
    setContactAliases({});
    setConversationPrefs({});
    pushToast(dict.auth.logoutToast, 'info');
    navigate('chat');
  };

  const updateProfile = async (patch: MutableProfilePatch) => {
    const normalizedPatch: MutableProfilePatch = { ...patch };
    if (normalizedPatch.presencePrivacy !== undefined) {
      normalizedPatch.showLastSeen = normalizedPatch.presencePrivacy !== 'nobody';
    } else if (normalizedPatch.showLastSeen !== undefined) {
      normalizedPatch.presencePrivacy = normalizedPatch.showLastSeen ? 'everyone' : 'nobody';
    }

    setCurrentUser((prev) => ({ ...prev, ...normalizedPatch }));
    if (
      normalizedPatch.name !== undefined ||
      normalizedPatch.username !== undefined ||
      normalizedPatch.avatarUrl !== undefined
    ) {
      setPosts((prev) =>
        prev.map((p) =>
          p.authorId === currentUser.id
            ? {
                ...p,
                ...(normalizedPatch.name !== undefined ? { authorName: normalizedPatch.name } : {}),
                ...(normalizedPatch.username !== undefined ? { authorUsername: normalizedPatch.username } : {}),
                ...(normalizedPatch.avatarUrl !== undefined ? { authorAvatar: normalizedPatch.avatarUrl } : {}),
              }
            : p
        )
      );
    }
    if (auth.currentUser) {
      try {
        await updateFirebaseUserProfile(auth.currentUser.uid, normalizedPatch);
      } catch (err: any) {
        console.warn('[Firebase profile update warning]:', err);
        const isPerm =
          err?.code === 'permission-denied' ||
          String(err?.message || '').includes('PERMISSION_DENIED') ||
          String(err?.message || '').includes('permission-denied');
        pushToast(
          isPerm
            ? 'Quyền ghi Firestore bị từ chối. Hãy xuất bản Firestore Rules trên Firebase Console.'
            : 'Không thể lưu hồ sơ lên Firestore.',
          'error'
        );
        return;
      }
    }
    pushToast(dict.profile.updatedToast, 'success');
  };

  const refreshFeed = () => {
    setFeedRefreshSeed((s) => s + 1);
  };

  const createPost = async (
    content: string,
    communityId?: string,
    privacy: PostPrivacy = 'public',
    media: PostMediaItem[] = [],
    targetAuthorId?: string
  ) => {
    await auth.authStateReady();
    const firebaseUser = auth.currentUser;
    if (!isAuthenticated || !firebaseUser) {
      pushToast('Vui lòng đăng nhập tài khoản để đăng bài lên bảng tin.', 'warning');
      navigate('login');
      return;
    }
    const selectedCommunity = communities.find((c) => c.id === communityId);
    try {
      await createFirestorePost({
        author: {
          ...currentUser,
          id: firebaseUser.uid,
        },
        content,
        privacy,
        media,
        communityId: selectedCommunity?.id,
        communityName: selectedCommunity?.name,
        targetAuthorId,
      });
      pushToast(dict.home.postCreatedToast, 'success');
    } catch (err: any) {
      console.error('[Create Post Error]:', err);
      const rawMsg = String(err?.message || '');
      const isPerm =
        err?.code === 'permission-denied' ||
        rawMsg.includes('permission-denied') ||
        rawMsg.includes('PERMISSION_DENIED') ||
        rawMsg.includes('Missing or insufficient permissions');
      pushToast(
        isPerm
          ? 'Không có quyền đăng bài trên Firestore (Missing or insufficient permissions). Hãy xuất bản Firestore Rules mới nhất trên Firebase Console.'
          : rawMsg || 'Không thể đăng bài lên Firestore. Vui lòng thử lại.',
        'error'
      );
      throw err;
    }
  };

  const editPost = async (
    postId: string,
    patch: {
      content: string;
      privacy: PostPrivacy;
      media?: PostMediaItem[];
      isPinned?: boolean;
      isFeatured?: boolean;
    }
  ) => {
    if (!isAuthenticated) {
      throw new Error('AUTH_REQUIRED');
    }
    const existingPost = posts.find((p) => p.id === postId);
    try {
      await updateFirestorePost(postId, patch);
      if (patch.media !== undefined && existingPost?.media?.length) {
        const nextIds = new Set(patch.media.map((m) => m.id));
        const removed = existingPost.media.filter((m) => !nextIds.has(m.id));
        await Promise.all(
          removed.map((m) => {
            if (
              m.provider === 'cloudinary' ||
              m.publicId ||
              m.storagePath?.startsWith('cloudinary:')
            ) {
              return deleteCloudinaryMediaAsset({
                assetId: m.assetId,
                publicId: m.publicId,
                storagePath: m.storagePath,
              });
            }
            return m.storagePath ? deleteStorageObjectByPath(m.storagePath) : Promise.resolve();
          })
        );
      }
      pushToast('Đã cập nhật bài viết.', 'success');
    } catch (err: any) {
      pushToast('Không thể cập nhật bài viết. Kiểm tra quyền hoặc nội dung.', 'error');
      throw err;
    }
  };

  const togglePinPost = async (post: PostItem) => {
    if (!isAuthenticated || !auth.currentUser) return;
    const nextPinned = !Boolean(post.isPinned);
    const nowMs = Date.now();
    try {
      await setFirestorePostPinState(post.id, nextPinned);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, isPinned: nextPinned, pinnedAtMs: nextPinned ? nowMs : null }
            : p
        )
      );
      if (post.authorId === currentUser.id) {
        const nextPinnedId = nextPinned ? post.id : null;
        setCurrentUser((prev) => ({ ...prev, pinnedPostId: nextPinnedId }));
        void updateFirebaseUserProfile(auth.currentUser.uid, { pinnedPostId: nextPinnedId }).catch(
          () => {}
        );
      }
      pushToast(nextPinned ? 'Đã ghim bài viết lên hồ sơ.' : 'Đã bỏ ghim bài viết.', 'success');
    } catch (err: any) {
      pushToast(err?.message || 'Không thể cập nhật trạng thái ghim bài viết.', 'error');
    }
  };

  const removePost = async (postId: string) => {
    if (!isAuthenticated) {
      throw new Error('AUTH_REQUIRED');
    }
    const targetPost = posts.find((p) => p.id === postId);
    try {
      let deletedOnServer = false;
      if (!postId.startsWith('post-') && auth.currentUser) {
        try {
          const idToken = await auth.currentUser.getIdToken();
          const res = await fetch(`/api/posts?postId=${encodeURIComponent(postId)}`, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
          });
          if (res.ok) {
            deletedOnServer = true;
          } else if (res.status === 401 || res.status === 403) {
            const errJson = (await res.json().catch(() => ({}))) as { message?: string };
            throw new Error(errJson.message || 'Bạn không có quyền xóa bài viết này.');
          }
        } catch (apiErr: any) {
          if (apiErr?.message?.includes('không có quyền')) {
            throw apiErr;
          }
          // Fall back to direct Firestore deletion + client-side media cleanup
        }
      }

      if (!deletedOnServer) {
        await deleteFirestorePost(postId);
        if (targetPost?.media?.length) {
          await Promise.all(
            targetPost.media.map((m) => {
              if (
                m.provider === 'cloudinary' ||
                m.publicId ||
                m.storagePath?.startsWith('cloudinary:')
              ) {
                return deleteCloudinaryMediaAsset({
                  assetId: m.assetId,
                  publicId: m.publicId,
                  storagePath: m.storagePath,
                });
              }
              return m.storagePath ? deleteStorageObjectByPath(m.storagePath) : Promise.resolve();
            })
          );
        }
      }
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      pushToast('Đã xóa bài viết.', 'info');
    } catch (err: any) {
      pushToast(err?.message || 'Không thể xóa bài viết.', 'error');
      throw err;
    }
  };

  const toggleLikePost = async (postId: string) => {
    if (!isAuthenticated || !auth.currentUser) {
      pushToast('Đăng nhập để thả tim bài viết.', 'warning');
      navigate('login');
      return;
    }
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    try {
      const nextLiked = await toggleFirestorePostLike(target, currentUser);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                isLiked: nextLiked,
                likesCount: nextLiked ? p.likesCount + 1 : Math.max(0, p.likesCount - 1),
              }
            : p
        )
      );
    } catch {
      pushToast('Không thể cập nhật lượt thích.', 'error');
    }
  };

  const toggleSavePost = async (postId: string) => {
    if (!isAuthenticated || !auth.currentUser) {
      pushToast('Đăng nhập để lưu bài viết.', 'warning');
      navigate('login');
      return;
    }
    try {
      const uid = auth.currentUser.uid;
      const saved = await toggleFirestoreBookmark(postId, uid);
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, isSaved: saved } : p))
      );
      pushToast(saved ? 'Đã lưu bài viết.' : 'Đã bỏ lưu bài viết.', 'info');
    } catch {
      pushToast('Không thể cập nhật danh sách lưu.', 'error');
    }
  };

  const addCommentToPost = async (
    postId: string,
    content: string,
    parentId?: string,
    replyToName?: string
  ) => {
    if (!isAuthenticated || !auth.currentUser) {
      pushToast('Đăng nhập để bình luận bài viết.', 'warning');
      navigate('login');
      return;
    }
    const target = posts.find((p) => p.id === postId);
    if (!target || !content.trim()) return;
    try {
      await addFirestorePostComment({
        post: target,
        author: currentUser,
        content,
        parentId,
        replyToName,
      });
    } catch {
      pushToast('Không thể gửi bình luận.', 'error');
    }
  };

  const deleteCommentFromPost = async (post: PostItem, commentId: string) => {
    if (!isAuthenticated) return;
    try {
      await deleteFirestorePostComment(post, commentId);
      pushToast('Đã xóa bình luận.', 'info');
    } catch {
      pushToast('Không thể xóa bình luận.', 'error');
    }
  };

  const sharePost = async (post: PostItem) => {
    const shareUrl = `${window.location.origin}/#/feed?post=${post.id}`;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    if (isAuthenticated && !post.id.startsWith('post-')) {
      await incrementFirestorePostShare(post.id);
    }
    pushToast(dict.home.shareCopiedToast, 'info');
  };

  const toggleFollowUser = async (targetUid: string) => {
    if (!isAuthenticated || !auth.currentUser) {
      pushToast('Đăng nhập để theo dõi người dùng.', 'warning');
      navigate('login');
      return;
    }
    if (!targetUid || targetUid === currentUser.id) return;

    const currentlyFollowing = followingIds.includes(targetUid);
    try {
      if (currentlyFollowing) {
        await unfollowUser(currentUser.id, targetUid);
        pushToast('Đã bỏ theo dõi.', 'info');
      } else {
        await followUser(currentUser, targetUid);
        pushToast('Đã theo dõi thành công.', 'success');
      }
    } catch {
      pushToast('Không thể cập nhật trạng thái theo dõi.', 'error');
    }
  };

  const toggleJoinCommunity = async (communityId: string) => {
    const target = communities.find((c) => c.id === communityId);
    if (!target) return;

    if (!isAuthenticated || !auth.currentUser || communityId.startsWith('comm-')) {
      let joinedName = '';
      let nextJoined = false;
      setCommunities((prev) =>
        prev.map((comm) => {
          if (comm.id !== communityId) return comm;
          nextJoined = !comm.isJoined;
          joinedName = comm.name;
          return {
            ...comm,
            isJoined: nextJoined,
            membersCount: nextJoined ? comm.membersCount + 1 : Math.max(0, comm.membersCount - 1),
          };
        })
      );
      if (joinedName) {
        pushToast(
          `${nextJoined ? dict.community.joinedToast : dict.community.leftToast}: ${joinedName}`,
          'success'
        );
      }
      return;
    }

    try {
      const action = target.isJoined ? 'leave_community' : 'join_community';
      const res = await callGroupsApi('POST', {
        entity: 'community',
        action,
        communityId,
        actorName: currentUser.name,
        actorUsername: currentUser.username,
        actorAvatar: currentUser.avatarUrl,
      });
      if (res.status === 'pending_approval') {
        pushToast(`Đã gửi yêu cầu tham gia "${target.name}". Chờ ban quản trị duyệt.`, 'info');
      } else if (action === 'join_community') {
        pushToast(`${dict.community.joinedToast}: ${target.name}`, 'success');
      } else {
        pushToast(`${dict.community.leftToast}: ${target.name}`, 'info');
      }
    } catch (err: any) {
      pushToast(err?.message || 'Không thể cập nhật trạng thái cộng đồng.', 'error');
    }
  };

  const openCommunity = (communityId: string) => {
    setFocusedCommunityId(communityId);
    navigate('community');
  };

  const handleSelectConversation = (id: string) => {
    setActiveConversationId(id);
    const target = conversations.find((c) => c.id === id);
    if (isConversationAccessBlocked(target)) {
      return;
    }
    setConversations((prev) =>
      prev.map((conv) => (conv.id === id ? { ...conv, unreadCount: 0 } : conv))
    );
    if (isAuthenticated && currentUser.id && !id.startsWith('conv-')) {
      void markConversationMessagesRead(id, currentUser.id);
    }
  };

  const openConversation = (id: string) => {
    handleSelectConversation(id);
    navigate('chat');
  };

  const startDirectConversation = async (peer: UserProfile): Promise<string> => {
    if (blockedByUserIds.includes(peer.id)) {
      throw new Error('Không thể khởi tạo cuộc trò chuyện với liên hệ này.');
    }
    const selfUid = auth.currentUser?.uid || currentUser.id;
    const senderProfile =
      auth.currentUser && currentUser.id !== auth.currentUser.uid
        ? { ...currentUser, id: auth.currentUser.uid }
        : currentUser;

    const convId = await createOrOpenDirectConversation(senderProfile, peer);
    const nowMs = Date.now();
    const optimisticConv: ChatConversation = {
      id: convId,
      participantIds: [selfUid, peer.id].sort(),
      participantDetails: {
        [selfUid]: {
          uid: selfUid,
          name: senderProfile.name,
          username: senderProfile.username,
          avatarUrl: senderProfile.avatarUrl,
          roleLabel: senderProfile.roleLabel || 'Thành viên',
        },
        [peer.id]: {
          uid: peer.id,
          name: peer.name,
          username: peer.username,
          avatarUrl: peer.avatarUrl,
          roleLabel: peer.roleLabel || 'Thành viên',
        },
      },
      participantName: peer.name,
      participantUsername: peer.username,
      participantAvatar: peer.avatarUrl,
      participantRole: peer.roleLabel || 'Thành viên',
      lastMessage: 'Bắt đầu cuộc trò chuyện mới trên Tami Chat',
      lastMessageAt: new Date(nowMs).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      updatedAtMs: nowMs,
      unreadCount: 0,
      isGroup: false,
      e2eeEnabled: false,
      disappearingSeconds: 0,
      lockedByUsers: {},
      messages: [],
    };

    setConversations((prev) =>
      prev.some((c) => c.id === convId) ? prev : [optimisticConv, ...prev]
    );
    setConversationPrefs((prev) => {
      const existing = prev[convId];
      if (!existing?.deletedAtMs && !existing?.hidden) return prev;
      return {
        ...prev,
        [convId]: {
          ...existing,
          deletedAtMs: 0,
          hidden: false,
        },
      };
    });
    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      const existing = conversationPrefsRef.current[convId];
      if (existing?.deletedAtMs || existing?.hidden) {
        void updateUserConversationPref(currentUser.id, convId, {
          deletedAtMs: 0,
          hidden: false,
        });
      }
    }
    setActiveConversationId(convId);
    navigate('chat');
    return convId;
  };

  const startSecretConversation = async (peer: UserProfile): Promise<string> => {
    if (!isAuthenticated || !auth.currentUser) {
      throw new Error('Vui lòng đăng nhập tài khoản thật để tạo hội thoại bí mật.');
    }
    if (blockedByUserIds.includes(peer.id) || blockedUserIds.includes(peer.id)) {
      throw new Error('Không thể tạo hội thoại bí mật với liên hệ này.');
    }
    const selfUid = auth.currentUser.uid;
    const senderProfile =
      currentUser.id !== selfUid ? { ...currentUser, id: selfUid } : currentUser;

    const convId = await createOrOpenSecretConversation(senderProfile, peer);
    const nowMs = Date.now();
    const optimisticConv: ChatConversation = {
      id: convId,
      participantIds: [selfUid, peer.id].sort(),
      participantDetails: {
        [selfUid]: {
          uid: selfUid,
          name: senderProfile.name,
          username: senderProfile.username,
          avatarUrl: senderProfile.avatarUrl,
          roleLabel: senderProfile.roleLabel || 'Thành viên',
        },
        [peer.id]: {
          uid: peer.id,
          name: peer.name,
          username: peer.username,
          avatarUrl: peer.avatarUrl,
          roleLabel: peer.roleLabel || 'Thành viên',
        },
      },
      participantName: peer.name,
      participantUsername: peer.username,
      participantAvatar: peer.avatarUrl,
      participantRole: peer.roleLabel || 'Thành viên',
      lastMessage: 'Hội thoại bí mật (tự hủy 1 giờ)',
      lastMessageAt: new Date(nowMs).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      updatedAtMs: nowMs,
      unreadCount: 0,
      isGroup: false,
      isSecret: true,
      e2eeEnabled: false,
      disappearingSeconds: 3600,
      lockedByUsers: {},
      messages: [],
    };
    setConversations((prev) =>
      prev.some((c) => c.id === convId) ? prev : [optimisticConv, ...prev]
    );
    setActiveConversationId(convId);
    navigate('chat');
    pushToast('Đã mở hội thoại bí mật với tin nhắn tự hủy 1 giờ.', 'success');
    return convId;
  };

  const startGroupConversation = async (
    groupName: string,
    members: UserProfile[]
  ): Promise<string> => {
    if (isAuthenticated && auth.currentUser) {
      try {
        const participantDetails: Record<string, any> = {};
        for (const m of members) {
          participantDetails[m.id] = {
            uid: m.id,
            name: m.name,
            username: m.username,
            avatarUrl: m.avatarUrl || null,
          };
        }
        const res = await callGroupsApi('POST', {
          entity: 'group',
          action: 'create_group',
          groupName,
          participantIds: members.map((m) => m.id),
          participantDetails,
          actorName: currentUser.name,
          actorUsername: currentUser.username,
          actorAvatar: currentUser.avatarUrl || null,
        });
        const convId = res?.group?.id;
        if (convId) {
          setActiveConversationId(convId);
          navigate('chat');
          return convId;
        }
      } catch (err: any) {
        pushToast(err?.message || 'Không thể khởi tạo nhóm qua backend RBAC.', 'error');
        throw err;
      }
    }

    const convId = await createGroupConversation(currentUser, groupName, members);
    setActiveConversationId(convId);
    navigate('chat');
    return convId;
  };

  const sendChatMessage = async (
    conversationId: string,
    content: string,
    extra?: Partial<Omit<SendMessagePayload, 'conversationId' | 'sender' | 'content'>>
  ) => {
    if (!conversationId) return;
    const trimmed = content.trim();
    if (!trimmed && !extra?.mediaUrl && !extra?.stickerId) return;

    const effectiveSender =
      auth.currentUser && currentUser.id !== auth.currentUser.uid
        ? { ...currentUser, id: auth.currentUser.uid }
        : currentUser;

    const conv = hydratedConversations.find((c) => c.id === conversationId);
    if (!extra?.isSystemNotice && conv) {
      if (!conv.isGroup) {
        const peerUid = conv.participantIds?.find((id) => id !== effectiveSender.id);
        if (peerUid && isUserBlocked(peerUid)) {
          pushToast('Không thể thực hiện thao tác tới liên hệ này.', 'warning');
          return;
        }
      } else {
        const hasLink = /https?:\/\/\S+/i.test(trimmed);
        const permCheck = canUserSendMessageInGroup(conv, effectiveSender.id, {
          mediaType: extra?.mediaType,
          hasLink,
        });
        if (!permCheck.allowed) {
          pushToast(permCheck.reason || 'Bạn không có quyền gửi nội dung này trong nhóm.', 'warning');
          return;
        }
      }
    }

    const disappearingSeconds = extra?.disappearingSeconds ?? conv?.disappearingSeconds ?? 0;
    const isDisappearing = Boolean(disappearingSeconds > 0 && !extra?.isSystemNotice);
    const nowMs = Date.now();
    const nowLabel = new Date(nowMs).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const tempId = `temp-${nowMs}`;

    const optimisticMsg: ChatMessage = {
      id: tempId,
      senderId: effectiveSender.id,
      senderName: effectiveSender.name,
      senderAvatar: effectiveSender.avatarUrl,
      content: trimmed,
      createdAt: nowLabel,
      createdAtMs: nowMs,
      isOwn: true,
      status: 'sending',
      mediaUrl: extra?.mediaUrl,
      mediaStoragePath: extra?.mediaStoragePath,
      mediaAssetId: extra?.mediaAssetId,
      mediaName: extra?.mediaName,
      mediaSize: extra?.mediaSize,
      mediaMimeType: extra?.mediaMimeType,
      mediaType: extra?.mediaType,
      audioDuration: extra?.audioDuration,
      stickerId: extra?.stickerId,
      fileVersion: extra?.mediaUrl ? 1 : undefined,
      isFileUpdated: false,
      replyTo: extra?.replyTo,
      isEncrypted: Boolean(conv?.e2eeEnabled),
      isDisappearing,
      disappearingDurationSec: isDisappearing ? disappearingSeconds : undefined,
      expiresAtMs: isDisappearing ? nowMs + disappearingSeconds * 1000 : undefined,
    };

    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                lastMessage: trimmed || extra?.mediaName || 'Đính kèm',
                lastMessageAt: nowLabel,
                messages: [...c.messages, { ...optimisticMsg, status: 'sent' }],
              }
            : c
        )
      );
      return;
    }

    setActiveMessagesMap((prev) => ({
      ...prev,
      [conversationId]: [...(prev[conversationId] || []), optimisticMsg],
    }));

    try {
      let encryptedPayload = extra?.encryptedPayload;
      let isEncrypted = false;

      if (conv?.e2eeEnabled && trimmed) {
        const key = await getConversationE2EEKey(conv);
        if (key) {
          encryptedPayload = await encryptMessage(trimmed, key);
          isEncrypted = true;
        }
      }

      await sendFirestoreMessage({
        conversationId,
        sender: effectiveSender,
        content: trimmed,
        ...extra,
        disappearingSeconds,
        isEncrypted: isEncrypted || Boolean(extra?.isEncrypted),
        encryptedPayload,
      });

      setActiveMessagesMap((prev) => ({
        ...prev,
        [conversationId]: (prev[conversationId] || []).filter((m) => m.id !== tempId),
      }));
    } catch {
      setActiveMessagesMap((prev) => ({
        ...prev,
        [conversationId]: (prev[conversationId] || []).map((m) =>
          m.id === tempId ? { ...m, status: 'failed' } : m
        ),
      }));
      pushToast('Gửi tin nhắn thất bại. Kiểm tra kết nối hoặc quyền Firestore.', 'error');
    }
  };

  const editChatMessage = async (
    conversationId: string,
    messageId: string,
    newContent: string
  ) => {
    const clean = newContent.trim();
    if (!clean || !conversationId || !messageId) return;
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      const nowMs = Date.now();
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === messageId && m.isOwn
                    ? { ...m, content: clean, editedAtMs: nowMs }
                    : m
                ),
              }
            : c
        )
      );
      pushToast('Đã chỉnh sửa tin nhắn.', 'success');
      return;
    }

    await editFirestoreMessage(conversationId, messageId, clean);
    pushToast('Đã cập nhật nội dung tin nhắn.', 'success');
  };

  const forwardChatMessage = async (params: {
    sourceConversationId: string;
    targetConversationIds: string[];
    message: ChatMessage;
  }): Promise<number> => {
    const { sourceConversationId, targetConversationIds, message } = params;
    const uniqueTargets = Array.from(new Set(targetConversationIds.filter(Boolean))).slice(0, 10);
    if (uniqueTargets.length === 0) return 0;

    if (message.isEncrypted) {
      pushToast(
        'Tin nhắn đang mã hóa đầu cuối E2EE. Vui lòng tắt E2EE hoặc tải xuống rồi gửi lại.',
        'warning'
      );
      return 0;
    }

    const realTargets = uniqueTargets.filter((id) => !id.startsWith('conv-'));
    const demoTargets = uniqueTargets.filter((id) => id.startsWith('conv-'));
    let forwardedCount = 0;

    if (realTargets.length > 0 && isAuthenticated && !sourceConversationId.startsWith('conv-')) {
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user) {
        throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      }
      const idToken = await user.getIdToken();
      const res = await fetch('/api/files', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'forward_file',
          conversationId: sourceConversationId,
          messageId: message.id,
          targetConversationIds: realTargets,
          senderName: currentUser.name,
          senderAvatar: currentUser.avatarUrl || '',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        forwardedCount?: number;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.message || `Không thể chuyển tiếp (HTTP ${res.status}).`);
      }
      forwardedCount += Number(json.forwardedCount || realTargets.length);
    } else if (realTargets.length > 0 && sourceConversationId.startsWith('conv-')) {
      const prefix = message.content?.startsWith('[Đã chuyển tiếp]')
        ? message.content
        : `[Đã chuyển tiếp] ${message.content || message.mediaName || 'Tệp đính kèm'}`;
      for (const tid of realTargets) {
        await sendChatMessage(tid, prefix, {
          mediaUrl: message.mediaUrl,
          mediaStoragePath: message.mediaStoragePath,
          mediaAssetId: message.mediaAssetId,
          mediaName: message.mediaName,
          mediaSize: message.mediaSize,
          mediaMimeType: message.mediaMimeType,
          mediaType: message.mediaType,
          audioDuration: message.audioDuration,
        });
        forwardedCount++;
      }
    }

    if (demoTargets.length > 0) {
      const nowMs = Date.now();
      const nowLabel = new Date(nowMs).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const fwdContent = message.content
        ? message.content.startsWith('[Đã chuyển tiếp]')
          ? message.content
          : `[Đã chuyển tiếp] ${message.content}`
        : `[Đã chuyển tiếp] ${message.mediaName || 'Tệp đính kèm'}`;

      setConversations((prev) =>
        prev.map((c) => {
          if (!demoTargets.includes(c.id)) return c;
          const clonedMsg: ChatMessage = {
            ...message,
            id: `fwd-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
            senderId: currentUser.id,
            senderName: currentUser.name,
            senderAvatar: currentUser.avatarUrl,
            content: fwdContent,
            createdAt: nowLabel,
            createdAtMs: nowMs,
            isOwn: true,
            status: 'sent',
            reactions: {},
            replyTo: undefined,
            isPinned: false,
          };
          return {
            ...c,
            lastMessage: message.mediaName ? `[Chuyển tiếp] ${message.mediaName}` : fwdContent,
            lastMessageAt: nowLabel,
            messages: [...c.messages, clonedMsg],
          };
        })
      );
      forwardedCount += demoTargets.length;
    }

    if (forwardedCount > 0) {
      pushToast(`Đã chuyển tiếp tới ${forwardedCount} cuộc trò chuyện.`, 'success');
    }
    return forwardedCount;
  };

  const setupChatLockSecurity = async (pin: string, enableBiometric: boolean) => {
    if (!isAuthenticated || !currentUser.id || currentUser.id.startsWith('user-')) {
      throw new Error('Vui lòng đăng nhập tài khoản thật để thiết lập khóa.');
    }
    let nextConfig = await saveUserChatLockPin(currentUser.id, pin, chatSecurityConfig);
    if (enableBiometric) {
      try {
        nextConfig = await registerChatLockBiometric(currentUser.id, currentUser.name, nextConfig);
      } catch {
        pushToast('Đã lưu mã PIN. Thiết bị chưa bật sinh trắc học, bạn dùng PIN để mở khóa.', 'info');
      }
    }
    setChatSecurityConfig(nextConfig);
  };

  const unlockConversationInSession = (conversationId: string) => {
    setUnlockedLockedChatIds((prev) =>
      prev.includes(conversationId) ? prev : [...prev, conversationId]
    );
    if (isAuthenticated && currentUser.id && !conversationId.startsWith('conv-')) {
      void markConversationMessagesRead(conversationId, currentUser.id);
    }
  };

  const relockConversation = (conversationId: string) => {
    setUnlockedLockedChatIds((prev) => prev.filter((id) => id !== conversationId));
    setActiveMessagesMap((prev) => {
      if (!(conversationId in prev)) return prev;
      const copy = { ...prev };
      delete copy[conversationId];
      return copy;
    });
    pushToast('Đã khóa lại đoạn chat.', 'info');
  };

  const lockConversationForMe = async (conversationId: string) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      pushToast('Đăng nhập tài khoản thật để khóa đoạn chat.', 'warning');
      return;
    }
    await setConversationLockedForUser(conversationId, currentUser.id, true);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? { ...c, lockedByUsers: { ...(c.lockedByUsers || {}), [currentUser.id]: true } }
          : c
      )
    );
    setUnlockedLockedChatIds((prev) => prev.filter((id) => id !== conversationId));
    setActiveMessagesMap((prev) => {
      const copy = { ...prev };
      delete copy[conversationId];
      return copy;
    });
    pushToast('Đã chuyển vào Đoạn chat đã khóa.', 'success');
  };

  const removeConversationLockForMe = async (conversationId: string) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) return;
    await setConversationLockedForUser(conversationId, currentUser.id, false);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? { ...c, lockedByUsers: { ...(c.lockedByUsers || {}), [currentUser.id]: false } }
          : c
      )
    );
    setUnlockedLockedChatIds((prev) => prev.filter((id) => id !== conversationId));
    pushToast('Đã gỡ khóa đoạn chat. Lịch sử tin nhắn vẫn được giữ nguyên.', 'success');
  };

  const setDisappearingTimer = async (conversationId: string, seconds: number) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      pushToast('Đăng nhập tài khoản thật để bật tin nhắn tự xóa.', 'warning');
      return;
    }
    await setConversationDisappearingTimer(conversationId, currentUser, seconds);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId ? { ...c, disappearingSeconds: seconds } : c
      )
    );
    pushToast(
      seconds > 0
        ? 'Đã bật chế độ tin nhắn tự xóa cho hội thoại này.'
        : 'Đã tắt chế độ tin nhắn tự xóa.',
      'success'
    );
  };

  const toggleHideConversation = async (conversationId: string, hidden?: boolean) => {
    if (!conversationId) return;
    const currentHidden = Boolean(conversationPrefsRef.current[conversationId]?.hidden);
    const nextHidden = typeof hidden === 'boolean' ? hidden : !currentHidden;
    setConversationPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        ...(prev[conversationId] || {}),
        hidden: nextHidden,
        updatedAtMs: Date.now(),
      },
    }));
    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      try {
        await updateUserConversationPref(currentUser.id, conversationId, { hidden: nextHidden });
      } catch {
        pushToast('Không thể đồng bộ trạng thái ẩn cuộc trò chuyện.', 'error');
        return;
      }
    }
    pushToast(
      nextHidden
        ? 'Đã ẩn cuộc trò chuyện. Toàn bộ tin nhắn vẫn được giữ nguyên.'
        : 'Đã hiện lại cuộc trò chuyện trong danh sách chính.',
      'info'
    );
  };

  const togglePinConversation = async (conversationId: string, pinned?: boolean) => {
    if (!conversationId) return;
    const currentPinned = Boolean(conversationPrefsRef.current[conversationId]?.pinned);
    const nextPinned = typeof pinned === 'boolean' ? pinned : !currentPinned;
    const pinnedAtMs = nextPinned ? Date.now() : 0;

    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      try {
        await updateUserConversationPref(currentUser.id, conversationId, {
          pinned: nextPinned,
          pinnedAtMs,
        });
      } catch {
        pushToast('Không thể đồng bộ trạng thái ghim cuộc trò chuyện.', 'error');
        return;
      }
    }

    setConversationPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        ...(prev[conversationId] || {}),
        pinned: nextPinned,
        pinnedAtMs,
        updatedAtMs: Date.now(),
      },
    }));
    pushToast(
      nextPinned ? 'Đã ghim cuộc trò chuyện lên đầu danh sách.' : 'Đã bỏ ghim cuộc trò chuyện.',
      'success'
    );
  };

  const toggleFavoriteConversation = async (conversationId: string, favorite?: boolean) => {
    if (!conversationId) return;
    const currentFav = Boolean(conversationPrefsRef.current[conversationId]?.favorite);
    const nextFav = typeof favorite === 'boolean' ? favorite : !currentFav;
    const favoriteAtMs = nextFav ? Date.now() : 0;

    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      try {
        await updateUserConversationPref(currentUser.id, conversationId, {
          favorite: nextFav,
          favoriteAtMs,
        });
      } catch {
        pushToast('Không thể đồng bộ danh sách yêu thích.', 'error');
        return;
      }
    }

    setConversationPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        ...(prev[conversationId] || {}),
        favorite: nextFav,
        favoriteAtMs,
        updatedAtMs: Date.now(),
      },
    }));
    pushToast(
      nextFav ? 'Đã thêm cuộc trò chuyện vào mục Yêu thích.' : 'Đã xóa khỏi mục Yêu thích.',
      'success'
    );
  };

  const deleteConversationForMe = async (conversationId: string) => {
    if (!conversationId) return;
    const nowMs = Date.now();
    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      try {
        await Promise.all([
          updateUserConversationPref(currentUser.id, conversationId, {
            hidden: false,
            pinned: false,
            deletedAtMs: nowMs,
            clearedAtMs: nowMs,
            markedReadAtMs: nowMs,
          }),
          !conversationId.startsWith('conv-')
            ? clearConversationUnreadCount(conversationId, currentUser.id)
            : Promise.resolve(),
        ]);
      } catch {
        pushToast('Không thể đồng bộ thao tác xóa cuộc trò chuyện.', 'error');
        return;
      }
    }
    setConversationPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        ...(prev[conversationId] || {}),
        hidden: false,
        pinned: false,
        deletedAtMs: nowMs,
        clearedAtMs: nowMs,
        markedReadAtMs: nowMs,
        updatedAtMs: nowMs,
      },
    }));
    setActiveMessagesMap((prev) => {
      if (!(conversationId in prev)) return prev;
      const copy = { ...prev };
      delete copy[conversationId];
      return copy;
    });
    if (activeConversationId === conversationId) {
      const nextVisible = hydratedConversations.find(
        (c) => c.id !== conversationId && !c.isHidden
      );
      setActiveConversationId(nextVisible?.id || '');
      setIsChatThreadOpen(false);
    }
    pushToast(
      'Đã xóa cuộc trò chuyện phía bạn. Tin nhắn phía người kia vẫn được giữ nguyên.',
      'success'
    );
  };

  const deleteConversationForEveryone = async (
    conversationId: string
  ): Promise<{ recalledCount: number }> => {
    if (!conversationId) return { recalledCount: 0 };
    const conv = hydratedConversations.find((c) => c.id === conversationId);
    if (!conv) return { recalledCount: 0 };
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      pushToast('Vui lòng đăng nhập tài khoản thật để thu hồi tin nhắn cho mọi người.', 'warning');
      return { recalledCount: 0 };
    }
    const uid = auth.currentUser?.uid || currentUser.id;
    const isMod = Boolean(
      conv.isGroup &&
        (conv.ownerId === uid || ['owner', 'deputy', 'admin'].includes(conv.roles?.[uid] || ''))
    );
    const { recalledCount, skippedCount } = await recallAuthorizedMessagesInConversation({
      conversationId,
      currentUserId: uid,
      actorName: currentUser.name,
      isGroup: Boolean(conv.isGroup),
      isModerator: isMod,
      messages: conv.messages || [],
    });
    if (recalledCount > 0) {
      pushToast(
        skippedCount > 0
          ? `Đã thu hồi ${recalledCount} tin nhắn hợp lệ của bạn (giữ nguyên ${skippedCount} tin nhắn của người khác).`
          : `Đã thu hồi ${recalledCount} tin nhắn cho mọi người.`,
        'success'
      );
    } else {
      pushToast('Không có tin nhắn nào thuộc quyền thu hồi của bạn trong cuộc trò chuyện này.', 'info');
    }
    return { recalledCount };
  };

  const removeFriendFromConversation = async (targetUid: string, targetName?: string) => {
    if (!targetUid || targetUid === currentUser.id) return;
    const wasFollowing = followingIds.includes(targetUid);
    if (isAuthenticated && auth.currentUser && !targetUid.startsWith('user-')) {
      try {
        if (wasFollowing) {
          await unfollowUser(currentUser.id, targetUid);
        }
      } catch {
        pushToast('Không thể cập nhật trạng thái bạn bè/theo dõi.', 'error');
        return;
      }
    }
    setFollowingIds((prev) => prev.filter((id) => id !== targetUid));
    pushToast(
      targetName
        ? `Đã xóa ${targetName} khỏi danh sách bạn bè.`
        : 'Đã xóa khỏi danh sách bạn bè.',
      'info'
    );
  };

  const markConversationAsRead = async (conversationId: string) => {
    if (!conversationId) return;
    const nowMs = Date.now();
    setConversationPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        ...(prev[conversationId] || {}),
        markedReadAtMs: nowMs,
        updatedAtMs: nowMs,
      },
    }));
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
    );
    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      const target = conversations.find((c) => c.id === conversationId);
      try {
        await Promise.all([
          updateUserConversationPref(currentUser.id, conversationId, {
            markedReadAtMs: nowMs,
          }),
          !conversationId.startsWith('conv-')
            ? isConversationAccessBlocked(target)
              ? clearConversationUnreadCount(conversationId, currentUser.id)
              : markConversationMessagesRead(conversationId, currentUser.id, { force: true })
            : Promise.resolve(),
        ]);
      } catch {
        // Non-fatal
      }
    }
    pushToast('Đã đánh dấu cuộc trò chuyện là đã đọc.', 'success');
  };

  const toggleMuteConversation = async (conversationId: string, muted?: boolean) => {
    if (!conversationId) return;
    const currentMuted = Boolean(conversationPrefsRef.current[conversationId]?.muted);
    const nextMuted = typeof muted === 'boolean' ? muted : !currentMuted;
    setConversationPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        ...(prev[conversationId] || {}),
        muted: nextMuted,
        updatedAtMs: Date.now(),
      },
    }));
    if (isAuthenticated && currentUser.id && !currentUser.id.startsWith('user-')) {
      try {
        await updateUserConversationPref(currentUser.id, conversationId, { muted: nextMuted });
      } catch {
        pushToast('Không thể cập nhật trạng thái thông báo.', 'error');
        return;
      }
    }
    pushToast(
      nextMuted
        ? 'Đã tắt thông báo cho cuộc trò chuyện này.'
        : 'Đã bật lại thông báo cho cuộc trò chuyện này.',
      'info'
    );
  };

  const setupHiddenChatPin = async (pin: string) => {
    const next = await saveHiddenChatPin(currentUser.id, pin);
    setHiddenChatPinConfig(next);
    setIsHiddenFolderUnlocked(true);
    pushToast(dict.hiddenPin.createSuccess, 'success');
  };

  const unlockHiddenFolderWithPin = async (pin: string): Promise<boolean> => {
    const ok = await verifyHiddenChatPin(pin, hiddenChatPinConfig);
    if (ok) {
      setIsHiddenFolderUnlocked(true);
      pushToast(dict.hiddenPin.unlockSuccess, 'success');
    }
    return ok;
  };

  const lockHiddenFolder = () => {
    setIsHiddenFolderUnlocked(false);
  };

  const toggleReaction = async (conversationId: string, messageId: string, emoji: string) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) return;
    await toggleMessageReaction(conversationId, messageId, currentUser.id, emoji);
  };

  const toggleConversationE2EE = async (conversationId: string, enabled: boolean) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      pushToast('Đăng nhập tài khoản thật để bật E2EE.', 'warning');
      return;
    }
    const conv = hydratedConversations.find((c) => c.id === conversationId);
    if (enabled && conv) {
      const key = await getConversationE2EEKey(conv);
      if (!key) {
        pushToast(
          'Đối phương chưa khởi tạo khóa công khai ECDH P-256. Cần cả 2 tài khoản đăng nhập ít nhất 1 lần.',
          'warning'
        );
        return;
      }
    }
    await setConversationE2EEState(conversationId, enabled);
    pushToast(enabled ? 'Đã bật mã hóa đầu cuối cho hội thoại.' : 'Đã tắt mã hóa đầu cuối.', 'success');
  };

  const setChatWallpaper = async (conversationId: string, wallpaperUrl: string | null) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      pushToast('Đăng nhập tài khoản thật để tùy chỉnh ảnh nền hội thoại.', 'warning');
      return;
    }
    try {
      await setConversationWallpaper(conversationId, currentUser.id, wallpaperUrl);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId ? { ...c, wallpaperUrl: wallpaperUrl || undefined } : c
        )
      );
      pushToast(
        wallpaperUrl ? 'Đã cập nhật ảnh nền cuộc trò chuyện.' : 'Đã xóa ảnh nền cuộc trò chuyện.',
        'success'
      );
    } catch {
      pushToast('Không thể lưu ảnh nền cuộc trò chuyện.', 'error');
    }
  };

  const setChatBubbleStyle = async (
    conversationId: string,
    style: 'gradient' | 'emerald' | 'indigo' | 'amber' | 'glass'
  ) => {
    if (!isAuthenticated || conversationId.startsWith('conv-')) {
      pushToast('Đăng nhập tài khoản thật để đổi kiểu bong bóng tin nhắn.', 'warning');
      return;
    }
    try {
      await setConversationBubbleStyle(conversationId, style);
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, bubbleStyle: style } : c))
      );
      pushToast('Đã cập nhật kiểu bong bóng tin nhắn.', 'success');
    } catch {
      pushToast('Không thể lưu kiểu bong bóng tin nhắn.', 'error');
    }
  };


  const markNotificationRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, isRead: true } : item))
    );
    if (isAuthenticated && !id.startsWith('notif-')) {
      void markFirestoreNotificationRead(id);
    }
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    if (isAuthenticated && currentUser.id) {
      void markAllFirestoreNotificationsRead(currentUser.id);
    }
    pushToast(dict.notifications.markedAllToast, 'success');
  };

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((item) => !item.isRead).length,
    [notifications]
  );

  const unreadChatsCount = useMemo(
    () =>
      hydratedConversations
        .filter((item) => !item.isHidden && !item.isMuted)
        .reduce((sum, item) => sum + item.unreadCount, 0),
    [hydratedConversations]
  );

  const openCapabilityNotice = (key: FutureCapabilityKey) => {
    setActiveCapabilityNotice(key);
  };

  const closeCapabilityNotice = () => {
    setActiveCapabilityNotice(null);
  };

  return (
    <AppStateContext.Provider
      value={{
        route,
        navigate,
        viewedProfileId,
        openUserProfile,
        isAuthenticated,
        isAuthLoading,
        accountLifecycleGate,
        restoreAfterLifecycleGate,
        currentUser,
        loginSession,
        registerSession,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        loginWithGithub,
        sendPasswordReset,
        logoutSession,
        verifiedUsersMap: effectiveVerifiedUsersMap,
        refreshCurrentUserProfile,
        updateProfile,
        blockedUserIds,
        blockedByUserIds,
        isUserBlocked,
        blockUserAccount,
        unblockUserAccount,
        contactAliases,
        resolveDisplayName,
        setAliasForContact,
        removeAliasForContact,
        posts,
        isLoadingFeed,
        feedPermissionWarning,
        refreshFeed,
        createPost,
        editPost,
        togglePinPost,
        removePost,
        toggleLikePost,
        toggleSavePost,
        addCommentToPost,
        deleteCommentFromPost,
        sharePost,
        followingIds,
        toggleFollowUser,
        communities,
        toggleJoinCommunity,
        focusedCommunityId,
        setFocusedCommunityId,
        openCommunity,
        conversations: hydratedConversations,
        activeConversationId,
        setActiveConversationId: handleSelectConversation,
        openConversation,
        startDirectConversation,
        startSecretConversation,
        startGroupConversation,
        sendChatMessage,
        editChatMessage,
        forwardChatMessage,
        isChatThreadOpen,
        setIsChatThreadOpen,
        toggleReaction,
        toggleConversationE2EE,
        setChatWallpaper,
        setChatBubbleStyle,
        getConversationE2EEKey,
        chatSecurityConfig,
        unlockedLockedChatIds,
        isConversationLocked,
        isConversationAccessBlocked,
        setupChatLockSecurity,
        unlockConversationInSession,
        relockConversation,
        lockConversationForMe,
        removeConversationLockForMe,
        setDisappearingTimer,
        toggleHideConversation,
        togglePinConversation,
        toggleFavoriteConversation,
        deleteConversationForMe,
        deleteConversationForEveryone,
        removeFriendFromConversation,
        markConversationAsRead,
        toggleMuteConversation,
        hasHiddenChatPin: hiddenChatPinConfig.hasPin,
        isHiddenFolderUnlocked,
        setupHiddenChatPin,
        unlockHiddenFolderWithPin,
        lockHiddenFolder,
        notificationPermission,
        requestBrowserNotifications,
        notifications,
        unreadNotificationsCount,
        unreadChatsCount,
        markNotificationRead,
        markAllNotificationsRead,
        toasts,
        pushToast,
        dismissToast,
        activeCapabilityNotice,
        openCapabilityNotice,
        closeCapabilityNotice,
        activeCall,
        callHistory,
        startCall,
        endCall,
        compactFeed,
        setCompactFeed,
        isAiProcessing,
        setIsAiProcessing,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}
