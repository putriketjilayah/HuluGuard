import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Mountain,
  QrCode,
  ShieldCheck,
  Stamp,
  XCircle,
} from 'lucide-react';
import { getMountainName, getTrailInfo, getTrailName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  CheckinItem,
  CheckinStampDecision,
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionPhoto,
  ExpeditionRecord,
  MountainRegistry,
  OfficerSession,
  VerificationRecord,
  VerificationStatusCode,
  WasteClassId,
} from '../types/huluguard';
import { formatSignedPoints } from '../utils/hikerDomain';
import {
  buildExpeditionCheckinQrPayload,
  computeQrPayloadDigest,
  parseExpeditionCheckinQrPayload,
} from '../utils/qrStampDomain';
import { DescentComparisonPanel } from './DescentComparisonPanel';
import { PostStampCard } from './PostStampCard';

interface InspectionsPageProps {
  expeditions: ExpeditionRecord[];
  photos: ExpeditionPhoto[];
  checkinItems: CheckinItem[];
  expectedWaste: ExpectedWasteItem[];
  descentWaste: DescentWasteItem[];
  verifications: VerificationRecord[];
  mountainCatalog: MountainRegistry[];
  officerSession: OfficerSession;
  onIssueCheckinStamp: (params: {
    expedition: ExpeditionRecord;
    postName: string;
    decision: CheckinStampDecision;
    verificationNote: string;
    qrPayloadDigest: string;
  }) => Promise<boolean>;
  onFinalizeDescent: (params: {
    expedition: ExpeditionRecord;
    officerCounts: Partial<Record<WasteClassId, number>>;
    finalDecision: VerificationStatusCode;
    verificationNote: string;
    postName: string;
    qrPayloadDigest: string;
  }) => Promise<boolean>;
  onReviseDescent: (params: {
    expedition: ExpeditionRecord;
    existingVerification: VerificationRecord;
    officerCounts: Partial<Record<WasteClassId, number>>;
    finalDecision: VerificationStatusCode;
    revisionReason: string;
    postName: string;
    qrPayloadDigest: string;
  }) => Promise<boolean>;
}

