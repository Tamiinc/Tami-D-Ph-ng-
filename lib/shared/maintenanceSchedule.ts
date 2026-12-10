export const MAINTENANCE_TIMEZONE = 'Asia/Ho_Chi_Minh' as const;
export const MAINTENANCE_START_ISO = '2026-12-11T20:00:00+07:00' as const;
export const MAINTENANCE_END_ISO = '2026-12-12T06:00:00+07:00' as const;

export const MAINTENANCE_START_MS = Date.parse(MAINTENANCE_START_ISO);
export const MAINTENANCE_END_MS = Date.parse(MAINTENANCE_END_ISO);

export const MAINTENANCE_IMAGE_URL =
  '/assets/aistudio/file_00000000aa10821187b2767563535b45_dd74c831.png' as const;

export interface MaintenanceStatusSnapshot {
  ok: true;
  serverTimeMs: number;
  timezone: typeof MAINTENANCE_TIMEZONE;
  maintenanceStartIso: typeof MAINTENANCE_START_ISO;
  maintenanceEndIso: typeof MAINTENANCE_END_ISO;
  maintenanceStartMs: number;
  maintenanceEndMs: number;
  isMaintenanceActive: boolean;
}

export function isMaintenanceWindowActive(nowMs: number): boolean {
  if (!Number.isFinite(nowMs)) return false;
  return nowMs >= MAINTENANCE_START_MS && nowMs < MAINTENANCE_END_MS;
}

export function getMaintenanceSnapshot(nowMs: number = Date.now()): MaintenanceStatusSnapshot {
  const safeNowMs = Number.isFinite(nowMs) ? Math.floor(nowMs) : Date.now();
  return {
    ok: true,
    serverTimeMs: safeNowMs,
    timezone: MAINTENANCE_TIMEZONE,
    maintenanceStartIso: MAINTENANCE_START_ISO,
    maintenanceEndIso: MAINTENANCE_END_ISO,
    maintenanceStartMs: MAINTENANCE_START_MS,
    maintenanceEndMs: MAINTENANCE_END_MS,
    isMaintenanceActive: isMaintenanceWindowActive(safeNowMs),
  };
}

export function computeRemainingTransitionMs(nowMs: number): number | null {
  if (!Number.isFinite(nowMs)) return null;
  if (nowMs < MAINTENANCE_START_MS) {
    return Math.max(0, MAINTENANCE_START_MS - nowMs);
  }
  if (nowMs < MAINTENANCE_END_MS) {
    return Math.max(0, MAINTENANCE_END_MS - nowMs);
  }
  return null;
}
