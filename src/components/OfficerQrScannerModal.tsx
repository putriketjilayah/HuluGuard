import { useEffect, useRef, useState } from 'react';
import { Camera, Compass, ListChecks, QrCode, RotateCcw, ScanLine, SearchX, X } from 'lucide-react';
import type { GroupVerificationSession } from '../types/prototype';

interface OfficerQrScannerModalProps {
  pendingSessions: GroupVerificationSession[];
  onClose: () => void;
  onOpenActiveList?: () => void;
  onDetectedInput: (rawCodeOrPayload: string) => { ok: boolean; message?: string };
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

export function OfficerQrScannerModal({
  pendingSessions,
  onClose,
  onOpenActiveList,
  onDetectedInput,
}: OfficerQrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const onDetectedRef = useRef(onDetectedInput);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [detectorSupported, setDetectorSupported] = useState(true);
  const [manualCode, setManualCode] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showCrossTrailHint, setShowCrossTrailHint] = useState(false);

  useEffect(() => {
    onDetectedRef.current = onDetectedInput;
  }, [onDetectedInput]);

  useEffect(() => {
    let active = true;
    let scanTimer: ReturnType<typeof setInterval> | null = null;

    const startCameraAndScan = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Kamera tidak tersedia di perangkat ini. Gunakan input kode manual atau pilih pendaki di bawah.'
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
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

        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;

        if (!BarcodeDetectorCtor) {
          setDetectorSupported(false);
          return;
        }

        const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
        scanTimer = setInterval(() => {
          const videoEl = videoRef.current;
          if (!videoEl || videoEl.readyState < 2) return;
          void detector
            .detect(videoEl)
            .then((codes) => {
              const raw = codes.find((c) => typeof c.rawValue === 'string' && c.rawValue.trim())
                ?.rawValue;
              if (raw && active) {
                const res = onDetectedRef.current(raw.trim());
                if (res.ok) {
                  active = false;
                  if (scanTimer) clearInterval(scanTimer);
                } else if (res.message) {
                  setLookupError(res.message);
                }
              }
            })
            .catch(() => {});
        }, 450);
      } catch {
        if (active) {
          setCameraError(
            'Izin kamera tidak diberikan atau tidak aktif. Masukkan kode unik (HG-NAIK-XXXX / HG-TURUN-XXXX) di bawah.'
          );
        }
      }
    };

    void startCameraAndScan();

