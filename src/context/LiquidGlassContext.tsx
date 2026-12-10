import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

export interface DockGlassSettings {
  /** 0 - 100 (%) background glass tint density */
  opacity: number;
  /** 0 - 40 (px) backdrop blur radius */
  blur: number;
  /** 0 - 100 (%) optical refraction & convex magnification */
  glassIntensity: number;
  /** 0 - 100 (%) rainbow prismatic edge dispersion */
  dispersion: number;
  /** 1 - 12 (px) prismatic chromatic rim width */
  edgeWidth: number;
  /** 0 - 100 (%) specular lighting, crown reflection & rim glow */
  lightingIntensity: number;
}

export interface SystemGlassSettings {
  /** 1. 0 - 100 (%) surface glass opacity */
  opacity: number;
  /** 2. 0 - 40 (px) backdrop blur radius */
  blur: number;
  /** 3. 0 - 100 (%) refraction & optical saturation */
  refraction: number;
  /** 4. 0 - 100 (%) rainbow prismatic spectral dispersion */
  dispersion: number;
  /** 5. 1 - 12 (px) prismatic edge width */
  edgeWidth: number;
  /** 6. 0 - 100 (%) light reflection & specular highlight */
  highlight: number;
  /** 7. 0 - 100 (%) elevation & drop shadow depth */
  shadow: number;
}

export interface LiquidGlassSettings {
  dock: DockGlassSettings;
  system: SystemGlassSettings;
}

export const DEFAULT_DOCK_GLASS_SETTINGS: DockGlassSettings = {
  opacity: 34,
  blur: 10,
  glassIntensity: 96,
  dispersion: 92,
  edgeWidth: 5,
  lightingIntensity: 88,
};

export const DEFAULT_SYSTEM_GLASS_SETTINGS: SystemGlassSettings = {
  opacity: 62,
  blur: 22,
  refraction: 60,
  dispersion: 65,
  edgeWidth: 3,
  highlight: 65,
  shadow: 55,
};

export const DEFAULT_LIQUID_GLASS_SETTINGS: LiquidGlassSettings = {
  dock: { ...DEFAULT_DOCK_GLASS_SETTINGS },
  system: { ...DEFAULT_SYSTEM_GLASS_SETTINGS },
};

const STORAGE_KEY = 'tami_chat_liquid_glass_prismatic_v3';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function sanitizeSettings(raw: unknown): LiquidGlassSettings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<LiquidGlassSettings>;
  const dock = (input.dock && typeof input.dock === 'object' ? input.dock : {}) as Partial<DockGlassSettings>;
  const system = (input.system && typeof input.system === 'object' ? input.system : {}) as Partial<SystemGlassSettings>;

  return {
    dock: {
      opacity: clamp(dock.opacity ?? DEFAULT_DOCK_GLASS_SETTINGS.opacity, 0, 100),
      blur: clamp(dock.blur ?? DEFAULT_DOCK_GLASS_SETTINGS.blur, 0, 40),
      glassIntensity: clamp(
        dock.glassIntensity ?? DEFAULT_DOCK_GLASS_SETTINGS.glassIntensity,
        0,
        100
      ),
      dispersion: clamp(
        dock.dispersion ?? DEFAULT_DOCK_GLASS_SETTINGS.dispersion,
        0,
        100
      ),
      edgeWidth: clamp(
        dock.edgeWidth ?? DEFAULT_DOCK_GLASS_SETTINGS.edgeWidth,
        1,
        12
      ),
      lightingIntensity: clamp(
        dock.lightingIntensity ?? DEFAULT_DOCK_GLASS_SETTINGS.lightingIntensity,
        0,
        100
      ),
    },
    system: {
      opacity: clamp(system.opacity ?? DEFAULT_SYSTEM_GLASS_SETTINGS.opacity, 0, 100),
      blur: clamp(system.blur ?? DEFAULT_SYSTEM_GLASS_SETTINGS.blur, 0, 40),
      refraction: clamp(system.refraction ?? DEFAULT_SYSTEM_GLASS_SETTINGS.refraction, 0, 100),
      dispersion: clamp(system.dispersion ?? DEFAULT_SYSTEM_GLASS_SETTINGS.dispersion, 0, 100),
      edgeWidth: clamp(system.edgeWidth ?? DEFAULT_SYSTEM_GLASS_SETTINGS.edgeWidth, 1, 12),
      highlight: clamp(system.highlight ?? DEFAULT_SYSTEM_GLASS_SETTINGS.highlight, 0, 100),
      shadow: clamp(system.shadow ?? DEFAULT_SYSTEM_GLASS_SETTINGS.shadow, 0, 100),
    },
  };
}

