import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Globe,
  KeyRound,
  MapPin,
  Network,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useLanguage } from '@/src/context/LanguageContext';
import { TamiGradientSpinner } from '@/src/components/ui/TamiGradientSpinner';
import { TAMI_ICON_STROKE } from '@/src/components/ui/TamiIcons';
import { detectPlatform } from '@/src/lib/platform/platformDetection';
import {
  INITIAL_DIAGNOSTIC_SERVICES,
  runAllDiagnostics,
  type DiagnosticServiceId,
  type DiagnosticStatus,
  type ServiceDiagnosticResult,
} from '@/src/lib/diagnostics/serverDiagnostics';

type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'error';

interface IpLocationApiResponse {
  ok: boolean;
  ip: string;
  city: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  isp: string | null;
  timezone: string | null;
  source?: string;
  checkedAtMs?: number;
}

const COUNTRY_STORAGE_KEY = 'tami_os_country_code';
const COUNTRY_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'vn', label: 'VN · Việt Nam' },
  { code: 'us', label: 'US · United States' },
  { code: 'jp', label: 'JP · Japan' },
  { code: 'kr', label: 'KR · Korea' },
  { code: 'sg', label: 'SG · Singapore' },
  { code: 'fr', label: 'FR · France' },
  { code: 'de', label: 'DE · Germany' },
  { code: 'gb', label: 'GB · United Kingdom' },
  { code: 'th', label: 'TH · Thailand' },
];

const CLIENT_VERSION =
  typeof __TAMI_APP_VERSION__ !== 'undefined' ? __TAMI_APP_VERSION__ : '27.0';
const CLIENT_GEN =
  typeof __TAMI_BUILD_GENERATION__ !== 'undefined' ? __TAMI_BUILD_GENERATION__ : 'C26';
const DEFAULT_COUNTRY =
  typeof __TAMI_DEFAULT_COUNTRY__ !== 'undefined' ? __TAMI_DEFAULT_COUNTRY__ : 'vn';
const CLIENT_ENV =
  typeof __TAMI_CLIENT_ENV__ !== 'undefined' ? __TAMI_CLIENT_ENV__ : 'local';
const CLIENT_COMMIT =
  typeof __TAMI_CLIENT_COMMIT__ !== 'undefined' ? __TAMI_CLIENT_COMMIT__ : '';
const CLIENT_DEPLOYMENT_ID =
  typeof __TAMI_CLIENT_DEPLOYMENT_ID__ !== 'undefined' ? __TAMI_CLIENT_DEPLOYMENT_ID__ : '';

function sanitizeCountryCode(raw?: string | null): string {
  const cleaned = (raw || DEFAULT_COUNTRY || 'vn')
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .slice(0, 2);
  return cleaned.length === 2 ? cleaned : 'vn';
}

function compareSemverStrings(a: string, b: string): number {
  const partsA = a.split('.').map((n) => parseInt(n, 10) || 0);
  const partsB = b.split('.').map((n) => parseInt(n, 10) || 0);
  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i += 1) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function formatTamiBuildId(
  version: string,
  countryCode: string,
  generation = CLIENT_GEN
): string {
  const major = (version || '27.0').split('.')[0]?.replace(/[^0-9]/g, '') || '27';
  const safeCountry = sanitizeCountryCode(countryCode);
  return `${generation}-${major}T${version}-${safeCountry}`;
}

function getServiceIcon(id: DiagnosticServiceId) {
  switch (id) {
    case 'tamios':
      return <Cpu strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-[#FFB300]" />;
    case 'geoip':
      return <Globe strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-sky-400" />;
    case 'firebase_auth':
      return <KeyRound strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-amber-400" />;
    case 'firestore':
      return <Database strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-orange-400" />;
    case 'signaling':
      return <Radio strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-emerald-400" />;
    case 'webrtc':
      return <Network strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-purple-400" />;
    default:
      return <Server strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-white" />;
  }
}

function renderStatusBadge(status: DiagnosticStatus, latencyMs?: number, error?: string) {
  switch (status) {
    case 'CONNECTED':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-bold text-emerald-300">
          <CheckCircle2 strokeWidth={TAMI_ICON_STROKE} className="w-3 h-3 text-emerald-300 shrink-0" />
          <span>CONNECTED</span>
          {typeof latencyMs === 'number' && (
            <span className="opacity-75 tabular-nums">· {latencyMs}ms</span>
          )}
        </span>
      );
    case 'CONNECTING':
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/12 border border-white/20 text-[10px] font-bold text-white/90">
          <TamiGradientSpinner size={10} />
          <span>CONNECTING</span>
        </span>
      );
    case 'TIMEOUT':
      return (
        <span
          title={error || 'Quá thời gian kết nối'}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/35 text-[10px] font-bold text-amber-300"
        >
          <Clock strokeWidth={TAMI_ICON_STROKE} className="w-3 h-3 text-amber-300 shrink-0" />
          <span>TIMEOUT</span>
        </span>
      );
    case 'FAILED':
      return (
        <span
          title={error || 'Kết nối thất bại'}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/25 border border-red-400/35 text-[10px] font-bold text-red-300"
        >
          <AlertCircle strokeWidth={TAMI_ICON_STROKE} className="w-3 h-3 text-red-300 shrink-0" />
          <span>FAILED</span>
        </span>
      );
    case 'IDLE':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/8 border border-white/12 text-[10px] font-bold text-white/60">
          <span>CHƯA KIỂM TRA</span>
        </span>
      );
  }
}

