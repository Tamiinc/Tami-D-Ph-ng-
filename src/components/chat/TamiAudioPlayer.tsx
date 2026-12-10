import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Forward,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { FileFormatSvgIcon } from '@/src/components/chat/FileFormatSvgIcon';
import { TamiGradientSpinner } from '@/src/components/ui/TamiGradientSpinner';
import { TAMI_ICON_STROKE } from '@/src/components/ui/TamiIcons';
import { formatFileSize, getFileCategoryMeta } from '@/src/lib/firebase/storageService';

export interface TamiAudioPlayerProps {
  src: string;
  title?: string;
  artist?: string;
  mimeType?: string;
  fileSize?: number;
  initialDurationSec?: number;
  autoPlay?: boolean;
  variant?: 'bubble' | 'viewer';
  onDownload?: () => void;
  isDownloading?: boolean;
  onForward?: () => void;
  onOpenViewer?: () => void;
  onRetrySource?: () => void;
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function TamiAudioPlayer({
  src,
  title,
  artist,
  mimeType = 'audio/mpeg',
  fileSize,
  initialDurationSec = 0,
  autoPlay = false,
  variant = 'bubble',
  onDownload,
  isDownloading = false,
  onForward,
  onOpenViewer,
  onRetrySource,
}: TamiAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDurationSec > 0 ? initialDurationSec : 0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const fileMeta = getFileCategoryMeta(title, mimeType);
  const isVoiceNote = Boolean(
    title && (title.startsWith('voice-note-') || title.startsWith('voice-'))
  );
  const displayTitle = isVoiceNote
    ? 'Tin nhắn thoại'
    : title || 'Tệp âm thanh';

  useEffect(() => {
    setHasError(false);
    setIsLoading(true);
    setCurrentTime(0);
    setIsPlaying(false);
    if (initialDurationSec > 0) setDuration(initialDurationSec);
  }, [src, initialDurationSec, reloadNonce]);

  useEffect(() => {
    return () => {
      const el = audioRef.current;
      if (el) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // ignore cleanup errors
        }
      }
    };
  }, []);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || hasError) return;
    if (el.paused || el.ended) {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => setIsPlaying(false));
      }
    } else {
      el.pause();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioRef.current;
    if (!el) return;
    const next = Number(e.target.value);
    if (!Number.isFinite(next)) return;
    el.currentTime = next;
    setCurrentTime(next);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioRef.current;
    if (!el) return;
    const nextVol = Math.max(0, Math.min(1, Number(e.target.value)));
    el.volume = nextVol;
    el.muted = nextVol === 0;
    setVolume(nextVol);
    setIsMuted(nextVol === 0);
  };

  const toggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    const nextMuted = !isMuted;
    el.muted = nextMuted;
    if (!nextMuted && volume === 0) {
      el.volume = 0.85;
      setVolume(0.85);
    }
    setIsMuted(nextMuted);
  };

  const toggleLoop = () => {
    const el = audioRef.current;
    const next = !isLooping;
    if (el) el.loop = next;
    setIsLooping(next);
  };

  const handleRetry = () => {
    setHasError(false);
    setIsLoading(true);
    setReloadNonce((n) => n + 1);
    onRetrySource?.();
    if (audioRef.current) {
      audioRef.current.load();
    }
  };

  const effectiveDuration = duration > 0 ? duration : 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100)) : 0;

  return (
    <div
      className={`rounded-2xl border border-white/12 backdrop-blur-xl transition-colors ${
        variant === 'viewer'
          ? 'w-full max-w-xl mx-auto p-5 bg-[#1B1E2A]/90 shadow-2xl space-y-4'
          : 'w-full min-w-[240px] sm:min-w-[290px] max-w-[360px] p-3 bg-black/25 space-y-2.5'
      }`}
    >
      <audio
        key={`${src}-${reloadNonce}`}
        ref={audioRef}
        src={src}
        preload="metadata"
        autoPlay={autoPlay}
        loop={isLooping}
        onLoadStart={() => setIsLoading(true)}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setDuration(el.duration);
          }
          el.volume = volume;
          el.muted = isMuted;
          el.loop = isLooping;
          setIsLoading(false);
        }}
        onCanPlay={() => setIsLoading(false)}
        onWaiting={() => setIsLoading(true)}
        onPlaying={() => {
          setIsLoading(false);
          setIsPlaying(true);
        }}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onError={() => {
          setIsLoading(false);
          setIsPlaying(false);
          setHasError(true);
        }}
      />

      {/* Top Row: Cover Icon + Track Name + Actions */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onOpenViewer?.()}
          disabled={!onOpenViewer}
          className={`shrink-0 rounded-xl overflow-hidden flex items-center justify-center bg-gradient-to-br from-[#8B5CF6]/25 via-[#FF6500]/20 to-[#EF4444]/25 border border-white/10 ${
            variant === 'viewer' ? 'w-16 h-16' : 'w-11 h-11'
          } ${onOpenViewer ? 'cursor-pointer hover:opacity-90' : 'cursor-default'}`}
        >
          <FileFormatSvgIcon
            fileName={title || 'audio.mp3'}
            mimeType={mimeType}
            size={variant === 'viewer' ? 44 : 30}
          />
        </button>

        <div className="min-w-0 flex-1">
          <p
            onClick={() => onOpenViewer?.()}
            className={`${
              variant === 'viewer' ? 'text-sm' : 'text-xs'
            } font-bold text-[var(--tami-text-primary)] line-clamp-2 break-words [overflow-wrap:anywhere] leading-snug ${
              onOpenViewer ? 'cursor-pointer hover:text-[var(--tami-accent-text)]' : ''
            }`}
            title={displayTitle}
          >
            {displayTitle}
          </p>
          <p className="text-[11px] text-[var(--tami-text-muted)] truncate mt-0.5 tabular-nums">
            {artist ? `${artist} · ` : ''}
            {fileMeta.label}
            {fileSize ? ` · ${formatFileSize(fileSize)}` : ''}
          </p>
        </div>

        {(onDownload || onForward) && variant === 'bubble' && (
          <div className="flex items-center gap-1 shrink-0">
            {onDownload && (
              <button
                type="button"
                onClick={onDownload}
                disabled={isDownloading}
                title="Tải âm thanh"
                aria-label="Tải âm thanh"
                className="p-1.5 bg-transparent border-0 rounded-none text-[var(--tami-text-secondary)] hover:text-white flex items-center justify-center transition-transform active:scale-90 disabled:opacity-50"
              >
                {isDownloading ? (
                  <TamiGradientSpinner size={14} />
                ) : (
                  <Download strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                )}
              </button>
            )}
            {onForward && (
              <button
                type="button"
                onClick={onForward}
                title="Chuyển tiếp âm thanh"
                aria-label="Chuyển tiếp âm thanh"
                className="p-1.5 bg-transparent border-0 rounded-none text-[var(--tami-text-secondary)] hover:text-white flex items-center justify-center transition-transform active:scale-90"
              >
                <Forward strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {hasError ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-xs">
          <div className="flex items-center gap-2 text-red-300 min-w-0">
            <AlertCircle strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4 shrink-0" />
            <span className="truncate">Không thể phát tệp âm thanh.</span>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-[#FFB300] inline-flex items-center gap-1 shrink-0"
          >
            <RotateCcw strokeWidth={TAMI_ICON_STROKE} className="w-3 h-3" />
            <span>Thử lại</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Play + Seek Bar + Time */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              className="p-1.5 bg-transparent border-0 rounded-none text-[#F4F6FB] hover:text-[#FFB300] flex items-center justify-center shrink-0 transition-transform active:scale-90"
            >
              {isLoading && !isPlaying ? (
                <TamiGradientSpinner size={18} />
              ) : isPlaying ? (
                <Pause
                  strokeWidth={TAMI_ICON_STROKE}
                  className={variant === 'viewer' ? 'w-6 h-6 fill-current' : 'w-5 h-5 fill-current'}
                />
              ) : (
                <Play
                  strokeWidth={TAMI_ICON_STROKE}
                  className={variant === 'viewer' ? 'w-6 h-6 fill-current' : 'w-5 h-5 fill-current'}
                />
              )}
            </button>

            <div className="flex-1 min-w-0 space-y-1">
              <div className="relative h-4 flex items-center">
                <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden relative">
                  <div
                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#FF1600] via-[#FF6500] to-[#FFB300] rounded-full"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration || 100}
                  step={0.1}
                  value={Math.min(currentTime, effectiveDuration || 100)}
                  onChange={handleSeek}
                  aria-label="Tua tiến độ âm thanh"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-semibold text-[var(--tami-text-muted)] tabular-nums">
                <span>{formatAudioTime(currentTime)}</span>
                <span>{formatAudioTime(effectiveDuration)}</span>
              </div>
            </div>
          </div>

          {/* Volume & Loop Controls */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                className="p-1.5 bg-transparent border-0 rounded-none text-[var(--tami-text-secondary)] hover:text-white flex items-center justify-center"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                ) : (
                  <Volume2 strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={handleVolumeChange}
                aria-label="Âm lượng"
                className="w-20 sm:w-24 accent-[#FF6500] cursor-pointer h-1"
              />
            </div>

            <button
              type="button"
              onClick={toggleLoop}
              aria-label={isLooping ? 'Tắt lặp lại' : 'Bật lặp lại'}
              title={isLooping ? 'Đang bật lặp lại' : 'Lặp lại bản nhạc'}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                isLooping
                  ? 'bg-[#FF6500]/25 text-[#FFB300] border border-[#FF6500]/45'
                  : 'bg-white/5 hover:bg-white/15 text-[var(--tami-text-muted)]'
              }`}
            >
              <Repeat strokeWidth={TAMI_ICON_STROKE} className="w-3 h-3" />
              <span>Lặp lại</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
