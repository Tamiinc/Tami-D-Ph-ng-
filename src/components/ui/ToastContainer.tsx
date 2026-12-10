import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAppState } from '@/src/context/AppStateContext';
import { showDynamicIsland } from '@/src/lib/ui/dynamicIsland';

export function ToastContainer() {
  const { toasts, dismissToast } = useAppState();
  const lastToastIdRef = useRef<string | null>(null);

  useEffect(() => {
    const latest = toasts[toasts.length - 1];
    if (!latest || latest.id === lastToastIdRef.current) return;
    lastToastIdRef.current = latest.id;
    showDynamicIsland('check', latest.message, 2500);
  }, [toasts]);

  return (
    <div
      className="fixed top-[calc(12px+env(safe-area-inset-top,0px))] left-3 sm:left-4 z-[70] flex flex-col items-start gap-2 max-w-[min(calc(100vw-1.5rem),360px)] w-auto pointer-events-none"
      aria-live="polite"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon =
            toast.tone === 'success'
              ? CheckCircle2
              : toast.tone === 'warning' || toast.tone === 'error'
                ? AlertTriangle
                : Info;
          const iconColor =
            toast.tone === 'success'
              ? 'text-emerald-400'
              : toast.tone === 'warning'
                ? 'text-[#FFB300]'
                : toast.tone === 'error'
                  ? 'text-[#FF1600]'
                  : 'text-[#38BDF8]';

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: -18, y: -6, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: -14, y: -4, scale: 0.94 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto relative overflow-hidden rounded-full px-4 py-2.5 flex items-center gap-2.5 text-[13px] text-[var(--tami-text-primary)] bg-white/[0.14] dark:bg-white/[0.08] backdrop-blur-[7px] backdrop-saturate-[190%] backdrop-contrast-[108%] border border-white/40 dark:border-white/25 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45),inset_0_1.5px_2px_rgba(255,255,255,0.6),inset_2px_0_5px_rgba(56,189,248,0.28),inset_-2px_0_5px_rgba(168,85,247,0.28)] max-w-full"
            >
              {/* Optical top glass specular sheen */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-3 top-0.5 h-1/2 rounded-full bg-gradient-to-b from-white/35 via-white/10 to-transparent"
              />
              <Icon className={`relative z-10 w-4 h-4 shrink-0 ${iconColor} drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]`} />
              <span className="relative z-10 font-semibold leading-snug line-clamp-2 drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]">
                {toast.message}
              </span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Đóng thông báo"
                className="relative z-10 text-[var(--tami-text-secondary)] hover:text-[var(--tami-text-primary)] shrink-0 p-1 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
