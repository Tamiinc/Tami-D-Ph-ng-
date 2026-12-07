import React, { useRef, useState } from 'react';
import { motion, useMotionValue, useSpring } from 'motion/react';
import { Plus } from 'lucide-react';
import { TAMI_ICON_STROKE } from '@/src/components/ui/TamiIcons';

interface LiquidPlusButtonProps {
  onClick: () => void;
  title?: string;
  ariaLabel?: string;
}

/**
 * Liquid Glass Interactive Plus Button
 * Uses brand gradient (#FF1600 -> #FF6500 -> #FFB300), optical specular sheen,
 * and natural elastic squash & stretch spring physics on touch/hold.
 * Strictly fixed in position (not draggable around the screen).
 */
export function LiquidPlusButton({
  onClick,
  title = 'Tạo cuộc trò chuyện mới',
  ariaLabel = 'Tạo cuộc trò chuyện mới',
}: LiquidPlusButtonProps) {
  const [isPressing, setIsPressing] = useState(false);
  const startPos = useRef({ x: 0, y: 0 });

  // Elastic displacement clamped to maximum ±5px
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);

  const springConfig = { stiffness: 450, damping: 20 };
  const springX = useSpring(rawX, springConfig);
  const springY = useSpring(rawY, springConfig);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    setIsPressing(true);
    startPos.current = { x: e.clientX, y: e.clientY };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isPressing) return;
    const dx = e.clientX - startPos.current.x;
    const dy = e.clientY - startPos.current.y;
    const clampDist = 5;
    rawX.set(Math.max(-clampDist, Math.min(clampDist, dx * 0.22)));
    rawY.set(Math.max(-clampDist, Math.min(clampDist, dy * 0.22)));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isPressing) {
      setIsPressing(false);
      rawX.set(0);
      rawY.set(0);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }
  };

  return (
    <motion.button
      type="button"
      onClick={onClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        x: springX,
        y: springY,
      }}
      animate={{
        scale: isPressing ? 0.91 : 1,
      }}
      transition={{
        type: 'spring',
        stiffness: 500,
        damping: 22,
      }}
      aria-label={ariaLabel}
      title={title}
      className="relative w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer overflow-hidden select-none touch-none shadow-md shadow-orange-500/30 active:shadow-sm"
    >
      {/* Liquid Glass brand gradient background: Red -> Orange -> Yellow */}
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-gradient-to-br from-[#FF1600] via-[#FF6500] to-[#FFB300]"
      />
      {/* Liquid Glass optical refraction and specular reflection layer */}
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-gradient-to-t from-transparent via-white/10 to-white/40 pointer-events-none"
      />
      {/* Delicate glass edge border */}
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full border border-white/45 pointer-events-none shadow-[inset_0_1px_1px_rgba(255,255,255,0.6)]"
      />
      {/* Crisp White Plus SVG Icon */}
      <Plus
        strokeWidth={TAMI_ICON_STROKE}
        className="relative z-10 w-5 h-5 text-white pointer-events-none"
      />
    </motion.button>
  );
}
