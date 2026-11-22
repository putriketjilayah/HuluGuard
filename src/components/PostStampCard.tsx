import React from 'react';
import { AlertCircle, MapPin, ShieldCheck, Stamp } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { VerificationRecord } from '../types/huluguard';

interface PostStampCardProps {
  verification: VerificationRecord;
}

export const PostStampCard: React.FC<PostStampCardProps> = ({ verification }) => {
  const { t, formatDateTime } = useI18n();
  const isDescent = verification.verification_stage === 'DESCENT';
  const isWarning =
    verification.decision === 'REJECTED' || verification.decision === 'REVIEW';

  const titleText = isDescent
    ? t('descentVerify.stampDescentApprovedTitle', {
        status: t(`statuses.verification.${verification.decision}`),
      })
    : verification.decision === 'VERIFIED_CHECKIN'
    ? t('qrStamp.stampApprovedTitle')
    : t('qrStamp.stampRejectedTitle');

  return (
    <div
      data-testid={isDescent ? 'descent-stamp-card' : 'post-stamp-card'}
      className={`rounded-2xl border p-5 space-y-3 ${
        !isWarning
          ? 'border-[#263F35]/30 bg-[#EAE9DD]/75'
          : 'border-[#8C3B2B]/35 bg-[#F4E6E2]/80'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#263F35]/10 pb-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
              !isWarning
                ? 'border-[#263F35]/25 bg-[#263F35] text-[#F7F5ED]'
                : 'border-[#8C3B2B]/30 bg-[#8C3B2B] text-[#F7F5ED]'
            }`}
          >
            {!isWarning ? (
              <Stamp className="h-5 w-5" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider font-semibold text-[#607565]">
              {t('qrStamp.stampHeader')}
            </div>
            <h4 className="text-sm font-semibold text-[#263F35]">{titleText}</h4>
          </div>
        </div>

        <div className="text-left sm:text-right font-mono text-xs text-[#607565]">
          <div className="font-semibold text-[#263F35]">
            {verification.hiker_id}
            {isDescent && typeof verification.points_awarded === 'number' && (
              <span className="ml-2 font-sans font-semibold text-[#263F35]">
                · {t('descentVerify.pointsBadge', { points: verification.points_awarded })}
              </span>
            )}
          </div>
          <div>{verification.qr_payload_digest}</div>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <dt className="text-[#607565]">{t('qrStamp.stampPostLabel')}</dt>
          <dd className="mt-0.5 flex items-center gap-1 font-semibold text-[#263F35]">
            <MapPin className="h-3.5 w-3.5 text-[#607565] shrink-0" aria-hidden="true" />
            <span>{verification.post_name}</span>
          </dd>
        </div>

        <div>
          <dt className="text-[#607565]">{t('qrStamp.stampOfficerLabel')}</dt>
          <dd className="mt-0.5 flex items-center gap-1 font-semibold text-[#263F35]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#607565] shrink-0" aria-hidden="true" />
            <span>
              {verification.officer_id} · {verification.officer_name}
            </span>
          </dd>
        </div>

        <div>
          <dt className="text-[#607565]">{t('qrStamp.stampTimeLabel')}</dt>
          <dd className="mt-0.5 font-semibold text-[#263F35]">
            {formatDateTime(verification.verified_at)}
          </dd>
        </div>
      </dl>

      {verification.verification_note && (
        <p className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED]/85 px-3.5 py-2.5 text-xs text-[#3E5246]">
          <span className="font-semibold text-[#263F35]">{t('qrStamp.stampNoteLabel')}: </span>
          {verification.verification_note}
        </p>
      )}
    </div>
  );
};
