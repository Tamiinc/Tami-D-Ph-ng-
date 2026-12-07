import React, { useRef, useState, useEffect } from 'react';
import {
  MapPin,
  Clock,
  Type,
  FileText,
  User,
  ShoppingBag,
  Smile,
  Palette,
  X,
  Check,
  RotateCcw,
  RotateCw,
  Trash2,
  Send,
  Search,
} from 'lucide-react';
import { Modal } from '@/src/components/ui/Modal';
import { GradientButton } from '@/src/components/ui/GradientButton';
import { TAMI_ICON_STROKE } from '@/src/components/ui/TamiIcons';

export type UtilityModalType =
  | 'location'
  | 'reminder'
  | 'font'
  | 'gif'
  | 'drawing'
  | 'contact'
  | 'product'
  | null;

interface ChatUtilityModalProps {
  type: UtilityModalType;
  onClose: () => void;
  onSendLocation: (loc: { lat: number; lng: number; address: string; title?: string }) => void;
  onSendReminder: (rem: { title: string; remindAtMs: number; repeatMode: string }) => void;
  onSendFontText: (text: string, fontStyle: string) => void;
  onSendGif: (url: string, name: string) => void;
  onSendDrawing: (blob: Blob) => void;
  onSendContact: (contact: { name: string; username: string; email?: string }) => void;
  onSendProduct: (product: { title: string; price: string; description?: string }) => void;
  currentUser: { name: string; username: string; email?: string };
}

const SAMPLE_GIFS = [
  { id: 'g1', name: 'Hi Hello', url: 'https://media.giphy.com/media/3oKIPnAiaMCws8nOsE/giphy.gif' },
  { id: 'g2', name: 'Happy Dance', url: 'https://media.giphy.com/media/l0HlRnAWXxn0MhOBK/giphy.gif' },
  { id: 'g3', name: 'Thumbs Up', url: 'https://media.giphy.com/media/26BRv0ThflsHCqDrG/giphy.gif' },
  { id: 'g4', name: 'Cat Love', url: 'https://media.giphy.com/media/MDJ9IbxxvDUQM/giphy.gif' },
  { id: 'g5', name: 'OK Cool', url: 'https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif' },
  { id: 'g6', name: 'Welcome', url: 'https://media.giphy.com/media/xT9IgG50Fb7Mi0prBC/giphy.gif' },
];

const FONT_STYLES = [
  { id: 'default', name: 'Mặc định (Default)', className: 'font-sans' },
  { id: 'Hello', name: 'Hello Script', className: 'font-serif italic' },
  { id: 'Young', name: 'Young Bold', className: 'font-bold tracking-wide' },
  { id: 'School', name: 'School Cursive', className: 'font-mono' },
  { id: 'Pangolin', name: 'Pangolin Casual', className: 'tracking-wider' },
  { id: 'Pixel', name: 'Pixel Retro', className: 'font-mono uppercase tracking-widest' },
  { id: 'Vintage', name: 'Vintage Serif', className: 'font-serif tracking-widest' },
  { id: 'Terminal', name: 'Terminal Code', className: 'font-mono text-emerald-400' },
  { id: 'Notes', name: 'Handwritten Notes', className: 'italic font-serif' },
  { id: 'Elegant', name: 'Elegant Luxury', className: 'font-serif tracking-widest uppercase' },
];

const MOCK_NEARBY_LOCATIONS = [
  { title: 'Vị trí hiện tại của bạn', address: 'Chính xác đến 100m', lat: 10.7769, lng: 106.7009 },
  { title: 'Đại Lý Gas Tiến Ngọc', address: 'QL14, Minh Thăng, Chơn Thành, Bình Phước', lat: 11.4512, lng: 106.8214 },
  { title: 'Honda Đường Minh', address: 'GP67+QMP, QL14, Minh Thăng, Chơn Thành', lat: 11.4532, lng: 106.8241 },
  { title: 'Quầy Thuốc Tây Minh Thắng', address: 'GP67+F9C, QL14, Minh Thăng, Chơn Thành', lat: 11.4545, lng: 106.8260 },
  { title: 'Đại Lý Gas Quang Vinh', address: 'GP67+WP5, QL14, Minh Thăng, Chơn Thành', lat: 11.4578, lng: 106.8290 },
];