export function TamiOsVersionCard() {
  const { dict } = useLanguage();

  const [countryCode, setCountryCode] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(COUNTRY_STORAGE_KEY);
      return sanitizeCountryCode(saved || DEFAULT_COUNTRY);
    } catch {
      return sanitizeCountryCode(DEFAULT_COUNTRY);
    }
  });

  const [status, setStatus] = useState<UpdateCheckStatus>('idle');
  const [diagnostics, setDiagnostics] = useState<ServiceDiagnosticResult[]>(INITIAL_DIAGNOSTIC_SERVICES);
  const [ipInfo, setIpInfo] = useState<IpLocationApiResponse | null>(null);
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [serverBuildId, setServerBuildId] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);

  const inFlightRef = useRef(false);
  const autoStartedRef = useRef(false);

  const buildId = useMemo(
    () => formatTamiBuildId(CLIENT_VERSION, countryCode, CLIENT_GEN),
    [countryCode]
  );

  const handleCountryChange = (nextCode: string) => {
    const clean = sanitizeCountryCode(nextCode);
    setCountryCode(clean);
    try {
      localStorage.setItem(COUNTRY_STORAGE_KEY, clean);
    } catch {
      // Non-fatal
    }
  };

  const completedServicesCount = useMemo(() => {
    return diagnostics.filter((d) => d.status !== 'CONNECTING' && d.status !== 'IDLE').length;
  }, [diagnostics]);

  const realProgressPercent = useMemo(() => {
    if (status === 'idle') return 0;
    if (status !== 'checking') return 100;
    return Math.round((completedServicesCount / diagnostics.length) * 100);
  }, [status, completedServicesCount, diagnostics.length]);

  const handleCheckForUpdates = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus('checking');
    setServerVersion(null);
    setServerBuildId(null);

    try {
      const results = await runAllDiagnostics((_, updatedList) => {
        setDiagnostics(updatedList);
      });

      // Extract results from diagnostics
      const tamiOsResult = results.find((r) => r.id === 'tamios');
      const geoIpResult = results.find((r) => r.id === 'geoip');

      if (geoIpResult?.status === 'CONNECTED' && geoIpResult.details) {
        try {
          const res = await fetch(`/api/ip-location?t=${Date.now()}`);
          if (res.ok) {
            const data = (await res.json()) as IpLocationApiResponse;
            setIpInfo(data);
            if (data.countryCode) {
              const detected = sanitizeCountryCode(data.countryCode);
              setCountryCode(detected);
              try {
                localStorage.setItem(COUNTRY_STORAGE_KEY, detected);
              } catch {}
            }
          }
        } catch {}
      }

      let hasWaitingSwUpdate = false;
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          for (const reg of regs) {
            await reg.update();
            if (reg.waiting) hasWaitingSwUpdate = true;
          }
        } catch {}
      }

      if (tamiOsResult?.status === 'CONNECTED') {
        const verFetch = await fetch(`/api/version?t=${Date.now()}`)
          .then((r) => r.json())
          .catch(() => null);

        if (verFetch && verFetch.ok && typeof verFetch.version === 'string') {
          const remoteVersion = verFetch.version.trim();
          const versionDiff = compareSemverStrings(remoteVersion, CLIENT_VERSION) > 0;
          const remoteBuildIdentity = verFetch.deploymentId || verFetch.commitSha || '';
          const clientBuildIdentity = CLIENT_DEPLOYMENT_ID || CLIENT_COMMIT || '';
          const productionBundleChanged = Boolean(
            verFetch.isProductionDeployment &&
              remoteBuildIdentity &&
              clientBuildIdentity &&
              remoteBuildIdentity !== clientBuildIdentity
          );

          if (
            versionDiff ||
            productionBundleChanged ||
            (verFetch.isProductionDeployment && hasWaitingSwUpdate)
          ) {
            const nextGen = verFetch.buildGeneration || CLIENT_GEN;
            setServerVersion(remoteVersion);
            setServerBuildId(formatTamiBuildId(remoteVersion, countryCode, nextGen));
            setStatus('update_available');
          } else {
            setStatus('up_to_date');
          }
        } else {
          setStatus('up_to_date');
        }
      } else {
        setStatus('error');
      }
    } catch {
      setStatus('error');
    } finally {
      inFlightRef.current = false;
    }
  }, [countryCode]);

  useEffect(() => {
    if (autoStartedRef.current) return;
    autoStartedRef.current = true;
    void handleCheckForUpdates();
  }, [handleCheckForUpdates]);

  const handleReloadNow = useCallback(async () => {
    if (reloading) return;
    setReloading(true);
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          await reg.update().catch(() => {});
        }
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
    } catch {
      // Proceed with reload
    } finally {
      window.location.reload();
    }
  }, [reloading]);

  const formattedLocation = useMemo(() => {
    if (!ipInfo) return null;
    const parts = [ipInfo.city, ipInfo.region, ipInfo.country].filter(
      (v): v is string => Boolean(v && v.trim())
    );
    return parts.join(', ') || ipInfo.countryCode || 'Unknown';
  }, [ipInfo]);

  return (
    <section
      aria-label="TamiOS version and diagnostics"
      className="relative overflow-hidden rounded-[30px] border border-white/25 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.68)] px-5 py-6 sm:px-8 sm:py-8 text-center"
    >
      {/* Crisp artwork backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-100 scale-[1.02]"
        style={{
          backgroundImage:
            "url('/assets/aistudio/file_000000002c70820694e13a6751c2720f_40b33671.png')",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/20 via-black/30 to-black/65"
      />

      <div className="relative z-10 flex flex-col items-center space-y-4">
        {/* Top OS Pill */}
        <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-black/40 backdrop-blur-md border border-white/20 text-[11px] font-bold tracking-[0.18em] uppercase text-white shadow-sm">
          <ShieldCheck strokeWidth={TAMI_ICON_STROKE} className="w-3.5 h-3.5 text-[#FFB300]" />
          <span>{detectPlatform().isDesktop ? 'TAMI PC · 27.0 DESKTOP' : dict.tamiOs.badgeLabel}</span>
        </span>

        {/* Hero Version Number */}
        <div className="py-0.5 select-none drop-shadow-[0_6px_22px_rgba(0,0,0,0.45)]">
          <span className="text-5xl sm:text-6xl font-extrabold tracking-tight bg-gradient-to-r from-[#FFF700] via-[#FF8A00] to-[#FF2E00] bg-clip-text text-transparent">
            {CLIENT_VERSION}
          </span>
        </div>

        {/* Build ID & Country Code Switcher */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="px-3.5 py-1.5 rounded-full bg-black/45 backdrop-blur-md border border-white/20 text-xs font-bold tracking-wide text-white tabular-nums">
            {buildId}
          </span>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/45 backdrop-blur-md border border-white/20 text-[11px] font-bold text-white hover:bg-black/60 transition-colors cursor-pointer">
            <Globe strokeWidth={TAMI_ICON_STROKE} className="w-3.5 h-3.5 shrink-0 text-[#FFB300]" />
            <select
              aria-label="Region code"
              value={countryCode}
              onChange={(e) => handleCountryChange(e.target.value)}
              className="bg-transparent text-white focus:outline-none cursor-pointer uppercase"
            >
              {COUNTRY_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-[#1B1E28] text-white">
                  {opt.code.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Real Service Diagnostics Panel (No fake progress bar) */}
        <div className="w-full max-w-xl rounded-3xl bg-black/55 backdrop-blur-xl border border-white/20 p-4 sm:p-5 space-y-3.5 text-left shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-white/12 pb-3">
            <div className="flex items-center gap-2 min-w-0">
              {status === 'checking' ? (
                <TamiGradientSpinner size={16} />
              ) : (
                <Server strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-[#FFB300]" />
              )}
              <h2 className="text-xs font-bold uppercase tracking-wider text-white truncate">
                Chẩn đoán dịch vụ máy chủ ({completedServicesCount}/{diagnostics.length})
              </h2>
            </div>
            <span className="text-xs font-extrabold text-[#FFB300] tabular-nums shrink-0">
              {realProgressPercent}%
            </span>
          </div>

          {/* Genuine Response-Driven Progress Bar */}
          <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FFF700] via-[#FF6500] to-[#FF1600] transition-all duration-300 ease-out"
              style={{ width: `${Math.max(4, realProgressPercent)}%` }}
            />
          </div>

          {/* Independent 6-Service Diagnostic Status Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {diagnostics.map((srv) => (
              <div
                key={srv.id}
                className="rounded-2xl bg-white/[0.06] border border-white/[0.08] p-2.5 flex items-start justify-between gap-2.5 hover:bg-white/[0.09] transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    {getServiceIcon(srv.id)}
                    <span className="text-xs font-bold text-white truncate">{srv.name}</span>
                  </div>
                  <p className="text-[10px] text-white/60 font-mono truncate">{srv.endpoint}</p>
                  {srv.details && (
                    <p className="text-[11px] text-white/80 truncate">{srv.details}</p>
                  )}
                  {srv.error && (
                    <p className="text-[10px] text-red-300 truncate">{srv.error}</p>
                  )}
                </div>
                <div className="shrink-0 pt-0.5">
                  {renderStatusBadge(srv.status, srv.latencyMs, srv.error)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Revealed Real IP Geolocation Panel */}
        {ipInfo && (
          <div className="w-full max-w-xl rounded-3xl bg-black/55 backdrop-blur-xl border border-white/20 px-4 py-3.5 text-left space-y-2.5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#FFB300] to-[#FF1600] flex items-center justify-center text-white shrink-0">
                  <MapPin strokeWidth={TAMI_ICON_STROKE} className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-white/70">
                    {dict.tamiOs.detectedLocationLabel}
                  </p>
                  <p className="text-sm font-bold text-white truncate">
                    {formattedLocation}
                    {ipInfo.countryCode ? ` (${ipInfo.countryCode})` : ''}
                  </p>
                </div>
              </div>

              <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/15 text-[11px] font-mono font-bold text-[#FFB300] shrink-0">
                {ipInfo.ip}
              </span>
            </div>

            {(ipInfo.isp || ipInfo.timezone) && (
              <div className="pt-2 border-t border-white/12 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/80">
                {ipInfo.isp && (
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Network strokeWidth={TAMI_ICON_STROKE} className="w-3.5 h-3.5 text-[#FFB300] shrink-0" />
                    <span className="truncate">{ipInfo.isp}</span>
                  </span>
                )}
                {ipInfo.timezone && (
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold shrink-0">
                    {ipInfo.timezone}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Update Status Result */}
        {status === 'update_available' && (
          <div className="w-full max-w-xl rounded-3xl bg-black/60 backdrop-blur-xl border border-[#F97316]/60 px-4 py-3.5 text-left space-y-2.5 shadow-xl">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-[#FFB300] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-sm font-bold text-white">{dict.tamiOs.updateAvailable}</p>
                <p className="text-xs text-white/80 leading-relaxed">
                  {serverBuildId || serverVersion}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleReloadNow()}
              disabled={reloading}
              className="w-full min-h-[40px] px-4 rounded-full bg-gradient-to-r from-[#FFF700] via-[#FF6500] to-[#FF1600] text-white text-xs font-bold inline-flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
            >
              {reloading ? (
                <TamiGradientSpinner size={14} />
              ) : (
                <RefreshCw strokeWidth={TAMI_ICON_STROKE} className="w-3.5 h-3.5" />
              )}
              <span>{dict.tamiOs.reloadNow}</span>
            </button>
          </div>
        )}

        {status === 'up_to_date' && (
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500/25 backdrop-blur-md border border-emerald-300/40 text-xs font-bold text-white shadow-sm">
            <CheckCircle2 strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>{dict.tamiOs.upToDate}</span>
          </div>
        )}

        {status === 'error' && (
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-red-500/28 backdrop-blur-md border border-red-300/40 text-xs font-bold text-white shadow-sm">
            <WifiOff strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-red-200 shrink-0" />
            <span>Một số dịch vụ chưa phản hồi. Nhấn "Kiểm tra lại" để thử lại.</span>
          </div>
        )}

        {/* Primary Action Button */}
        <div className="pt-1 w-full max-w-xs">
          <button
            type="button"
            disabled={status === 'checking' || reloading}
            onClick={() => void handleCheckForUpdates()}
            className="w-full min-h-[44px] px-5 rounded-full bg-black/45 hover:bg-black/60 backdrop-blur-xl border border-white/25 text-sm font-bold text-white inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer shadow-lg"
          >
            {status === 'checking' ? (
              <>
                <TamiGradientSpinner size={15} />
                <span>Đang kiểm tra hạ tầng...</span>
              </>
            ) : (
              <>
                <RefreshCw strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 text-[#FFB300]" />
                <span>Kiểm tra hạ tầng & cập nhật</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