function applyCssTokens(settings: LiquidGlassSettings) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;

  // Centralized System Liquid Glass Design Tokens
  root.setProperty('--glass-opacity', (settings.system.opacity / 100).toFixed(3));
  root.setProperty('--glass-blur', `${settings.system.blur}px`);
  root.setProperty('--glass-refraction', (settings.system.refraction / 100).toFixed(3));
  root.setProperty('--glass-dispersion', (settings.system.dispersion / 100).toFixed(3));
  root.setProperty('--glass-edge-width', `${settings.system.edgeWidth}px`);
  root.setProperty('--glass-highlight', (settings.system.highlight / 100).toFixed(3));
  root.setProperty('--glass-shadow', (settings.system.shadow / 100).toFixed(3));

  // Dock-specific Liquid Glass Design Tokens
  root.setProperty('--dock-glass-opacity', (settings.dock.opacity / 100).toFixed(3));
  root.setProperty('--dock-glass-blur', `${settings.dock.blur}px`);
  root.setProperty('--dock-glass-intensity', (settings.dock.glassIntensity / 100).toFixed(3));
  root.setProperty('--dock-glass-dispersion', (settings.dock.dispersion / 100).toFixed(3));
  root.setProperty('--dock-glass-edge-width', `${settings.dock.edgeWidth}px`);
  root.setProperty('--dock-glass-lighting', (settings.dock.lightingIntensity / 100).toFixed(3));
}

interface LiquidGlassContextValue {
  settings: LiquidGlassSettings;
  updateDockSetting: <K extends keyof DockGlassSettings>(
    key: K,
    value: DockGlassSettings[K]
  ) => void;
  updateSystemSetting: <K extends keyof SystemGlassSettings>(
    key: K,
    value: SystemGlassSettings[K]
  ) => void;
  resetDockSettings: () => void;
  resetSystemSettings: () => void;
  resetAllSettings: () => void;
}

const LiquidGlassContext = createContext<LiquidGlassContextValue | null>(null);

export function LiquidGlassProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<LiquidGlassSettings>(() => {
    if (typeof window === 'undefined') return DEFAULT_LIQUID_GLASS_SETTINGS;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (!saved) return DEFAULT_LIQUID_GLASS_SETTINGS;
      return sanitizeSettings(JSON.parse(saved));
    } catch {
      return DEFAULT_LIQUID_GLASS_SETTINGS;
    }
  });

  useEffect(() => {
    applyCssTokens(settings);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  const updateDockSetting = useCallback(
    <K extends keyof DockGlassSettings>(key: K, value: DockGlassSettings[K]) => {
      setSettings((prev) =>
        sanitizeSettings({
          ...prev,
          dock: { ...prev.dock, [key]: value },
        })
      );
    },
    []
  );

  const updateSystemSetting = useCallback(
    <K extends keyof SystemGlassSettings>(key: K, value: SystemGlassSettings[K]) => {
      setSettings((prev) =>
        sanitizeSettings({
          ...prev,
          system: { ...prev.system, [key]: value },
        })
      );
    },
    []
  );

  const resetDockSettings = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      dock: { ...DEFAULT_DOCK_GLASS_SETTINGS },
    }));
  }, []);

  const resetSystemSettings = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      system: { ...DEFAULT_SYSTEM_GLASS_SETTINGS },
    }));
  }, []);

  const resetAllSettings = useCallback(() => {
    setSettings({
      dock: { ...DEFAULT_DOCK_GLASS_SETTINGS },
      system: { ...DEFAULT_SYSTEM_GLASS_SETTINGS },
    });
  }, []);

  const value = useMemo(
    () => ({
      settings,
      updateDockSetting,
      updateSystemSetting,
      resetDockSettings,
      resetSystemSettings,
      resetAllSettings,
    }),
    [
      settings,
      updateDockSetting,
      updateSystemSetting,
      resetDockSettings,
      resetSystemSettings,
      resetAllSettings,
    ]
  );

  return (
    <LiquidGlassContext.Provider value={value}>{children}</LiquidGlassContext.Provider>
  );
}

export function useLiquidGlass() {
  const ctx = useContext(LiquidGlassContext);
  if (!ctx) {
    throw new Error('useLiquidGlass must be used within LiquidGlassProvider');
  }
  return ctx;
}
