import React, { useMemo, useState } from 'react';
import { Camera, Check, Clock, Copy, Mountain, ShieldCheck } from 'lucide-react';
import { MOUNTAIN_REGISTRY, getMountainName, getTrailInfo, getTrailName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  ExpectedWasteItem,
  ExpeditionRecord,
  MountainRegistry,
  VerificationRecord,
} from '../types/huluguard';
import {
  buildExpeditionCheckinQrPayload,
  computeQrPayloadDigest,
} from '../utils/qrStampDomain';
import { PostStampCard } from './PostStampCard';
import { QrCodeSvg } from './QrCodeSvg';

interface CheckinQrStampPanelProps {
  expedition: ExpeditionRecord;
  expectedWaste: ExpectedWasteItem[];
  verifications: VerificationRecord[];
  mountainCatalog?: MountainRegistry[];
  onJumpToLogistics: () => void;
}

export const CheckinQrStampPanel: React.FC<CheckinQrStampPanelProps> = ({
  expedition,
  expectedWaste,
  verifications,
  mountainCatalog = MOUNTAIN_REGISTRY,
  onJumpToLogistics,
}) => {
  const { t, formatDate } = useI18n();
  const [copied, setCopied] = useState(false);

  const expeditionExpected = useMemo(
    () => expectedWaste.filter((ew) => ew.expedition_id === expedition.id),
    [expectedWaste, expedition.id]
  );

  const qrPayload = useMemo(
    () => buildExpeditionCheckinQrPayload(expedition, expeditionExpected),
    [expedition, expeditionExpected]
  );

  const digest = useMemo(() => computeQrPayloadDigest(qrPayload), [qrPayload]);

  const latestCheckinVerification = useMemo(
    () =>
      verifications.find(
        (v) => v.expedition_id === expedition.id && v.verification_stage === 'CHECKIN'
      ) ?? null,
    [verifications, expedition.id]
  );

  const trailInfo = getTrailInfo(
    expedition.mountain_id,
    expedition.trail_id,
    mountainCatalog
  );

  const handleCopyPayload = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(qrPayload);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Individual Check-in QR Card */}
      <section className="lg:col-span-6 rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold text-[#263F35]">
            {t('qrStamp.hikerQrTitle')}
          </h3>
          <p className="text-xs leading-relaxed text-[#3E5246]">
            {t('qrStamp.hikerQrSubtitle')}
          </p>
        </div>

        {!expedition.logistics_confirmed_at && expeditionExpected.length === 0 && (
          <div className="rounded-xl border border-[#B78D68]/35 bg-[#EAE9DD]/65 p-3.5 space-y-2.5 text-xs text-[#3E5246]">
            <p>{t('qrStamp.logisticsMissingNotice')}</p>
            <button
              type="button"
              onClick={onJumpToLogistics}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('cv.tabLogisticsPhoto')}</span>
            </button>
          </div>
        )}

        <div
          data-testid="checkin-qr-card"
          data-qr-payload={qrPayload}
          className="flex flex-col sm:flex-row items-center gap-5 rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-5"
        >
          <div className="shrink-0">
            <QrCodeSvg
              value={qrPayload}
              size={180}
              label={`${t('qrStamp.hikerQrTitle')} ${expedition.hiker_id}`}
            />
          </div>

          <div className="flex-1 space-y-2.5 text-xs w-full">
            <div>
              <div className="text-[#607565]">{t('inspections.hikerLabel')}</div>
              <div className="text-sm font-semibold text-[#263F35]">
                {expedition.hiker_name}
              </div>
              <div className="font-mono font-bold text-[#263F35]">
                {expedition.hiker_id}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1 font-medium text-[#263F35]">
                <Mountain className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                <span>{getMountainName(expedition.mountain_id, mountainCatalog)}</span>
              </div>
              <div className="text-[#3E5246]">
                {getTrailName(expedition.mountain_id, expedition.trail_id, mountainCatalog)} ·{' '}
                {formatDate(expedition.expedition_date)}
              </div>
              {trailInfo && (
                <div className="text-[#607565]">{trailInfo.post_name}</div>
              )}
            </div>

            <div className="border-t border-[#263F35]/10 pt-2">
              <span className="text-[#607565]">{t('qrStamp.digestCodeLabel')}: </span>
              <span className="font-mono font-bold text-[#263F35]">{digest}</span>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyPayload()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#263F35]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
              )}
              <span>
                {copied
                  ? t('qrStamp.copiedQrPayloadBtn')
                  : t('qrStamp.copyQrPayloadBtn')}
              </span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/35 p-3.5 flex items-start gap-2.5 text-xs text-[#3E5246]">
          <ShieldCheck className="h-4 w-4 text-[#607565] shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">{t('qrStamp.privacyReminder')}</p>
        </div>
      </section>

      {/* Right: Expected Waste Snapshot + Post Stamp Status */}
      <section className="lg:col-span-6 space-y-5">
        <div className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#263F35]">
              {t('qrStamp.stampHeader')}
            </h3>
            <span className="text-xs font-semibold text-[#263F35]">
              {t(`statuses.checkin.${expedition.checkin_status}`)}
            </span>
          </div>

          {latestCheckinVerification ? (
            <div className="space-y-3">
              <PostStampCard verification={latestCheckinVerification} />
              {expedition.checkin_status === 'REJECTED' && (
                <div className="space-y-2.5 text-xs text-[#6B2D20]">
                  <p>{t('qrStamp.rejectedActionHint')}</p>
                  <button
                    type="button"
                    onClick={onJumpToLogistics}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs font-medium text-[#F7F5ED] hover:bg-[#1E332B]"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('cv.tabLogisticsPhoto')}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-5 flex items-start gap-3">
              <Clock className="h-5 w-5 text-[#607565] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#263F35]">
                  {t('qrStamp.awaitingPostStampTitle')}
                </p>
                <p className="text-xs leading-relaxed text-[#3E5246]">
                  {t('qrStamp.awaitingPostStampDesc')}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Expected Waste Reference Embedded in QR */}
        <div className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/55 p-5 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-[#263F35]">
              {t('cv.expectedWasteTitle')}
            </h4>
            <p className="text-xs text-[#3E5246] mt-0.5">
              {t('cv.expectedWasteSubtitle')}
            </p>
          </div>

          {expeditionExpected.length === 0 ? (
            <p className="text-xs text-[#607565]">{t('cv.expectedWasteEmpty')}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {expeditionExpected.map((ew) => (
                <li
                  key={ew.id}
                  className="flex items-center justify-between rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] px-3.5 py-2.5 text-sm"
                >
                  <span className="font-medium text-[#263F35]">
                    {t(`wasteClasses.${ew.class_name}`)}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#263F35]">
                    {ew.expected_quantity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};
