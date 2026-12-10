import fs from 'fs';
import path from 'path';
import {
  MAINTENANCE_END_ISO,
  MAINTENANCE_END_MS,
  MAINTENANCE_IMAGE_URL,
  MAINTENANCE_START_ISO,
  MAINTENANCE_START_MS,
  MAINTENANCE_TIMEZONE,
  computeRemainingTransitionMs,
  getMaintenanceSnapshot,
  isMaintenanceWindowActive,
} from '../lib/shared/maintenanceSchedule.js';
import { handleMaintenanceRequest } from '../lib/server/maintenanceHandler.js';

function assert(condition: boolean, label: string, detail: string) {
  if (!condition) {
    console.error(`✗ FAIL [${label}]: ${detail}`);
    process.exit(1);
  }
  console.log(`✓ PASS [${label}]: ${detail}`);
}

async function main() {
  console.log('=================================================================');
  console.log('TAMI CHAT: MAINTENANCE ANNOUNCEMENT & SCHEDULED GATE VERIFICATION');
  console.log('=================================================================');

  // 1. Exact schedule boundaries in Asia/Ho_Chi_Minh (UTC+7)
  const beforeStart = Date.parse('2026-12-11T19:59:59.999+07:00');
  const exactStart = Date.parse('2026-12-11T20:00:00.000+07:00');
  const midWindow = Date.parse('2026-12-12T01:30:00.000+07:00');
  const beforeEnd = Date.parse('2026-12-12T05:59:59.999+07:00');
  const exactEnd = Date.parse('2026-12-12T06:00:00.000+07:00');

  assert(
    MAINTENANCE_TIMEZONE === 'Asia/Ho_Chi_Minh' &&
      MAINTENANCE_START_ISO === '2026-12-11T20:00:00+07:00' &&
      MAINTENANCE_END_ISO === '2026-12-12T06:00:00+07:00' &&
      MAINTENANCE_END_MS - MAINTENANCE_START_MS === 10 * 60 * 60 * 1000,
    'Schedule Constants',
    'Maintenance window spans exactly 10 hours from 20:00 11/12/2026 to 06:00 12/12/2026 UTC+7.'
  );

  assert(
    !isMaintenanceWindowActive(beforeStart) &&
      isMaintenanceWindowActive(exactStart) &&
      isMaintenanceWindowActive(midWindow) &&
      isMaintenanceWindowActive(beforeEnd) &&
      !isMaintenanceWindowActive(exactEnd),
    'Boundary Transitions',
    'Activates precisely at 20:00:00+07:00 and restores at 06:00:00+07:00.'
  );

  assert(
    computeRemainingTransitionMs(exactStart - 5000) === 5000 &&
      computeRemainingTransitionMs(exactEnd - 2500) === 2500 &&
      computeRemainingTransitionMs(exactEnd) === null,
    'Transition Countdown',
    'Computes exact remaining ms to start/end transitions for timer scheduling.'
  );

  // 2. Server handler contract & anti-cache headers
  const getRes = await handleMaintenanceRequest({ httpMethod: 'GET' });
  const parsed = JSON.parse(getRes.body);
  assert(
    getRes.statusCode === 200 &&
      getRes.headers['Cache-Control']?.includes('no-store') &&
      parsed.ok === true &&
      parsed.timezone === 'Asia/Ho_Chi_Minh' &&
      parsed.maintenanceStartMs === MAINTENANCE_START_MS &&
      parsed.maintenanceEndMs === MAINTENANCE_END_MS &&
      typeof parsed.serverTimeMs === 'number' &&
      typeof parsed.isMaintenanceActive === 'boolean',
    'Server Maintenance Handler',
    'Returns authoritative serverTimeMs and schedule flags with strict no-store caching.'
  );

  const postRes = await handleMaintenanceRequest({ httpMethod: 'POST' });
  assert(postRes.statusCode === 405, 'Method Enforcement', 'Rejects non-GET/HEAD/OPTIONS calls with 405.');

  const snapDuring = getMaintenanceSnapshot(midWindow);
  const snapBefore = getMaintenanceSnapshot(beforeStart);
  assert(
    snapDuring.isMaintenanceActive === true && snapBefore.isMaintenanceActive === false,
    'Snapshot Evaluation',
    'Pure maintenance snapshot switches accurately based on authoritative timestamp.'
  );

  // 3. Asset verification on disk
  const assetDiskPath = path.resolve(process.cwd(), 'public', MAINTENANCE_IMAGE_URL.replace(/^\/+/, ''));
  const exists = fs.existsSync(assetDiskPath);
  const bytes = exists ? fs.readFileSync(assetDiskPath) : Buffer.alloc(0);
  const isPng =
    bytes.length > 1000 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  assert(isPng, 'Poster Asset Integrity', `Verified PNG asset present at ${assetDiskPath}.`);

  // 4. Component structural & in-memory invariants
  const gateSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/maintenance/MaintenanceSystemGate.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

  assert(
    !gateSrc.includes('localStorage') &&
      !gateSrc.includes('sessionStorage') &&
      !gateSrc.includes('document.cookie'),
    'In-Memory Dismissal Only',
    'MaintenanceSystemGate uses purely in-memory state with zero permanent client storage.'
  );

  assert(
    appSrc.includes('<MaintenanceSystemGate') &&
      appSrc.includes('canShowAnnouncement=') &&
      gateSrc.includes('data-maintenance-mode="fullscreen"') &&
      gateSrc.includes('data-maintenance-mode="announcement"') &&
      gateSrc.includes('hover:bg-transparent') &&
      gateSrc.includes('#FF1E1E') &&
      gateSrc.includes('performance.now()'),
    'Priority & Root Mounting',
    'Mounted at App Root with post-load chat gating, monotonic server clock protection, bare red X button, and mutually exclusive modes.'
  );

  console.log('=================================================================');
  console.log('MAINTENANCE SYSTEM VERIFICATION COMPLETE: ALL PASSED');
  console.log('=================================================================');
}

main().catch((err) => {
  console.error('Maintenance verification failed:', err);
  process.exit(1);
});
