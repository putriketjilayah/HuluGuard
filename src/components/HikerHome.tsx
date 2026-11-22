import React from 'react';
import { ArrowRight, Award, Camera, Footprints, History, MapPin, Mountain, PlusSquare, QrCode, Stamp } from 'lucide-react';
import { getMountainName, getTrailName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  AppPage,
  ExpeditionRecord,
  HikerProfile,
  HotspotReport,
  VerificationRecord,
} from '../types/huluguard';
import { computeHikerCrossMountainStats } from '../utils/hikerDomain';
import { computeContributorBadges } from '../utils/hotspotDomain';

interface HikerHomeProps {
  activeHiker: HikerProfile;
  expeditions: ExpeditionRecord[];
  verifications: VerificationRecord[];
  hotspots?: HotspotReport[];
  onNavigate: (page: AppPage) => void;
  onOpenExpeditionPhotoStep?: (tab: 'logistics' | 'qr' | 'descent') => void;
}

export const HikerHome: React.FC<HikerHomeProps> = ({
  activeHiker,
  expeditions,
  verifications,
  hotspots = [],
  onNavigate,
  onOpenExpeditionPhotoStep,
}) => {
  const { t, formatDate, formatDateTime, formatNumber } = useI18n();
  const hikerExpeditions = expeditions.filter((e) => e.hiker_uuid === activeHiker.id);
  const stats = computeHikerCrossMountainStats(activeHiker.id, expeditions);
  const myHotspots = hotspots.filter((h) => h.reporter_hiker_uuid === activeHiker.id);
  const myCleanedHotspots = myHotspots.filter((h) => h.status === 'bersih').length;
  const hotspotPoints = myHotspots.reduce((sum, h) => sum + h.points_awarded, 0);
  const badges = computeContributorBadges({
    hikerUuid: activeHiker.id,
    hotspots,
    expeditions,
  });
  const earnedBadgesCount = badges.filter((b) => b.earned).length;
  const totalCombinedPoints = stats.totalPoints + hotspotPoints;
  const latestExpedition = hikerExpeditions[0] ?? null;
  const latestCheckinStamp = latestExpedition
    ? verifications.find(
        (v) => v.expedition_id === latestExpedition.id && v.verification_stage === 'CHECKIN'
      ) ?? null
    : null;
  const latestDescentStamp = latestExpedition
    ? verifications.find(
        (v) => v.expedition_id === latestExpedition.id && v.verification_stage === 'DESCENT'
      ) ?? null
    : null;

  const syncSummary =
    stats.conflictCount > 0
      ? t('statuses.sync.CONFLICT_REVIEW')
      : stats.pendingSyncCount > 0
      ? `${stats.pendingSyncCount} ${t('statuses.sync.PENDING_SYNC')}`
      : t('statuses.sync.SYNCED');

  return (
    <div className="space-y-8">
      {/* Identity & Greeting Hero */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/55 p-6 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wide text-[#607565]">
              {t('home.hikerEyebrow')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
              {t('home.hikerGreeting', { name: activeHiker.full_name })}
            </h1>
            <p className="text-xs text-[#3E5246]">
              {t('app.oneHikerPrinciple')}
            </p>
          </div>

          <div className="rounded-xl border border-[#263F35]/15 bg-[#F7F5ED] px-4 py-3 space-y-1 shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-[#607565]">
              {t('home.universalIdLabel')}
            </div>
            <div className="text-lg font-mono font-bold tracking-wide text-[#263F35]">
              {activeHiker.hiker_id}
            </div>
            <div className="text-[11px] font-mono text-[#607565]">
              {t('home.internalUuidLabel')}: {activeHiker.id.slice(0, 13)}…
            </div>
          </div>
        </div>

        {/* Connected Cross-Mountain Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">
              {t('home.connectedMountainsLabel')}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(stats.uniqueMountainsCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">
              {t('home.totalExpeditionsLabel')}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(stats.totalExpeditions)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">
              {t('home.totalPointsLabel')}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(totalCombinedPoints)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">
              {t('home.syncStatusLabel')}
            </div>
            <div className="mt-1.5 text-xs font-semibold text-[#263F35] leading-snug">
              {syncSummary}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('ekspedisi')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B]"
          >
            <PlusSquare className="h-4 w-4" aria-hidden="true" />
            <span>{t('home.createExpeditionBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('peta')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2.5 text-sm font-medium text-[#263F35] transition-colors hover:bg-[#EAE9DD]"
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>{t('nav.map')}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('riwayat')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2.5 text-sm font-medium text-[#263F35] transition-colors hover:bg-[#EAE9DD]"
          >
            <History className="h-4 w-4" aria-hidden="true" />
            <span>{t('home.viewAllHistoryBtn')}</span>
          </button>
        </div>
      </section>

      {/* Latest Expedition Summary */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-[#263F35]">
            {t('home.activeExpeditionTitle')}
          </h2>
          {latestExpedition && (
            <button
              type="button"
              onClick={() => onNavigate('riwayat')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#607565] hover:text-[#263F35]"
            >
              <span>{t('home.viewAllHistoryBtn')}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {latestExpedition ? (
          <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
                  <Mountain className="h-4 w-4 text-[#607565]" aria-hidden="true" />
                  <span>{getMountainName(latestExpedition.mountain_id)}</span>
                </div>
                <p className="mt-0.5 text-sm text-[#3E5246]">
                  {getTrailName(latestExpedition.mountain_id, latestExpedition.trail_id)} ·{' '}
                  {formatDate(latestExpedition.expedition_date)}
                </p>
              </div>
              <div className="text-right font-mono text-xs text-[#607565]">
                <div>{latestExpedition.hiker_id}</div>
                <div>{latestExpedition.id.slice(0, 13)}…</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[#263F35]/10 pt-3 text-xs">
              <div>
                <span className="text-[#607565]">{t('history.checkinStatusLabel')}: </span>
                <span className="font-semibold text-[#263F35]">
                  {t(`statuses.checkin.${latestExpedition.checkin_status}`)}
                </span>
              </div>
              <div>
                <span className="text-[#607565]">{t('history.descentStatusLabel')}: </span>
                <span className="font-semibold text-[#263F35]">
                  {t(`statuses.descent.${latestExpedition.descent_status}`)}
                </span>
              </div>
              <div>
                <span className="text-[#607565]">{t('history.syncLabel')}: </span>
                <span className="font-semibold text-[#263F35]">
                  {t(`statuses.sync.${latestExpedition.sync_status}`)}
                </span>
              </div>
            </div>

            {latestCheckinStamp && (
              <div className="rounded-xl border border-[#263F35]/15 bg-[#F7F5ED]/85 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#3E5246]">
                <div className="flex items-center gap-2 font-medium text-[#263F35]">
                  <Stamp className="h-3.5 w-3.5 text-[#263F35]" aria-hidden="true" />
                  <span>
                    {t('qrStamp.historyStampTag', {
                      post: latestCheckinStamp.post_name,
                      officer: latestCheckinStamp.officer_id,
                    })}
                  </span>
                </div>
                <span className="text-[11px] text-[#607565]">
                  {formatDateTime(latestCheckinStamp.verified_at)}
                </span>
              </div>
            )}

            {latestDescentStamp && latestExpedition.verification_status && (
              <div className="rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#263F35]">
                <div className="flex items-center gap-2 font-semibold">
                  <Stamp className="h-3.5 w-3.5 text-[#263F35]" aria-hidden="true" />
                  <span>
                    {t('descentVerify.stampDescentApprovedTitle', {
                      status: t(`statuses.verification.${latestExpedition.verification_status}`),
                    })}
                  </span>
                </div>
                <span className="font-mono font-bold">
                  {t('descentVerify.pointsBadge', {
                    points: latestExpedition.points_earned,
                  })}
                </span>
              </div>
            )}

            {onOpenExpeditionPhotoStep && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenExpeditionPhotoStep('logistics')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('cv.tabLogisticsPhoto')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExpeditionPhotoStep('qr')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('qrStamp.tabCheckinQr')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExpeditionPhotoStep('descent')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('cv.tabDescentPhoto')}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-[#3E5246]">{t('home.noExpeditionYet')}</p>
        )}
      </section>

      {/* Active Stage 6: Watershed Hotspot Contributions & Badges */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/35 p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#263F35]">
            <Award className="h-4 w-4 text-[#607565]" aria-hidden="true" />
            <h2>{t('home.hotspotImpactTitle')}</h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('peta')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
          >
            <Award className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('home.openBadgesBtn')}</span>
          </button>
        </div>

        <p className="text-xs text-[#3E5246] leading-relaxed">
          {t('home.hotspotImpactSummary', {
            reported: myHotspots.length,
            cleaned: myCleanedHotspots,
            badges: earnedBadgesCount,
            totalBadges: badges.length,
          })}
        </p>
      </section>
    </div>
  );
};
