import React, { useMemo, useState } from 'react';
import { MapPin, Mountain, Search, Stamp, Trash2 } from 'lucide-react';
import { MOUNTAIN_REGISTRY, getMountainName, getTrailName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  ExpeditionRecord,
  HikerProfile,
  HotspotReport,
  UserRole,
  VerificationRecord,
} from '../types/huluguard';

interface HistoryPageProps {
  role: UserRole;
  activeHiker: HikerProfile;
  expeditions: ExpeditionRecord[];
  verifications: VerificationRecord[];
  hotspots?: HotspotReport[];
  onDeleteExpedition: (expeditionId: string) => Promise<void>;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  role,
  activeHiker,
  expeditions,
  verifications,
  hotspots = [],
  onDeleteExpedition,
}) => {
  const { t, formatDate, formatDateTime, formatNumber } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [mountainFilter, setMountainFilter] = useState('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const scopedExpeditions = useMemo(() => {
    // Hikers see strictly their own connected cross-mountain expeditions; Officers see all local records
    return role === 'pendaki'
      ? expeditions.filter((e) => e.hiker_uuid === activeHiker.id)
      : expeditions;
  }, [role, expeditions, activeHiker.id]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedExpeditions.filter((exp) => {
      if (mountainFilter !== 'ALL' && exp.mountain_id !== mountainFilter) {
        return false;
      }
      if (!q) return true;
      const mName = getMountainName(exp.mountain_id).toLowerCase();
      const tName = getTrailName(exp.mountain_id, exp.trail_id).toLowerCase();
      return (
        mName.includes(q) ||
        tName.includes(q) ||
        exp.hiker_id.toLowerCase().includes(q) ||
        exp.hiker_name.toLowerCase().includes(q) ||
        exp.id.toLowerCase().includes(q)
      );
    });
  }, [scopedExpeditions, mountainFilter, searchQuery]);

  const filteredHotspots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const scoped =
      role === 'pendaki'
        ? hotspots.filter((h) => h.reporter_hiker_uuid === activeHiker.id)
        : hotspots;
    return scoped.filter((spot) => {
      if (mountainFilter !== 'ALL' && spot.mountain_id !== mountainFilter) {
        return false;
      }
      if (!q) return true;
      const mName = getMountainName(spot.mountain_id).toLowerCase();
      return (
        mName.includes(q) ||
        spot.area_label.toLowerCase().includes(q) ||
        spot.watershed_name.toLowerCase().includes(q) ||
        spot.reporter_hiker_id.toLowerCase().includes(q) ||
        spot.reporter_name.toLowerCase().includes(q)
      );
    });
  }, [hotspots, role, activeHiker.id, mountainFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
          {t('history.title')}
        </h1>
        <p className="text-sm text-[#3E5246] max-w-2xl">
          {t('history.subtitle')}
        </p>
      </div>

      {/* Search & Mountain Filter Bar */}
      <div className="grid gap-3 sm:grid-cols-12">
        <div className="sm:col-span-7 relative">
          <Search
            className="h-4 w-4 text-[#607565] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label={t('history.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('history.searchPlaceholder')}
            className="w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] pl-10 pr-4 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-5">
          <select
            aria-label={t('history.filterAllMountains')}
            value={mountainFilter}
            onChange={(e) => setMountainFilter(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
          >
            <option value="ALL">{t('history.filterAllMountains')}</option>
            {MOUNTAIN_REGISTRY.map((m) => (
              <option key={m.id} value={m.id}>
                {m.mountain_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Expedition Cards */}
      {filtered.length === 0 ? (
        <section className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-8 text-center space-y-1.5">
          <h2 className="text-base font-semibold text-[#263F35]">
            {t('history.emptyTitle')}
          </h2>
          <p className="text-sm text-[#3E5246]">{t('history.emptyDesc')}</p>
        </section>
      ) : (
        <ul className="space-y-3" data-testid="expedition-history-list">
          {filtered.map((exp) => (
            <li
              key={exp.id}
              className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Mountain className="h-4 w-4 text-[#607565]" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-[#263F35]">
                      {getMountainName(exp.mountain_id)}
                    </h2>
                  </div>
                  <p className="text-sm text-[#3E5246]">
                    {getTrailName(exp.mountain_id, exp.trail_id)} ·{' '}
                    {formatDate(exp.expedition_date)}
                  </p>
                </div>

                <div className="text-left sm:text-right font-mono text-xs text-[#607565] space-y-0.5">
                  <div className="font-semibold text-[#263F35]">
                    {exp.hiker_name} · {exp.hiker_id}
                  </div>
                  <div>
                    {t('history.expeditionUuidLabel')}: {exp.id.slice(0, 13)}…
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#263F35]/10 pt-3 text-xs">
                <div>
                  <div className="text-[#607565]">{t('history.checkinStatusLabel')}</div>
                  <div className="mt-0.5 font-semibold text-[#263F35]">
                    {t(`statuses.checkin.${exp.checkin_status}`)}
                  </div>
                </div>
                <div>
                  <div className="text-[#607565]">{t('history.descentStatusLabel')}</div>
                  <div className="mt-0.5 font-semibold text-[#263F35]">
                    {exp.verification_status
                      ? `${t(`statuses.verification.${exp.verification_status}`)} (${exp.verification_status})`
                      : t(`statuses.descent.${exp.descent_status}`)}
                  </div>
                </div>
                <div>
                  <div className="text-[#607565]">{t('history.pointsLabel')}</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[#263F35]">
                    {formatNumber(exp.points_earned)}
                  </div>
                </div>
                <div>
                  <div className="text-[#607565]">{t('history.syncLabel')}</div>
                  <div
                    className={`mt-0.5 font-semibold ${
                      exp.sync_status === 'CONFLICT_REVIEW'
                        ? 'text-[#8C3B2B]'
                        : 'text-[#263F35]'
                    }`}
                  >
                    {t(`statuses.sync.${exp.sync_status}`)}
                  </div>
                </div>
              </div>

              {(() => {
                const checkinStamp = verifications.find(
                  (v) => v.expedition_id === exp.id && v.verification_stage === 'CHECKIN'
                );
                const descentStamp = verifications.find(
                  (v) => v.expedition_id === exp.id && v.verification_stage === 'DESCENT'
                );
                if (!checkinStamp && !descentStamp) return null;
                return (
                  <div className="space-y-2">
                    {checkinStamp && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/40 px-3.5 py-2 text-xs text-[#3E5246]">
                        <div className="flex items-center gap-1.5 font-medium text-[#263F35]">
                          <Stamp className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                          <span>
                            {t('qrStamp.historyStampTag', {
                              post: checkinStamp.post_name,
                              officer: checkinStamp.officer_id,
                            })}
                          </span>
                        </div>
                        <span className="text-[11px] text-[#607565]">
                          {formatDateTime(checkinStamp.verified_at)}
                        </span>
                      </div>
                    )}
                    {descentStamp && exp.verification_status && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/65 px-3.5 py-2 text-xs text-[#263F35]">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <Stamp className="h-3.5 w-3.5 text-[#263F35]" aria-hidden="true" />
                          <span>
                            {t('descentVerify.stampDescentApprovedTitle', {
                              status: t(`statuses.verification.${exp.verification_status}`),
                            })}{' '}
                            · {descentStamp.post_name} · {descentStamp.officer_id}
                          </span>
                        </div>
                        <span className="font-mono font-bold">
                          {t('descentVerify.pointsBadge', { points: exp.points_earned })}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {exp.personal_notes && (
                <p className="text-xs text-[#3E5246] bg-[#EAE9DD]/45 rounded-xl px-3.5 py-2">
                  <span className="font-medium text-[#263F35]">{t('common.notes')}: </span>
                  {exp.personal_notes}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {confirmDeleteId === exp.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[#8C3B2B]">
                      {t('history.confirmDeletePrompt')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[38px] rounded-lg border border-[#263F35]/20 px-3 py-1.5 text-xs font-medium text-[#263F35]"
                    >
                      {t('history.cancelBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onDeleteExpedition(exp.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[38px] rounded-lg bg-[#8C3B2B] px-3 py-1.5 text-xs font-medium text-[#F7F5ED]"
                    >
                      {t('history.confirmBtn')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`${t('history.deleteBtn')} ${getMountainName(exp.mountain_id)}`}
                    onClick={() => setConfirmDeleteId(exp.id)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#607565] hover:bg-[#EAE9DD] hover:text-[#8C3B2B]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('history.deleteBtn')}</span>
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Stage 6: Cross-Mountain Watershed Hotspot Reports */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center gap-2 text-lg font-semibold text-[#263F35]">
          <MapPin className="h-5 w-5 text-[#607565]" aria-hidden="true" />
          <h2>{t('history.hotspotsTitle')}</h2>
        </div>

        {filteredHotspots.length === 0 ? (
          <p className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-5 text-sm text-[#3E5246]">
            {t('history.hotspotsEmpty')}
          </p>
        ) : (
          <ul className="space-y-3" data-testid="hotspot-history-list">
            {filteredHotspots.map((spot) => (
              <li
                key={spot.id}
                className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-5 space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#263F35]">
                      {spot.area_label}
                    </h3>
                    <p className="text-xs text-[#3E5246]">
                      {getMountainName(spot.mountain_id)} · {spot.watershed_name} ·{' '}
                      {formatDateTime(spot.captured_at)}
                    </p>
                  </div>
                  <div className="font-mono text-xs text-[#607565] sm:text-right">
                    <div className="font-semibold text-[#263F35]">
                      {spot.reporter_name} · {spot.reporter_hiker_id}
                    </div>
                    <div>{t(`statuses.sync.${spot.sync_status}`)}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#263F35]/10 pt-2.5 text-xs">
                  <div>
                    <div className="text-[#607565]">{t('hotspot.severityLabel')}</div>
                    <div className="mt-0.5 font-semibold text-[#263F35]">
                      {t(`hotspot.severity.${spot.tingkat_keparahan}`)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#607565]">{t('hotspot.filterStatusAll')}</div>
                    <div className="mt-0.5 font-semibold text-[#263F35]">
                      {t(`hotspot.status.${spot.status}`)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#607565]">{t('history.hotspotVolumeLabel')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#263F35]">
                      {formatNumber(spot.estimasi_volume_liter)} L
                    </div>
                  </div>
                  <div>
                    <div className="text-[#607565]">{t('history.hotspotPointsLabel')}</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[#263F35]">
                      +{formatNumber(spot.points_awarded)}
                    </div>
                  </div>
                </div>

                {spot.ai_analysis?.perlu_verifikasi_online && (
                  <p className="text-[11px] font-medium text-[#8C623D]">
                    {t('hotspot.pendingOnlineVerifyTag')}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
