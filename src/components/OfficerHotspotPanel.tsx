import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, MapPin, Mountain, RefreshCw, ShieldCheck } from 'lucide-react';
import { getMountainName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  AppSettings,
  ExpeditionRecord,
  HotspotClassId,
  HotspotReport,
  HotspotSeverity,
  HotspotStatus,
} from '../types/huluguard';
import {
  HOTSPOT_CLASSES,
  HOTSPOT_SEVERITIES,
  HOTSPOT_STATUSES,
  applyOfficerHotspotReview,
  computeMountainReports,
  formatMountainReportsCsv,
  formatMountainReportsJson,
} from '../utils/hotspotDomain';

interface OfficerHotspotPanelProps {
  hotspots: HotspotReport[];
  expeditions: ExpeditionRecord[];
  settings: AppSettings;
  onUpdateHotspot: (updated: HotspotReport) => Promise<void>;
}

export const OfficerHotspotPanel: React.FC<OfficerHotspotPanelProps> = ({
  hotspots,
  expeditions,
  settings,
  onUpdateHotspot,
}) => {
  const { t, formatDateTime, formatNumber } = useI18n();
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'NEEDS_VERIFY' | 'SEVERE'>('ALL');
  const filteredHotspots = useMemo(() => {
    return hotspots.filter((h) => {
      if (queueFilter === 'NEEDS_VERIFY') {
        return Boolean(h.ai_analysis?.perlu_verifikasi_online);
      }
      if (queueFilter === 'SEVERE') {
        return h.tingkat_keparahan === 'parah' && h.status !== 'bersih';
      }
      return true;
    });
  }, [hotspots, queueFilter]);

  const [selectedId, setSelectedId] = useState<string>(hotspots[0]?.id ?? '');
  const selectedSpot = useMemo(
    () =>
      filteredHotspots.find((h) => h.id === selectedId) ??
      filteredHotspots[0] ??
      hotspots[0] ??
      null,
    [filteredHotspots, hotspots, selectedId]
  );

  const [editClasses, setEditClasses] = useState<HotspotClassId[]>(['plastik']);
  const [editVolume, setEditVolume] = useState<number>(10);
  const [editSeverity, setEditSeverity] = useState<HotspotSeverity>('sedang');
  const [editStatus, setEditStatus] = useState<HotspotStatus>('dilaporkan');
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!selectedSpot) return;
    setEditClasses(selectedSpot.kelas_sampah);
    setEditVolume(selectedSpot.estimasi_volume_liter);
    setEditSeverity(selectedSpot.tingkat_keparahan);
    setEditStatus(selectedSpot.status);
    setEditNote(selectedSpot.officer_note);
    setSavedNotice(false);
  }, [selectedSpot?.id]);

  const mountainReports = useMemo(
    () => computeMountainReports({ expeditions, hotspots }),
    [expeditions, hotspots]
  );
  const [exportedFormat, setExportedFormat] = useState<'CSV' | 'JSON' | null>(null);
  const [serverSummaryNotice, setServerSummaryNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [checkingServer, setCheckingServer] = useState(false);

  const handleCheckServerSummary = async () => {
    setCheckingServer(true);
    try {
      const resp = await fetch('/api/mountains/summary');
      if (!resp.ok) throw new Error('HTTP_ERROR');
      const data = (await resp.json()) as {
        mountains?: Array<{ total_expeditions?: number; hotspot_total?: number }>;
      };
      const rows = Array.isArray(data.mountains) ? data.mountains : [];
      const expTotal = rows.reduce((sum, r) => sum + (r.total_expeditions ?? 0), 0);
      const spotTotal = rows.reduce((sum, r) => sum + (r.hotspot_total ?? 0), 0);
      setServerSummaryNotice({
        ok: true,
        text: t('mountainReport.serverSummaryNote', {
          expeditions: expTotal,
          hotspots: spotTotal,
        }),
      });
    } catch {
      setServerSummaryNotice({
        ok: false,
        text: t('mountainReport.serverSummaryError'),
      });
    } finally {
      setCheckingServer(false);
    }
  };

  const handleDownloadReport = (format: 'CSV' | 'JSON') => {
    const content =
      format === 'CSV'
        ? formatMountainReportsCsv(mountainReports)
        : formatMountainReportsJson(mountainReports);
    const mime = format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
    const ext = format === 'CSV' ? 'csv' : 'json';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `huluguard-laporan-gunung-${new Date().toISOString().slice(0, 10)}.${ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportedFormat(format);
  };

  const toggleClass = (cls: HotspotClassId) => {
    setEditClasses((prev) => {
      if (prev.includes(cls)) {
        const next = prev.filter((c) => c !== cls);
        return next.length > 0 ? next : ['lainnya'];
      }
      return [...prev, cls];
    });
  };

  const handleSaveOfficerDecision = async () => {
    if (!selectedSpot) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      const updated = applyOfficerHotspotReview({
        hotspot: selectedSpot,
        officerId: settings.officer_id,
        officerName: settings.officer_name,
        nextClasses: editClasses,
        nextVolumeLiter: editVolume,
        nextSeverity: editSeverity,
        nextStatus: editStatus,
        officerNote: editNote,
      });
      await onUpdateHotspot(updated);
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Officer Hotspot Moderation & Overrides */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-lg font-semibold text-[#263F35]">
            <MapPin className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
            <h2>{t('hotspot.officerPanelTitle')}</h2>
          </div>
          <p className="text-xs leading-relaxed text-[#3E5246]">
            {t('hotspot.officerPanelSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'ALL', label: t('hotspot.filterOfficerAll') },
              { id: 'NEEDS_VERIFY', label: t('hotspot.filterOfficerNeedsVerify') },
              { id: 'SEVERE', label: t('hotspot.filterOfficerSevere') },
            ] as const
          ).map((f) => {
            const active = queueFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setQueueFilter(f.id)}
                className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#263F35] text-[#F7F5ED]'
                    : 'border border-[#263F35]/20 bg-[#EAE9DD]/55 text-[#263F35] hover:bg-[#EAE9DD]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="grid gap-5 lg:grid-cols-12">
          <ul className="lg:col-span-5 space-y-2 max-h-[380px] overflow-y-auto pr-1">
            {filteredHotspots.length === 0 ? (
              <li className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/40 p-4 text-xs text-[#607565]">
                {t('hotspot.noHotspotsMatch')}
              </li>
            ) : (
              filteredHotspots.map((spot) => {
                const active = selectedSpot?.id === spot.id;
                return (
                  <li key={spot.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(spot.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors space-y-1 ${
                        active
                          ? 'border-[#263F35] bg-[#EAE9DD]/75'
                          : 'border-[#263F35]/12 bg-[#F7F5ED] hover:bg-[#EAE9DD]/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-[#263F35]">
                          {spot.area_label}
                        </span>
                        <span className="text-[11px] font-semibold text-[#607565]">
                          {t(`hotspot.status.${spot.status}`)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#3E5246]">
                        {getMountainName(spot.mountain_id)} · {spot.reporter_hiker_id}
                      </div>
                      {spot.ai_analysis?.perlu_verifikasi_online && (
                        <div className="text-[11px] font-medium text-[#8C623D]">
                          {t('hotspot.pendingOnlineVerifyTag')}
                        </div>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>

          {selectedSpot && (
            <div className="lg:col-span-7 rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/35 p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#263F35]/10 pb-3 text-xs">
                <div>
                  <div className="text-sm font-semibold text-[#263F35]">
                    {selectedSpot.area_label}
                  </div>
                  <div className="text-[#607565]">
                    {getMountainName(selectedSpot.mountain_id)} · {selectedSpot.watershed_name}
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-[#607565]">
                  <div>{formatDateTime(selectedSpot.captured_at)}</div>
                  {selectedSpot.ai_analysis && (
                    <div>{t(`hotspot.sourceLabel.${selectedSpot.ai_analysis.sumber}`)}</div>
                  )}
                </div>
              </div>

              {selectedSpot.photo_data_url && (
                <div className="overflow-hidden rounded-xl border border-[#263F35]/15">
                  <img
                    src={selectedSpot.photo_data_url}
                    alt={selectedSpot.area_label}
                    className="h-36 w-full object-cover"
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {HOTSPOT_CLASSES.map((cls) => {
                  const active = editClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleClass(cls)}
                      className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-medium ${
                        active
                          ? 'bg-[#263F35] text-[#F7F5ED]'
                          : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35]'
                      }`}
                    >
                      {t(`hotspot.classes.${cls}`)}
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-3 text-xs">
                <div>
                  <label className="block font-medium text-[#263F35]">
                    {t('hotspot.manualVolumeLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={editVolume}
                    onChange={(e) => setEditVolume(Number(e.target.value))}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#263F35]">
                    {t('hotspot.manualSeverityLabel')}
                  </label>
                  <select
                    value={editSeverity}
                    onChange={(e) => setEditSeverity(e.target.value as HotspotSeverity)}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                  >
                    {HOTSPOT_SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {t(`hotspot.severity.${sev}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#263F35]">
                    {t('hotspot.filterStatusAll')}
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as HotspotStatus)}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                  >
                    {HOTSPOT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {t(`hotspot.status.${st}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <textarea
                rows={2}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder={t('hotspot.manualNotesPlaceholder')}
                className="w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs sm:text-sm text-[#263F35]"
              />

              {savedNotice && (
                <div className="rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 flex items-center gap-2 text-xs font-semibold text-[#263F35]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('hotspot.officerSavedNotice')}</span>
                </div>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveOfficerDecision()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs sm:text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{t('hotspot.officerUpdateBtn')}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Stage 6: Authorized Mountain & Watershed Reports */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-lg font-semibold text-[#263F35]">
              <Mountain className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
              <h2>{t('mountainReport.title')}</h2>
            </div>
            <p className="text-xs text-[#3E5246]">{t('mountainReport.subtitle')}</p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={checkingServer}
              onClick={() => void handleCheckServerSummary()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-3 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingServer ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{t('mountainReport.refreshServerBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport('CSV')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-3 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('mountainReport.exportCsvBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport('JSON')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-3 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('mountainReport.exportJsonBtn')}</span>
            </button>
          </div>
        </div>

        {serverSummaryNotice && (
          <div
            role="status"
            data-testid="mountain-server-summary"
            className="rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/55 px-3.5 py-2 text-xs font-medium text-[#263F35]"
          >
            {serverSummaryNotice.text}
          </div>
        )}

        {exportedFormat && (
          <div
            role="status"
            data-testid="mountain-report-exported"
            className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/65 px-3.5 py-2 flex items-center gap-2 text-xs font-medium text-[#263F35]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('mountainReport.exportedNotice', { format: exportedFormat })}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#263F35]/12 text-[#607565]">
                <th className="py-2.5 pr-3">{t('mountainReport.colMountain')}</th>
                <th className="py-2.5 pr-3">{t('mountainReport.colExpeditions')}</th>
                <th className="py-2.5 pr-3">{t('mountainReport.colHotspots')}</th>
                <th className="py-2.5 pr-3">{t('mountainReport.colVolume')}</th>
                <th className="py-2.5 text-right">{t('mountainReport.colSevere')}</th>
              </tr>
            </thead>
            <tbody>
              {mountainReports.map((row) => {
                const activeSpots = row.hotspot_reported + row.hotspot_verified;
                return (
                  <tr
                    key={row.mountain_id}
                    className="border-b border-[#263F35]/8 last:border-b-0"
                  >
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-[#263F35]">{row.mountain_name}</div>
                      <div className="text-[11px] text-[#607565]">{row.province}</div>
                    </td>
                    <td className="py-3 pr-3 font-mono text-[#263F35]">
                      {formatNumber(row.total_expeditions)} / {formatNumber(row.verified_descents)}
                    </td>
                    <td className="py-3 pr-3 font-mono text-[#263F35]">
                      {formatNumber(activeSpots)} / {formatNumber(row.hotspot_cleaned)}
                    </td>
                    <td className="py-3 pr-3 font-mono text-[#3E5246]">
                      {formatNumber(row.estimated_volume_liter)} L
                    </td>
                    <td
                      className={`py-3 text-right font-mono font-bold ${
                        row.severe_active_count > 0 ? 'text-[#8C3B2B]' : 'text-[#263F35]'
                      }`}
                    >
                      {formatNumber(row.severe_active_count)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