export function ChatUtilityModal({
  type,
  onClose,
  onSendLocation,
  onSendReminder,
  onSendFontText,
  onSendGif,
  onSendDrawing,
  onSendContact,
  onSendProduct,
  currentUser,
}: ChatUtilityModalProps) {
  // Location state
  const [selectedLoc, setSelectedLoc] = useState(MOCK_NEARBY_LOCATIONS[0]);

  // Reminder state
  const [remTitle, setRemTitle] = useState('');
  const [remTime, setRemTime] = useState('06:25');
  const [remRepeat, setRemRepeat] = useState('Hàng tuần');
  const [repeatModalOpen, setRepeatModalOpen] = useState(false);

  // Font state
  const [fontText, setFontText] = useState('');
  const [selectedFont, setSelectedFont] = useState('Hello');

  // GIF state
  const [gifSearch, setGifSearch] = useState('');

  // Contact state
  const [contactName, setContactName] = useState(currentUser.name);
  const [contactUsername, setContactUsername] = useState(currentUser.username);
  const [contactEmail, setContactEmail] = useState(currentUser.email || '');

  // Product state
  const [productTitle, setProductTitle] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [productDesc, setProductDesc] = useState('');

  // Drawing state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawingColor, setDrawingColor] = useState('#FFB300');
  const [brushSize, setBrushSize] = useState(3);
  const [isDrawing, setIsDrawing] = useState(false);
  const [undoStack, setUndoStack] = useState<ImageData[]>([]);

  useEffect(() => {
    if (type === 'drawing' && canvasRef.current) {
      const canvas = canvasRef.current;
      canvas.width = canvas.parentElement?.clientWidth || 360;
      canvas.height = 300;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#111318';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [type]);

  if (!type) return null;

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    setIsDrawing(true);
    setUndoStack((prev) => [...prev.slice(-10), ctx.getImageData(0, 0, canvas.width, canvas.height)]);
    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = drawingColor;
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDraw = () => {
    setIsDrawing(false);
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    if (!canvas || undoStack.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const last = undoStack[undoStack.length - 1];
    ctx.putImageData(last, 0, 0);
    setUndoStack((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#111318';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };

  return (
    <Modal
      open={Boolean(type)}
      onClose={onClose}
      title={
        type === 'location'
          ? 'Vị trí'
          : type === 'reminder'
            ? 'Thêm nhắc hẹn'
            : type === 'font'
              ? 'Tin nhắn định dạng / Kiểu chữ'
              : type === 'gif'
                ? 'Tìm GIF'
                : type === 'drawing'
                  ? 'Vẽ hình'
                  : type === 'contact'
                    ? 'Chia sẻ danh thiếp'
                    : 'Chia sẻ sản phẩm'
      }
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* 1. Location */}
        {type === 'location' && (
          <div className="space-y-3">
            <div className="w-full h-48 rounded-2xl bg-black/25 relative overflow-hidden flex items-center justify-center border border-[var(--tami-glass-border)]">
              <div className="absolute inset-0 bg-[radial-gradient(#333_1px,transparent_1px)] [background-size:16px_16px] opacity-40" />
              <div className="flex flex-col items-center gap-1.5 relative z-10 text-center px-4">
                <span className="w-10 h-10 rounded-full bg-[#FF6500] text-white flex items-center justify-center shadow-lg animate-bounce">
                  <MapPin className="w-5 h-5" />
                </span>
                <p className="text-xs font-bold text-[var(--tami-text-primary)]">{selectedLoc.title}</p>
                <p className="text-[10px] text-[var(--tami-text-muted)]">{selectedLoc.address}</p>
              </div>
            </div>

            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {MOCK_NEARBY_LOCATIONS.map((loc, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedLoc(loc)}
                  className={`w-full p-3 rounded-2xl text-left flex items-center gap-3 transition-all ${
                    selectedLoc.title === loc.title
                      ? 'tami-glass border border-[#FF6500]/50 shadow-sm'
                      : 'tami-glass-subtle hover:bg-[var(--tami-glass)]'
                  }`}
                >
                  <MapPin className={`w-4 h-4 shrink-0 ${selectedLoc.title === loc.title ? 'text-[#FF6500]' : 'text-[var(--tami-text-muted)]'}`} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--tami-text-primary)] truncate">{loc.title}</p>
                    <p className="text-[10px] text-[var(--tami-text-muted)] truncate">{loc.address}</p>
                  </div>
                </button>
              ))}
            </div>

            <GradientButton
              fullWidth
              onClick={() => {
                onSendLocation({
                  lat: selectedLoc.lat,
                  lng: selectedLoc.lng,
                  address: selectedLoc.address,
                  title: selectedLoc.title,
                });
                onClose();
              }}
            >
              Gửi vị trí này
            </GradientButton>
          </div>
        )}

        {/* 2. Reminder */}
        {type === 'reminder' && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Tiêu đề nhắc hẹn</label>
              <input
                type="text"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Nhập tiêu đề để nhắc hẹn..."
                className="w-full px-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Thời gian</label>
                <input
                  type="time"
                  value={remTime}
                  onChange={(e) => setRemTime(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Lặp lại</label>
                <button
                  type="button"
                  onClick={() => setRepeatModalOpen(true)}
                  className="w-full px-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs font-bold text-[var(--tami-text-primary)] text-left flex items-center justify-between"
                >
                  <span>{remRepeat}</span>
                  <Clock className="w-3.5 h-3.5 text-[var(--tami-text-muted)]" />
                </button>
              </div>
            </div>

            {repeatModalOpen && (
              <div className="p-3 rounded-2xl tami-glass-subtle border border-[var(--tami-glass-border)] space-y-1">
                {['Không lặp', 'Hàng ngày', 'Hàng tuần', 'Hàng tháng', 'Hàng năm'].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setRemRepeat(opt);
                      setRepeatModalOpen(false);
                    }}
                    className="w-full p-2 rounded-xl text-xs font-bold text-left hover:bg-[var(--tami-glass)] text-[var(--tami-text-primary)] flex items-center justify-between"
                  >
                    <span>{opt}</span>
                    {remRepeat === opt && <Check className="w-3.5 h-3.5 text-[#FF6500]" />}
                  </button>
                ))}
              </div>
            )}

            <GradientButton
              fullWidth
              disabled={!remTitle.trim()}
              onClick={() => {
                const [h, m] = remTime.split(':').map(Number);
                const d = new Date();
                d.setHours(h || 9, m || 0, 0, 0);
                if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                onSendReminder({
                  title: remTitle.trim(),
                  remindAtMs: d.getTime(),
                  repeatMode: remRepeat,
                });
                onClose();
              }}
            >
              Tạo và gửi nhắc hẹn
            </GradientButton>
          </div>
        )}

        {/* 3. Font Style Text */}
        {type === 'font' && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Nội dung văn bản</label>
              <textarea
                rows={3}
                value={fontText}
                onChange={(e) => setFontText(e.target.value)}
                placeholder="Nhập nội dung tin nhắn định dạng..."
                className="w-full p-3 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-[var(--tami-text-secondary)] block">Chọn kiểu chữ / định dạng</label>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {FONT_STYLES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFont(f.id)}
                    className={`p-3 rounded-2xl text-left border transition-all ${
                      selectedFont === f.id
                        ? 'tami-glass border-[#FF6500] shadow-sm'
                        : 'tami-glass-subtle border-[var(--tami-glass-border)] hover:bg-[var(--tami-glass)]'
                    }`}
                  >
                    <p className={`text-xs font-bold text-[var(--tami-text-primary)] ${f.className}`}>
                      {fontText.trim() || 'Xin chào Tami Chat'}
                    </p>
                    <p className="text-[10px] text-[var(--tami-text-muted)] mt-1">{f.name}</p>
                  </button>
                ))}
              </div>
            </div>

            <GradientButton
              fullWidth
              disabled={!fontText.trim()}
              onClick={() => {
                onSendFontText(fontText.trim(), selectedFont);
                onClose();
              }}
            >
              Gửi tin nhắn định dạng
            </GradientButton>
          </div>
        )}

        {/* 4. GIF Picker */}
        {type === 'gif' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--tami-text-muted)]" />
              <input
                type="text"
                value={gifSearch}
                onChange={(e) => setGifSearch(e.target.value)}
                placeholder="Tìm kiếm GIF (hi, happy, ok...)"
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {SAMPLE_GIFS.filter((g) => g.name.toLowerCase().includes(gifSearch.toLowerCase())).map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  onClick={() => {
                    onSendGif(gif.url, gif.name);
                    onClose();
                  }}
                  className="rounded-2xl overflow-hidden tami-glass border border-[var(--tami-glass-border)] group hover:border-[#FF6500] transition-all"
                >
                  <img src={gif.url} alt={gif.name} className="w-full h-28 object-cover group-hover:scale-105 transition-transform" />
                  <p className="p-2 text-xs font-bold text-center text-[var(--tami-text-primary)]">{gif.name}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 5. Drawing Pad */}
        {type === 'drawing' && (
          <div className="space-y-3">
            <div className="rounded-2xl overflow-hidden border border-[var(--tami-glass-border)] bg-[#111318]">
              <canvas
                ref={canvasRef}
                onMouseDown={startDraw}
                onMouseMove={draw}
                onMouseUp={stopDraw}
                onMouseLeave={stopDraw}
                onTouchStart={startDraw}
                onTouchMove={draw}
                onTouchEnd={stopDraw}
                className="w-full cursor-crosshair touch-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {['#FFB300', '#FF6500', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDrawingColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-6 h-6 rounded-full border-2 ${drawingColor === c ? 'border-white scale-110 shadow-md' : 'border-transparent'}`}
                  />
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button type="button" onClick={handleUndo} title="Hoàn tác" className="p-2 rounded-xl tami-glass-subtle text-[var(--tami-text-primary)]">
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button type="button" onClick={handleClear} title="Xóa tất cả" className="p-2 rounded-xl tami-glass-subtle text-red-400">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <GradientButton
              fullWidth
              onClick={() => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                canvas.toBlob((blob) => {
                  if (blob) {
                    onSendDrawing(blob);
                    onClose();
                  }
                }, 'image/png');
              }}
            >
              Gửi hình vẽ
            </GradientButton>
          </div>
        )}

        {/* 6. Contact Card */}
        {type === 'contact' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl tami-glass border border-[var(--tami-glass-border)] space-y-3 text-center">
              <div className="w-16 h-16 rounded-full tami-accent-gradient text-white flex items-center justify-center text-xl font-bold mx-auto shadow-md">
                {contactName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <h3 className="text-sm font-bold text-[var(--tami-text-primary)]">{contactName}</h3>
                <p className="text-xs text-[var(--tami-text-muted)]">@{contactUsername}</p>
              </div>
            </div>

            <GradientButton
              fullWidth
              onClick={() => {
                onSendContact({
                  name: contactName,
                  username: contactUsername,
                  email: contactEmail,
                });
                onClose();
              }}
            >
              Chia sẻ danh thiếp này
            </GradientButton>
          </div>
        )}

        {/* 7. Product Card */}
        {type === 'product' && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Tên sản phẩm</label>
              <input
                type="text"
                value={productTitle}
                onChange={(e) => setProductTitle(e.target.value)}
                placeholder="VD: Áo khoác da cao cấp..."
                className="w-full px-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Giá sản phẩm</label>
              <input
                type="text"
                value={productPrice}
                onChange={(e) => setProductPrice(e.target.value)}
                placeholder="VD: 550.000 đ"
                className="w-full px-4 py-2.5 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-[var(--tami-text-secondary)] block mb-1">Mô tả chi tiết</label>
              <textarea
                rows={2}
                value={productDesc}
                onChange={(e) => setProductDesc(e.target.value)}
                placeholder="Mô tả sản phẩm..."
                className="w-full p-3 rounded-2xl tami-glass border border-[var(--tami-glass-border)] text-xs text-[var(--tami-text-primary)] focus:outline-none focus:border-[#FF6500]"
              />
            </div>

            <GradientButton
              fullWidth
              disabled={!productTitle.trim() || !productPrice.trim()}
              onClick={() => {
                onSendProduct({
                  title: productTitle.trim(),
                  price: productPrice.trim(),
                  description: productDesc.trim(),
                });
                onClose();
              }}
            >
              Gửi sản phẩm
            </GradientButton>
          </div>
        )}
      </div>
    </Modal>
  );
}
