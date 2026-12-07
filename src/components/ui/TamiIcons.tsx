import React, { useId } from 'react';
import {
  AlertCircle,
  Bell,
  Bookmark,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Crop,
  Download,
  Edit3,
  FileText,
  Globe,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  Pause,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Play,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Smile,
  Sparkles,
  Square,
  Sticker,
  Trash2,
  UploadCloud,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  Video,
  Wallpaper,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PostPrivacy, VerificationType } from '@/src/types/tami';

/**
 * Unified Tami Chat SVG Icon System
 * Consistent stroke width (1.85), crisp geometric Lucide primitives, and subtle interactive micro-motion.
 */
export const TAMI_ICON_STROKE = 1.85;

export const TamiSvg = {
  User: UserRound,
  UserAdd: UserPlus,
  UserFollowing: UserCheck,
  Group: Users,
  Message: MessageSquare,
  Call: Phone,
  CallActive: PhoneCall,
  CallIncoming: PhoneIncoming,
  CallOutgoing: PhoneOutgoing,
  CallMissed: PhoneMissed,
  Video,
  Image: ImageIcon,
  ImageAdd: ImagePlus,
  Wallpaper,
  File: FileText,
  Attachment: Paperclip,
  Upload: UploadCloud,
  Download,
  Settings,
  Notification: Bell,
  Mic,
  Send,
  Heart,
  Bookmark,
  Share: Share2,
  Reply,
  Edit: Edit3,
  Delete: Trash2,
  Search,
  Plus,
  Close: X,
  Crop,
  Camera,
  ZoomIn,
  ZoomOut,
  Rotate: RotateCcw,
  Play,
  Pause,
  Stop: Square,
  Sticker,
  Emoji: Smile,
  Sparkles,
  Check,
  CheckDouble: CheckCheck,
  Clock,
  Alert: AlertCircle,
  Lock,
  Shield: ShieldCheck,
  Public: Globe,
};

/**
 * Semantic SVG presence badge without arbitrary decorative pulse dots:
 * - Online: crisp emerald ring + glowing solid core SVG
 * - Offline: clean hollow stroke circle SVG
 */
export function PresenceSvgBadge({
  isOnline,
  status,
  size = 12,
  className = '',
}: {
  isOnline: boolean;
  status?: 'online' | 'busy' | 'offline' | 'unknown';
  size?: number;
  className?: string;
}) {
  const effectiveStatus = status ?? (isOnline ? 'online' : 'offline');
  if (effectiveStatus === 'unknown') {
    return null;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-label={
        effectiveStatus === 'online'
          ? 'Trực tuyến'
          : effectiveStatus === 'busy'
            ? 'Đang bận'
            : 'Ngoại tuyến'
      }
      className={`shrink-0 transition-transform duration-150 ${className}`}
    >
      {effectiveStatus === 'online' ? (
        <>
          <circle cx="8" cy="8" r="7" fill="var(--tami-canvas)" />
          <circle cx="8" cy="8" r="5.5" fill="#10b981" />
          <circle cx="6.2" cy="6.2" r="1.5" fill="#a7f3d0" fillOpacity="0.8" />
        </>
      ) : effectiveStatus === 'busy' ? (
        <>
          <circle cx="8" cy="8" r="7" fill="var(--tami-canvas)" />
          <circle cx="8" cy="8" r="5.5" fill="#f59e0b" />
          <rect x="5" y="7.1" width="6" height="1.8" rx="0.9" fill="#fffbeb" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="6.5" fill="var(--tami-canvas)" fillOpacity="0.85" />
          <circle cx="8" cy="8" r="5" stroke="currentColor" strokeWidth="1.8" className="text-[var(--tami-text-muted)]" />
        </>
      )}
    </svg>
  );
}

/**
 * Semantic Post Privacy SVG icon (Public / Followers / Private)
 */
export function PrivacySvgIcon({
  privacy,
  className = 'w-3.5 h-3.5',
}: {
  privacy: PostPrivacy;
  className?: string;
}) {
  if (privacy === 'followers') {
    return <Users strokeWidth={TAMI_ICON_STROKE} className={className} aria-hidden="true" />;
  }
  if (privacy === 'private') {
    return <Lock strokeWidth={TAMI_ICON_STROKE} className={className} aria-hidden="true" />;
  }
  return <Globe strokeWidth={TAMI_ICON_STROKE} className={className} aria-hidden="true" />;
}

