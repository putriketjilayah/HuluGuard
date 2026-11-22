import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  Compass,
  ImagePlus,
  Loader2,
  MapPin,
  Mountain,
  ShieldCheck,
  Sparkles,
  Trophy,
  WifiOff,
} from 'lucide-react';
import { MOUNTAIN_REGISTRY, getMountainName, getTrailName } from '../constants/mountains';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import {
  analyzeHotspotOfflineLayer2,
  analyzeHotspotViaGeminiProxy,
} from '../services/cvDetectionService';
import type {
  ExpeditionRecord,
  HikerProfile,
  HotspotAiAnalysis,
  HotspotClassId,
  HotspotReport,
  HotspotSeverity,
  HotspotStatus,
} from '../types/huluguard';
import { generateUuid } from '../utils/hikerDomain';
import {
  HOTSPOT_CLASSES,
  HOTSPOT_SEVERITIES,
  computeContributorBadges,
  computeHotspotPoints,
  computeMountainLeaderboard,
  getMountainGeoAnchor,
} from '../utils/hotspotDomain';
import { compressImageFile, createDemoHotspotPhoto } from '../utils/imageCapture';

interface HotspotMapReportPageProps {
  activeHiker: HikerProfile;
  expeditions: ExpeditionRecord[];
  hotspots: HotspotReport[];
  offlineState: OfflineAppState;
  onSaveHotspot: (hotspot: HotspotReport) => Promise<void>;
}

type SubTab = 'map' | 'report' | 'gamification';

const SEVERITY_COLORS: Record<HotspotSeverity, string> = {
  ringan: '#3E6B58',
  sedang: '#B78D68',
  parah: '#8C3B2B',
};

function createHotspotDivIcon(
  severity: HotspotSeverity,
  status: HotspotStatus,
  isSelected: boolean
): L.DivIcon {
  const fill = status === 'bersih' ? '#607565' : SEVERITY_COLORS[severity];
  const ring = isSelected ? '#263F35' : '#F7F5ED';
  const badge = status === 'bersih' ? '✓' : status === 'terverifikasi' ? '★' : '!';
  return L.divIcon({
    className: 'huluguard-marker-icon',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
    html: `<div style="width:30px;height:30px;border-radius:9999px;background:${fill};border:3px solid ${ring};color:#F7F5ED;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;box-shadow:0 2px 8px rgba(38,63,53,0.28);">${badge}</div>`,
  });
}

