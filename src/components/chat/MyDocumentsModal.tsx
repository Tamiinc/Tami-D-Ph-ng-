import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Film,
  FolderOpen,
  Forward,
  Image as ImageIcon,
  Link as LinkIcon,
  Lock,
  Play,
  Search,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { SmartImage } from '@/src/components/ui/SmartImage';
import { TamiGradientSpinner } from '@/src/components/ui/TamiGradientSpinner';
import { TAMI_ICON_STROKE } from '@/src/components/ui/TamiIcons';
import { FileFormatSvgIcon } from '@/src/components/chat/FileFormatSvgIcon';
import {
  downloadAuthorizedChatFile,
  fetchAuthorizedChatMediaUrl,
  formatFileSize,
  getFileCategoryMeta,
} from '@/src/lib/firebase/storageService';
import type { ChatMessage } from '@/src/types/tami';

interface MyDocumentsModalProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  conversationId: string;
  onPreviewMessage?: (msg: ChatMessage, resolvedUrl?: string) => void;
  onForwardMessage?: (msg: ChatMessage) => void;
  getDecryptKey?: () => Promise<CryptoKey | null>;
}

type DocTab = 'all' | 'photos' | 'videos' | 'files' | 'links' | 'text';

function formatDurationBadge(sec?: number): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isPreviewableDocument(fileName?: string | null, mimeType?: string | null): boolean {
  const meta = getFileCategoryMeta(fileName, mimeType);
  return (
    meta.category === 'pdf' ||
    meta.category === 'word' ||
    meta.category === 'sheet' ||
    meta.category === 'slide' ||
    meta.category === 'archive' ||
    meta.category === 'text' ||
    meta.category === 'csv' ||
    meta.category === 'image' ||
    meta.category === 'video' ||
    meta.category === 'audio'
  );
}

