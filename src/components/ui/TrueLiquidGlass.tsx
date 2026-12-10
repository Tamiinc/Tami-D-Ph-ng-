import React from 'react';

interface TrueLiquidGlassProps {
  children: React.ReactNode;
  className?: string;
  intensity?: 'subtle' | 'medium' | 'strong';
  hoverGlow?: boolean;
}

export function TrueLiquidGlass({
  children,
  className = '',
  intensity = 'medium',
  hoverGlow = true,
}: TrueLiquidGlassProps) {
  const intensityStyles = {
    subtle: 'bg-white/10 dark:bg-black/20 backdrop-blur-md border-white/15 dark:border-white/5',
    medium: 'bg-white/18 dark:bg-black/35 backdrop-blur-xl border-white/25 dark:border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.2)]',
    strong: 'bg-white/25 dark:bg-black/50 backdrop-blur-2xl border-white/35 dark:border-white/15 shadow-[0_12px_48px_0_rgba(0,0,0,0.3)]',
  };

  return (
    <div
      className={`relative overflow-hidden rounded-[24px] border ${intensityStyles[intensity]} ${
        hoverGlow ? 'transition-all duration-300 hover:border-white/45 dark:hover:border-white/25' : ''
      } ${className}`}
    >
      {/* Top optical specular rim simulating iOS 26 beveled glass */}
      <div className="absolute inset-x-3 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/75 dark:via-white/35 to-transparent pointer-events-none" />
      {/* Bottom caustic specular rim */}
      <div className="absolute inset-x-4 bottom-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 dark:via-white/15 to-transparent pointer-events-none" />
      {/* Subtle inner refraction depth shadow */}
      <div className="absolute inset-0 bg-gradient-to-b from-white/14 dark:from-white/5 via-transparent to-black/8 dark:to-black/30 pointer-events-none" />
      {/* Content layer */}
      <div className="relative z-10">{children}</div>
    </div>
  );
}
