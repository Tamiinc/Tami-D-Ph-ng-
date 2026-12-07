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
      className="fixed top-[calc(14px+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 max-w-sm sm:max-w-md w-[calc(100vw-2rem)] pointer-events-none"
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
                  : 'text-[#FF6500]';

          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto tami-glass-strong rounded-2xl px-4 py-3 flex items-start gap-3 text-sm text-[var(--tami-text-primary)] shadow-2xl border border-[var(--tami-glass-border)] w-full"
            >
              <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
              <span className="flex-1 font-medium leading-snug">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Đóng thông báo"
                className="text-[var(--tami-text-muted)] hover:text-[var(--tami-text-primary)] shrink-0 p-0.5 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