function AuthorizedMediaThumb({
  msg,
  conversationId,
  isVideo,
}: {
  msg: ChatMessage;
  conversationId: string;
  isVideo: boolean;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => {
    if (msg.isEncrypted) return null;
    if (msg.mediaDeliveryType === 'authenticated' || msg.mediaUrl?.includes('/authenticated/')) {
      return null;
    }
    return isVideo ? null : msg.mediaUrl || null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (msg.isEncrypted || !msg.mediaUrl) return;
    const needsSigned =
      !conversationId.startsWith('conv-') &&
      (msg.mediaDeliveryType === 'authenticated' || msg.mediaUrl.includes('/authenticated/'));

    if (!needsSigned && !isVideo) {
      setThumbUrl(msg.mediaUrl);
      return;
    }

    if (needsSigned) {
      fetchAuthorizedChatMediaUrl({
        conversationId,
        messageId: msg.id,
      })
        .then((res) => {
          if (!active) return;
          if (isVideo) {
            setThumbUrl(res.thumbnailUrl || null);
          } else {
            setThumbUrl(res.url);
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    }
    return () => {
      active = false;
    };
  }, [conversationId, msg.id, msg.mediaUrl, msg.mediaDeliveryType, msg.isEncrypted, isVideo]);

  if (msg.isEncrypted) {
    return (
      <div className="w-12 h-12 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
        <Lock strokeWidth={TAMI_ICON_STROKE} className="w-5 h-5" />
      </div>
    );
  }

  if (isVideo) {
    return (
      <div className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-black/50 flex items-center justify-center">
        {thumbUrl && !failed ? (
          <img
            src={thumbUrl}
            alt={msg.mediaName || 'Video'}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <Film strokeWidth={TAMI_ICON_STROKE} className="w-5 h-5 text-white/80" />
        )}
        <span className="absolute inset-0 bg-black/25 flex items-center justify-center">
          <Play className="w-4 h-4 text-white fill-white" />
        </span>
      </div>
    );
  }

  if (!thumbUrl || failed) {
    return (
      <div className="w-12 h-12 rounded-xl bg-purple-500/15 text-purple-300 flex items-center justify-center shrink-0">
        <ImageIcon strokeWidth={TAMI_ICON_STROKE} className="w-5 h-5" />
      </div>
    );
  }

  return (
    <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-black/15">
      <SmartImage src={thumbUrl} alt={msg.mediaName || 'Hình ảnh'} className="w-full h-full object-cover" />
    </div>
  );
}

export function MyDocumentsModal({
  open,
  onClose,
  messages,
  conversationId,
  onPreviewMessage,
  onForwardMessage,
  getDecryptKey,
}: MyDocumentsModalProps) {
  const [tab, setTab] = useState<DocTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const items = useMemo(() => {
    const list: Array<{
      id: string;
      type: 'photo' | 'video' | 'file' | 'link' | 'text';
      title: string;
      subtitle: string;
      url?: string;
      size?: number;
      mimeType?: string;
      createdAt: string;
      msg: ChatMessage;
    }> = [];

    for (const m of messages) {
      if (m.isDeleted) continue;

      if (m.mediaUrl && (m.mediaType === 'image' || Boolean(m.mediaMimeType?.startsWith('image/')))) {
        list.push({
          id: `item-${m.id}-img`,
          type: 'photo',
          title: m.mediaName || 'Hình ảnh',
          subtitle: `${m.mediaSize ? `${formatFileSize(m.mediaSize)} · ` : ''}${m.createdAt}`,
          url: m.mediaUrl,
          size: m.mediaSize,
          mimeType: m.mediaMimeType,
          createdAt: m.createdAt,
          msg: m,
        });
      } else if (m.mediaUrl && (m.mediaType === 'video' || Boolean(m.mediaMimeType?.startsWith('video/')))) {
        const dur = formatDurationBadge(m.audioDuration || m.mediaDuration);
        const parts = [
          dur ? dur : null,
          m.mediaSize ? formatFileSize(m.mediaSize) : null,
          m.createdAt,
        ].filter(Boolean);
        list.push({
          id: `item-${m.id}-vid`,
          type: 'video',
          title: m.mediaName || 'Video',
          subtitle: parts.join(' · '),
          url: m.mediaUrl,
          size: m.mediaSize,
          mimeType: m.mediaMimeType,
          createdAt: m.createdAt,
          msg: m,
        });
      } else if (m.mediaUrl && m.mediaType !== 'sticker') {
        const meta = getFileCategoryMeta(m.mediaName, m.mediaMimeType);
        const parts = [
          meta.label,
          m.mediaSize ? formatFileSize(m.mediaSize) : null,
          m.createdAt,
        ].filter(Boolean);
        list.push({
          id: `item-${m.id}-file`,
          type: 'file',
          title: m.mediaName || 'Tệp đính kèm',
          subtitle: parts.join(' · '),
          url: m.mediaUrl,
          size: m.mediaSize,
          mimeType: m.mediaMimeType,
          createdAt: m.createdAt,
          msg: m,
        });
      }

      const urlRegex = /(https?:\/\/[^\s]+)/g;
      const foundUrls = m.content ? m.content.match(urlRegex) : null;
      if (foundUrls) {
        for (const u of foundUrls) {
          list.push({
            id: `item-${m.id}-link-${u}`,
            type: 'link',
            title: u,
            subtitle: m.createdAt,
            url: u,
            createdAt: m.createdAt,
            msg: m,
          });
        }
      }

      if (m.content && !foundUrls && !m.mediaUrl) {
        list.push({
          id: `item-${m.id}-txt`,
          type: 'text',
          title: m.content.slice(0, 120),
          subtitle: m.createdAt,
          createdAt: m.createdAt,
          msg: m,
        });
      }
    }

    const filtered = list.filter((item) => {
      if (tab === 'photos' && item.type !== 'photo') return false;
      if (tab === 'videos' && item.type !== 'video') return false;
      if (tab === 'files' && item.type !== 'file') return false;
      if (tab === 'links' && item.type !== 'link') return false;
      if (tab === 'text' && item.type !== 'text') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q);
      }
      return true;
    });

    return filtered.reverse();
  }, [messages, tab, searchQuery]);

  const handleDownloadItem = async (itemId: string, msg: ChatMessage, title: string, mimeType?: string) => {
    if (downloadingId) return;
    setDownloadError(null);
    setDownloadingId(itemId);
    try {
      const key = msg.isEncrypted && msg.mediaIv && getDecryptKey ? await getDecryptKey() : null;
      await downloadAuthorizedChatFile({
        conversationId,
        messageId: msg.id,
        fileName: title,
        mimeType,
        isEncrypted: msg.isEncrypted,
        mediaIv: msg.mediaIv,
        decryptKey: key,
      });
    } catch (err: any) {
      setDownloadError(err?.message || 'Không thể tải tệp xuống.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Kho tệp, Ảnh & Video đã chia sẻ" maxWidthClass="max-w-3xl">
      <div className="space-y-4">
        <div className="space-y-3">
          <div className="relative">
            <Search
              strokeWidth={TAMI_ICON_STROKE}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--tami-text-muted)]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm video, tệp, ảnh, liên kết..."
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] placeholder-[var(--tami-text-muted)] focus:outline-none focus:border-[#FF6500]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: 'all' as DocTab, label: 'Tất cả' },
              { id: 'photos' as DocTab, label: 'Ảnh' },
              { id: 'videos' as DocTab, label: 'Video' },
              { id: 'files' as DocTab, label: 'File' },
              { id: 'links' as DocTab, label: 'Link' },
              { id: 'text' as DocTab, label: 'Văn bản' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  tab === t.id
                    ? 'tami-accent-gradient text-white shadow-sm'
                    : 'tami-glass-subtle text-[var(--tami-text-secondary)] hover:text-[var(--tami-text-primary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {downloadError && (
          <p className="text-xs font-semibold text-red-400 px-1">{downloadError}</p>
        )}

        <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
          {items.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl tami-glass-subtle flex items-center justify-center mx-auto text-[var(--tami-text-muted)]">
                <FolderOpen strokeWidth={TAMI_ICON_STROKE} className="w-6 h-6" />
              </div>
              <p className="text-xs text-[var(--tami-text-muted)]">Không tìm thấy nội dung chia sẻ nào.</p>
            </div>
          ) : (
            items.map((item) => {
              const meta = getFileCategoryMeta(item.title, item.mimeType);
              const canPreview =
                Boolean(onPreviewMessage) &&
                (item.type === 'photo' ||
                  item.type === 'video' ||
                  (item.type === 'file' && isPreviewableDocument(item.title, item.mimeType)));
              const isMedia = item.type === 'photo' || item.type === 'video' || item.type === 'file';
              const isSafeExternalLink =
                item.type === 'link' &&
                Boolean(item.url && (item.url.startsWith('https://') || item.url.startsWith('http://')));

              return (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl tami-glass border border-[var(--tami-glass-border)] flex items-center justify-between gap-3 hover:bg-[var(--tami-glass-subtle)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {item.type === 'photo' || item.type === 'video' ? (
                      <AuthorizedMediaThumb
                        msg={item.msg}
                        conversationId={conversationId}
                        isVideo={item.type === 'video'}
                      />
                    ) : item.type === 'file' ? (
                      <FileFormatSvgIcon
                        fileName={item.title}
                        mimeType={item.mimeType}
                        size={40}
                      />
                    ) : item.type === 'link' ? (
                      <div className="w-12 h-12 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                        <LinkIcon strokeWidth={TAMI_ICON_STROKE} className="w-5 h-5" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
                        <FileText strokeWidth={TAMI_ICON_STROKE} className="w-5 h-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p
                        className="text-xs font-bold text-[var(--tami-text-primary)] line-clamp-2 break-words [overflow-wrap:anywhere]"
                        title={item.title}
                      >
                        {item.title}
                      </p>
                      <p className="text-[10px] text-[var(--tami-text-muted)] truncate mt-0.5">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {canPreview && (
                      <button
                        type="button"
                        onClick={() => onPreviewMessage?.(item.msg)}
                        title={item.type === 'video' ? 'Phát video' : 'Xem trước'}
                        aria-label={item.type === 'video' ? 'Phát video' : 'Xem trước'}
                        className="w-9 h-9 rounded-xl tami-glass-subtle text-[var(--tami-text-primary)] hover:text-[#FF6500] flex items-center justify-center"
                      >
                        {item.type === 'video' ? (
                          <Play strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                        ) : (
                          <Eye strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    {isMedia && !conversationId.startsWith('conv-') && (
                      <button
                        type="button"
                        disabled={downloadingId === item.id}
                        onClick={() =>
                          void handleDownloadItem(item.id, item.msg, item.title, item.mimeType)
                        }
                        title="Tải xuống"
                        aria-label="Tải xuống"
                        className="w-9 h-9 rounded-xl tami-glass-subtle text-[var(--tami-text-primary)] hover:text-[#FF6500] flex items-center justify-center disabled:opacity-50"
                      >
                        {downloadingId === item.id ? (
                          <TamiGradientSpinner size={15} />
                        ) : (
                          <Download strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    {onForwardMessage && !item.msg.id.startsWith('temp-') && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onForwardMessage(item.msg);
                        }}
                        title="Chuyển tiếp"
                        aria-label="Chuyển tiếp"
                        className="w-9 h-9 rounded-xl tami-glass-subtle text-[var(--tami-text-primary)] hover:text-[#FF6500] flex items-center justify-center"
                      >
                        <Forward strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                      </button>
                    )}

                    {isSafeExternalLink && item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Mở liên kết"
                        aria-label="Mở liên kết"
                        className="w-9 h-9 rounded-xl tami-glass-subtle text-[var(--tami-text-primary)] hover:text-[#FF6500] flex items-center justify-center"
                      >
                        <ExternalLink strokeWidth={TAMI_ICON_STROKE} className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
