import { useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Compass,
  Image as ImageIcon,
  ListChecks,
  QrCode,
  RotateCcw,
  ScanLine,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import { useAppLocale } from '../i18n/appLocale';
import type { GroupVerificationSession } from '../types/prototype';
import { searchSessionsAutocomplete } from '../utils/prototypeDomain';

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
  const { tr } = useAppLocale();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const qrImageInputRef = useRef<HTMLInputElement | null>(null);
  const onDetectedRef = useRef(onDetectedInput);
  const lastScannedValueRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showCrossTrailHint, setShowCrossTrailHint] = useState(false);

  useEffect(() => {
    onDetectedRef.current = onDetectedInput;
  }, [onDetectedInput]);

  // Search-engine-style autocomplete suggestions as officer types e.g. "HG-N"
  const autocompleteSuggestions = useMemo(
    () => searchSessionsAutocomplete(pendingSessions, manualCode, 6),
    [pendingSessions, manualCode]
  );

  useEffect(() => {
    let active = true;
    let scanTimer: ReturnType<typeof setInterval> | null = null;

    const handleDetectedRaw = (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned || !active) return;
      const now = Date.now();
      if (
        lastScannedValueRef.current.value === cleaned &&
        now - lastScannedValueRef.current.at < 2000
      ) {
        return;
      }
      lastScannedValueRef.current = { value: cleaned, at: now };

      const res = onDetectedRef.current(cleaned);
      if (res.ok) {
        active = false;
        if (scanTimer) clearInterval(scanTimer);
      } else if (res.message) {
        setLookupError(res.message);
      }
    };

    const startCameraAndScan = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          tr(
            'Kamera tidak tersedia di perangkat ini. Gunakan pencarian kode otomatis atau unggah foto QR di bawah.',
            'Camera is unavailable on this device. Use smart code search or upload a QR image below.'
          )
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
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
        const nativeDetector = BarcodeDetectorCtor
          ? new BarcodeDetectorCtor({ formats: ['qr_code'] })
          : null;

        let busy = false;
        scanTimer = setInterval(() => {
          const videoEl = videoRef.current;
          if (!active || busy || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
            return;
          }
          busy = true;

          const decodeWithJsQr = () => {
            try {
              const canvas = canvasRef.current ?? document.createElement('canvas');
              canvasRef.current = canvas;
              const targetW = Math.min(640, videoEl.videoWidth);
              const scale = targetW / videoEl.videoWidth;
              const targetH = Math.max(1, Math.round(videoEl.videoHeight * scale));
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (!ctx) return;
              ctx.drawImage(videoEl, 0, 0, targetW, targetH);
              const imgData = ctx.getImageData(0, 0, targetW, targetH);
              const qrResult = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (qrResult?.data) {
                handleDetectedRaw(qrResult.data);
              }
            } catch {
              // Ignore transient frame read issues
            }
          };

          if (nativeDetector) {
            void nativeDetector
              .detect(videoEl)
              .then((codes) => {
                const raw = codes.find((c) => typeof c.rawValue === 'string' && c.rawValue.trim())
                  ?.rawValue;
                if (raw) {
                  handleDetectedRaw(raw);
                } else {
                  decodeWithJsQr();
                }
              })
              .catch(() => {
                decodeWithJsQr();
              })
              .finally(() => {
                busy = false;
              });
          } else {
            decodeWithJsQr();
            busy = false;
          }
        }, 280);
      } catch {
        if (active) {
          setCameraError(
            tr(
              'Izin kamera tidak diberikan atau tidak aktif. Ketik kode unik (mis. HG-NAIK / HG-TURUN) atau pilih foto QR di bawah.',
              'Camera permission denied or inactive. Type the unique code (e.g. HG-NAIK / HG-TURUN) or pick a QR image below.'
            )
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
  }, [tr]);

  const submitManualCode = (rawInput: string) => {
    setLookupError(null);
    setShowCrossTrailHint(false);
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    const res = onDetectedRef.current(trimmed);
    if (!res.ok) {
      setLookupError(
        res.message ?? tr(`Kode "${trimmed}" tidak ditemukan.`, `Code "${trimmed}" not found.`)
      );
    }
  };

  const handleDecodeQrImageFile = (file: File) => {
    setLookupError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxEdge = 1000;
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (decoded?.data) {
          submitManualCode(decoded.data);
        } else {
          setLookupError(
            tr(
              'QR Code tidak terbaca jelas dari gambar. Pastikan gambar QR tajam dan tidak terpotong.',
              'Could not read a QR Code from that image. Make sure the QR is sharp and uncropped.'
            )
          );
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('Pemindai QR Code Pendaki', 'Hiker QR Code Scanner')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2419]/80 p-3 sm:p-4 backdrop-blur-xs"
    >
      <input
        ref={qrImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleDecodeQrImageFile(f);
        }}
      />

      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#DCE3D6] bg-[#F8F9F5] shadow-xl">
        <header className="flex items-center justify-between gap-2 border-b border-[#E3E7DE] bg-white px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1B3B2B] text-[#C8E3A6]">
              <ScanLine className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[#1B3B2B]">
                {tr('Scan QR / Pencarian Kode Pendaki', 'Scan QR / Smart Code Search')}
              </h2>
              <p className="truncate text-[11px] text-[#5C6F63]">
                {tr(
                  'Pindai kamera lintas perangkat atau ketik awalan kode (mis. HG-N)',
                  'Universal camera QR scan or type prefix (e.g. HG-N)'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Tutup pemindai', 'Close scanner')}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE3D6] bg-white text-[#5C6F63] hover:text-[#1B3B2B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Live Camera Viewport with Universal jsQR + Native Detector */}
          <div className="relative overflow-hidden rounded-2xl bg-[#1B3B2B] text-white">
            {cameraError ? (
              <div className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center">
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
                    ? tr('Membuka kamera...', 'Opening camera...')
                    : tr('Kamera aktif · Arahkan ke QR Code', 'Camera ready · Point at QR Code')}
                </span>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => qrImageInputRef.current?.click()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-white px-3 text-[11px] font-bold text-[#1B3B2B] hover:bg-[#E8F0E4]"
            >
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tr('Pindai dari Gambar / Screenshot QR', 'Scan from QR Image')}</span>
            </button>
          </div>

          {/* Search-Engine Style Autocomplete Manual Code Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (autocompleteSuggestions.length === 1 && manualCode.trim().length < 8) {
                submitManualCode(autocompleteSuggestions[0].session.id);
              } else {
                submitManualCode(manualCode);
              }
            }}
            className="space-y-2.5 rounded-2xl border border-[#DCE3D6] bg-white p-3.5"
          >
            <label className="block text-xs font-bold text-[#1B3B2B]">
              {tr('Pencarian Cerdas Kode Manual / Nama Pendaki', 'Smart Manual Code / Hiker Search')}
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C6F63]"
                  aria-hidden="true"
                />
                <input
                  ref={manualInputRef}
                  type="text"
                  autoComplete="off"
                  value={manualCode}
                  onChange={(e) => {
                    setManualCode(e.target.value);
                    if (lookupError) setLookupError(null);
                    if (showCrossTrailHint) setShowCrossTrailHint(false);
                  }}
                  placeholder={tr(
                    'Ketik mis. HG-N, HG-T, HGR-, nama, atau gunung...',
                    'Type e.g. HG-N, HG-T, HGR-, name, or mountain...'
                  )}
                  className="min-h-[42px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] pl-8 pr-8 font-mono text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                />
                {manualCode && (
                  <button
                    type="button"
                    aria-label={tr('Hapus teks', 'Clear query')}
                    onClick={() => setManualCode('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C6F63] hover:text-[#1B3B2B]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] disabled:opacity-50"
              >
                {tr('Buka', 'Open')}
              </button>
            </div>

            {/* Instant Search-Engine Autocomplete Recommendations */}
            {manualCode.trim().length > 0 && (
              <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]">
                <div className="border-b border-[#E3E7DE] bg-[#E8F0E4]/70 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#1B3B2B]">
                  {tr(
                    `Rekomendasi Otomatis (${autocompleteSuggestions.length})`,
                    `Autocomplete Suggestions (${autocompleteSuggestions.length})`
                  )}
                </div>
                {autocompleteSuggestions.length > 0 ? (
                  <div className="max-h-48 divide-y divide-[#E3E7DE] overflow-y-auto bg-white">
                    {autocompleteSuggestions.map(({ session, primaryCode }) => (
                      <button
                        key={session.id}
                        type="button"
                        onClick={() => submitManualCode(session.id)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-[#E8F0E4]/70"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-extrabold text-[#1B3B2B]">
                              {primaryCode}
                            </span>
                            <span className="rounded-md bg-[#E8F0E4] px-1.5 py-0.5 text-[9px] font-bold text-[#1B3B2B]">
                              {session.expedition_stage === 'CLEARED'
                                ? tr('Selesai', 'Cleared')
                                : session.expedition_stage === 'DESCENT_ANALYZED'
                                ? tr('Turun', 'Descent')
                                : session.checkin_verified_at
                                ? tr('Aktif Mendaki', 'Hiking')
                                : tr('Check-in Naik', 'Check-in')}
                            </span>
                          </div>
                          <p className="truncate text-xs font-semibold text-[#1B3B2B]">
                            {session.group_name}
                          </p>
                          <p className="truncate text-[10px] text-[#5C6F63]">
                            {session.mountain_name} · {session.entry_post ?? `Pos ${session.trail_name}`}
                            {session.exit_post ? ` → ${session.exit_post}` : ''}
                          </p>
                        </div>
                        <QrCode className="h-4 w-4 shrink-0 text-[#1B3B2B]/70" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="bg-white px-3 py-2.5 text-[11px] text-[#5C6F63]">
                    {tr(
                      'Tidak ada kode cocok di daftar sesi tersimpan. Tekan Buka atau pindai QR langsung dari ponsel pendaki.',
                      'No matching code in saved sessions. Press Open or scan the QR directly from the hiker device.'
                    )}
                  </p>
                )}
              </div>
            )}

            {/* Actionable Not-Found Fallback Card */}
            {lookupError && (
              <div className="space-y-2.5 rounded-xl border border-[#B34232]/25 bg-[#FDF1EF] p-3 text-[#1B3B2B]">
                <div className="flex items-start gap-2">
                  <SearchX className="mt-0.5 h-4 w-4 shrink-0 text-[#B34232]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#B34232]">
                      {tr('Sesi Pendaki Tidak Ditemukan', 'Hiker Session Not Found')}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#5C6F63]">
                      {lookupError}{' '}
                      {tr(
                        'Jika pendaki baru turun dan pos belum tersinkron, pindai layar QR Code pendaki secara langsung agar data terbaca offline.',
                        'If the hiker just descended offline, scan their QR Code screen directly to load their pass immediately.'
                      )}
                    </p>
                  </div>
                </div>

                {showCrossTrailHint && (
                  <p className="rounded-lg border border-[#DCE3D6] bg-white px-2.5 py-2 text-[11px] text-[#1B3B2B]">
                    {tr(
                      'Koordinasi Lintas Pos: Minta pendaki membuka layar QR Check-in/Turun dari ponselnya agar data bawaan terbaca langsung meski berasal dari Pos Masuk berbeda.',
                      'Cross-Trail Tip: Ask the hiker to show their Check-in/Descent QR pass so carry-in data loads immediately across posts.'
                    )}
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
                    <span>{tr('Coba Cari Lagi', 'Try Again')}</span>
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
                      <span>{tr('Buka Daftar Aktif', 'Open Active List')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCrossTrailHint((prev) => !prev)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE3D6] bg-white px-3 text-[11px] font-semibold text-[#5C6F63] hover:text-[#1B3B2B]"
                  >
                    <Compass className="h-3 w-3" aria-hidden="true" />
                    <span>{tr('Info Lintas Pos', 'Cross-Post Tip')}</span>
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Quick Active Sessions Picker (shown when search box is empty) */}
          {!manualCode.trim() &&
            (pendingSessions.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#5C6F63]">
                  {tr(
                    `QR Aktif Siap Pindai (${pendingSessions.length})`,
                    `Active Passes Ready (${pendingSessions.length})`
                  )}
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
                        onClick={() => submitManualCode(item.id)}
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
              <div className="space-y-2 rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-4 text-center">
                <p className="text-xs font-bold text-[#1B3B2B]">
                  {tr(
                    'Belum ada sesi pendakian aktif yang menunggu di pos ini',
                    'No active hiking sessions waiting at this post yet'
                  )}
                </p>
                <p className="text-[11px] text-[#5C6F63]">
                  {tr(
                    'Gunakan kamera di atas untuk memindai QR langsung dari ponsel pendaki atau ketik kode uniknya.',
                    'Use the camera above to scan the hiker QR directly or type their unique code.'
                  )}
                </p>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