type FilterTab = 'all' | 'checkin' | 'active' | 'done';

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export const InspectionsPage: React.FC<InspectionsPageProps> = ({
  expeditions,
  photos,
  checkinItems,
  expectedWaste,
  descentWaste,
  verifications,
  mountainCatalog,
  officerSession,
  onIssueCheckinStamp,
  onFinalizeDescent,
  onReviseDescent,
}) => {
  const { t, formatDate } = useI18n();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [selectedId, setSelectedId] = useState<string | null>(
    expeditions[0]?.id ?? null
  );

  // QR Scanner state
  const [qrInput, setQrInput] = useState('');
  const [qrScanError, setQrScanError] = useState<string | null>(null);
  const [qrMatchedBanner, setQrMatchedBanner] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Check-in Post Stamp form state
  const [officerNote, setOfficerNote] = useState('');
  const [stampError, setStampError] = useState<string | null>(null);
  const [stampSavedBanner, setStampSavedBanner] = useState(false);
  const [submittingStamp, setSubmittingStamp] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const awaitingCheckinExpeditions = useMemo(
    () => expeditions.filter((e) => e.checkin_status === 'AWAITING_CHECKIN'),
    [expeditions]
  );

  const filtered = useMemo(() => {
    return expeditions.filter((e) => {
      if (filter === 'checkin') return e.checkin_status === 'AWAITING_CHECKIN';
      if (filter === 'active') {
        return (
          e.checkin_status === 'VERIFIED_CHECKIN' &&
          e.descent_status !== 'VERIFIED_DESCENT'
        );
      }
      if (filter === 'done') return e.descent_status === 'VERIFIED_DESCENT';
      return true;
    });
  }, [expeditions, filter]);

  const selectedExpedition = useMemo(() => {
    return filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null;
  }, [filtered, selectedId]);

  useEffect(() => {
    setOfficerNote('');
    setStampError(null);
    setStampSavedBanner(false);
  }, [selectedExpedition?.id]);

  const selectedTrail = selectedExpedition
    ? getTrailInfo(
        selectedExpedition.mountain_id,
        selectedExpedition.trail_id,
        mountainCatalog
      )
    : undefined;

  const selectedLogistics = selectedExpedition
    ? checkinItems.filter((c) => c.expedition_id === selectedExpedition.id)
    : [];
  const selectedExpected = selectedExpedition
    ? expectedWaste.filter((e) => e.expedition_id === selectedExpedition.id)
    : [];
  const selectedDescent = selectedExpedition
    ? descentWaste.filter((d) => d.expedition_id === selectedExpedition.id)
    : [];
  const selectedCheckinStamp = selectedExpedition
    ? verifications.find(
        (v) =>
          v.expedition_id === selectedExpedition.id &&
          v.verification_stage === 'CHECKIN'
      ) ?? null
    : null;
  const selectedDescentStamp = selectedExpedition
    ? verifications.find(
        (v) =>
          v.expedition_id === selectedExpedition.id &&
          v.verification_stage === 'DESCENT'
      ) ?? null
    : null;

  const logisticsPhotoCount = selectedExpedition
    ? photos.filter(
        (p) => p.expedition_id === selectedExpedition.id && p.stage === 'LOGISTICS'
      ).length
    : 0;
  const descentPhotoCount = selectedExpedition
    ? photos.filter(
        (p) => p.expedition_id === selectedExpedition.id && p.stage === 'DESCENT'
      ).length
    : 0;

  const selectedDigest = useMemo(() => {
    if (!selectedExpedition) return 'HG-0000-0000';
    const payload = buildExpeditionCheckinQrPayload(
      selectedExpedition,
      selectedExpected
    );
    return computeQrPayloadDigest(payload);
  }, [selectedExpedition, selectedExpected]);

  const processRawQrText = (rawText: string) => {
    setQrScanError(null);
    setQrMatchedBanner(null);

    const parsed = parseExpeditionCheckinQrPayload(rawText);
    if (!parsed.ok) {
      setQrScanError(
        parsed.errorCode === 'EMPTY'
          ? t('qrStamp.qrParseEmpty')
          : t('qrStamp.qrParseInvalid')
      );
      return;
    }

    const match = expeditions.find((e) => e.id === parsed.payload.expedition_id);
    if (!match) {
      setQrScanError(t('qrStamp.qrExpeditionNotFound'));
      return;
    }

    const digest = computeQrPayloadDigest(rawText.trim());
    setFilter('all');
    setSelectedId(match.id);
    setQrMatchedBanner(
      t('qrStamp.qrMatchedBanner', {
        hikerId: match.hiker_id,
        mountain: getMountainName(match.mountain_id, mountainCatalog),
        digest,
      })
    );
  };

  const handleStartCameraScan = async () => {
    setCameraError(null);
    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;

    if (!DetectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(t('qrStamp.cameraUnsupported'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new DetectorCtor({ formats: ['qr_code'] });
      const scanLoop = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const firstVal = codes[0]?.rawValue;
          if (firstVal) {
            setQrInput(firstVal);
            processRawQrText(firstVal);
            stopCamera();
            return;
          }
        } catch {
          // Ignore transient frame decode errors
        }
        if (streamRef.current) {
          window.setTimeout(() => void scanLoop(), 350);
        }
      };
      window.setTimeout(() => void scanLoop(), 350);
    } catch {
      stopCamera();
      setCameraError(t('qrStamp.cameraUnsupported'));
    }
  };

  const handleSimulateDemoQueueScan = (expeditionId: string) => {
    if (!expeditionId) return;
    const target = expeditions.find((e) => e.id === expeditionId);
    if (!target) return;
    const targetExpected = expectedWaste.filter(
      (ew) => ew.expedition_id === target.id
    );
    const payload = buildExpeditionCheckinQrPayload(target, targetExpected);
    setQrInput(payload);
    processRawQrText(payload);
  };

  const handleDecisionSubmit = async (decision: CheckinStampDecision) => {
    if (!selectedExpedition) return;
    setStampError(null);
    setStampSavedBanner(false);

    if (decision === 'REJECTED' && officerNote.trim().length < 3) {
      setStampError(t('qrStamp.errorNoteRequired'));
      return;
    }

    setSubmittingStamp(true);
    try {
      const ok = await onIssueCheckinStamp({
        expedition: selectedExpedition,
        postName: selectedTrail?.post_name ?? 'Pos Pendakian',
        decision,
        verificationNote: officerNote,
        qrPayloadDigest: selectedDigest,
      });
      if (ok) {
        setStampSavedBanner(true);
        setOfficerNote('');
      }
    } finally {
      setSubmittingStamp(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
          {t('inspections.title')}
        </h1>
        <p className="text-sm text-[#3E5246] max-w-2xl">
          {t('inspections.subtitle')}
        </p>
      </div>

      {/* Privacy Notice: No private phone numbers exposed to officers */}
      <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/55 px-4 py-3 text-xs font-medium text-[#3E5246]">
        {t('inspections.phoneHiddenNotice')}
      </div>

      {/* Officer Check-in QR Scanner & Demo Queue Receiver */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
              <QrCode className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
              <h2>{t('qrStamp.scannerTitle')}</h2>
            </div>
            <p className="text-xs text-[#3E5246]">{t('qrStamp.scannerDesc')}</p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => void handleStartCameraScan()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/65 px-3.5 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('qrStamp.cameraScanBtn')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#8C3B2B] px-3.5 py-2 text-xs font-medium text-[#F7F5ED]"
              >
                <span>{t('qrStamp.cameraStopBtn')}</span>
              </button>
            )}
          </div>
        </div>

        {cameraActive && (
          <div className="overflow-hidden rounded-xl border border-[#263F35]/20 bg-black/90 max-w-sm">
            <video ref={videoRef} playsInline muted className="w-full h-48 object-cover" />
          </div>
        )}

        {cameraError && (
          <p role="alert" className="text-xs font-medium text-[#8C623D]">
            {cameraError}
          </p>
        )}

        <div className="grid gap-3 md:grid-cols-12">
          <div className="md:col-span-7 space-y-2">
            <label htmlFor="officer-qr-input" className="sr-only">
              {t('qrStamp.scannerTitle')}
            </label>
            <textarea
              id="officer-qr-input"
              rows={2}
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder={t('qrStamp.scannerPlaceholder')}
              className="w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 font-mono text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => processRawQrText(qrInput)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs font-medium text-[#F7F5ED] hover:bg-[#1E332B]"
            >
              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('qrStamp.decodeQrBtn')}</span>
            </button>
          </div>

          <div className="md:col-span-5 space-y-1.5">
            <label
              htmlFor="officer-demo-qr-select"
              className="block text-xs font-medium text-[#263F35]"
            >
              {t('qrStamp.scanDemoLabel')}
            </label>
            <select
              id="officer-demo-qr-select"
              value=""
              onChange={(e) => handleSimulateDemoQueueScan(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/45 px-3 py-2 text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none"
            >
              <option value="">{t('qrStamp.scanDemoPlaceholder')}</option>
              {awaitingCheckinExpeditions.map((exp) => (
                <option key={exp.id} value={exp.id}>
                  {exp.hiker_id} · {exp.hiker_name} —{' '}
                  {getMountainName(exp.mountain_id, mountainCatalog)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {qrScanError && (
          <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
            {qrScanError}
          </p>
        )}

        {qrMatchedBanner && (
          <div
            data-testid="qr-matched-banner"
            className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-4 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#263F35]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{qrMatchedBanner}</span>
          </div>
        )}
      </section>

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label={t('inspections.title')}
        className="flex flex-wrap gap-2"
      >
        {(
          [
            { id: 'all', labelKey: 'inspections.filterAll' },
            { id: 'checkin', labelKey: 'inspections.filterCheckin' },
            { id: 'active', labelKey: 'inspections.filterActive' },
            { id: 'done', labelKey: 'inspections.filterDone' },
          ] as const
        ).map((tab) => {
          const isActive = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setFilter(tab.id)}
              className={`min-h-[44px] rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-[#263F35] text-[#F7F5ED]'
                  : 'border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
              }`}
            >
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Expedition Queue */}
        <section className="lg:col-span-5 space-y-2.5">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-6 text-sm text-[#3E5246]">
              {t('inspections.emptyQueue')}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {filtered.map((exp) => {
                const isSelected = selectedExpedition?.id === exp.id;
                return (
                  <li key={exp.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(exp.id)}
                      className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                        isSelected
                          ? 'border-[#263F35] bg-[#EAE9DD]/75'
                          : 'border-[#263F35]/12 bg-[#F7F5ED] hover:bg-[#EAE9DD]/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-[#263F35]">
                            {exp.hiker_name}
                          </div>
                          <div className="text-xs font-mono text-[#607565]">
                            {exp.hiker_id}
                          </div>
                        </div>
                        <span className="text-xs text-[#607565]">
                          {formatDate(exp.expedition_date)}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 text-xs text-[#3E5246]">
                        <Mountain className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                        <span>
                          {getMountainName(exp.mountain_id, mountainCatalog)} ·{' '}
                          {getTrailName(exp.mountain_id, exp.trail_id, mountainCatalog)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[#263F35]">
                        <span>{t(`statuses.checkin.${exp.checkin_status}`)}</span>
                        {exp.verification_status && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                exp.points_earned < 0 ? 'text-[#8C3B2B]' : 'text-[#263F35]'
                              }
                            >
                              {t(`statuses.verification.${exp.verification_status}`)} (
                              {formatSignedPoints(exp.points_earned)})
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            exp.sync_status === 'CONFLICT_REVIEW'
                              ? 'text-[#8C3B2B]'
                              : 'text-[#607565]'
                          }
                        >
                          {t(`statuses.sync.${exp.sync_status}`)}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Inspector Detail Panel */}
        <section className="lg:col-span-7 space-y-5">
          {selectedExpedition ? (
            <div className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#263F35]/10 pb-4">
                <div>
                  <div className="text-xs text-[#607565]">{t('inspections.hikerLabel')}</div>
                  <h2 className="text-xl font-semibold text-[#263F35]">
                    {selectedExpedition.hiker_name}
                  </h2>
                  <p className="text-xs font-mono text-[#607565]">
                    {selectedExpedition.hiker_id} · UUID {selectedExpedition.id.slice(0, 13)}…
                  </p>
                </div>
                <div className="text-right text-xs">
                  <div className="text-[#607565]">{t('inspections.dateLabel')}</div>
                  <div className="font-semibold text-[#263F35]">
                    {formatDate(selectedExpedition.expedition_date)}
                  </div>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-[#607565]">{t('inspections.mountainTrailLabel')}</dt>
                  <dd className="mt-0.5 font-medium text-[#263F35]">
                    {getMountainName(selectedExpedition.mountain_id, mountainCatalog)} —{' '}
                    {getTrailName(
                      selectedExpedition.mountain_id,
                      selectedExpedition.trail_id,
                      mountainCatalog
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-[#607565]">{t('inspections.postLabel')}</dt>
                  <dd className="mt-0.5 font-medium text-[#263F35]">
                    {selectedTrail?.post_name ?? '-'}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-[#607565]">{t('history.checkinStatusLabel')}</dt>
                  <dd className="mt-0.5 font-medium text-[#263F35]">
                    {t(`statuses.checkin.${selectedExpedition.checkin_status}`)}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-[#607565]">{t('history.descentStatusLabel')}</dt>
                  <dd className="mt-0.5 font-medium text-[#263F35]">
                    {t(`statuses.descent.${selectedExpedition.descent_status}`)}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-[#607565]">{t('inspections.officerAssignedLabel')}</dt>
                  <dd className="mt-0.5 font-mono text-xs font-medium text-[#263F35]">
                    {selectedExpedition.officer_id ?? t('common.none')}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs text-[#607565]">{t('inspections.syncStatusLabel')}</dt>
                  <dd
                    className={`mt-0.5 text-xs font-semibold ${
                      selectedExpedition.sync_status === 'CONFLICT_REVIEW'
                        ? 'text-[#8C3B2B]'
                        : 'text-[#263F35]'
                    }`}
                  >
                    {t(`statuses.sync.${selectedExpedition.sync_status}`)}
                  </dd>
                </div>
              </dl>

              {/* Stage 2 Read-Only Logistics, Expected Waste & Descent Waste Summary */}
              <div className="border-t border-[#263F35]/10 pt-4 space-y-4">
                <p className="text-xs font-medium text-[#607565]">
                  {t('cv.officerPhotosCount', {
                    logistics: logisticsPhotoCount,
                    descent: descentPhotoCount,
                  })}
                </p>

                <div className="grid gap-3 sm:grid-cols-3 text-xs">
                  <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/40 p-3.5 space-y-2">
                    <h3 className="font-semibold text-[#263F35]">
                      {t('cv.officerLogisticsTitle')}
                    </h3>
                    {selectedLogistics.length === 0 ? (
                      <p className="text-[#607565]">{t('cv.notSubmittedYet')}</p>
                    ) : (
                      <ul className="space-y-1">
                        {selectedLogistics.map((item) => (
                          <li key={item.id} className="flex justify-between gap-2">
                            <span className="text-[#3E5246]">
                              {t(`wasteClasses.${item.class_name}`)}
                              {item.is_reusable ? ` (${t('cv.reusableActiveTag')})` : ''}
                            </span>
                            <span className="font-mono font-semibold text-[#263F35]">
                              {item.quantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/40 p-3.5 space-y-2">
                    <h3 className="font-semibold text-[#263F35]">
                      {t('cv.officerExpectedTitle')}
                    </h3>
                    {selectedExpected.length === 0 ? (
                      <p className="text-[#607565]">{t('cv.notSubmittedYet')}</p>
                    ) : (
                      <ul className="space-y-1">
                        {selectedExpected.map((item) => (
                          <li key={item.id} className="flex justify-between gap-2">
                            <span className="text-[#3E5246]">
                              {t(`wasteClasses.${item.class_name}`)}
                            </span>
                            <span className="font-mono font-semibold text-[#263F35]">
                              {item.expected_quantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/40 p-3.5 space-y-2">
                    <h3 className="font-semibold text-[#263F35]">
                      {t('cv.officerDescentTitle')}
                    </h3>
                    {selectedDescent.length === 0 ? (
                      <p className="text-[#607565]">{t('cv.notSubmittedYet')}</p>
                    ) : (
                      <ul className="space-y-1">
                        {selectedDescent.map((item) => (
                          <li key={item.id} className="flex justify-between gap-2">
                            <span className="text-[#3E5246]">
                              {t(`wasteClasses.${item.class_name}`)}
                            </span>
                            <span className="font-mono font-semibold text-[#263F35]">
                              {item.quantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* Stage 3: Officer Check-in Verification & Post Stamp */}
              <div className="border-t border-[#263F35]/10 pt-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#263F35]">
                    {t('qrStamp.officerDecisionTitle')}
                  </h3>
                  <span className="text-xs font-mono text-[#607565]">
                    {officerSession.officer_id} · {selectedDigest}
                  </span>
                </div>

                {selectedCheckinStamp && (
                  <PostStampCard verification={selectedCheckinStamp} />
                )}

                {stampSavedBanner && (
                  <div className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-4 py-3 flex items-center gap-2 text-xs font-semibold text-[#263F35]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('qrStamp.stampSavedNotice')}</span>
                  </div>
                )}

                {selectedExpedition.checkin_status !== 'VERIFIED_CHECKIN' && (
                  <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-4 space-y-3">
                    <div>
                      <label
                        htmlFor="officer-checkin-note"
                        className="block text-xs font-medium text-[#263F35]"
                      >
                        {t('qrStamp.officerNoteLabel')}
                      </label>
                      <textarea
                        id="officer-checkin-note"
                        rows={2}
                        value={officerNote}
                        onChange={(e) => setOfficerNote(e.target.value)}
                        placeholder={t('qrStamp.officerNotePlaceholder')}
                        className="mt-1.5 w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                      />
                    </div>

                    {stampError && (
                      <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
                        {stampError}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row flex-wrap gap-3">
                      <button
                        type="button"
                        disabled={submittingStamp}
                        onClick={() => void handleDecisionSubmit('VERIFIED_CHECKIN')}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#263F35] px-4 py-2.5 text-xs sm:text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] disabled:opacity-50"
                      >
                        <Stamp className="h-4 w-4" aria-hidden="true" />
                        <span>{t('qrStamp.approveStampBtn')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={submittingStamp}
                        onClick={() => void handleDecisionSubmit('REJECTED')}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#8C3B2B]/40 bg-[#F7F5ED] px-4 py-2.5 text-xs sm:text-sm font-medium text-[#8C3B2B] transition-colors hover:bg-[#F4E6E2] disabled:opacity-50"
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        <span>{t('qrStamp.rejectStampBtn')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Stage 4: Descent Waste Comparison, Officer Corrections & Individual Points */}
              <DescentComparisonPanel
                expedition={selectedExpedition}
                expectedWaste={selectedExpected}
                reportedDescent={selectedDescent}
                descentStamp={selectedDescentStamp}
                postName={selectedTrail?.post_name ?? 'Pos Pendakian'}
                qrPayloadDigest={selectedDigest}
                onFinalizeDescent={onFinalizeDescent}
                onReviseDescent={onReviseDescent}
              />

              {selectedExpedition.personal_notes && (
                <div className="rounded-xl bg-[#EAE9DD]/50 p-3.5 text-xs text-[#3E5246]">
                  <span className="font-semibold text-[#263F35]">{t('common.notes')}: </span>
                  {selectedExpedition.personal_notes}
                </div>
              )}

              <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/45 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#263F35]">
                  <ShieldCheck className="h-4 w-4 text-[#607565]" aria-hidden="true" />
                  <span>{t('inspections.verificationNoteTitle')}</span>
                </div>
                <p className="text-xs leading-relaxed text-[#3E5246]">
                  {t('inspections.verificationNoteBody')}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/35 p-6 text-sm text-[#607565]">
              {t('inspections.selectPrompt')}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
