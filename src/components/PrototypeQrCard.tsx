import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode } from 'lucide-react';

interface PrototypeQrCardProps {
  title: string;
  subtitle: string;
  payloadJson: string;
  digest: string;
  hikerId: string;
  downloadFileName: string;
  badgeText?: string;
  badgeTone?: 'forest' | 'earth' | 'alert';
}

export function PrototypeQrCard({
  title,
  subtitle,
  payloadJson,
  digest,
  hikerId,
  downloadFileName,
  badgeText,
  badgeTone = 'forest',
}: PrototypeQrCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(payloadJson, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: {
        dark: '#1B3B2B',
        light: '#F8F9F5',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [payloadJson]);

  const handleCopyPayload = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(payloadJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const badgeToneClass =
    badgeTone === 'earth'
      ? 'bg-[#F8F2EC] text-[#8C623D] border-[#8C623D]/25'
      : badgeTone === 'alert'
      ? 'bg-[#FDF1EF] text-[#B34232] border-[#B34232]/25'
      : 'bg-[#C8E3A6] text-[#1B3B2B] border-[#1B3B2B]/15';

  return (
    <div className="rounded-2xl border border-[#DCE3D6] bg-[#F8F9F5] p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E3E7DE] pb-2.5">
        <div className="flex items-center gap-2">
          <QrCode className="h-4 w-4 text-[#1B3B2B]" aria-hidden="true" />
          <div>
            <p className="text-xs font-bold text-[#1B3B2B]">{title}</p>
            <p className="text-[11px] text-[#5C6F63]">{subtitle}</p>
          </div>
        </div>
        {badgeText && (
          <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold ${badgeToneClass}`}>
            {badgeText}
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-col items-center gap-3">
        <div className="overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white p-2">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`${title} untuk ${hikerId}`}
              className="h-40 w-40 object-contain"
            />
          ) : (
            <div className="flex h-40 w-40 items-center justify-center text-xs text-[#5C6F63]">
              Membuat QR...
            </div>
          )}
        </div>

        <div className="w-full space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[#DCE3D6] bg-white px-2.5 py-1.5">
              <span className="block text-[10px] text-[#5C6F63]">ID Pendaki</span>
              <span className="font-mono text-xs font-bold text-[#1B3B2B]">{hikerId}</span>
            </div>
            <div className="rounded-xl border border-[#DCE3D6] bg-white px-2.5 py-1.5">
              <span className="block text-[10px] text-[#5C6F63]">Digest QR</span>
              <span className="font-mono text-xs font-bold text-[#1B3B2B]">{digest}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={downloadFileName}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 py-1.5 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Simpan QR</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleCopyPayload()}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1B3B2B] hover:bg-[#E8F0E4]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Salin Data QR</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
