import React from 'react';
import { ClipboardCheck, MapPin, ShieldCheck } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type {
  AppPage,
  AppSettings,
  ExpeditionRecord,
  HotspotReport,
} from '../types/huluguard';

interface OfficerHomeProps {
  expeditions: ExpeditionRecord[];
  hotspots?: HotspotReport[];
  settings: AppSettings;
  onNavigate: (page: AppPage) => void;
}

export const OfficerHome: React.FC<OfficerHomeProps> = ({
  expeditions,
  hotspots = [],
  settings,
  onNavigate,
}) => {
  const { t, formatNumber } = useI18n();

  const awaitingCheckinCount = expeditions.filter(
    (e) => e.checkin_status === 'AWAITING_CHECKIN'
  ).length;
  const onMountainCount = expeditions.filter(
    (e) =>
      e.checkin_status === 'VERIFIED_CHECKIN' &&
      e.descent_status !== 'VERIFIED_DESCENT'
  ).length;
  const completedCount = expeditions.filter(
    (e) => e.descent_status === 'VERIFIED_DESCENT'
  ).length;
  const conflictCount = expeditions.filter(
    (e) => e.sync_status === 'CONFLICT_REVIEW'
  ).length;

  const hotspotReportedCount = hotspots.filter((h) => h.status === 'dilaporkan').length;
  const hotspotSevereActiveCount = hotspots.filter(
    (h) => h.tingkat_keparahan === 'parah' && h.status !== 'bersih'
  ).length;
  const hotspotOnlineQueueCount = hotspots.filter(
    (h) => Boolean(h.ai_analysis?.perlu_verifikasi_online)
  ).length;
  const hotspotCleanedCount = hotspots.filter((h) => h.status === 'bersih').length;

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/55 p-6 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wide text-[#607565]">
              {t('home.officerEyebrow')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
              {t('home.officerTitle')}
            </h1>
            <p className="text-xs leading-relaxed text-[#3E5246] max-w-2xl">
              {t('home.officerAuthBoundary')}
            </p>
          </div>

          <div className="rounded-xl border border-[#263F35]/15 bg-[#F7F5ED] px-4 py-3 space-y-1 shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-[#607565]">
              {t('home.officerIdLabel')}
            </div>
            <div className="text-base font-mono font-bold text-[#263F35]">
              {settings.officer_id}
            </div>
            <div className="text-xs text-[#3E5246]">{settings.officer_name}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">{t('home.awaitingCheckinCount')}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(awaitingCheckinCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">{t('home.verifiedCheckinCount')}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(onMountainCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">{t('home.completedCount')}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(completedCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] p-4">
            <div className="text-xs text-[#607565]">{t('home.conflictCount')}</div>
            <div
              className={`mt-1 text-2xl font-semibold tabular-nums ${
                conflictCount > 0 ? 'text-[#8C3B2B]' : 'text-[#263F35]'
              }`}
            >
              {formatNumber(conflictCount)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('pemeriksaan')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B]"
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>{t('home.openInspectionsBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('peta')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2.5 text-sm font-medium text-[#263F35] transition-colors hover:bg-[#EAE9DD]"
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>{t('nav.map')}</span>
          </button>
        </div>
      </section>

      {/* Stage 6: Watershed Hotspot & Pilot Audit Overview */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
          <MapPin className="h-4 w-4 text-[#607565]" aria-hidden="true" />
          <h2>{t('home.officerHotspotSectionTitle')}</h2>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('home.officerHotspotsReported')}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(hotspotReportedCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('home.officerHotspotsSevere')}</div>
            <div
              className={`mt-1 text-xl font-semibold tabular-nums ${
                hotspotSevereActiveCount > 0 ? 'text-[#8C3B2B]' : 'text-[#263F35]'
              }`}
            >
              {formatNumber(hotspotSevereActiveCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('home.officerHotspotsOnlineQueue')}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[#8C623D]">
              {formatNumber(hotspotOnlineQueueCount)}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('home.officerHotspotsCleaned')}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[#263F35]">
              {formatNumber(hotspotCleanedCount)}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#263F35]">
          <ShieldCheck className="h-4 w-4 text-[#607565]" aria-hidden="true" />
          <h2>{t('inspections.verificationNoteTitle')}</h2>
        </div>
        <p className="text-sm leading-relaxed text-[#3E5246]">
          {t('inspections.verificationNoteBody')}
        </p>
      </section>
    </div>
  );
};
