import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, MapPin } from 'lucide-react';
import { useAppLocale } from '../i18n/appLocale';
import { HULUGUARD_LOGO_SRC } from './HuluGuardLogo';

interface PrototypeQrCardProps {
  title: string;
  subtitle: string;
  payloadJson: string;
  digest: string;
  uniqueCode?: string;
  hikerId: string;
  downloadFileName: string;
  badgeText?: string;
  badgeTone?: 'forest' | 'earth' | 'alert';
  entryPost?: string;
  exitPost?: string;
}

export function PrototypeQrCard({
  title,
  subtitle,
  payloadJson,
  digest,
  uniqueCode,
  hikerId,
  downloadFileName,
  badgeText,
  badgeTone = 'forest',
  entryPost,
  exitPost,
}: PrototypeQrCardProps) {
  const { tr } = useAppLocale();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const primaryCode = uniqueCode?.trim() || digest;

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(payloadJson, {
      errorCorrectionLevel: 'M',
      margin: 3,
      width: 280,
      color: {
        dark: '#0F2419',
        light: '#FFFFFF',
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
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const handleCopyCode = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard || !primaryCode) return;
    try {
      await navigator.clipboard.writeText(primaryCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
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
    <div className="rounded-2xl border border-[#DCE3D6] bg-[#F8F9F5] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E3E7DE] pb-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src={HULUGUARD_LOGO_SRC}
            alt="HuluGuard"
            referrerPolicy="no-referrer"
            className="h-10 w-10 shrink-0 object-contain sm:h-11 sm:w-11"
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#1B3B2B] break-words">{title}</p>
            <p className="text-[11px] text-[#5C6F63] break-words">{subtitle}</p>
          </div>
        </div>
        {badgeText && (
          <span
            className={`rounded-lg border px-2.5 py-0.5 font-mono text-[10px] font-bold ${badgeToneClass}`}
          >
            {badgeText}
          </span>
        )}
      </div>

      {(entryPost || exitPost) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-white px-3 py-2 text-[11px] text-[#1B3B2B]">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5C6F63]" aria-hidden="true" />
          <span className="font-semibold">
            {entryPost ? `${tr('Masuk', 'Entry')}: ${entryPost}` : tr('Pos Masuk', 'Entry Post')}
          </span>
          {exitPost && (
            <>
              <span aria-hidden="true">→</span>
              <span className="font-semibold text-[#8C623D]">
                {tr('Turun', 'Exit')}: {exitPost}
              </span>
            </>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-col items-center gap-3">
        <div className="overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white p-2.5 shadow-xs">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`${title} · ${hikerId}`}
              className="h-44 w-44 object-contain"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center text-xs text-[#5C6F63]">
              {tr('Membuat QR...', 'Generating QR...')}
            </div>
          )}
        </div>

        {/* Kode Unik Manual Prominent Box */}
        <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#1B3B2B]/20 bg-white px-3 py-2">
          <div className="min-w-0">
            <span className="block text-[10px] font-medium text-[#5C6F63]">
              {tr('Kode Unik Verifikasi Manual', 'Manual Verification Code')}
            </span>
            <span className="font-mono text-sm font-extrabold tracking-wide text-[#1B3B2B] break-all">
              {primaryCode}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#E8F0E4] px-2.5 py-1.5 text-[11px] font-bold text-[#1B3B2B] hover:bg-[#C8E3A6]"
          >
            {copiedCode ? (
              <>
                <Check className="h-3 w-3" aria-hidden="true" />
                <span>{tr('Disalin', 'Copied')}</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>{tr('Salin Kode', 'Copy Code')}</span>
              </>
            )}
          </button>
        </div>

        <div className="w-full space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[#DCE3D6] bg-white px-2.5 py-1.5">
              <span className="block text-[10px] text-[#5C6F63]">
                {tr('ID Pendaki', 'Hiker ID')}
              </span>
              <span className="font-mono text-xs font-bold text-[#1B3B2B]">{hikerId}</span>
            </div>
            <div className="rounded-xl border border-[#DCE3D6] bg-white px-2.5 py-1.5">
              <span className="block text-[10px] text-[#5C6F63]">
                {tr('Kode Cek', 'Check Code')}
              </span>
              <span className="font-mono text-xs font-bold text-[#1B3B2B]">{digest}</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={downloadFileName}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 py-1.5 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tr('Simpan QR', 'Save QR')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleCopyPayload()}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1B3B2B] hover:bg-[#E8F0E4]"
            >
              {copiedPayload ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr('Tersalin', 'Copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr('Salin Data QR', 'Copy QR Data')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
