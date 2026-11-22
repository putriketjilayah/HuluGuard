import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Footprints,
  Mountain,
  PlusCircle,
  QrCode,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { getMountainName, getTrailName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import { detectPhotoItemsLocal } from '../services/cvDetectionService';
import type {
  CheckinItem,
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionPhoto,
  ExpeditionRecord,
  HikerProfile,
  MountainRegistry,
  PhotoStage,
  VerificationRecord,
  WasteClassId,
} from '../types/huluguard';
import { generateUuid } from '../utils/hikerDomain';
import { compressImageFile, createDemoStagePhoto } from '../utils/imageCapture';
import {
  filterMountainsByProvinceAndQuery,
  getCatalogProvinces,
  getTrailsForMountain,
  isTrailBlockedStatus,
} from '../utils/mountainCatalogDomain';
import {
  adjustCheckinItemQuantity,
  adjustDescentItemQuantity,
  aggregateDetectionsToCheckinItems,
  aggregateDetectionsToDescentItems,
  changeItemClass,
  deriveExpectedWasteFromCheckin,
  toggleCheckinItemReusable,
} from '../utils/wasteDomain';
import { CheckinQrStampPanel } from './CheckinQrStampPanel';
import { DescentComparisonPanel } from './DescentComparisonPanel';
import { PhotoDetectionPanel } from './PhotoDetectionPanel';
import { WasteListEditor } from './WasteListEditor';

export type ExpeditionSubTab = 'create' | 'logistics' | 'qr' | 'descent';

interface ExpeditionsPageProps {
  activeHiker: HikerProfile;
  expeditions: ExpeditionRecord[];
  photos: ExpeditionPhoto[];
  checkinItems: CheckinItem[];
  expectedWaste: ExpectedWasteItem[];
  descentWaste: DescentWasteItem[];
  verifications: VerificationRecord[];
  mountainCatalog: MountainRegistry[];
  initialSubTab?: ExpeditionSubTab;
  onCreateExpedition: (expedition: ExpeditionRecord) => Promise<void>;
  onAddExpeditionPhoto: (photo: ExpeditionPhoto) => Promise<void>;
  onDeleteExpeditionPhoto: (photoId: string) => Promise<void>;
  onConfirmLogistics: (params: {
    expedition: ExpeditionRecord;
    items: CheckinItem[];
    expected: ExpectedWasteItem[];
  }) => Promise<void>;
  onConfirmDescent: (params: {
    expedition: ExpeditionRecord;
    items: DescentWasteItem[];
  }) => Promise<void>;
}

function getSafeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const ExpeditionsPage: React.FC<ExpeditionsPageProps> = ({
  activeHiker,
  expeditions,
  photos,
  checkinItems,
  expectedWaste,
  descentWaste,
  verifications,
  mountainCatalog,
  initialSubTab = 'create',
  onCreateExpedition,
  onAddExpeditionPhoto,
  onDeleteExpeditionPhoto,
  onConfirmLogistics,
  onConfirmDescent,
}) => {
  const { t, formatDate, formatNumber } = useI18n();
  const todayIso = new Date().toISOString().split('T')[0];

  const hikerExpeditions = useMemo(
    () => expeditions.filter((e) => e.hiker_uuid === activeHiker.id),
    [expeditions, activeHiker.id]
  );

  const [subTab, setSubTab] = useState<ExpeditionSubTab>(initialSubTab);
  const [selectedExpeditionId, setSelectedExpeditionId] = useState<string>(
    hikerExpeditions[0]?.id ?? ''
  );

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (
      hikerExpeditions.length > 0 &&
      !hikerExpeditions.some((e) => e.id === selectedExpeditionId)
    ) {
      setSelectedExpeditionId(hikerExpeditions[0].id);
    }
  }, [hikerExpeditions, selectedExpeditionId]);

  const activeExpedition = useMemo(
    () => hikerExpeditions.find((e) => e.id === selectedExpeditionId) ?? null,
    [hikerExpeditions, selectedExpeditionId]
  );

  // Cascading National Mountain & Official Trail Selectors
  const provinces = useMemo(() => getCatalogProvinces(mountainCatalog), [mountainCatalog]);
  const [provinceFilter, setProvinceFilter] = useState<string>('ALL');
  const [mountainQuery, setMountainQuery] = useState<string>('');

  const filteredMountains = useMemo(
    () =>
      filterMountainsByProvinceAndQuery({
        catalog: mountainCatalog,
        province: provinceFilter,
        query: mountainQuery,
      }),
    [mountainCatalog, provinceFilter, mountainQuery]
  );

  const [mountainId, setMountainId] = useState(mountainCatalog[0]?.id ?? '');
  const selectedMountain = useMemo(
    () =>
      filteredMountains.find((m) => m.id === mountainId) ??
      filteredMountains[0] ??
      undefined,
    [filteredMountains, mountainId]
  );

  const availableTrails = useMemo(
    () => (selectedMountain ? getTrailsForMountain(selectedMountain.id, mountainCatalog) : []),
    [selectedMountain, mountainCatalog]
  );

  const [trailId, setTrailId] = useState(mountainCatalog[0]?.trails[0]?.id ?? '');

  // Keep mountainId & trailId valid when cascading filter changes
  useEffect(() => {
    if (selectedMountain && selectedMountain.id !== mountainId) {
      setMountainId(selectedMountain.id);
    }
  }, [selectedMountain, mountainId]);

  useEffect(() => {
    if (availableTrails.length > 0 && !availableTrails.some((tr) => tr.id === trailId)) {
      setTrailId(availableTrails[0].id);
    }
  }, [availableTrails, trailId]);

  const selectedTrail = useMemo(
    () => availableTrails.find((tr) => tr.id === trailId) ?? availableTrails[0],
    [availableTrails, trailId]
  );

  const trailCheck = useMemo(
    () => isTrailBlockedStatus(selectedMountain, selectedTrail),
    [selectedMountain, selectedTrail]
  );

  const [expeditionDate, setExpeditionDate] = useState(todayIso);
  const [personalNotes, setPersonalNotes] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  // Editable local draft lists synchronized with persisted IndexedDB items for selected expedition
  const [draftCheckin, setDraftCheckin] = useState<CheckinItem[]>([]);
  const [draftDescent, setDraftDescent] = useState<DescentWasteItem[]>([]);
  const [logisticsConfirmedNotice, setLogisticsConfirmedNotice] = useState(false);
  const [descentConfirmedNotice, setDescentConfirmedNotice] = useState(false);
  const [savingLogistics, setSavingLogistics] = useState(false);
  const [savingDescent, setSavingDescent] = useState(false);
  const hydratedExpeditionIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeExpedition) {
      hydratedExpeditionIdRef.current = null;
      setDraftCheckin([]);
      setDraftDescent([]);
      return;
    }
    if (hydratedExpeditionIdRef.current !== activeExpedition.id) {
      hydratedExpeditionIdRef.current = activeExpedition.id;
      setDraftCheckin(checkinItems.filter((c) => c.expedition_id === activeExpedition.id));
      setDraftDescent(descentWaste.filter((d) => d.expedition_id === activeExpedition.id));
      setLogisticsConfirmedNotice(Boolean(activeExpedition.logistics_confirmed_at));
      setDescentConfirmedNotice(Boolean(activeExpedition.descent_reported_at));
    }
  }, [activeExpedition, checkinItems, descentWaste]);

  const stagePhotos = useMemo(() => {
    if (!activeExpedition) return [];
    const targetStage: PhotoStage = subTab === 'descent' ? 'DESCENT' : 'LOGISTICS';
    return photos.filter(
      (p) => p.expedition_id === activeExpedition.id && p.stage === targetStage
    );
  }, [activeExpedition, photos, subTab]);

  const savedExpectedForActive = useMemo(() => {
    if (!activeExpedition) return [];
    const liveDerived = deriveExpectedWasteFromCheckin(activeExpedition.id, draftCheckin);
    if (draftCheckin.length > 0) return liveDerived;
    return expectedWaste.filter((ew) => ew.expedition_id === activeExpedition.id);
  }, [activeExpedition, draftCheckin, expectedWaste]);

  const handleChangeMountain = (nextMountainId: string) => {
    setMountainId(nextMountainId);
    const nextTrails = getTrailsForMountain(nextMountainId, mountainCatalog);
    if (nextTrails[0]) {
      setTrailId(nextTrails[0].id);
    }
  };

  const handleSubmitExpedition = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreatedId(null);

    if (!selectedMountain || !selectedTrail) {
      setFormError(t('expeditions.noMountainMatch'));
      return;
    }

    if (trailCheck.blocked) {
      setFormError(t('expeditions.errorTrailBlocked'));
      return;
    }

    if (!expeditionDate.trim()) {
      setFormError(t('expeditions.errorDateRequired'));
      return;
    }

    if (!consentAccepted) {
      setFormError(t('expeditions.errorConsentRequired'));
      return;
    }

    const nowIso = new Date().toISOString();
    const newRecord: ExpeditionRecord = {
      id: generateUuid(),
      hiker_uuid: activeHiker.id,
      hiker_id: activeHiker.hiker_id,
      hiker_name: activeHiker.full_name,
      mountain_id: selectedMountain.id,
      trail_id: selectedTrail.id,
      expedition_date: expeditionDate,
      checkin_status: 'AWAITING_CHECKIN',
      descent_status: 'NOT_STARTED',
      verification_status: null,
      officer_id: null,
      points_earned: 0,
      consent_accepted: true,
      consent_accepted_at: nowIso,
      personal_notes: personalNotes.trim(),
      logistics_confirmed_at: null,
      descent_reported_at: null,
      is_demo: true,
      created_at: nowIso,
      updated_at: nowIso,
      sync_status: 'PENDING_SYNC',
      version: 1,
    };

    setSaving(true);
    try {
      await onCreateExpedition(newRecord);
      setCreatedId(newRecord.id);
      setSelectedExpeditionId(newRecord.id);
      setPersonalNotes('');
      setConsentAccepted(false);
    } finally {
      setSaving(false);
    }
  };

  const applyPhotoDetections = (
    stage: PhotoStage,
    allStagePhotos: ExpeditionPhoto[]
  ) => {
    if (!activeExpedition) return;
    const allDetections = allStagePhotos.flatMap((p) => p.detections);
    if (stage === 'LOGISTICS') {
      setDraftCheckin((prev) =>
        aggregateDetectionsToCheckinItems(activeExpedition.id, allDetections, prev)
      );
      setLogisticsConfirmedNotice(false);
    } else {
      setDraftDescent((prev) =>
        aggregateDetectionsToDescentItems(activeExpedition.id, allDetections, prev)
      );
      setDescentConfirmedNotice(false);
    }
  };

  const handleUploadFiles = async (stage: PhotoStage, files: FileList) => {
    if (!activeExpedition) return;
    const added: ExpeditionPhoto[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const compressed = await compressImageFile(file);
      const detResult = await detectPhotoItemsLocal({
        stage,
        variantSeed: stagePhotos.length + i,
        dataUrl: compressed.dataUrl,
        isDemoSample: false,
      });
      const photo: ExpeditionPhoto = {
        id: generateUuid(),
        expedition_id: activeExpedition.id,
        hiker_uuid: activeHiker.id,
        stage,
        data_url: compressed.dataUrl,
        width: compressed.width,
        height: compressed.height,
        size_bytes: compressed.sizeBytes,
        detections: detResult.detections,
        detection_mode: detResult.mode,
        detection_message: detResult.statusMessage,
        captured_at: new Date().toISOString(),
      };
      await onAddExpeditionPhoto(photo);
      added.push(photo);
    }
    applyPhotoDetections(stage, [...stagePhotos, ...added]);
  };

  const handleAddDemoPhoto = async (stage: PhotoStage) => {
    if (!activeExpedition) return;
    const variantSeed = stagePhotos.length;
    const generated = createDemoStagePhoto(stage, variantSeed);
    const detResult = await detectPhotoItemsLocal({
      stage,
      variantSeed,
      isDemoSample: true,
    });
    const photo: ExpeditionPhoto = {
      id: generateUuid(),
      expedition_id: activeExpedition.id,
      hiker_uuid: activeHiker.id,
      stage,
      data_url: generated.dataUrl,
      width: generated.width,
      height: generated.height,
      size_bytes: generated.sizeBytes,
      detections: detResult.detections,
      detection_mode: detResult.mode,
      detection_message: detResult.statusMessage,
      captured_at: new Date().toISOString(),
    };
    await onAddExpeditionPhoto(photo);
    applyPhotoDetections(stage, [...stagePhotos, photo]);
  };

  const handleRemovePhoto = async (stage: PhotoStage, photoId: string) => {
    await onDeleteExpeditionPhoto(photoId);
    const remaining = stagePhotos.filter((p) => p.id !== photoId);
    applyPhotoDetections(stage, remaining);
  };

  const handleConfirmLogisticsList = async () => {
    if (!activeExpedition) return;
    setSavingLogistics(true);
    try {
      const derived = deriveExpectedWasteFromCheckin(activeExpedition.id, draftCheckin);
      await onConfirmLogistics({
        expedition: activeExpedition,
        items: draftCheckin,
        expected: derived,
      });
      setLogisticsConfirmedNotice(true);
    } finally {
      setSavingLogistics(false);
    }
  };

  const handleConfirmDescentList = async () => {
    if (!activeExpedition) return;
    setSavingDescent(true);
    try {
      await onConfirmDescent({
        expedition: activeExpedition,
        items: draftDescent,
      });
      setDescentConfirmedNotice(true);
    } finally {
      setSavingDescent(false);
    }
  };

  const safeSourceUrl = selectedTrail?.source_url
    ? getSafeHttpUrl(selectedTrail.source_url)
    : selectedMountain?.source_url
    ? getSafeHttpUrl(selectedMountain.source_url)
    : null;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
          {t('expeditions.title')}
        </h1>
        <p className="text-sm text-[#3E5246] max-w-2xl">
          {t('expeditions.subtitle')}
        </p>
      </div>

      {/* Stage 2 Sub-Navigation Tabs */}
      <div
        role="tablist"
        aria-label={t('expeditions.title')}
        className="flex flex-wrap gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'create'}
          onClick={() => setSubTab('create')}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
            subTab === 'create'
              ? 'bg-[#263F35] text-[#F7F5ED]'
              : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
          }`}
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>{t('cv.tabCreateExpedition')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'logistics'}
          onClick={() => setSubTab('logistics')}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
            subTab === 'logistics'
              ? 'bg-[#263F35] text-[#F7F5ED]'
              : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
          }`}
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          <span>{t('cv.tabLogisticsPhoto')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'qr'}
          onClick={() => setSubTab('qr')}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
            subTab === 'qr'
              ? 'bg-[#263F35] text-[#F7F5ED]'
              : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
          }`}
        >
          <QrCode className="h-4 w-4" aria-hidden="true" />
          <span>{t('qrStamp.tabCheckinQr')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'descent'}
          onClick={() => setSubTab('descent')}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
            subTab === 'descent'
              ? 'bg-[#263F35] text-[#F7F5ED]'
              : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
          }`}
        >
          <Footprints className="h-4 w-4" aria-hidden="true" />
          <span>{t('cv.tabDescentPhoto')}</span>
        </button>
      </div>

      {/* TAB 1: Create Individual Expedition */}
      {subTab === 'create' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="lg:col-span-7 rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#263F35]/10 pb-3">
              <h2 className="text-lg font-semibold text-[#263F35]">
                {t('expeditions.formTitle')}
              </h2>
              <span className="text-xs font-mono text-[#607565]">
                {t('expeditions.linkedAccountNote')} {activeHiker.hiker_id}
              </span>
            </div>

            {createdId && (
              <div className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-[#263F35] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1 text-xs">
                    <p className="text-sm font-semibold text-[#263F35]">
                      {t('expeditions.createdTitle')}
                    </p>
                    <p className="text-[#3E5246]">{t('expeditions.createdSubtitle')}</p>
                    <p className="font-mono text-[#607565]">UUID: {createdId}</p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="jump-to-logistics-btn"
                  onClick={() => setSubTab('logistics')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs font-medium text-[#F7F5ED] hover:bg-[#1E332B]"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('cv.tabLogisticsPhoto')}</span>
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmitExpedition(e)} className="space-y-4">
              {/* Cascading National Filters: Province + Mountain Search */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="exp-province-filter"
                    className="block text-sm font-medium text-[#263F35]"
                  >
                    {t('expeditions.provinceFilterLabel')}
                  </label>
                  <select
                    id="exp-province-filter"
                    data-testid="province-filter-select"
                    value={provinceFilter}
                    onChange={(e) => setProvinceFilter(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                  >
                    <option value="ALL">{t('expeditions.allProvincesOption')}</option>
                    {provinces.map((prov) => (
                      <option key={prov} value={prov}>
                        {prov}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="exp-mountain-search"
                    className="block text-sm font-medium text-[#263F35]"
                  >
                    {t('expeditions.mountainSearchLabel')}
                  </label>
                  <div className="relative mt-1.5">
                    <Search
                      className="h-4 w-4 text-[#607565] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="exp-mountain-search"
                      data-testid="mountain-search-input"
                      type="search"
                      value={mountainQuery}
                      onChange={(e) => setMountainQuery(e.target.value)}
                      placeholder={t('expeditions.mountainSearchPlaceholder')}
                      className="w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] pl-9 pr-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Mountain & Official Trail Selectors */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="exp-mountain-select"
                    className="block text-sm font-medium text-[#263F35]"
                  >
                    {t('expeditions.mountainLabel')} ({filteredMountains.length})
                  </label>
                  <select
                    id="exp-mountain-select"
                    value={selectedMountain?.id ?? ''}
                    disabled={filteredMountains.length === 0}
                    onChange={(e) => handleChangeMountain(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none disabled:opacity-50"
                  >
                    {filteredMountains.length === 0 ? (
                      <option value="">{t('expeditions.noMountainMatch')}</option>
                    ) : (
                      filteredMountains.map((mountain) => (
                        <option key={mountain.id} value={mountain.id}>
                          {mountain.mountain_name} ({mountain.province} ·{' '}
                          {formatNumber(mountain.elevation_masl)} mdpl)
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="exp-trail-select"
                    className="block text-sm font-medium text-[#263F35]"
                  >
                    {t('expeditions.trailLabel')}
                  </label>
                  <select
                    id="exp-trail-select"
                    value={selectedTrail?.id ?? ''}
                    disabled={availableTrails.length === 0}
                    onChange={(e) => setTrailId(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none disabled:opacity-50"
                  >
                    {availableTrails.map((trail) => (
                      <option key={trail.id} value={trail.id}>
                        {trail.trail_name} — {trail.basecamp_name}
                        {trail.operational_status !== 'OPEN'
                          ? ` [${t(`expeditions.trailStatus.${trail.operational_status}`)}]`
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Official Mountain & Trail Metadata Card */}
              {selectedMountain && selectedTrail && (
                <div
                  data-testid="trail-metadata-card"
                  className="rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/50 p-4 space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[#263F35]">
                      {selectedMountain.mountain_name} · {selectedMountain.island} (
                      {selectedMountain.regency}, {selectedMountain.province})
                    </div>
                    <span
                      data-testid="trail-operational-status-badge"
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        selectedTrail.operational_status === 'OPEN'
                          ? 'border-[#263F35]/25 bg-[#F7F5ED] text-[#263F35]'
                          : selectedTrail.operational_status === 'UNKNOWN'
                          ? 'border-[#8C623D]/40 bg-[#F7F5ED] text-[#8C623D]'
                          : 'border-[#8C3B2B]/40 bg-[#F4E6E2] text-[#8C3B2B]'
                      }`}
                    >
                      {t(`expeditions.trailStatus.${selectedTrail.operational_status}`)}
                    </span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 text-[#3E5246]">
                    <div>
                      <span className="text-[#607565]">{t('expeditions.authorityLabel')}: </span>
                      <span className="font-medium text-[#263F35]">
                        {selectedTrail.managing_authority || selectedMountain.managing_authority}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#607565]">{t('expeditions.elevationLabel')}: </span>
                      <span className="font-mono font-medium text-[#263F35]">
                        {formatNumber(selectedMountain.elevation_masl)} mdpl
                      </span>
                    </div>
                    <div>
                      <span className="text-[#607565]">{t('expeditions.basecampLabel')}: </span>
                      <span className="font-medium text-[#263F35]">
                        {selectedTrail.basecamp_name} ({selectedTrail.starting_location})
                      </span>
                    </div>
                    {safeSourceUrl && (
                      <div>
                        <span className="text-[#607565]">{t('expeditions.sourceLabel')}: </span>
                        <a
                          href={safeSourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#263F35] underline underline-offset-2"
                        >
                          <span>{new URL(safeSourceUrl).hostname}</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Trail Blocked (CLOSED / TEMPORARILY_CLOSED) or Unverified Warning */}
              {trailCheck.blocked && (
                <div
                  role="alert"
                  data-testid="trail-blocked-alert"
                  className="rounded-xl border border-[#8C3B2B]/40 bg-[#F4E6E2] p-3.5 flex items-start gap-2.5 text-xs font-medium text-[#8C3B2B]"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{t('expeditions.trailBlockedAlert')}</span>
                </div>
              )}

              {!trailCheck.blocked && trailCheck.isUnknownWarning && (
                <div
                  data-testid="trail-unknown-warning"
                  className="rounded-xl border border-[#B78D68]/40 bg-[#EAE9DD]/75 p-3.5 flex items-start gap-2.5 text-xs text-[#8C623D]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{t('expeditions.trailUnverifiedWarning')}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="exp-date-input"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('expeditions.dateLabel')}
                </label>
                <input
                  id="exp-date-input"
                  type="date"
                  value={expeditionDate}
                  onChange={(e) => setExpeditionDate(e.target.value)}
                  className="mt-1.5 w-full sm:w-64 min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="exp-notes-input"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('expeditions.notesLabel')}
                </label>
                <textarea
                  id="exp-notes-input"
                  rows={2}
                  value={personalNotes}
                  onChange={(e) => setPersonalNotes(e.target.value)}
                  placeholder={t('expeditions.notesPlaceholder')}
                  className="mt-1.5 w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2.5 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>

              <div className="flex items-start gap-3 rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-3.5">
                <input
                  id="exp-consent-checkbox"
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#263F35]"
                />
                <label
                  htmlFor="exp-consent-checkbox"
                  className="text-xs leading-relaxed text-[#3E5246] cursor-pointer"
                >
                  {t('expeditions.consentCheckbox')}
                </label>
              </div>

              {formError && (
                <p role="alert" className="text-sm font-medium text-[#8C3B2B]">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={saving || trailCheck.blocked || !selectedMountain || !selectedTrail}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] disabled:opacity-50"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>{saving ? t('expeditions.savingBtn') : t('expeditions.submitBtn')}</span>
              </button>
            </form>
          </section>

          <section className="lg:col-span-5 rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-5 space-y-3 h-fit">
            <h2 className="text-base font-semibold text-[#263F35]">
              {t('expeditions.recentListTitle')} ({hikerExpeditions.length})
            </h2>

            {hikerExpeditions.length === 0 ? (
              <p className="text-xs text-[#607565]">{t('home.noExpeditionYet')}</p>
            ) : (
              <ul className="space-y-2.5">
                {hikerExpeditions.map((exp) => (
                  <li
                    key={exp.id}
                    className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/35 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[#263F35]">
                        <Mountain className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                        <span>{getMountainName(exp.mountain_id, mountainCatalog)}</span>
                      </div>
                      <span className="text-[11px] font-mono text-[#607565]">
                        {formatDate(exp.expedition_date)}
                      </span>
                    </div>
                    <div className="text-xs text-[#3E5246]">
                      {getTrailName(exp.mountain_id, exp.trail_id, mountainCatalog)} ·{' '}
                      {t(`statuses.checkin.${exp.checkin_status}`)}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExpeditionId(exp.id);
                          setSubTab('logistics');
                        }}
                        className="rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] px-2.5 py-1 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                      >
                        {t('cv.tabLogisticsPhoto')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExpeditionId(exp.id);
                          setSubTab('qr');
                        }}
                        className="rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] px-2.5 py-1 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                      >
                        {t('qrStamp.tabCheckinQr')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedExpeditionId(exp.id);
                          setSubTab('descent');
                        }}
                        className="rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] px-2.5 py-1 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                      >
                        {t('cv.tabDescentPhoto')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* TAB 2, 3, 4: Logistics Photo, Check-in QR & Stamp, and Descent Waste Photo */}
      {(subTab === 'logistics' || subTab === 'descent' || subTab === 'qr') && (
        <div className="space-y-6">
          {!activeExpedition ? (
            <div className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-6 space-y-3">
              <p className="text-sm text-[#3E5246]">{t('cv.noExpeditionForCv')}</p>
              <button
                type="button"
                onClick={() => setSubTab('create')}
                className="min-h-[44px] rounded-xl bg-[#263F35] px-4 py-2 text-sm font-medium text-[#F7F5ED]"
              >
                {t('cv.tabCreateExpedition')}
              </button>
            </div>
          ) : (
            <>
              {/* Expedition Selector */}
              <div className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <label
                  htmlFor="cv-expedition-select"
                  className="text-sm font-medium text-[#263F35]"
                >
                  {t('cv.selectExpeditionLabel')}
                </label>
                <select
                  id="cv-expedition-select"
                  value={activeExpedition.id}
                  onChange={(e) => setSelectedExpeditionId(e.target.value)}
                  className="w-full sm:w-auto sm:min-w-[320px] min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                >
                  {hikerExpeditions.map((exp) => (
                    <option key={exp.id} value={exp.id}>
                      {getMountainName(exp.mountain_id, mountainCatalog)} ·{' '}
                      {getTrailName(exp.mountain_id, exp.trail_id, mountainCatalog)} (
                      {formatDate(exp.expedition_date)})
                    </option>
                  ))}
                </select>
              </div>

              {subTab === 'qr' ? (
                <CheckinQrStampPanel
                  expedition={activeExpedition}
                  expectedWaste={expectedWaste}
                  verifications={verifications}
                  mountainCatalog={mountainCatalog}
                  onJumpToLogistics={() => setSubTab('logistics')}
                />
              ) : (
                <div className="grid gap-6 lg:grid-cols-12">
                  <div className="lg:col-span-6">
                    <PhotoDetectionPanel
                      stage={subTab === 'logistics' ? 'LOGISTICS' : 'DESCENT'}
                      photos={stagePhotos}
                      onUploadFiles={(files) =>
                        handleUploadFiles(
                          subTab === 'logistics' ? 'LOGISTICS' : 'DESCENT',
                          files
                        )
                      }
                      onAddDemoPhoto={() =>
                        handleAddDemoPhoto(
                          subTab === 'logistics' ? 'LOGISTICS' : 'DESCENT'
                        )
                      }
                      onRemovePhoto={(pid) =>
                        handleRemovePhoto(
                          subTab === 'logistics' ? 'LOGISTICS' : 'DESCENT',
                          pid
                        )
                      }
                    />
                  </div>

                  <div className="lg:col-span-6">
                    {subTab === 'logistics' ? (
                      <WasteListEditor
                        stage="LOGISTICS"
                        items={draftCheckin}
                        expectedWaste={savedExpectedForActive}
                        confirmedNotice={logisticsConfirmedNotice}
                        isSaving={savingLogistics}
                        onAddManualItem={() => {
                          setLogisticsConfirmedNotice(false);
                          setDraftCheckin((prev) => [
                            ...prev,
                            {
                              id: generateUuid(),
                              expedition_id: activeExpedition.id,
                              class_name: 'disposable_container',
                              quantity: 1,
                              is_reusable: false,
                              manual_correction: true,
                              ai_detected_quantity: 0,
                              created_at: new Date().toISOString(),
                            },
                          ]);
                        }}
                        onAdjustQuantity={(id, delta) => {
                          setLogisticsConfirmedNotice(false);
                          setDraftCheckin((prev) => adjustCheckinItemQuantity(prev, id, delta));
                        }}
                        onChangeClass={(id, nextClass: WasteClassId) => {
                          setLogisticsConfirmedNotice(false);
                          setDraftCheckin((prev) => changeItemClass(prev, id, nextClass));
                        }}
                        onToggleReusable={(id) => {
                          setLogisticsConfirmedNotice(false);
                          setDraftCheckin((prev) => toggleCheckinItemReusable(prev, id));
                        }}
                        onRemoveItem={(id) => {
                          setLogisticsConfirmedNotice(false);
                          setDraftCheckin((prev) => prev.filter((item) => item.id !== id));
                        }}
                        onConfirmList={handleConfirmLogisticsList}
                      />
                    ) : (
                      <WasteListEditor
                        stage="DESCENT"
                        items={draftDescent}
                        confirmedNotice={descentConfirmedNotice}
                        isSaving={savingDescent}
                        onAddManualItem={() => {
                          setDescentConfirmedNotice(false);
                          setDraftDescent((prev) => [
                            ...prev,
                            {
                              id: generateUuid(),
                              expedition_id: activeExpedition.id,
                              class_name: 'other_waste',
                              quantity: 1,
                              manual_correction: true,
                              ai_detected_quantity: 0,
                              created_at: new Date().toISOString(),
                            },
                          ]);
                        }}
                        onAdjustQuantity={(id, delta) => {
                          setDescentConfirmedNotice(false);
                          setDraftDescent((prev) => adjustDescentItemQuantity(prev, id, delta));
                        }}
                        onChangeClass={(id, nextClass: WasteClassId) => {
                          setDescentConfirmedNotice(false);
                          setDraftDescent((prev) => changeItemClass(prev, id, nextClass));
                        }}
                        onRemoveItem={(id) => {
                          setDescentConfirmedNotice(false);
                          setDraftDescent((prev) => prev.filter((item) => item.id !== id));
                        }}
                        onConfirmList={handleConfirmDescentList}
                      />
                    )}
                  </div>
                </div>
              )}

              {subTab === 'descent' &&
                activeExpedition.descent_status === 'VERIFIED_DESCENT' && (
                  <div className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6">
                    <DescentComparisonPanel
                      readOnly
                      expedition={activeExpedition}
                      expectedWaste={expectedWaste.filter(
                        (ew) => ew.expedition_id === activeExpedition.id
                      )}
                      reportedDescent={descentWaste.filter(
                        (dw) => dw.expedition_id === activeExpedition.id
                      )}
                      descentStamp={
                        verifications.find(
                          (v) =>
                            v.expedition_id === activeExpedition.id &&
                            v.verification_stage === 'DESCENT'
                        ) ?? null
                      }
                      postName=""
                      qrPayloadDigest=""
                    />
                  </div>
                )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
