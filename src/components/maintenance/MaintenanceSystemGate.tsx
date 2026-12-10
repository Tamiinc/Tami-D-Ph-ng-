import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  MAINTENANCE_END_MS,
  MAINTENANCE_IMAGE_URL,
  MAINTENANCE_START_MS,
  computeRemainingTransitionMs,
  isMaintenanceWindowActive,
} from '@/lib/shared/maintenanceSchedule';

interface MaintenanceSystemGateProps {
  children: React.ReactNode;
  canShowAnnouncement?: boolean;
}

interface ServerClockAnchor {
  synced: boolean;
  anchorServerMs: number;
  anchorPerfMs: number;
  lastDeviceMs: number;
  lastPerfMs: number;
}

const INITIAL_SYNC_TIMEOUT_MS = 1800;
const NORMAL_POLL_MS = 60_000;
const NEAR_BOUNDARY_POLL_MS = 15_000;
const NEAR_BOUNDARY_THRESHOLD_MS = 5 * 60_000;

export function MaintenanceSystemGate({
  children,
  canShowAnnouncement = true,
}: MaintenanceSystemGateProps) {
  const [initialCheckDone, setInitialCheckDone] = useState(false);
  const [isMaintenanceActive, setIsMaintenanceActive] = useState<boolean>(() =>
    isMaintenanceWindowActive(Date.now())
  );
  // Pure in-memory activation & dismissal flags — reset only on full app reload/re-initialization.
  const [announcementActivated, setAnnouncementActivated] = useState(false);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);

  useEffect(() => {
    if (canShowAnnouncement && !announcementActivated) {
      setAnnouncementActivated(true);
    }
  }, [canShowAnnouncement, announcementActivated]);

  const clockRef = useRef<ServerClockAnchor>({
    synced: false,
    anchorServerMs: Date.now(),
    anchorPerfMs: typeof performance !== 'undefined' ? performance.now() : 0,
    lastDeviceMs: Date.now(),
    lastPerfMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });
  const syncInFlightRef = useRef<boolean>(false);

  const getAuthoritativeNowMs = useCallback((): number => {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : 0;
    if (clockRef.current.synced && typeof performance !== 'undefined') {
      return clockRef.current.anchorServerMs + (perfNow - clockRef.current.anchorPerfMs);
    }
    return Date.now();
  }, []);

  const evaluateWindow = useCallback(() => {
    const nowMs = getAuthoritativeNowMs();
    const active = isMaintenanceWindowActive(nowMs);
    setIsMaintenanceActive((prev) => (prev === active ? prev : active));
    return { nowMs, active };
  }, [getAuthoritativeNowMs]);

  const syncWithServer = useCallback(
    async (force = false) => {
      if (syncInFlightRef.current && !force) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setInitialCheckDone(true);
        evaluateWindow();
        return;
      }

      syncInFlightRef.current = true;
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), INITIAL_SYNC_TIMEOUT_MS);

      try {
        const reqPerf = typeof performance !== 'undefined' ? performance.now() : 0;
        const res = await fetch('/api/maintenance', {
          method: 'GET',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        const respPerf = typeof performance !== 'undefined' ? performance.now() : 0;

        if (res.ok) {
          const data = (await res.json().catch(() => null)) as {
            serverTimeMs?: number;
            isMaintenanceActive?: boolean;
          } | null;

          let serverMs =
            typeof data?.serverTimeMs === 'number' && Number.isFinite(data.serverTimeMs)
              ? data.serverTimeMs
              : null;

          if (serverMs === null) {
            const dateHeader = res.headers.get('Date');
            if (dateHeader) {
              const parsed = Date.parse(dateHeader);
              if (Number.isFinite(parsed)) serverMs = parsed;
            }
          }

          if (serverMs !== null) {
            const halfRtt = Math.max(0, Math.round((respPerf - reqPerf) / 2));
            clockRef.current = {
              synced: true,
              anchorServerMs: serverMs + halfRtt,
              anchorPerfMs: respPerf,
              lastDeviceMs: Date.now(),
              lastPerfMs: respPerf,
            };
          }
        }
      } catch {
        // Offline or transient network issue: continue with monotonic/device fallback until next sync
      } finally {
        window.clearTimeout(timeoutId);
        syncInFlightRef.current = false;
        setInitialCheckDone(true);
        evaluateWindow();
      }
    },
    [evaluateWindow]
  );

  // Initial authoritative server sync on App Root mount
  useEffect(() => {
    void syncWithServer(true);
  }, [syncWithServer]);

  // Continuous 1-second boundary + clock-tamper monitor + exact transition timer + periodic server re-sync
  useEffect(() => {
    let boundaryTimer: number | null = null;

    const scheduleBoundaryCheck = () => {
      if (boundaryTimer !== null) {
        window.clearTimeout(boundaryTimer);
        boundaryTimer = null;
      }
      const { nowMs } = evaluateWindow();
      const remaining = computeRemainingTransitionMs(nowMs);
      if (remaining !== null && remaining <= 120_000) {
        boundaryTimer = window.setTimeout(() => {
          evaluateWindow();
          void syncWithServer(true);
          scheduleBoundaryCheck();
        }, Math.max(50, remaining + 60));
      }
    };

    scheduleBoundaryCheck();

    const tickInterval = window.setInterval(() => {
      const perfNow = typeof performance !== 'undefined' ? performance.now() : 0;
      const devNow = Date.now();
      const devDelta = devNow - clockRef.current.lastDeviceMs;
      const perfDelta = perfNow - clockRef.current.lastPerfMs;
      clockRef.current.lastDeviceMs = devNow;
      clockRef.current.lastPerfMs = perfNow;

      // Detect device sleep/wake OR manual system-clock tampering (> 8s skew) and re-verify with server
      if (Math.abs(devDelta - perfDelta) > 8_000) {
        void syncWithServer(true);
      }

      const { nowMs } = evaluateWindow();
      const nearStart = Math.abs(MAINTENANCE_START_MS - nowMs) <= 2_000;
      const nearEnd = Math.abs(MAINTENANCE_END_MS - nowMs) <= 2_000;
      if (nearStart || nearEnd) {
        scheduleBoundaryCheck();
      }
    }, 1000);

    let pollTimer: number | null = null;
    const scheduleNextPoll = () => {
      const nowMs = getAuthoritativeNowMs();
      const remaining = computeRemainingTransitionMs(nowMs);
      const delay =
        remaining !== null && remaining <= NEAR_BOUNDARY_THRESHOLD_MS
          ? NEAR_BOUNDARY_POLL_MS
          : NORMAL_POLL_MS;
      pollTimer = window.setTimeout(() => {
        void syncWithServer(false).finally(() => {
          scheduleBoundaryCheck();
          scheduleNextPoll();
        });
      }, delay);
    };
    scheduleNextPoll();

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void syncWithServer(true);
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      if (boundaryTimer !== null) window.clearTimeout(boundaryTimer);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      window.clearInterval(tickInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [evaluateWindow, getAuthoritativeNowMs, syncWithServer]);

  // Lock body scroll strictly while Fullscreen Maintenance Mode is active
  useEffect(() => {
    if (!isMaintenanceActive || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMaintenanceActive]);

  // MODE B (Highest Priority): Fullscreen Scheduled Maintenance Mode
  // Hides entire app UI, blocks all routes/tabs, zero X/close/skip/back buttons.
  if (isMaintenanceActive) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Hệ thống Tami Inc. đang bảo trì"
        data-maintenance-mode="fullscreen"
        className="fixed inset-0 z-[100000] w-[100vw] h-[100vh] bg-[#0D0F14] flex items-center justify-center overflow-hidden select-none"
      >
        <img
          src={MAINTENANCE_IMAGE_URL}
          alt="Thông báo bảo trì & nâng cấp toàn bộ hệ thống Tami Inc."
          draggable={false}
          className="w-full h-full object-contain select-none"
        />
      </div>
    );
  }

  // MODE A: Normal App + One-Time In-Memory Announcement Mode at App Root (shown after loading finishes inside Chat)
  const showAnnouncement = initialCheckDone && announcementActivated && !announcementDismissed;

  return (
    <>
      {children}
      {showAnnouncement && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Thông báo bảo trì hệ thống"
          data-maintenance-mode="announcement"
          className="fixed inset-0 z-[99999] flex items-center justify-center pointer-events-none p-8 sm:p-14"
        >
          <div className="relative inline-block pointer-events-auto">
            <img
              src={MAINTENANCE_IMAGE_URL}
              alt="Thông báo bảo trì & nâng cấp toàn bộ hệ thống Tami Inc."
              draggable={false}
              className="block w-auto h-auto max-w-[82vw] max-h-[78dvh] object-contain select-none"
            />
            <button
              type="button"
              onClick={() => setAnnouncementDismissed(true)}
              aria-label="Đóng thông báo"
              className="absolute -top-9 -right-5 sm:-top-11 sm:-right-11 p-0 bg-transparent border-0 shadow-none rounded-none hover:bg-transparent active:bg-transparent focus:outline-none cursor-pointer text-[#FF1E1E]"
            >
              <X className="w-7 h-7" strokeWidth={2.6} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
