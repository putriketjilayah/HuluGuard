import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useAppLocale } from '../i18n/appLocale';

interface ZoomablePhotoViewerProps {
  photos: string[];
  initialIndex?: number;
  title?: string;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

export function ZoomablePhotoViewer({
  photos,
  initialIndex = 0,
  title,
  onClose,
}: ZoomablePhotoViewerProps) {
  const { tr } = useAppLocale();
  const [activeIndex, setActiveIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1))
  );
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [activeIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        setScale((prev) => Math.min(MAX_SCALE, Math.round((prev + 0.5) * 10) / 10));
      } else if (e.key === '-') {
        setScale((prev) => {
          const next = Math.max(MIN_SCALE, Math.round((prev - 0.5) * 10) / 10);
          if (next <= 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        setActiveIndex((prev) => (prev + 1) % photos.length);
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        setActiveIndex((prev) => (prev - 1 + photos.length) % photos.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, photos.length]);

  if (photos.length === 0) return null;

  const zoomIn = () => {
    setScale((prev) => Math.min(MAX_SCALE, Math.round((prev + 0.5) * 10) / 10));
  };

  const zoomOut = () => {
    setScale((prev) => {
      const next = Math.max(MIN_SCALE, Math.round((prev - 0.5) * 10) / 10);
      if (next <= 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const currentUrl = photos[activeIndex] ?? photos[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title ?? tr('Pratinjau Foto Detail', 'Detailed Photo Preview')}
      className="fixed inset-0 z-50 flex flex-col bg-[#0A1911]/92 text-[#F8F9F5] backdrop-blur-xs"
    >
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0F2419]/90 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-[#F8F9F5]">
            {title ?? tr('Pratinjau Foto Bawaan', 'Gear Photo Preview')}
          </p>
          <p className="text-[11px] text-[#C8E3A6]">
            {photos.length > 1
              ? tr(
                  `Foto ${activeIndex + 1} dari ${photos.length} · Geser saat diperbesar`,
                  `Photo ${activeIndex + 1} of ${photos.length} · Drag to pan when zoomed`
                )
              : tr('Gunakan tombol + / - untuk Zoom In / Zoom Out', 'Use + / - to Zoom In / Zoom Out')}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={zoomOut}
            disabled={scale <= MIN_SCALE}
            aria-label={tr('Perkecil foto (Zoom Out)', 'Zoom Out')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20 disabled:opacity-40"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[52px] text-center font-mono text-xs font-bold tabular-nums text-[#C8E3A6]">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={scale >= MAX_SCALE}
            aria-label={tr('Perbesar foto (Zoom In)', 'Zoom In')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20 disabled:opacity-40"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            aria-label={tr('Reset ukuran foto', 'Reset zoom')}
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">1×</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Tutup pratinjau', 'Close preview')}
            className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#C8E3A6] text-[#1B3B2B] hover:bg-[#BAE08F]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Interactive Canvas */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden p-4 select-none"
        onWheel={(e) => {
          if (e.deltaY < 0) zoomIn();
          else zoomOut();
        }}
        onPointerDown={(e) => {
          if (scale <= 1) return;
          setDragOrigin({ x: e.clientX - offset.x, y: e.clientY - offset.y });
        }}
        onPointerMove={(e) => {
          if (!dragOrigin || scale <= 1) return;
          setOffset({
            x: e.clientX - dragOrigin.x,
            y: e.clientY - dragOrigin.y,
          });
        }}
        onPointerUp={() => setDragOrigin(null)}
        onPointerCancel={() => setDragOrigin(null)}
        onDoubleClick={() => {
          if (scale > 1) resetZoom();
          else setScale(2);
        }}
      >
        <img
          src={currentUrl}
          alt={title ?? tr('Foto pendakian diperbesar', 'Zoomed hike photo')}
          referrerPolicy="no-referrer"
          draggable={false}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transition: dragOrigin ? 'none' : 'transform 160ms ease-out',
          }}
          className={`max-h-[78dvh] max-w-full rounded-2xl object-contain shadow-2xl ${
            scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        />

        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev - 1 + photos.length) % photos.length)}
              aria-label={tr('Foto sebelumnya', 'Previous photo')}
              className="absolute left-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev + 1) % photos.length)}
              aria-label={tr('Foto berikutnya', 'Next photo')}
              className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Bottom Thumbnail Strip for Multi-Photo */}
      {photos.length > 1 && (
        <footer className="flex items-center justify-center gap-2 border-t border-white/10 bg-[#0F2419]/90 px-4 py-2.5 overflow-x-auto">
          {photos.map((url, idx) => (
            <button
              key={`${idx}-${url.slice(0, 18)}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                idx === activeIndex ? 'border-[#C8E3A6] scale-105' : 'border-transparent opacity-60'
              }`}
            >
              <img src={url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </footer>
      )}
    </div>
  );
}