/**
 * Custom-designed SVG Outline Call icon for compact navigation & call triggers.
 * Balanced 1.85 stroke with soft rounded corners and active/inactive acoustic arc states.
 */
export function CallOutlineSvgIcon({
  active = false,
  className = 'w-4 h-4',
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 transition-transform duration-200 ${active ? 'scale-[1.03]' : ''} ${className}`}
    >
      <path
        d="M6.4 3.8H9.1C9.68 3.8 10.18 4.2 10.31 4.76L11.02 7.82C11.14 8.33 10.92 8.86 10.48 9.14L8.92 10.14C9.98 12.24 11.76 14.02 13.86 15.08L14.86 13.52C15.14 13.08 15.67 12.86 16.18 12.98L19.24 13.69C19.8 13.82 20.2 14.32 20.2 14.9V17.6C20.2 18.82 19.16 19.77 17.95 19.65C10.95 18.96 5.04 13.05 4.35 6.05C4.23 4.84 5.18 3.8 6.4 3.8Z"
        stroke="currentColor"
        strokeWidth={TAMI_ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={active ? 'currentColor' : 'none'}
        fillOpacity={active ? 0.14 : 0}
      />
      <path
        d="M14.4 5.2C16.65 5.65 18.35 7.35 18.8 9.6"
        stroke="currentColor"
        strokeWidth={TAMI_ICON_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={active ? 1 : 0.78}
      />
      {active && (
        <path
          d="M14.2 8.2C15.05 8.5 15.5 8.95 15.8 9.8"
          stroke="currentColor"
          strokeWidth={TAMI_ICON_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/**
 * Official Tami Verified Gradient Badge (#FF1600 -> #FF6500 -> #FFB300 -> #FFF700)
 * Visually distinguishes Personal verification (starburst seal) vs Business verification (shield seal)
 */
export function VerifiedGradientBadge({
  type = 'personal',
  size = 16,
  className = '',
  businessName,
}: {
  type?: VerificationType;
  size?: number;
  className?: string;
  businessName?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const gradId = `tami-ver-grad-${uid}`;
  const isBusiness = type === 'business';
  const label = isBusiness
    ? `Doanh nghiệp đã xác minh${businessName ? ` · ${businessName}` : ''}`
    : 'Tài khoản cá nhân đã xác minh';

  // Crisp 12-tooth jagged starburst seal (đường viền răng cưa rõ nét)
  const personalStarburstPath =
    'M12 1.25L14.12 3.12L16.92 2.48L17.95 5.15L20.72 5.95L20.38 8.8L22.55 10.75L20.92 13.15L21.88 15.88L19.25 17.08L18.78 19.9L15.92 19.72L14.2 22.02L11.65 20.68L8.95 21.88L7.52 19.38L4.65 19.22L4.48 16.36L2 14.88L3.24 12.28L1.88 9.7L4.25 8.05L4.2 5.18L7.02 4.68L8.38 2.15L11.02 3.05L12 1.25Z';

  // Crisp faceted business jagged seal
  const businessStarburstPath =
    'M12 1.35L14.48 2.96L17.35 2.45L18.45 5.15L21.15 6.25L20.64 9.12L22.45 11.45L20.64 13.78L21.15 16.65L18.45 17.75L17.35 20.45L14.48 19.94L12 21.85L9.52 19.94L6.65 20.45L5.55 17.75L2.85 16.65L3.36 13.78L1.55 11.45L3.36 9.12L2.85 6.25L5.55 5.15L6.65 2.45L9.52 2.96L12 1.35Z';

  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center shrink-0 align-middle drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)] ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF1600" />
            <stop offset="38%" stopColor="#FF6500" />
            <stop offset="76%" stopColor="#FFB300" />
            <stop offset="100%" stopColor="#FFF700" />
          </linearGradient>
        </defs>
        <path
          d={isBusiness ? businessStarburstPath : personalStarburstPath}
          fill={`url(#${gradId})`}
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
        {isBusiness && (
          <circle
            cx="12"
            cy="11.7"
            r="6.2"
            stroke="rgba(255,255,255,0.34)"
            strokeWidth="0.75"
            fill="none"
          />
        )}
        <path
          d="M8.45 11.95L10.8 14.35L15.75 9.25"
          stroke="#FFFFFF"
          strokeWidth="2.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