export const HotspotMapReportPage: React.FC<HotspotMapReportPageProps> = ({
  activeHiker,
  expeditions,
  hotspots,
  offlineState,
  onSaveHotspot,
}) => {
  const { t, language, formatDateTime, formatNumber } = useI18n();
  const [subTab, setSubTab] = useState<SubTab>('map');

  // Map filters
  const [severityFilter, setSeverityFilter] = useState<HotspotSeverity | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<HotspotStatus | 'ALL'>('ALL');
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(hotspots[0]?.id ?? null);

  // Leaflet refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const severityLayersRef = useRef<Record<HotspotSeverity, L.LayerGroup> | null>(null);
  const [reverifyingId, setReverifyingId] = useState<string | null>(null);
  const [reverifyFeedback, setReverifyFeedback] = useState<{ id: string; ok: boolean; text: string } | null>(null);

  // Report form state
  const [mountainId, setMountainId] = useState(MOUNTAIN_REGISTRY[0].id);
  const selectedMountain = useMemo(
    () => MOUNTAIN_REGISTRY.find((m) => m.id === mountainId) ?? MOUNTAIN_REGISTRY[0],
    [mountainId]
  );
  const [trailId, setTrailId] = useState(MOUNTAIN_REGISTRY[0].trails[0].id);
  const [areaLabel, setAreaLabel] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [latitude, setLatitude] = useState<number | null>(
    getMountainGeoAnchor(MOUNTAIN_REGISTRY[0].id).lat
  );
  const [longitude, setLongitude] = useState<number | null>(
    getMountainGeoAnchor(MOUNTAIN_REGISTRY[0].id).lng
  );
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsSource, setGpsSource] = useState<'gps' | 'manual_trail'>('manual_trail');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);

  const [geminiConsent, setGeminiConsent] = useState(false);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<HotspotAiAnalysis | null>(null);

  const [selectedClasses, setSelectedClasses] = useState<HotspotClassId[]>(['plastik']);
  const [volumeLiter, setVolumeLiter] = useState<number>(10);
  const [severity, setSeverity] = useState<HotspotSeverity>('sedang');
  const [manualNotes, setManualNotes] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);
  const [saving, setSaving] = useState(false);

  // Gamification leaderboard filter
  const [leaderboardMountain, setLeaderboardMountain] = useState<string | 'ALL'>('ALL');

  const filteredHotspots = useMemo(() => {
    return hotspots.filter((spot) => {
      if (severityFilter !== 'ALL' && spot.tingkat_keparahan !== severityFilter) return false;
      if (statusFilter !== 'ALL' && spot.status !== statusFilter) return false;
      return true;
    });
  }, [hotspots, severityFilter, statusFilter]);

  const selectedSpot = useMemo(
    () =>
      filteredHotspots.find((s) => s.id === selectedSpotId) ??
      filteredHotspots[0] ??
      null,
    [filteredHotspots, selectedSpotId]
  );

  const severityCounts = useMemo(() => {
    const counts: Record<HotspotSeverity, number> = {
      ringan: 0,
      sedang: 0,
      parah: 0,
    };
    for (const spot of hotspots) {
      if (statusFilter !== 'ALL' && spot.status !== statusFilter) continue;
      counts[spot.tingkat_keparahan] += 1;
    }
    return counts;
  }, [hotspots, statusFilter]);

  // Initialize Leaflet map with three severity-grouped L.layerGroup layers
  useEffect(() => {
    if (subTab !== 'map') {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        severityLayersRef.current = null;
      }
      return;
    }

    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const initialAnchor = getMountainGeoAnchor(MOUNTAIN_REGISTRY[0].id);
    const map = L.map(container, {
      center: [initialAnchor.lat, initialAnchor.lng],
      zoom: 9,
      zoomControl: true,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);

    const groups: Record<HotspotSeverity, L.LayerGroup> = {
      ringan: L.layerGroup().addTo(map),
      sedang: L.layerGroup().addTo(map),
      parah: L.layerGroup().addTo(map),
    };
    mapInstanceRef.current = map;
    severityLayersRef.current = groups;

    // Ensure proper map sizing after layout settles
    const timer = window.setTimeout(() => {
      if (mapInstanceRef.current === map) {
        map.invalidateSize({ animate: false });
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
      severityLayersRef.current = null;
    };
  }, [subTab]);

  // Sync filtered hotspot markers into their respective severity LayerGroup
  useEffect(() => {
    const map = mapInstanceRef.current;
    const groups = severityLayersRef.current;
    if (!map || !groups) return;

    for (const sev of HOTSPOT_SEVERITIES) {
      groups[sev].clearLayers();
      const shouldShow = severityFilter === 'ALL' || severityFilter === sev;
      if (shouldShow && !map.hasLayer(groups[sev])) {
        groups[sev].addTo(map);
      } else if (!shouldShow && map.hasLayer(groups[sev])) {
        map.removeLayer(groups[sev]);
      }
    }

    const bounds: Array<[number, number]> = [];

    for (const spot of filteredHotspots) {
      const anchor = getMountainGeoAnchor(spot.mountain_id);
      const lat = spot.latitude ?? anchor.lat;
      const lng = spot.longitude ?? anchor.lng;
      bounds.push([lat, lng]);

      const marker = L.marker([lat, lng], {
        icon: createHotspotDivIcon(
          spot.tingkat_keparahan,
          spot.status,
          selectedSpot?.id === spot.id
        ),
      });

      const statusText = t(`hotspot.status.${spot.status}`);
      const sevText = t(`hotspot.severity.${spot.tingkat_keparahan}`);
      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4;color:#263F35;min-width:170px;">
          <strong>${spot.area_label}</strong><br/>
          <span>${getMountainName(spot.mountain_id)} · ${spot.watershed_name}</span><br/>
          <span>${statusText} · ${sevText} (~${spot.estimasi_volume_liter} L)</span>
        </div>`
      );
      marker.on('click', () => {
        setSelectedSpotId(spot.id);
      });
      marker.addTo(groups[spot.tingkat_keparahan]);
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: false });
    }
  }, [filteredHotspots, severityFilter, selectedSpot?.id, t]);

  const handleReverifySpotOnline = async (spot: HotspotReport) => {
    if (!spot.photo_data_url || !spot.gemini_consent_granted) {
      setReverifyFeedback({
        id: spot.id,
        ok: false,
        text: t('hotspot.reverifyConsentNeeded'),
      });
      return;
    }

    setReverifyingId(spot.id);
    setReverifyFeedback(null);
    try {
      const res = await analyzeHotspotViaGeminiProxy({
        dataUrl: spot.photo_data_url,
        consentGranted: true,
        language,
      });
      if (!res.ok) {
        setReverifyFeedback({ id: spot.id, ok: false, text: res.message });
        return;
      }

      const updated: HotspotReport = {
        ...spot,
        ai_analysis: res.analysis,
        kelas_sampah:
          !spot.officer_corrected && res.analysis.confidence > 0 && res.analysis.kelas_sampah.length > 0
            ? res.analysis.kelas_sampah
            : spot.kelas_sampah,
        estimasi_volume_liter:
          !spot.officer_corrected && res.analysis.confidence > 0
            ? res.analysis.estimasi_volumeLiter
            : spot.estimasi_volume_liter,
        tingkat_keparahan:
          !spot.officer_corrected && res.analysis.confidence > 0
            ? res.analysis.tingkat_keparahan
            : spot.tingkat_keparahan,
        updated_at: new Date().toISOString(),
        sync_status: 'PENDING_SYNC',
        version: spot.version + 1,
      };
      await onSaveHotspot(updated);
      setReverifyFeedback({
        id: spot.id,
        ok: true,
        text: t('hotspot.reverifyGeminiSuccess'),
      });
    } finally {
      setReverifyingId(null);
    }
  };

  const handleSelectMountain = (nextId: string) => {
    setMountainId(nextId);
    const m = MOUNTAIN_REGISTRY.find((x) => x.id === nextId);
    if (m?.trails[0]) setTrailId(m.trails[0].id);
    const anchor = getMountainGeoAnchor(nextId);
    if (gpsSource === 'manual_trail') {
      setLatitude(anchor.lat);
      setLongitude(anchor.lng);
    }
  };

  const handleCaptureGps = () => {
    setGpsMessage(null);
    const anchor = getMountainGeoAnchor(mountainId);
    if (!('geolocation' in navigator)) {
      setLatitude(anchor.lat);
      setLongitude(anchor.lng);
      setGpsAccuracy(null);
      setGpsSource('manual_trail');
      setGpsMessage(t('hotspot.gpsUnavailableError'));
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(Math.round(pos.coords.latitude * 10000) / 10000);
        setLongitude(Math.round(pos.coords.longitude * 10000) / 10000);
        setGpsAccuracy(Math.round(pos.coords.accuracy));
        setGpsSource('gps');
        setGpsLoading(false);
      },
      () => {
        setLatitude(anchor.lat);
        setLongitude(anchor.lng);
        setGpsAccuracy(null);
        setGpsSource('manual_trail');
        setGpsMessage(t('hotspot.gpsUnavailableError'));
        setGpsLoading(false);
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
    );
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubmitError(null);
    setAiError(null);
    const compressed = await compressImageFile(file);
    setPhotoDataUrl(compressed.dataUrl);
    setAiAnalysis(null);
    e.target.value = '';
  };

  const handleUseDemoPhoto = () => {
    setSubmitError(null);
    setAiError(null);
    const demo = createDemoHotspotPhoto();
    setPhotoDataUrl(demo.dataUrl);
    setAiAnalysis(null);
    if (!areaLabel.trim()) {
      setAreaLabel(getMountainGeoAnchor(mountainId).default_area_label);
    }
  };

  const applyAiResultToForm = (res: HotspotAiAnalysis) => {
    setAiAnalysis(res);
    if (res.confidence > 0 && res.kelas_sampah.length > 0) {
      setSelectedClasses(res.kelas_sampah);
      setVolumeLiter(res.estimasi_volumeLiter);
      setSeverity(res.tingkat_keparahan);
      if (!manualNotes.trim()) {
        setManualNotes(res.catatan);
      }
    }
  };

  const handleAnalyzeGemini = async () => {
    setAiError(null);
    setSubmitError(null);
    if (!photoDataUrl) {
      setSubmitError(t('hotspot.errorPhotoRequired'));
      return;
    }
    if (!geminiConsent) {
      setAiError(
        language === 'en'
          ? 'Please check explicit photo analysis consent first.'
          : 'Centang persetujuan eksplisit pengiriman foto terlebih dahulu.'
      );
      return;
    }
    setAnalyzingAi(true);
    try {
      const res = await analyzeHotspotViaGeminiProxy({
        dataUrl: photoDataUrl,
        consentGranted: true,
        language,
      });
      if (!res.ok) {
        setAiError(res.message);
        return;
      }
      applyAiResultToForm(res.analysis);
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleAnalyzeOffline = async () => {
    setAiError(null);
    setSubmitError(null);
    if (!photoDataUrl) {
      setSubmitError(t('hotspot.errorPhotoRequired'));
      return;
    }
    setAnalyzingAi(true);
    try {
      const res = await analyzeHotspotOfflineLayer2({
        dataUrl: photoDataUrl,
        language,
        hintSeverity: severity,
      });
      applyAiResultToForm(res);
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleReportWithoutDetection = () => {
    setAiError(null);
    setAnalyzingAi(false);
    setAiAnalysis({
      kelas_sampah: selectedClasses,
      estimasi_volumeLiter: volumeLiter,
      tingkat_keparahan: severity,
      confidence: 1,
      catatan: manualNotes.trim() || t('hotspot.sourceLabel.manual'),
      sumber: 'manual',
      perlu_verifikasi_online: false,
    });
  };

  const toggleClassChip = (cls: HotspotClassId) => {
    setSelectedClasses((prev) => {
      if (prev.includes(cls)) {
        const next = prev.filter((c) => c !== cls);
        return next.length > 0 ? next : ['lainnya'];
      }
      return [...prev, cls];
    });
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSavedBanner(false);

    if (!photoDataUrl) {
      setSubmitError(t('hotspot.errorPhotoRequired'));
      return;
    }
    if (areaLabel.trim().length < 3) {
      setSubmitError(t('hotspot.errorAreaRequired'));
      return;
    }

    const anchor = getMountainGeoAnchor(mountainId);
    const nowIso = new Date().toISOString();
    const record: HotspotReport = {
      id: generateUuid(),
      reporter_hiker_uuid: activeHiker.id,
      reporter_hiker_id: activeHiker.hiker_id,
      reporter_name: activeHiker.full_name,
      mountain_id: mountainId,
      trail_id: trailId,
      area_label: areaLabel.trim(),
      watershed_name: anchor.watershed_name,
      latitude: latitude ?? anchor.lat,
      longitude: longitude ?? anchor.lng,
      gps_accuracy_m: gpsAccuracy,
      gps_source: gpsSource,
      photo_data_url: photoDataUrl,
      gemini_consent_granted: geminiConsent,
      ai_analysis: aiAnalysis,
      kelas_sampah: selectedClasses,
      estimasi_volume_liter: Math.max(0, Number(volumeLiter) || 0),
      tingkat_keparahan: severity,
      status: 'dilaporkan',
      officer_corrected: false,
      officer_id: null,
      officer_name: null,
      officer_note: manualNotes.trim(),
      verified_at: null,
      cleaned_at: null,
      points_awarded: computeHotspotPoints('dilaporkan', severity),
      captured_at: nowIso,
      updated_at: nowIso,
      sync_status: 'PENDING_SYNC',
      version: 1,
    };

    setSaving(true);
    try {
      await onSaveHotspot(record);
      setSavedBanner(true);
      setSelectedSpotId(record.id);
      setAreaLabel('');
      setPhotoDataUrl('');
      setAiAnalysis(null);
      setManualNotes('');
      setGeminiConsent(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('STORAGE_FULL_QUOTA_EXCEEDED')) {
        setSubmitError(t('hotspot.errorStorageFull'));
      } else {
        setSubmitError(msg || 'Gagal menyimpan laporan titik sampah.');
      }
    } finally {
      setSaving(false);
    }
  };

  const badges = useMemo(
    () =>
      computeContributorBadges({
        hikerUuid: activeHiker.id,
        hotspots,
        expeditions,
      }),
    [activeHiker.id, hotspots, expeditions]
  );

  const leaderboard = useMemo(
    () =>
      computeMountainLeaderboard({
        mountainId: leaderboardMountain,
        expeditions,
        hotspots,
      }),
    [leaderboardMountain, expeditions, hotspots]
  );

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
          {t('hotspot.title')}
        </h1>
        <p className="text-sm text-[#3E5246] max-w-2xl">{t('hotspot.subtitle')}</p>
      </div>

      {/* Sub-Tabs */}
      <div role="tablist" aria-label={t('hotspot.title')} className="flex flex-wrap gap-2">
        {(
          [
            { id: 'map', labelKey: 'hotspot.tabMap', icon: MapPin },
            { id: 'report', labelKey: 'hotspot.tabReport', icon: Camera },
            { id: 'gamification', labelKey: 'hotspot.tabGamification', icon: Trophy },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-[#263F35] text-[#F7F5ED]'
                  : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{t(tab.labelKey)}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Interactive Leaflet Map & Hotspots */}
      {subTab === 'map' && (
        <div className="space-y-5">
          {/* Map Controls & Filters */}
          <div className="rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/55 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-medium text-[#263F35]">
                {offlineState.isOnline ? (
                  <Compass className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-4 w-4 text-[#8C623D]" aria-hidden="true" />
                )}
                <span>
                  {offlineState.isOnline
                    ? t('hotspot.mapOnlineNote')
                    : t('hotspot.mapOfflineNote')}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                <span className="text-[#607565] mr-1">{t('hotspot.severityGroupLabel')}:</span>
                {HOTSPOT_SEVERITIES.map((sev) => {
                  const activeGroup = severityFilter === sev;
                  return (
                    <button
                      key={sev}
                      type="button"
                      onClick={() =>
                        setSeverityFilter((prev) => (prev === sev ? 'ALL' : sev))
                      }
                      aria-pressed={activeGroup}
                      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 transition-colors ${
                        activeGroup
                          ? 'border-[#263F35] bg-[#263F35] text-[#F7F5ED]'
                          : 'border-[#263F35]/15 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: SEVERITY_COLORS[sev] }}
                      />
                      <span>
                        {t(`hotspot.severity.${sev}`)} ({formatNumber(severityCounts[sev])})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <select
                aria-label={t('hotspot.severityLabel')}
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value as HotspotSeverity | 'ALL')}
                className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs sm:text-sm text-[#263F35]"
              >
                <option value="ALL">{t('hotspot.filterSeverityAll')}</option>
                {HOTSPOT_SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>
                    {t(`hotspot.severity.${sev}`)} ({formatNumber(severityCounts[sev])})
                  </option>
                ))}
              </select>

              <select
                aria-label={t('hotspot.filterStatusAll')}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as HotspotStatus | 'ALL')}
                className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs sm:text-sm text-[#263F35]"
              >
                <option value="ALL">{t('hotspot.filterStatusAll')}</option>
                <option value="dilaporkan">{t('hotspot.status.dilaporkan')}</option>
                <option value="terverifikasi">{t('hotspot.status.terverifikasi')}</option>
                <option value="bersih">{t('hotspot.status.bersih')}</option>
              </select>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Leaflet Container with topographic grid fallback behind tiles */}
            <div className="lg:col-span-7 overflow-hidden rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]">
              <div
                ref={mapContainerRef}
                data-testid="hotspot-leaflet-map"
                style={{
                  backgroundImage:
                    'radial-gradient(rgba(38,63,53,0.08) 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                }}
                className="h-[340px] sm:h-[440px] w-full z-10"
              />
            </div>

            {/* Hotspot List & Detail */}
            <div className="lg:col-span-5 space-y-3">
              {filteredHotspots.length === 0 ? (
                <div className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-6 text-sm text-[#3E5246]">
                  {t('hotspot.noHotspotsMatch')}
                </div>
              ) : (
                <ul className="space-y-2.5 max-h-[440px] overflow-y-auto pr-1">
                  {filteredHotspots.map((spot) => {
                    const active = selectedSpot?.id === spot.id;
                    return (
                      <li key={spot.id}>
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setSelectedSpotId(spot.id);
                            const anchor = getMountainGeoAnchor(spot.mountain_id);
                            mapInstanceRef.current?.setView(
                              [spot.latitude ?? anchor.lat, spot.longitude ?? anchor.lng],
                              13,
                              { animate: false }
                            );
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedSpotId(spot.id);
                              const anchor = getMountainGeoAnchor(spot.mountain_id);
                              mapInstanceRef.current?.setView(
                                [spot.latitude ?? anchor.lat, spot.longitude ?? anchor.lng],
                                13,
                                { animate: false }
                              );
                            }
                          }}
                          className={`w-full cursor-pointer rounded-2xl border p-4 text-left transition-colors space-y-2 ${
                            active
                              ? 'border-[#263F35] bg-[#EAE9DD]/75'
                              : 'border-[#263F35]/12 bg-[#F7F5ED] hover:bg-[#EAE9DD]/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-[#263F35]">
                                {spot.area_label}
                              </div>
                              <div className="text-xs text-[#607565]">
                                {getMountainName(spot.mountain_id)} · {spot.watershed_name}
                              </div>
                            </div>
                            <span
                              style={{
                                backgroundColor:
                                  spot.status === 'bersih'
                                    ? '#607565'
                                    : SEVERITY_COLORS[spot.tingkat_keparahan],
                              }}
                              className="rounded-md px-2 py-0.5 text-[11px] font-semibold text-[#F7F5ED] shrink-0"
                            >
                              {t(`hotspot.status.${spot.status}`)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#3E5246]">
                            <span>
                              {t(`hotspot.severity.${spot.tingkat_keparahan}`)} · ~
                              {formatNumber(spot.estimasi_volume_liter)} L
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {spot.kelas_sampah
                                .map((c) => t(`hotspot.classes.${c}`))
                                .join(', ')}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#607565]">
                            <span>
                              {spot.reporter_name} ({spot.reporter_hiker_id})
                            </span>
                            <span>{formatDateTime(spot.captured_at)}</span>
                          </div>

                          {spot.ai_analysis?.perlu_verifikasi_online && (
                            <div className="space-y-1.5">
                              <div className="rounded-lg bg-[#F7F5ED] border border-[#B78D68]/40 px-2.5 py-1 text-[11px] font-medium text-[#8C623D]">
                                {t('hotspot.pendingOnlineVerifyTag')}
                              </div>
                              {offlineState.isOnline && spot.photo_data_url && spot.gemini_consent_granted && (
                                <button
                                  type="button"
                                  disabled={reverifyingId === spot.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleReverifySpotOnline(spot);
                                  }}
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#263F35] px-2.5 py-1 text-[11px] font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
                                >
                                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                                  <span>
                                    {reverifyingId === spot.id
                                      ? t('hotspot.reverifyGeminiLoading')
                                      : t('hotspot.reverifyGeminiBtn')}
                                  </span>
                                </button>
                              )}
                            </div>
                          )}

                          {reverifyFeedback && reverifyFeedback.id === spot.id && (
                            <p
                              className={`text-[11px] font-medium ${
                                reverifyFeedback.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                              }`}
                            >
                              {reverifyFeedback.text}
                            </p>
                          )}

                          {spot.officer_corrected && (
                            <div className="rounded-lg bg-[#F7F5ED] border border-[#263F35]/20 px-2.5 py-1 text-[11px] font-medium text-[#263F35]">
                              {t('hotspot.officerEditedTag')} · {spot.officer_id}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Report Hotspot Form (Offline-First + Dual-Layer AI + Privacy Consent) */}
      {subTab === 'report' && (
        <form
          onSubmit={(e) => void handleSubmitReport(e)}
          className="grid gap-6 lg:grid-cols-12"
        >
          <section className="lg:col-span-6 rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
            <h2 className="text-lg font-semibold text-[#263F35]">
              {t('hotspot.reportFormTitle')}
            </h2>

            {savedBanner && (
              <div
                data-testid="hotspot-saved-banner"
                className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-4 py-3 flex items-center gap-2 text-xs font-semibold text-[#263F35]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('hotspot.savedSuccess')}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="hotspot-mountain"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('hotspot.mountainLabel')}
                </label>
                <select
                  id="hotspot-mountain"
                  value={mountainId}
                  onChange={(e) => handleSelectMountain(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                >
                  {MOUNTAIN_REGISTRY.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.mountain_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="hotspot-trail"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('hotspot.trailLabel')}
                </label>
                <select
                  id="hotspot-trail"
                  value={trailId}
                  onChange={(e) => setTrailId(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                >
                  {selectedMountain.trails.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.trail_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="hotspot-area-input"
                className="block text-sm font-medium text-[#263F35]"
              >
                {t('hotspot.areaLabel')}
              </label>
              <input
                id="hotspot-area-input"
                type="text"
                value={areaLabel}
                onChange={(e) => setAreaLabel(e.target.value)}
                placeholder={t('hotspot.areaPlaceholder')}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35]"
              />
            </div>

            {/* GPS Capture with Fallback */}
            <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#263F35]">
                  {t('hotspot.gpsSectionLabel')} · {getMountainGeoAnchor(mountainId).watershed_name}
                </span>
                <button
                  type="button"
                  disabled={gpsLoading}
                  onClick={handleCaptureGps}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {gpsLoading ? t('hotspot.capturingGps') : t('hotspot.captureGpsBtn')}
                  </span>
                </button>
              </div>

              <p className="font-mono text-xs text-[#3E5246]">
                {gpsSource === 'gps' && gpsAccuracy !== null
                  ? t('hotspot.gpsCapturedInfo', {
                      lat: String(latitude ?? 0),
                      lng: String(longitude ?? 0),
                      acc: String(gpsAccuracy),
                    })
                  : t('hotspot.gpsManualInfo', {
                      lat: String(latitude ?? 0),
                      lng: String(longitude ?? 0),
                    })}
              </p>

              {gpsMessage && (
                <p role="status" className="text-xs text-[#8C623D]">
                  {gpsMessage}
                </p>
              )}
            </div>

            {/* Photo Capture */}
            <div className="space-y-2.5">
              <span className="block text-sm font-medium text-[#263F35]">
                {t('hotspot.photoLabel')}
              </span>
              <div className="flex flex-wrap gap-2.5">
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs sm:text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B]">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>{t('hotspot.takePhotoBtn')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handlePhotoFileChange(e)}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleUseDemoPhoto}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2 text-xs sm:text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  <span>{t('hotspot.demoPhotoBtn')}</span>
                </button>
              </div>

              {photoDataUrl && (
                <div className="overflow-hidden rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]">
                  <img
                    src={photoDataUrl}
                    alt={t('hotspot.photoLabel')}
                    className="h-48 w-full object-cover"
                  />
                </div>
              )}
            </div>
          </section>

          <section className="lg:col-span-6 rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
            {/* Explicit Privacy Consent + Dual-Layer AI Verify */}
            <div className="rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/55 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <input
                  id="hotspot-gemini-consent"
                  type="checkbox"
                  checked={geminiConsent}
                  onChange={(e) => setGeminiConsent(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#263F35]"
                />
                <label
                  htmlFor="hotspot-gemini-consent"
                  className="text-xs leading-relaxed text-[#3E5246] cursor-pointer"
                >
                  {t('hotspot.privacyConsentLabel')}
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={analyzingAi}
                  onClick={() => void handleAnalyzeGemini()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-3.5 py-2 text-xs font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
                >
                  {analyzingAi ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{t('hotspot.analyzeGeminiBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={analyzingAi}
                  onClick={() => void handleAnalyzeOffline()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <span>{t('hotspot.analyzeOfflineBtn')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleReportWithoutDetection}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs font-medium text-[#607565] hover:text-[#263F35]"
                >
                  <span>{t('hotspot.reportWithoutAiBtn')}</span>
                </button>
              </div>

              {analyzingAi && (
                <p className="text-xs font-medium text-[#263F35]">
                  {t('hotspot.analyzingNotice')}
                </p>
              )}

              {aiError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#8C3B2B]/30 bg-[#F4E6E2] p-3 text-xs text-[#8C3B2B] space-y-1"
                >
                  <p className="font-medium">{aiError}</p>
                </div>
              )}

              {aiAnalysis && (
                <div
                  data-testid="hotspot-ai-result"
                  className="rounded-xl border border-[#263F35]/15 bg-[#F7F5ED] p-3.5 space-y-1.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#263F35]">
                    <span>{t('hotspot.aiResultTitle')}</span>
                    <span className="font-mono text-[11px] text-[#607565]">
                      {t(`hotspot.sourceLabel.${aiAnalysis.sumber}`)} · {t('hotspot.confidenceLabel')}:{' '}
                      {Math.round(aiAnalysis.confidence * 100)}%
                    </span>
                  </div>
                  {aiAnalysis.confidence === 0 ? (
                    <p className="text-[#8C3B2B] font-medium">
                      {t('hotspot.blurryZeroWarning')} — {aiAnalysis.catatan}
                    </p>
                  ) : (
                    <p className="text-[#3E5246]">{aiAnalysis.catatan}</p>
                  )}
                  {aiAnalysis.perlu_verifikasi_online && (
                    <p className="font-medium text-[#8C623D]">
                      {t('hotspot.pendingOnlineVerifyTag')}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Editable Classification, Volume, Severity & Notes */}
            <div className="space-y-3">
              <div className="text-xs font-semibold text-[#263F35]">
                {t('hotspot.manualClassSelectLabel')}
              </div>
              <div className="flex flex-wrap gap-2">
                {HOTSPOT_CLASSES.map((cls) => {
                  const active = selectedClasses.includes(cls);
                  return (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => toggleClassChip(cls)}
                      className={`min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#263F35] text-[#F7F5ED]'
                          : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
                      }`}
                    >
                      {t(`hotspot.classes.${cls}`)}
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="hotspot-volume-input"
                    className="block text-xs font-medium text-[#263F35]"
                  >
                    {t('hotspot.manualVolumeLabel')}
                  </label>
                  <input
                    id="hotspot-volume-input"
                    type="number"
                    min={0}
                    max={5000}
                    step={1}
                    value={volumeLiter}
                    onChange={(e) => setVolumeLiter(Number(e.target.value))}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="hotspot-severity-select"
                    className="block text-xs font-medium text-[#263F35]"
                  >
                    {t('hotspot.manualSeverityLabel')}
                  </label>
                  <select
                    id="hotspot-severity-select"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as HotspotSeverity)}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35]"
                  >
                    {HOTSPOT_SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {t(`hotspot.severity.${sev}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="hotspot-notes-input"
                  className="block text-xs font-medium text-[#263F35]"
                >
                  {t('hotspot.manualNotesLabel')}
                </label>
                <textarea
                  id="hotspot-notes-input"
                  rows={2}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder={t('hotspot.manualNotesPlaceholder')}
                  className="mt-1 w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35]"
                />
              </div>
            </div>

            {submitError && (
              <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
                {submitError}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{t('hotspot.saveHotspotBtn')}</span>
            </button>
          </section>
        </form>
      )}

      {/* TAB 3: Contributor Badges & Local Leaderboard per Mountain */}
      {subTab === 'gamification' && (
        <div className="space-y-6">
          {/* Contributor Badges */}
          <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
            <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
              <Award className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
              <h2>{t('hotspot.badgesTitle')}</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {badges.map((badge) => (
                <div
                  key={badge.id}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    badge.earned
                      ? 'border-[#263F35] bg-[#EAE9DD]/75'
                      : 'border-[#263F35]/12 bg-[#EAE9DD]/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#263F35]">
                      {language === 'en' ? badge.title_en : badge.title_id}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        badge.earned ? 'text-[#263F35]' : 'text-[#607565]'
                      }`}
                    >
                      {badge.earned
                        ? t('hotspot.badgeEarned')
                        : t('hotspot.badgeProgress', {
                            progress: badge.progress,
                            target: badge.target,
                          })}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#3E5246]">
                    {language === 'en' ? badge.description_en : badge.description_id}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Local Leaderboard (per Mountain) */}
          <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
                <Trophy className="h-5 w-5 text-[#263F35]" aria-hidden="true" />
                <h2>{t('hotspot.leaderboardTitle')}</h2>
              </div>

              <select
                aria-label={t('hotspot.leaderboardTitle')}
                value={leaderboardMountain}
                onChange={(e) => setLeaderboardMountain(e.target.value)}
                className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-xs sm:text-sm text-[#263F35]"
              >
                <option value="ALL">{t('hotspot.leaderboardFilterAll')}</option>
                {MOUNTAIN_REGISTRY.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.mountain_name}
                  </option>
                ))}
              </select>
            </div>

            {leaderboard.length === 0 ? (
              <p className="text-sm text-[#607565]">{t('hotspot.leaderboardEmpty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[#263F35]/12 text-[#607565]">
                      <th className="py-2.5 pr-3">{t('hotspot.colRank')}</th>
                      <th className="py-2.5 pr-3">{t('hotspot.colHiker')}</th>
                      <th className="py-2.5 pr-3">{t('hotspot.colSpots')}</th>
                      <th className="py-2.5 text-right">{t('hotspot.colPoints')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboard.map((row, idx) => (
                      <tr
                        key={row.hiker_uuid}
                        className="border-b border-[#263F35]/8 last:border-b-0"
                      >
                        <td className="py-3 pr-3 font-mono font-semibold text-[#263F35]">
                          #{idx + 1}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-[#263F35]">{row.hiker_name}</div>
                          <div className="font-mono text-[11px] text-[#607565]">
                            {row.hiker_id}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-[#3E5246]">
                          {formatNumber(row.verified_spots)} / {formatNumber(row.cleaned_spots)}
                        </td>
                        <td className="py-3 text-right font-mono font-bold text-[#263F35]">
                          {formatNumber(row.points)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