    return () => {
      active = false;
      if (scanTimer) clearInterval(scanTimer);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const submitManualCode = (rawInput: string) => {
    setLookupError(null);
    setShowCrossTrailHint(false);
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    const res = onDetectedRef.current(trimmed);
    if (!res.ok) {
      setLookupError(res.message ?? `Kode "${trimmed}" tidak ditemukan.`);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pemindai QR Code Pendaki"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2419]/80 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#DCE3D6] bg-[#F8F9F5] shadow-xl">
        <header className="flex items-center justify-between border-b border-[#E3E7DE] bg-white px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1B3B2B] text-[#C8E3A6]">
              <ScanLine className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1B3B2B]">Scan QR / Input Kode Pendaki</h2>
              <p className="text-[11px] text-[#5C6F63]">
                Pindai QR atau cari kode lintas pos (HG-NAIK / HG-TURUN / ID Pendaki)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemindai"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE3D6] bg-white text-[#5C6F63] hover:text-[#1B3B2B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Live Camera Viewport */}
          <div className="relative overflow-hidden rounded-2xl bg-[#1B3B2B] text-white">
            {cameraError ? (
              <div className="flex h-44 flex-col items-center justify-center gap-2 p-4 text-center">
                <Camera className="h-7 w-7 text-[#C8E3A6]" aria-hidden="true" />
                <p className="text-xs leading-relaxed text-[#E8F0E4]">{cameraError}</p>
              </div>
            ) : (
              <div className="relative h-52 w-full bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-36 w-36 rounded-2xl border-2 border-[#C8E3A6] shadow-[0_0_0_9999px_rgba(15,36,25,0.45)]" />
                </div>
                <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-[#1B3B2B]/90 px-3 py-1 text-[10px] font-semibold text-[#C8E3A6] whitespace-nowrap">
                  {!cameraReady
                    ? 'Membuka kamera...'
                    : detectorSupported
                    ? 'Kamera aktif · Pindai QR Code'
                    : 'Kamera aktif · Gunakan kode manual di bawah'}
                </span>
              </div>
            )}
          </div>

          {/* Manual Code Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitManualCode(manualCode);
            }}
            className="space-y-2.5 rounded-2xl border border-[#DCE3D6] bg-white p-3.5"
          >
            <label className="block text-xs font-bold text-[#1B3B2B]">
              Input Kode Unik / ID Pendaki
            </label>
            <div className="flex gap-2">
              <input
                ref={manualInputRef}
                type="text"
                value={manualCode}
                onChange={(e) => {
                  setManualCode(e.target.value);
                  if (lookupError) setLookupError(null);
                  if (showCrossTrailHint) setShowCrossTrailHint(false);
                }}
                placeholder="Contoh: HG-NAIK-7K2M / HG-TURUN-4X9P / HGR-..."
                className="min-h-[42px] flex-1 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 font-mono text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] disabled:opacity-50"
              >
                Buka
              </button>
            </div>

            {/* Actionable Not-Found Fallback Card */}
            {lookupError && (
              <div className="space-y-2.5 rounded-xl border border-[#B34232]/25 bg-[#FDF1EF] p-3 text-[#1B3B2B]">
                <div className="flex items-start gap-2">
                  <SearchX className="mt-0.5 h-4 w-4 shrink-0 text-[#B34232]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#B34232]">Sesi Pendaki Tidak Ditemukan</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#5C6F63]">
                      {lookupError} Jika pendaki baru turun dari jalur lain dan sinyal pos masuk belum tersinkron, minta pendaki menampilkan QR Code langsung atau cek daftar pendakian aktif.
                    </p>
                  </div>
                </div>

                {showCrossTrailHint && (
                  <p className="rounded-lg border border-[#DCE3D6] bg-white px-2.5 py-2 text-[11px] text-[#1B3B2B]">
                    Koordinasi Pos Terkait: Pastikan pendaki menunjukkan layar QR Check-in/Turun dari ponselnya agar data bawaan terbaca langsung meski berasal dari Pos Masuk berbeda.
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLookupError(null);
                      setManualCode('');
                      manualInputRef.current?.focus();
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1B3B2B] px-3 text-[11px] font-bold text-[#F8F9F5]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Coba Cari Lagi</span>
                  </button>
                  {onOpenActiveList && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenActiveList();
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE3D6] bg-white px-3 text-[11px] font-bold text-[#1B3B2B]"
                    >
                      <ListChecks className="h-3 w-3" aria-hidden="true" />
                      <span>Buka Daftar Pendakian Aktif</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCrossTrailHint((prev) => !prev)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE3D6] bg-white px-3 text-[11px] font-semibold text-[#5C6F63] hover:text-[#1B3B2B]"
                  >
                    <Compass className="h-3 w-3" aria-hidden="true" />
                    <span>Hubungi Pos Terkait</span>
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Quick Active Sessions Picker */}
          {pendingSessions.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#5C6F63]">
                QR Aktif Siap Pindai ({pendingSessions.length})
              </p>
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {pendingSessions.map((item) => {
                  const code =
                    item.descent_code ||
                    item.checkin_code ||
                    item.hiker_id ||
                    item.id.slice(0, 8);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onDetectedInput(code)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#DCE3D6] bg-white px-3 py-2 text-left hover:bg-[#E8F0E4]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#1B3B2B]">
                          {item.group_name}
                        </p>
                        <p className="truncate text-[10px] text-[#5C6F63]">
                          {item.mountain_name} · {item.entry_post ?? `Pos ${item.trail_name}`}
                          {item.exit_post ? ` → ${item.exit_post}` : ''}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#E8F0E4] px-2 py-1 font-mono text-[10px] font-bold text-[#1B3B2B]">
                        <QrCode className="h-3 w-3" aria-hidden="true" />
                        <span>{code}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-4 text-center space-y-2">
              <p className="text-xs font-bold text-[#1B3B2B]">
                Belum ada sesi pendakian aktif yang menunggu di pos ini
              </p>
              <p className="text-[11px] text-[#5C6F63]">
                Gunakan kamera di atas untuk memindai QR langsung dari ponsel pendaki atau ketik kode uniknya.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
