import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Image as ImageIcon, RefreshCw, Zap, ZapOff } from 'lucide-react';
import { compressImageFile } from '../utils/imageCapture';

interface HikerCameraModalProps {
  stageLabel: string; // e.g. 'Sebelum mendaki' or 'Sampah turun'
  subtitle?: string;
  onCaptureDataUrl: (dataUrl: string, infoLabel: string) => void;
  onClose: () => void;
}

export function HikerCameraModal({
  stageLabel,
  subtitle = 'Sebelum mendaki',
  onCaptureDataUrl,
  onClose,
}: HikerCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraFallbackRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [flashEnabled, setFlashEnabled] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraUnavailable, setCameraUnavailable] = useState(false);

  useEffect(() => {
    let active = true;

    const startStream = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (active) setCameraUnavailable(true);
        return;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
        setCameraUnavailable(false);
      } catch {
        if (active) {
          setCameraReady(false);
          setCameraUnavailable(true);
        }
      }
    };

    void startStream();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [facingMode]);

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 896, 0.72);
      onCaptureDataUrl(
        compressed.dataUrl,
        `${compressed.width}×${compressed.height}px · ${(compressed.sizeBytes / 1024).toFixed(0)} KB`
      );
    } catch {
      onClose();
    }
  };

  const handleShutterClick = () => {
    const video = videoRef.current;
    if (cameraReady && video && video.videoWidth > 0 && video.videoHeight > 0) {
      const maxEdge = 896;
      const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(1, Math.round(video.videoWidth * scale));
      const h = Math.max(1, Math.round(video.videoHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        onCaptureDataUrl(dataUrl, `${w}×${h}px · Kamera Langsung`);
        return;
      }
    }

    // Seamless fallback to device camera / photo picker if stream unavailable (desktop/headless)
    nativeCameraFallbackRef.current?.click();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#EDF1EA] sm:py-4">
      <div className="mx-auto flex h-full w-full max-w-[440px] flex-col justify-between bg-[#F8F9F5] px-4 py-4 sm:rounded-3xl sm:border sm:border-[#DCE3D6] sm:shadow-md">
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleFilePicked(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={nativeCameraFallbackRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleFilePicked(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Header */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Kembali"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE3D6] bg-white text-[#1B3B2B] hover:bg-[#E8F0E4]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div>
            <p className="text-base font-bold text-[#1B3B2B]">Foto barang</p>
            <p className="text-xs text-[#5C6F63]">{subtitle}</p>
          </div>
        </div>

        {/* Dark Forest Green Viewfinder with 3x3 Grid & 1x Pill (Exact Screen 4 Reference) */}
        <div className="relative my-3 flex-1 overflow-hidden rounded-3xl bg-[#1B3B2B] p-4 shadow-sm">
          {cameraReady && !cameraUnavailable && (
            <video
              ref={videoRef}
              playsInline
              muted
              className="absolute inset-0 h-full w-full object-cover opacity-90"
            />
          )}

          {/* Top Bar inside Viewfinder */}
          <div className="relative z-10 flex items-center justify-between">
            <span className="rounded-full bg-[#C8E3A6] px-3 py-1 text-xs font-bold text-[#1B3B2B]">
              {stageLabel}
            </span>

            <button
              type="button"
              onClick={() => setFlashEnabled((f) => !f)}
              aria-label="Toggle kilat kamera"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#10261B]/75 text-[#F8F9F5] transition hover:bg-[#10261B]"
            >
              {flashEnabled ? (
                <Zap className="h-4 w-4 text-[#C8E3A6]" aria-hidden="true" />
              ) : (
                <ZapOff className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* 3x3 Alignment Grid & Corner Reticles */}
          <div className="relative z-10 mx-auto my-5 flex h-[62%] max-h-[340px] w-full items-center justify-center">
            <div className="relative h-full w-full rounded-2xl border border-[#F8F9F5]/20">
              {/* Vertical 3x3 lines */}
              <div className="absolute left-1/3 top-0 h-full w-px bg-[#F8F9F5]/18" />
              <div className="absolute left-2/3 top-0 h-full w-px bg-[#F8F9F5]/18" />
              {/* Horizontal 3x3 lines */}
              <div className="absolute left-0 top-1/3 h-px w-full bg-[#F8F9F5]/18" />
              <div className="absolute left-0 top-2/3 h-px w-full bg-[#F8F9F5]/18" />

              {/* 4 Corner Lime Reticle Brackets */}
              <div className="absolute -left-0.5 -top-0.5 h-6 w-6 rounded-tl-xl border-l-2 border-t-2 border-[#C8E3A6]" />
              <div className="absolute -right-0.5 -top-0.5 h-6 w-6 rounded-tr-xl border-r-2 border-t-2 border-[#C8E3A6]" />
              <div className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-2 border-l-2 border-[#C8E3A6]" />
              <div className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-2 border-r-2 border-[#C8E3A6]" />
            </div>
          </div>

          {/* Bottom Viewfinder Guidance & 1x Indicator */}
          <div className="relative z-10 space-y-2 text-center">
            <p className="text-xs font-medium text-[#F8F9F5]/90">
              {cameraUnavailable
                ? 'Kamera browser dibatasi — ketuk Ambil foto atau Galeri untuk unggah'
                : 'Pastikan semua barang masuk bingkai'}
            </p>
            <div className="inline-flex items-center justify-center rounded-full bg-[#10261B]/80 px-3 py-1 font-mono text-[11px] font-bold text-[#C8E3A6]">
              1×
            </div>
          </div>
        </div>

        {/* Bottom Caption & Controls */}
        <div className="space-y-4 pb-1 text-center">
          <div>
            <p className="text-base font-bold text-[#1B3B2B]">Ambil foto bawaanmu</p>
            <p className="text-xs text-[#5C6F63]">
              Susun barang di tempat datar dan cukup cahaya.
            </p>
          </div>

          <div className="flex items-center justify-around">
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="flex flex-col items-center gap-1 text-xs font-medium text-[#1B3B2B]"
            >
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#DCE3D6] bg-white text-[#1B3B2B] hover:bg-[#E8F0E4]">
                <ImageIcon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[11px] text-[#5C6F63]">Galeri</span>
            </button>

            <button
              type="button"
              onClick={handleShutterClick}
              className="flex flex-col items-center gap-1 text-xs font-semibold text-[#1B3B2B]"
            >
              <span className="inline-flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#1B3B2B]/25 bg-white p-1 shadow-xs transition active:scale-95">
                <span className="h-full w-full rounded-full bg-[#C8E3A6]" />
              </span>
              <span className="text-[11px] font-semibold text-[#1B3B2B]">Ambil foto</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
              }
              className="flex flex-col items-center gap-1 text-xs font-medium text-[#1B3B2B]"
            >
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#DCE3D6] bg-white text-[#1B3B2B] hover:bg-[#E8F0E4]">
                <RefreshCw className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[11px] text-[#5C6F63]">Balik</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
