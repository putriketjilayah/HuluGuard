import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  Database,
  Eye,
  HardDriveDownload,
  Image as ImageIcon,
  Layers,
  Loader2,
  Minus,
  Plus,
  PackageCheck,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { MOUNTAIN_REGISTRY } from '../constants/mountains';
import {
  analyzeCheckinPhotoWithGemini,
  analyzeDescentPhotoWithGemini,
} from '../services/geminiVisionService';
import type {
  CheckinVisionAnalysis,
  DescentComparisonRow,
  DescentVisionAnalysis,
  ExcludedReusableGear,
  ExpectedWasteEntry,
  ExpeditionLifecycleStage,
  GroupVerificationSession,
  RangerFinalDecision,
  VerificationStatus,
  WasteCategoryId,
} from '../types/prototype';
import { compressImageFile } from '../utils/imageCapture';
import {
  WASTE_CATEGORIES,
  WASTE_CATEGORY_META,
  mapDecisionToFinalStatus,
  recomputeComparisonRows,
  sumExpectedByCategory,
} from '../utils/prototypeDomain';
import {
  buildCheckinQrPayload,
  buildDescentQrPayload,
  computePrototypeQrDigest,
  generateHikerUniqueId,
  parseHikerQrOrLookupInput,
} from '../utils/prototypeQr';
import { PrototypeQrCard } from './PrototypeQrCard';

interface BasecampRangerViewProps {
  savedLiveSessions: GroupVerificationSession[];
  activeSessionId: string | null;
  onSelectActiveSessionId: (id: string | null) => void;
  onUpsertSession: (session: GroupVerificationSession) => Promise<void> | void;
  onOpenManagerDashboard: () => void;
  sessionResetKey: number;
}

const DEFAULT_MOUNTAIN_ID = MOUNTAIN_REGISTRY[0]?.id ?? 'b8a1d7c0-1111-4000-8000-000000000001';

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `live-${crypto.randomUUID()}`;
  }
  return `live-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function formatStatusBadgeText(status: VerificationStatus): string {
  if (status === 'Match') return 'Match (Sesuai Target)';
  if (status === 'Plus-One') return 'Plus-One (Ekstra Bersih Jalur)';
  return 'Review (Butuh Verifikasi Petugas)';
}

function formatStageLabel(stage: ExpeditionLifecycleStage): string {
  switch (stage) {
    case 'DRAFT_CHECKIN':
      return 'Draft Check-in Mandiri';
    case 'QR_CHECKIN_ISSUED':
      return 'QR Check-in Terbit (Menunggu Scan Petugas)';
    case 'ACTIVE_HIKING':
      return 'Resmi Aktif Mendaki';
    case 'DESCENT_ANALYZED':
      return 'QR Descent Terbit (Menunggu Verifikasi Petugas)';
    case 'CLEARED':
      return 'Selesai / Cleared';
  }
}

function getStatusBannerClasses(status: VerificationStatus): string {
  if (status === 'Match') {
    return 'border-[#263F35]/25 bg-[#263F35]/8 text-[#263F35]';
  }
  if (status === 'Plus-One') {
    return 'border-[#8C623D]/35 bg-[#8C623D]/10 text-[#6F4C2D]';
  }
  return 'border-[#8C3B2B]/35 bg-[#8C3B2B]/10 text-[#8C3B2B]';
}

export function BasecampRangerView({
  savedLiveSessions,
  activeSessionId,
  onSelectActiveSessionId,
  onUpsertSession,
  onOpenManagerDashboard,
  sessionResetKey,
}: BasecampRangerViewProps) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Active Hiker Identity & Session Record
  const [currentSessionId, setCurrentSessionId] = useState<string>(() =>
    activeSessionId ?? createSessionId()
  );
  const [hikerId, setHikerId] = useState<string>(() => generateHikerUniqueId());
  const [groupName, setGroupName] = useState('Pendaki Mandiri-01');
  const [rangerName, setRangerName] = useState('Petugas Basecamp');
  const [mountainId, setMountainId] = useState(DEFAULT_MOUNTAIN_ID);

  const selectedMountain = useMemo(
    () => MOUNTAIN_REGISTRY.find((m) => m.id === mountainId) ?? MOUNTAIN_REGISTRY[0],
    [mountainId]
  );
  const [trailName, setTrailName] = useState(
    selectedMountain?.trails[0]?.trail_name ?? 'Cibodas'
  );
  const [createdAt, setCreatedAt] = useState<string>(() => new Date().toISOString());
  const [expeditionStage, setExpeditionStage] =
    useState<ExpeditionLifecycleStage>('DRAFT_CHECKIN');

  // Step 1: Check-in State
  const [checkinPhotoUrl, setCheckinPhotoUrl] = useState<string | null>(null);
  const [checkinPhotoInfo, setCheckinPhotoInfo] = useState<string | null>(null);
  const [isAnalyzingCheckin, setIsAnalyzingCheckin] = useState(false);
  const [checkinError, setCheckinError] = useState<string | null>(null);
  const [checkinAnalysis, setCheckinAnalysis] = useState<CheckinVisionAnalysis | null>(null);
  const [expectedWasteList, setExpectedWasteList] = useState<ExpectedWasteEntry[]>([]);
  const [excludedReusableGear, setExcludedReusableGear] = useState<ExcludedReusableGear[]>([]);
  const [checkinVerifiedAt, setCheckinVerifiedAt] = useState<string | null>(null);
  const [checkinScanInput, setCheckinScanInput] = useState('');
  const [checkinScanFeedback, setCheckinScanFeedback] = useState<string | null>(null);

  // Manual Item Addition State
  const [newItemLabel, setNewItemLabel] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<WasteCategoryId>('food_wrapper');
  const [newItemQty, setNewItemQty] = useState(1);

  // Step 2: Descent State + QR/DB Lookup
  const [descentScanInput, setDescentScanInput] = useState('');
  const [descentLookupFeedback, setDescentLookupFeedback] = useState<string | null>(null);
  const [descentPhotoUrl, setDescentPhotoUrl] = useState<string | null>(null);
  const [descentPhotoInfo, setDescentPhotoInfo] = useState<string | null>(null);
  const [isAnalyzingDescent, setIsAnalyzingDescent] = useState(false);
  const [descentError, setDescentError] = useState<string | null>(null);
  const [descentAnalysis, setDescentAnalysis] = useState<DescentVisionAnalysis | null>(null);

  // Step 3: Side-by-Side Final Human Decision State
  const [rangerNote, setRangerNote] = useState('');
  const [isSavingDecision, setIsSavingDecision] = useState(false);
  const [clearedAt, setClearedAt] = useState<string | null>(null);
  const [lastPersistedAt, setLastPersistedAt] = useState<string | null>(null);
  const [savedSessionRecord, setSavedSessionRecord] = useState<GroupVerificationSession | null>(
    null
  );

  const checkinCameraRef = useRef<HTMLInputElement | null>(null);
  const checkinGalleryRef = useRef<HTMLInputElement | null>(null);
  const descentCameraRef = useRef<HTMLInputElement | null>(null);
  const descentGalleryRef = useRef<HTMLInputElement | null>(null);
  const hydratedSessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Reset clean new session when "Sesi Baru" is clicked
  useEffect(() => {
    if (sessionResetKey === 0) return;
    const freshId = createSessionId();
    hydratedSessionIdRef.current = freshId;
    setCurrentSessionId(freshId);
    setHikerId(generateHikerUniqueId());
    setGroupName('Pendaki Mandiri-01');
    setRangerName('Petugas Basecamp');
    setExpeditionStage('DRAFT_CHECKIN');
    setCheckinPhotoUrl(null);
    setCheckinPhotoInfo(null);
    setCheckinError(null);
    setCheckinAnalysis(null);
    setExpectedWasteList([]);
    setExcludedReusableGear([]);
    setCheckinVerifiedAt(null);
    setCheckinScanInput('');
    setCheckinScanFeedback(null);
    setDescentScanInput('');
    setDescentLookupFeedback(null);
    setDescentPhotoUrl(null);
    setDescentPhotoInfo(null);
    setDescentError(null);
    setDescentAnalysis(null);
    setRangerNote('');
    setClearedAt(null);
    setSavedSessionRecord(null);
    setCreatedAt(new Date().toISOString());
    onSelectActiveSessionId(freshId);
  }, [sessionResetKey, onSelectActiveSessionId]);

  const hydrateFromSession = (session: GroupVerificationSession) => {
    hydratedSessionIdRef.current = session.id;
    setCurrentSessionId(session.id);
    setHikerId(session.hiker_id ?? generateHikerUniqueId());
    setGroupName(session.group_name);
    setRangerName(session.ranger_name);
    setMountainId(session.mountain_id || DEFAULT_MOUNTAIN_ID);
    setTrailName(session.trail_name || 'Cibodas');
    setCreatedAt(session.created_at);
    setExpeditionStage(
      session.expedition_stage ??
        (session.descent_analysis ? 'CLEARED' : 'QR_CHECKIN_ISSUED')
    );
    setCheckinPhotoUrl(session.checkin_photo_url);
    setCheckinPhotoInfo(
      session.checkin_photo_url ? 'Foto tersimpan offline' : null
    );
    setCheckinAnalysis(session.checkin_analysis);
    setExpectedWasteList(session.expected_waste_list ?? []);
    setExcludedReusableGear(session.excluded_reusable_gear ?? []);
    setCheckinVerifiedAt(session.checkin_verified_at ?? null);
    setDescentPhotoUrl(session.descent_photo_url);
    setDescentPhotoInfo(
      session.descent_photo_url ? 'Foto tersimpan offline' : null
    );
    setDescentAnalysis(session.descent_analysis);
    setRangerNote(session.ranger_note ?? '');
    setClearedAt(session.cleared_at ?? null);
    setSavedSessionRecord(session.expedition_stage === 'CLEARED' ? session : null);
    setLastPersistedAt(session.verified_at || session.created_at);
  };

  // Restore persisted active session automatically after browser reload / close
  useEffect(() => {
    if (!activeSessionId) return;
    if (hydratedSessionIdRef.current === activeSessionId) return;
    const match = savedLiveSessions.find((s) => s.id === activeSessionId);
    if (match) {
      hydrateFromSession(match);
    }
  }, [activeSessionId, savedLiveSessions]);

  const expectedByCategory = useMemo(
    () => sumExpectedByCategory(expectedWasteList),
    [expectedWasteList]
  );

  const totalExpectedCount = useMemo(
    () => expectedWasteList.reduce((sum, item) => sum + item.quantity, 0),
    [expectedWasteList]
  );

  // Dynamic recomputation if Ranger adjusts Expected Waste after Descent ran
  const liveComparison = useMemo(() => {
    if (!descentAnalysis) return null;
    return recomputeComparisonRows({
      expectedList: expectedWasteList,
      existingRows: descentAnalysis.comparison_rows,
      extraItems: descentAnalysis.extra_items_found,
    });
  }, [descentAnalysis, expectedWasteList]);

  const activeComparisonRows: DescentComparisonRow[] =
    liveComparison?.rows ?? descentAnalysis?.comparison_rows ?? [];

  const activeRecommendedStatus: VerificationStatus =
    liveComparison?.suggestedStatus ?? descentAnalysis?.recommended_status ?? 'Review';

  // Auto-generate Check-in QR Code once Expected Waste List exists
  const checkinQrBundle = useMemo(() => {
    if (expectedWasteList.length === 0 && !checkinAnalysis) return null;
    return buildCheckinQrPayload({
      sessionId: currentSessionId,
      hikerId,
      hikerName: groupName,
      mountainName: selectedMountain?.mountain_name ?? 'Gunung Gede Pangrango',
      trailName,
      expectedWasteList,
      issuedAt: checkinAnalysis?.analyzed_at ?? createdAt,
    });
  }, [
    expectedWasteList,
    checkinAnalysis,
    currentSessionId,
    hikerId,
    groupName,
    selectedMountain,
    trailName,
    createdAt,
  ]);

  // Auto-generate Descent QR Code once Descent analysis completes
  const descentQrBundle = useMemo(() => {
    if (!descentAnalysis) return null;
    const extraCount = descentAnalysis.extra_items_found.reduce(
      (sum, item) => sum + item.quantity,
      0
    );
    return buildDescentQrPayload({
      sessionId: currentSessionId,
      hikerId,
      hikerName: groupName,
      mountainName: selectedMountain?.mountain_name ?? 'Gunung Gede Pangrango',
      trailName,
      recommendedStatus: activeRecommendedStatus,
      comparisonRows: activeComparisonRows,
      extraCount,
      issuedAt: descentAnalysis.analyzed_at,
    });
  }, [
    descentAnalysis,
    currentSessionId,
    hikerId,
    groupName,
    selectedMountain,
    trailName,
    activeRecommendedStatus,
    activeComparisonRows,
  ]);

  const buildSessionSnapshot = (overrides?: Partial<GroupVerificationSession>): GroupVerificationSession => {
    const now = new Date().toISOString();
    const nextStage = overrides?.expedition_stage ?? expeditionStage;
    const nextExpected = overrides?.expected_waste_list ?? expectedWasteList;
    const nextCheckinAnalysis =
      overrides?.checkin_analysis !== undefined ? overrides.checkin_analysis : checkinAnalysis;
    const nextDescentAnalysis =
      overrides?.descent_analysis !== undefined ? overrides.descent_analysis : descentAnalysis;

    const qrCheck =
      nextExpected.length > 0 || nextCheckinAnalysis
        ? buildCheckinQrPayload({
            sessionId: currentSessionId,
            hikerId,
            hikerName: groupName,
            mountainName: selectedMountain?.mountain_name ?? 'Gunung Gede Pangrango',
            trailName,
            expectedWasteList: nextExpected,
            issuedAt: nextCheckinAnalysis?.analyzed_at ?? createdAt,
          })
        : null;

    const nextRows =
      nextDescentAnalysis?.comparison_rows ?? activeComparisonRows;
    const nextRecStatus =
      overrides?.ai_recommended_status ??
      nextDescentAnalysis?.recommended_status ??
      activeRecommendedStatus;

    const qrDesc = nextDescentAnalysis
      ? buildDescentQrPayload({
          sessionId: currentSessionId,
          hikerId,
          hikerName: groupName,
          mountainName: selectedMountain?.mountain_name ?? 'Gunung Gede Pangrango',
          trailName,
          recommendedStatus: nextRecStatus,
          comparisonRows: nextRows,
          extraCount: nextDescentAnalysis.extra_items_found.reduce(
            (s, x) => s + x.quantity,
            0
          ),
          issuedAt: nextDescentAnalysis.analyzed_at,
        })
      : null;

    return {
      id: currentSessionId,
      hiker_id: hikerId,
      group_name: groupName.trim() || 'Pendaki Mandiri',
      ranger_name: rangerName.trim() || 'Petugas Basecamp',
      mountain_id: selectedMountain?.id ?? DEFAULT_MOUNTAIN_ID,
      mountain_name: selectedMountain?.mountain_name ?? 'Gunung Gede Pangrango',
      trail_name: trailName,
      expedition_stage: nextStage,
      checkin_photo_url:
        overrides?.checkin_photo_url !== undefined ? overrides.checkin_photo_url : checkinPhotoUrl,
      descent_photo_url:
        overrides?.descent_photo_url !== undefined ? overrides.descent_photo_url : descentPhotoUrl,
      checkin_analysis: nextCheckinAnalysis,
      expected_waste_list: nextExpected,
      excluded_reusable_gear:
        overrides?.excluded_reusable_gear ?? excludedReusableGear,
      checkin_qr_payload: qrCheck?.payloadJson ?? null,
      checkin_qr_digest: qrCheck?.digest ?? null,
      checkin_verified_at:
        overrides?.checkin_verified_at !== undefined
          ? overrides.checkin_verified_at
          : checkinVerifiedAt,
      descent_analysis: nextDescentAnalysis,
      descent_qr_payload: qrDesc?.payloadJson ?? null,
      descent_qr_digest: qrDesc?.digest ?? null,
      ai_recommended_status: nextRecStatus,
      final_status: overrides?.final_status ?? nextRecStatus,
      ranger_decision: overrides?.ranger_decision ?? 'Setujui Match',
      ranger_note: overrides?.ranger_note ?? rangerNote,
      cleared_at: overrides?.cleared_at !== undefined ? overrides.cleared_at : clearedAt,
      is_sample: false,
      created_at: createdAt,
      verified_at: overrides?.verified_at ?? now,
    };
  };

  const persistCurrentSnapshot = async (overrides?: Partial<GroupVerificationSession>) => {
    const snapshot = buildSessionSnapshot(overrides);
    hydratedSessionIdRef.current = snapshot.id;
    onSelectActiveSessionId(snapshot.id);
    await onUpsertSession(snapshot);
    setLastPersistedAt(new Date().toISOString());
    return snapshot;
  };

  const handleMountainChange = (nextMountainId: string) => {
    setMountainId(nextMountainId);
    const found = MOUNTAIN_REGISTRY.find((m) => m.id === nextMountainId);
    if (found && found.trails.length > 0) {
      setTrailName(found.trails[0].trail_name);
    }
  };

  const runCheckinAnalysis = async (imageDataUrl: string) => {
    setIsAnalyzingCheckin(true);
    setCheckinError(null);
    setSavedSessionRecord(null);

    const result = await analyzeCheckinPhotoWithGemini({
      imageDataUrl,
      groupName: `${groupName.trim() || 'Pendaki'} (${hikerId})`,
      mountainName: selectedMountain?.mountain_name,
    });

    setIsAnalyzingCheckin(false);

    if (!result.ok) {
      setCheckinError(result.errorMessage);
      return;
    }

    const nextStage: ExpeditionLifecycleStage =
      expeditionStage === 'ACTIVE_HIKING' ||
      expeditionStage === 'DESCENT_ANALYZED' ||
      expeditionStage === 'CLEARED'
        ? expeditionStage
        : 'QR_CHECKIN_ISSUED';

    setCheckinAnalysis(result.analysis);
    setExpectedWasteList(result.analysis.expected_waste_list);
    setExcludedReusableGear(result.analysis.excluded_reusable_gear);
    setExpeditionStage(nextStage);

    await persistCurrentSnapshot({
      checkin_photo_url: imageDataUrl,
      checkin_analysis: result.analysis,
      expected_waste_list: result.analysis.expected_waste_list,
      excluded_reusable_gear: result.analysis.excluded_reusable_gear,
      expedition_stage: nextStage,
    });
  };

  const handleCheckinFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setCheckinError(null);
    try {
      const compressed = await compressImageFile(file, 1024, 0.82);
      setCheckinPhotoUrl(compressed.dataUrl);
      setCheckinPhotoInfo(
        `${compressed.width}×${compressed.height}px · ${(compressed.sizeBytes / 1024).toFixed(0)} KB`
      );
      await persistCurrentSnapshot({
        checkin_photo_url: compressed.dataUrl,
      });
      await runCheckinAnalysis(compressed.dataUrl);
    } catch {
      setCheckinError('Gagal memproses file foto check-in. Pilih foto JPG/PNG yang valid.');
    }
  };

  const handleAdjustExpectedQty = (itemId: string, delta: number) => {
    const nextList = expectedWasteList
      .map((item) =>
        item.id === itemId
          ? {
              ...item,
              quantity: Math.max(0, item.quantity + delta),
              manual_adjusted: true,
            }
          : item
      )
      .filter((item) => item.quantity > 0);
    setExpectedWasteList(nextList);
    void persistCurrentSnapshot({ expected_waste_list: nextList });
  };

  const handleAddManualExpectedItem = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newItemLabel.trim();
    if (!label) return;
    const nextEntry: ExpectedWasteEntry = {
      id: `manual-${Date.now()}-${Math.round(Math.random() * 1000)}`,
      category: newItemCategory,
      item_label: label,
      quantity: Math.max(1, Math.round(newItemQty)),
      confidence: 1,
      visual_notes: 'Ditambahkan manual saat Check-in.',
      manual_adjusted: true,
    };
    const nextList = [...expectedWasteList, nextEntry];
    const nextStage: ExpeditionLifecycleStage =
      expeditionStage === 'DRAFT_CHECKIN' ? 'QR_CHECKIN_ISSUED' : expeditionStage;
    setExpectedWasteList(nextList);
    setExpeditionStage(nextStage);
    setNewItemLabel('');
    setNewItemQty(1);
    void persistCurrentSnapshot({
      expected_waste_list: nextList,
      expedition_stage: nextStage,
    });
  };

  // Petugas Basecamp verifies Hiker Check-in QR ("Verifikasi Barang Sesuai")
  const handleVerifyCheckinByOfficer = async () => {
    if (!checkinQrBundle) return;

    if (checkinScanInput.trim()) {
      const parsed = parseHikerQrOrLookupInput(checkinScanInput);
      if (!parsed.ok) {
        setCheckinScanFeedback(parsed.message);
        return;
      }
      if (parsed.kind === 'CHECKIN' && parsed.payload.hiker_id !== hikerId) {
        setCheckinScanFeedback(
          `QR Check-in milik ${parsed.payload.hiker_id}, tidak cocok dengan sesi aktif ${hikerId}.`
        );
        return;
      }
    }

    const now = new Date().toISOString();
    setCheckinVerifiedAt(now);
    setExpeditionStage('ACTIVE_HIKING');
    setCheckinScanFeedback(
      `QR Check-in (${checkinQrBundle.digest}) terverifikasi Petugas. Status ${hikerId} resmi AKTIF MENDAKI.`
    );
    await persistCurrentSnapshot({
      expedition_stage: 'ACTIVE_HIKING',
      checkin_verified_at: now,
    });
  };

  // Load persisted hiker session by choosing from selector OR scanning/pasting saved QR Check-in
  const handleLoadSessionForDescent = (targetId: string) => {
    const found = savedLiveSessions.find((s) => s.id === targetId);
    if (!found) return;
    hydrateFromSession(found);
    onSelectActiveSessionId(found.id);
    setDescentLookupFeedback(
      `Data Check-in ${found.hiker_id ?? found.id} (${found.group_name}) & ${found.expected_waste_list.length} item dimuat dari penyimpanan offline.`
    );
  };

  const handleScanOrLookupQrForDescent = () => {
    const parsed = parseHikerQrOrLookupInput(descentScanInput);
    if (!parsed.ok) {
      setDescentLookupFeedback(parsed.message);
      return;
    }

    if (parsed.kind === 'CHECKIN') {
      const match = savedLiveSessions.find(
        (s) =>
          s.id === parsed.payload.session_id ||
          (s.hiker_id && s.hiker_id === parsed.payload.hiker_id)
      );
      if (match) {
        hydrateFromSession(match);
        onSelectActiveSessionId(match.id);
        setDescentLookupFeedback(
          `QR Check-in (${parsed.digest}) terverifikasi! Foto & daftar item Check-in milik ${parsed.payload.hiker_name} (${parsed.payload.hiker_id}) dimuat.`
        );
        return;
      }

      // If QR came from another device / fresh browser, reconstruct Expected Waste List directly from QR payload!
      const reconstructedItems: ExpectedWasteEntry[] = parsed.payload.items_summary.map(
        (item, idx) => ({
          id: `qr-${idx}-${Date.now()}`,
          category: item.category,
          item_label: item.label,
          quantity: item.qty,
          confidence: 1,
          visual_notes: `Dimuat langsung dari QR Check-in (${parsed.payload.hiker_id}).`,
        })
      );
      setCurrentSessionId(parsed.payload.session_id);
      setHikerId(parsed.payload.hiker_id);
      setGroupName(parsed.payload.hiker_name);
      setTrailName(parsed.payload.trail_name);
      setExpectedWasteList(reconstructedItems);
      setExpeditionStage('ACTIVE_HIKING');
      setDescentLookupFeedback(
        `QR Check-in offline dimuat untuk ${parsed.payload.hiker_id} (${parsed.payload.total_expected} item target).`
      );
      return;
    }

    if (parsed.kind === 'LOOKUP_ID') {
      const match = savedLiveSessions.find(
        (s) =>
          s.hiker_id?.toUpperCase() === parsed.identifier ||
          s.id.toUpperCase() === parsed.identifier ||
          s.checkin_qr_digest?.toUpperCase() === parsed.identifier
      );
      if (!match) {
        setDescentLookupFeedback(
          `Tidak ditemukan sesi tersimpan untuk ID/Digest "${parsed.identifier}".`
        );
        return;
      }
      hydrateFromSession(match);
      onSelectActiveSessionId(match.id);
      setDescentLookupFeedback(
        `Sesi ${match.hiker_id ?? match.id} (${match.group_name}) ditemukan dan dimuat.`
      );
      return;
    }

    setDescentLookupFeedback('Silakan gunakan QR Check-in untuk memulai proses turun gunung.');
  };

  const runDescentAnalysis = async (descentDataUrl: string) => {
    setIsAnalyzingDescent(true);
    setDescentError(null);
    setSavedSessionRecord(null);

    const result = await analyzeDescentPhotoWithGemini({
      descentImageDataUrl: descentDataUrl,
      checkinImageDataUrl: checkinPhotoUrl,
      expectedWasteList,
      groupName: `${groupName.trim() || 'Pendaki'} (${hikerId})`,
      mountainName: selectedMountain?.mountain_name,
    });

    setIsAnalyzingDescent(false);

    if (!result.ok) {
      setDescentError(result.errorMessage);
      return;
    }

    setDescentAnalysis(result.analysis);
    setExpeditionStage('DESCENT_ANALYZED');

    await persistCurrentSnapshot({
      descent_photo_url: descentDataUrl,
      descent_analysis: result.analysis,
      expedition_stage: 'DESCENT_ANALYZED',
      ai_recommended_status: result.analysis.recommended_status,
      final_status: result.analysis.recommended_status,
    });
  };

  const handleDescentFileSelect = async (file: File | undefined) => {
    if (!file) return;
    setDescentError(null);
    try {
      const compressed = await compressImageFile(file, 1024, 0.82);
      setDescentPhotoUrl(compressed.dataUrl);
      setDescentPhotoInfo(
        `${compressed.width}×${compressed.height}px · ${(compressed.sizeBytes / 1024).toFixed(0)} KB`
      );
      await persistCurrentSnapshot({
        descent_photo_url: compressed.dataUrl,
      });
      await runDescentAnalysis(compressed.dataUrl);
    } catch {
      setDescentError('Gagal memproses file foto sampah turun. Pilih foto JPG/PNG yang valid.');
    }
  };

  const handleFinalizeDecision = async (decision: RangerFinalDecision) => {
    if (!descentAnalysis && expectedWasteList.length === 0) return;
    setIsSavingDecision(true);

    const now = new Date().toISOString();
    const finalStatus = mapDecisionToFinalStatus(decision);
    setExpeditionStage('CLEARED');
    setClearedAt(now);

    const sessionRecord = await persistCurrentSnapshot({
      expedition_stage: 'CLEARED',
      descent_analysis: descentAnalysis
        ? {
            ...descentAnalysis,
            comparison_rows: activeComparisonRows,
            recommended_status: activeRecommendedStatus,
          }
        : null,
      ai_recommended_status: activeRecommendedStatus,
      final_status: finalStatus,
      ranger_decision: decision,
      ranger_note:
        rangerNote.trim() ||
        `Verifikasi QR Descent (${descentQrBundle?.digest ?? 'OFFLINE'}): ${decision} oleh ${
          rangerName.trim() || 'Petugas Basecamp'
        }.`,
      cleared_at: now,
      verified_at: now,
    });

    setSavedSessionRecord(sessionRecord);
    setIsSavingDecision(false);
  };

  return (
    <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-5 pb-16 sm:px-6">
      {/* Hidden Dual Inputs (Camera + Gallery) */}
      <input
        ref={checkinCameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleCheckinFileSelect(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={checkinGalleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleCheckinFileSelect(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={descentCameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleDescentFileSelect(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={descentGalleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleDescentFileSelect(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Offline & Persistence Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/75 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#263F35]">
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5 text-[#263F35]" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-[#8C623D]" aria-hidden="true" />
            )}
            <span>{isOnline ? 'Online · Auto-Sync Aktif' : 'Mode Offline · Data Lokal Aman'}</span>
          </span>
          <span className="text-[#263F35]/25">|</span>
          <span className="inline-flex items-center gap-1.5 text-[#607565]">
            <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Tersimpan Persisten (IndexedDB)
              {lastPersistedAt ? ` · Diperbarui` : ''}
            </span>
          </span>
        </div>

        <span className="font-mono text-[11px] font-bold text-[#263F35]">
          Status: {formatStageLabel(expeditionStage)}
        </span>
      </div>

      {/* Individual Hiker Identity & Basecamp Card */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-white/80 p-4 shadow-xs sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#263F35]/10 pb-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#607565]">
              Identitas Pendaki (Individu) · {hikerId}
            </p>
            <h1 className="text-lg font-bold text-[#263F35]">
              Check-in Mandiri Pendaki &amp; Verifikasi Basecamp
            </h1>
          </div>
          <span className="font-mono text-xs text-[#607565] tabular-nums">
            Target Wajib Turun: {totalExpectedCount} item
          </span>
        </div>

        {savedLiveSessions.length > 0 && (
          <div className="mb-3 rounded-xl border border-[#263F35]/12 bg-[#F7F5ED]/75 p-2.5">
            <label className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#263F35]">
                <Database className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                <span>Lanjutkan Sesi Pendaki Tersimpan (Offline/DB):</span>
              </span>
              <select
                value={currentSessionId}
                onChange={(e) => handleLoadSessionForDescent(e.target.value)}
                className="min-h-[38px] rounded-lg border border-[#263F35]/20 bg-white px-2.5 py-1 text-xs font-medium text-[#263F35] focus:border-[#263F35] focus:outline-none sm:w-80"
              >
                {!savedLiveSessions.some((s) => s.id === currentSessionId) && (
                  <option value={currentSessionId}>
                    Sesi Aktif Baru: {hikerId} — {groupName}
                  </option>
                )}
                {savedLiveSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.hiker_id ?? s.id.slice(0, 10)} · {s.group_name} ({formatStageLabel(s.expedition_stage ?? 'CLEARED')})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#263F35]">
              Nama Pendaki (Individu) / Tim
            </span>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              onBlur={() => {
                if (expectedWasteList.length > 0 || checkinPhotoUrl) {
                  void persistCurrentSnapshot();
                }
              }}
              placeholder="Contoh: Raka Pratama (Individu)"
              className="min-h-[44px] w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]/60 px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#263F35]">Petugas Basecamp</span>
            <input
              type="text"
              value={rangerName}
              onChange={(e) => setRangerName(e.target.value)}
              placeholder="Contoh: Petugas Bagas"
              className="min-h-[44px] w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]/60 px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#263F35]">Kawasan Gunung</span>
            <select
              value={mountainId}
              onChange={(e) => handleMountainChange(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]/60 px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:bg-white focus:outline-none"
            >
              {MOUNTAIN_REGISTRY.map((mountain) => (
                <option key={mountain.id} value={mountain.id}>
                  {mountain.mountain_name} ({mountain.province})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#263F35]">Jalur / Pos Basecamp</span>
            <select
              value={trailName}
              onChange={(e) => setTrailName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]/60 px-3 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:bg-white focus:outline-none"
            >
              {(selectedMountain?.trails ?? []).map((trail) => (
                <option key={trail.id} value={trail.trail_name}>
                  {trail.trail_name} — {trail.basecamp_name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {/* LANGKAH 1: CHECK-IN FOTO + QR CODE CHECK-IN + VERIFIKASI PETUGAS */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-white/85 p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#263F35]/10 pb-3">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C623D]">
              Langkah 1 · Check-in Mandiri Hiker
            </p>
            <h2 className="text-base font-bold text-[#263F35] sm:text-lg">
              Analisis Foto Barang Bawaan (Gemini Vision) &amp; QR Check-in
            </h2>
            <p className="mt-0.5 text-xs text-[#607565]">
              Klasifikasi otomatis 4 kategori sampah wajib turun, pisahkan wadah pakai ulang, lalu terbitkan QR Code Check-in untuk dipindai Petugas.
            </p>
          </div>

          {checkinPhotoUrl && (
            <button
              type="button"
              onClick={() => void runCheckinAnalysis(checkinPhotoUrl)}
              disabled={isAnalyzingCheckin}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs font-semibold text-[#263F35] hover:bg-[#EAE9DD] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isAnalyzingCheckin ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Analisis Ulang</span>
            </button>
          )}
        </div>

        {/* Upload / Camera Controls */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => checkinCameraRef.current?.click()}
            disabled={isAnalyzingCheckin}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-semibold text-[#F7F5ED] transition hover:bg-[#1E332A] disabled:opacity-60"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>Ambil Foto Kamera (Check-in)</span>
          </button>

          <button
            type="button"
            onClick={() => checkinGalleryRef.current?.click()}
            disabled={isAnalyzingCheckin}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#263F35]/25 bg-[#F7F5ED] px-4 py-2.5 text-sm font-semibold text-[#263F35] transition hover:bg-[#EAE9DD] disabled:opacity-60"
          >
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
            <span>Pilih dari Galeri (Check-in)</span>
          </button>
        </div>

        {/* Check-in Preview & Loading */}
        {checkinPhotoUrl && (
          <div className="mt-4 overflow-hidden rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/40">
            <div className="flex items-center justify-between border-b border-[#263F35]/10 px-3 py-2 text-xs text-[#607565]">
              <span className="font-semibold text-[#263F35]">Foto Logistik Check-in ({hikerId})</span>
              <span className="font-mono tabular-nums">{checkinPhotoInfo}</span>
            </div>
            <img
              src={checkinPhotoUrl}
              alt="Foto logistik check-in pendaki"
              referrerPolicy="no-referrer"
              className="max-h-72 w-full object-contain bg-[#EAE9DD]/50"
            />
          </div>
        )}

        {isAnalyzingCheckin && (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 p-4 text-sm text-[#263F35]">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#263F35]" aria-hidden="true" />
            <div>
              <p className="font-semibold">Menganalisis item dengan Gemini Multimodal Vision...</p>
              <p className="text-xs text-[#607565]">
                Mendeteksi botol plastik, bungkus makanan/sachet, kaleng, sampah lain, dan mengecualikan perlengkapan reusable.
              </p>
            </div>
          </div>
        )}

        {checkinError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-3 rounded-xl border border-[#8C3B2B]/35 bg-[#8C3B2B]/8 p-3.5 text-xs text-[#8C3B2B]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Analisis Gemini Vision Check-in Belum Berhasil</p>
              <p>{checkinError}</p>
            </div>
          </div>
        )}

        {checkinAnalysis && (
          <div className="mt-4 rounded-xl border border-[#263F35]/15 bg-[#F7F5ED]/75 p-3 text-xs text-[#263F35]">
            <span className="font-semibold">Ringkasan AI Check-in: </span>
            <span className="text-[#263F35]/85">{checkinAnalysis.scene_summary}</span>
          </div>
        )}

        {/* 4 Category Summary Counters */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {WASTE_CATEGORIES.map((cat) => (
            <div
              key={cat}
              className="rounded-xl border border-[#263F35]/12 bg-[#F7F5ED]/80 px-3 py-2.5"
            >
              <p className="text-[11px] font-medium text-[#607565]">
                {WASTE_CATEGORY_META[cat].label}
              </p>
              <p className="mt-0.5 font-mono text-lg font-bold text-[#263F35] tabular-nums">
                {expectedByCategory[cat]}
              </p>
            </div>
          ))}
        </div>

        {/* Expected Waste List + Manual +/- Adjustment */}
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#263F35]">
              <Layers className="h-4 w-4 text-[#607565]" aria-hidden="true" />
              <span>Expected Waste List (Target Wajib Turun)</span>
            </h3>
            <span className="font-mono text-xs text-[#607565] tabular-nums">
              {expectedWasteList.length} jenis · {totalExpectedCount} unit
            </span>
          </div>

          {expectedWasteList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#263F35]/20 bg-[#F7F5ED]/50 p-4 text-center text-xs text-[#607565]">
              Unggah foto barang bawaan check-in agar Gemini Vision mendeteksi target sampah wajib turun, atau tambahkan item secara manual di bawah untuk menerbitkan QR Code Check-in.
            </div>
          ) : (
            <div className="divide-y divide-[#263F35]/10 overflow-hidden rounded-xl border border-[#263F35]/15 bg-white">
              {expectedWasteList.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#263F35]">
                        {item.item_label}
                      </span>
                      <span className="text-xs text-[#607565]">
                        · {WASTE_CATEGORY_META[item.category].label}
                      </span>
                      <span className="font-mono text-xs font-medium text-[#8C623D] tabular-nums">
                        · Keyakinan {Math.round(item.confidence * 100)}%
                      </span>
                      {item.manual_adjusted && (
                        <span className="font-mono text-[11px] font-semibold text-[#263F35]">
                          · Dikoreksi
                        </span>
                      )}
                    </div>
                    {item.visual_notes && (
                      <p className="text-xs text-[#607565]">{item.visual_notes}</p>
                    )}
                  </div>

                  {/* (+/-) Correction Controls */}
                  <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                    <button
                      type="button"
                      aria-label={`Kurangi jumlah ${item.item_label}`}
                      onClick={() => handleAdjustExpectedQty(item.id, -1)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]"
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="w-10 text-center font-mono text-base font-bold text-[#263F35] tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label={`Tambah jumlah ${item.item_label}`}
                      onClick={() => handleAdjustExpectedQty(item.id, 1)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Quick Add Missed Item Form */}
          <form
            onSubmit={handleAddManualExpectedItem}
            className="grid grid-cols-1 gap-2 rounded-xl border border-[#263F35]/12 bg-[#F7F5ED]/60 p-3 sm:grid-cols-12"
          >
            <input
              type="text"
              value={newItemLabel}
              onChange={(e) => setNewItemLabel(e.target.value)}
              placeholder="Tambah manual item terlewat (misal: Bungkus Kopi Sachet)"
              className="min-h-[42px] rounded-lg border border-[#263F35]/20 bg-white px-3 py-1.5 text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none sm:col-span-6"
            />
            <select
              value={newItemCategory}
              onChange={(e) => setNewItemCategory(e.target.value as WasteCategoryId)}
              className="min-h-[42px] rounded-lg border border-[#263F35]/20 bg-white px-2.5 py-1.5 text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none sm:col-span-3"
            >
              {WASTE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {WASTE_CATEGORY_META[cat].label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={99}
              value={newItemQty}
              onChange={(e) => setNewItemQty(Math.max(1, Number(e.target.value) || 1))}
              aria-label="Jumlah item manual"
              className="min-h-[42px] rounded-lg border border-[#263F35]/20 bg-white px-2.5 py-1.5 font-mono text-xs text-[#263F35] tabular-nums focus:border-[#263F35] focus:outline-none sm:col-span-1"
            />
            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg bg-[#263F35] px-3 py-1.5 text-xs font-semibold text-[#F7F5ED] hover:bg-[#1E332A] sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambah</span>
            </button>
          </form>
        </div>

        {/* Excluded Reusable Gear */}
        <div className="mt-5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#263F35]">
              <PackageCheck className="h-4 w-4 text-[#607565]" aria-hidden="true" />
              <span>Excluded Reusable Gear (Dikecualikan dari Target Sampah)</span>
            </h3>
            <span className="font-mono text-xs text-[#607565] tabular-nums">
              {excludedReusableGear.length} item
            </span>
          </div>

          {excludedReusableGear.length === 0 ? (
            <p className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/40 px-3.5 py-2.5 text-xs text-[#607565]">
              Tumbler, kotak makan reusable, nesting, dan peralatan pakai ulang lainnya yang terdeteksi Gemini Vision akan dipisahkan otomatis di sini.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {excludedReusableGear.map((gear) => (
                <div
                  key={gear.id}
                  className="rounded-xl border border-[#607565]/25 bg-[#EAE9DD]/60 px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#263F35]">
                      {gear.item_name} (×{gear.quantity})
                    </span>
                    <span className="font-mono text-[11px] text-[#607565] tabular-nums">
                      {Math.round(gear.confidence * 100)}%
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#607565]">{gear.reason}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* QR CODE CHECK-IN UNIK + SIMULASI VERIFIKASI PETUGAS */}
        {checkinQrBundle && (
          <div className="mt-5 space-y-3 border-t border-[#263F35]/10 pt-4">
            <PrototypeQrCard
              title="QR Code Check-in Pendaki"
              subtitle={`${groupName} · ${totalExpectedCount} item target wajib turun`}
              payloadJson={checkinQrBundle.payloadJson}
              digest={checkinQrBundle.digest}
              hikerId={hikerId}
              downloadFileName={`huluguard-checkin-${hikerId}.png`}
              badgeText={
                checkinVerifiedAt ? 'RESMI AKTIF MENDAKI' : 'SIAP SCAN PETUGAS'
              }
              badgeTone={checkinVerifiedAt ? 'forest' : 'earth'}
            />

            {/* Simulasi Petugas Basecamp Scan / Verifikasi QR Check-in */}
            <div className="rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/45 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#263F35]">
                  <ScanLine className="h-4 w-4 text-[#8C623D]" aria-hidden="true" />
                  <span>Simulasi Petugas Basecamp: Verifikasi QR Check-in</span>
                </span>
                {checkinVerifiedAt && (
                  <span className="font-mono text-[11px] font-bold text-[#263F35]">
                    Aktif Mendaki ✓
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={checkinScanInput}
                  onChange={(e) => setCheckinScanInput(e.target.value)}
                  placeholder="Opsional: Tempel data QR Check-in hasil scan atau langsung verifikasi"
                  className="min-h-[42px] flex-1 rounded-xl border border-[#263F35]/20 bg-white px-3 py-1.5 text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleVerifyCheckinByOfficer()}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs font-bold text-[#F7F5ED] transition hover:bg-[#1E332A]"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Verifikasi Barang Sesuai</span>
                </button>
              </div>

              {checkinScanFeedback && (
                <p className="text-xs font-medium text-[#263F35]">{checkinScanFeedback}</p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* LANGKAH 2: DESCENT + MATCHING DATABASE + QR DESCENT */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-white/85 p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#263F35]/10 pb-3">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C623D]">
              Langkah 2 · Turun Gunung (Descent) &amp; Matching Database
            </p>
            <h2 className="text-base font-bold text-[#263F35] sm:text-lg">
              Pencocokan Foto Sampah Turun &amp; QR Code Descent
            </h2>
            <p className="mt-0.5 text-xs text-[#607565]">
              Pilih sesi/ID pendaki (atau muat QR Check-in tersimpan), unggah foto sampah turun, dan Gemini Vision mencocokkan dengan foto Check-in termasuk kemasan gepeng/terlipat.
            </p>
          </div>

          {descentPhotoUrl && (
            <button
              type="button"
              onClick={() => void runDescentAnalysis(descentPhotoUrl)}
              disabled={isAnalyzingDescent}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs font-semibold text-[#263F35] hover:bg-[#EAE9DD] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isAnalyzingDescent ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Cocokkan Ulang</span>
            </button>
          )}
        </div>

        {/* Lookup by QR Check-in / Hiker ID before Descent Upload */}
        <div className="mt-4 rounded-xl border border-[#263F35]/12 bg-[#F7F5ED]/75 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-[#263F35]">
              <QrCode className="h-3.5 w-3.5 text-[#8C623D]" aria-hidden="true" />
              <span>Referensi Check-in Aktif: {hikerId} ({groupName})</span>
            </span>
            <span className="font-mono text-[11px] text-[#607565]">
              Target: {totalExpectedCount} item {checkinPhotoUrl ? '· Foto Check-in Siap' : ''}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={descentScanInput}
              onChange={(e) => setDescentScanInput(e.target.value)}
              placeholder="Scan/tempel JSON QR Check-in atau ketik ID Pendaki (HGR-...)"
              className="min-h-[40px] flex-1 rounded-lg border border-[#263F35]/20 bg-white px-3 py-1.5 text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleScanOrLookupQrForDescent}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#263F35]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#263F35] hover:bg-[#EAE9DD]"
            >
              <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat QR Check-in / ID</span>
            </button>
          </div>

          {descentLookupFeedback && (
            <p className="text-[11px] font-medium text-[#263F35]">{descentLookupFeedback}</p>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => descentCameraRef.current?.click()}
            disabled={isAnalyzingDescent}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-semibold text-[#F7F5ED] transition hover:bg-[#1E332A] disabled:opacity-60"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            <span>Ambil Foto Kamera (Sampah Turun)</span>
          </button>

          <button
            type="button"
            onClick={() => descentGalleryRef.current?.click()}
            disabled={isAnalyzingDescent}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#263F35]/25 bg-[#F7F5ED] px-4 py-2.5 text-sm font-semibold text-[#263F35] transition hover:bg-[#EAE9DD] disabled:opacity-60"
          >
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
            <span>Pilih dari Galeri (Sampah Turun)</span>
          </button>
        </div>

        {descentPhotoUrl && !descentAnalysis && (
          <div className="mt-4 overflow-hidden rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/40">
            <div className="flex items-center justify-between border-b border-[#263F35]/10 px-3 py-2 text-xs text-[#607565]">
              <span className="font-semibold text-[#263F35]">Foto Sampah Turun (Descent)</span>
              <span className="font-mono tabular-nums">{descentPhotoInfo}</span>
            </div>
            <img
              src={descentPhotoUrl}
              alt="Foto sampah turun pendaki"
              referrerPolicy="no-referrer"
              className="max-h-72 w-full object-contain bg-[#EAE9DD]/50"
            />
          </div>
        )}

        {isAnalyzingDescent && (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 p-4 text-sm text-[#263F35]">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#263F35]" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Mencocokkan Foto Check-in &amp; Foto Sampah Turun via Gemini Vision...
              </p>
              <p className="text-xs text-[#607565]">
                Mengenali kemasan gepeng/terlipat, mendeteksi kekurangan item, dan mengecek sampah ekstra pungutan jalur.
              </p>
            </div>
          </div>
        )}

        {descentError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-3 rounded-xl border border-[#8C3B2B]/35 bg-[#8C3B2B]/8 p-3.5 text-xs text-[#8C3B2B]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Pencocokan Foto Descent Belum Berhasil</p>
              <p>{descentError}</p>
            </div>
          </div>
        )}

        {/* QR CODE DESCENT OTOMATIS */}
        {descentQrBundle && (
          <div className="mt-5 border-t border-[#263F35]/10 pt-4">
            <PrototypeQrCard
              title="QR Code Descent (Verifikasi Akhir Basecamp)"
              subtitle={`Hasil AI: ${activeRecommendedStatus} · ${groupName}`}
              payloadJson={descentQrBundle.payloadJson}
              digest={descentQrBundle.digest}
              hikerId={hikerId}
              downloadFileName={`huluguard-descent-${hikerId}.png`}
              badgeText={
                clearedAt
                  ? 'CLEARED / SELESAI'
                  : `STATUS: ${activeRecommendedStatus.toUpperCase()}`
              }
              badgeTone={
                activeRecommendedStatus === 'Review'
                  ? 'alert'
                  : activeRecommendedStatus === 'Plus-One'
                  ? 'earth'
                  : 'forest'
              }
            />
          </div>
        )}
      </section>

      {/* LANGKAH 3: VERIFIKASI QR DESCENT PETUGAS (CLEARED / SIDE-BY-SIDE HUMAN-IN-THE-LOOP) */}
      {(descentAnalysis || descentPhotoUrl) && (
        <section className="rounded-2xl border border-[#263F35]/20 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#263F35]/10 pb-3">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C623D]">
                Langkah 3 · Verifikasi Petugas pada QR Code Descent
              </p>
              <h2 className="text-base font-bold text-[#263F35] sm:text-lg">
                {activeRecommendedStatus === 'Match'
                  ? 'Verifikasi QR Descent — Status Match (Siap Cleared)'
                  : 'Panel Verifikasi Side-by-Side (Human-in-the-Loop)'}
              </h2>
            </div>

            {descentAnalysis && (
              <div
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${getStatusBannerClasses(
                  activeRecommendedStatus
                )}`}
              >
                Rekomendasi AI: {formatStatusBadgeText(activeRecommendedStatus)}
              </div>
            )}
          </div>

          {/* Fast 1-Tap Cleared Banner when AI Status === Match */}
          {descentAnalysis && activeRecommendedStatus === 'Match' && !clearedAt && (
            <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-[#263F35]/25 bg-[#263F35]/8 p-3.5 sm:flex-row sm:items-center">
              <div className="text-xs text-[#263F35]">
                <p className="font-bold">Seluruh item wajib turun Match 100%</p>
                <p className="text-[#607565]">
                  Petugas dapat memindai QR Code Descent ({descentQrBundle?.digest ?? computePrototypeQrDigest(hikerId)}) dan langsung menyelesaikan ekspedisi (Cleared).
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingDecision}
                onClick={() => void handleFinalizeDecision('Setujui Match')}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#263F35] px-4 py-2 text-xs font-bold text-[#F7F5ED] hover:bg-[#1E332A] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Verifikasi QR Descent — Selesai (Cleared)</span>
              </button>
            </div>
          )}

          {/* Side-by-Side Photos (Before vs After) */}
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="overflow-hidden rounded-xl border border-[#263F35]/15 bg-[#F7F5ED]/60">
              <div className="flex items-center justify-between border-b border-[#263F35]/10 bg-[#EAE9DD]/60 px-3 py-2 text-xs">
                <span className="font-bold text-[#263F35]">Foto Check-in (Sebelum / Naik)</span>
                <span className="font-mono text-[11px] text-[#607565]">
                  Target: {totalExpectedCount} item
                </span>
              </div>
              {checkinPhotoUrl ? (
                <img
                  src={checkinPhotoUrl}
                  alt="Foto Check-in Pendaki"
                  referrerPolicy="no-referrer"
                  className="h-60 w-full object-contain bg-[#EAE9DD]/35"
                />
              ) : (
                <div className="flex h-60 flex-col items-center justify-center gap-2 p-4 text-center text-xs text-[#607565]">
                  <Eye className="h-5 w-5 opacity-60" aria-hidden="true" />
                  <span>Tidak ada foto check-in; perbandingan memakai Expected Waste List.</span>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-[#263F35]/15 bg-[#F7F5ED]/60">
              <div className="flex items-center justify-between border-b border-[#263F35]/10 bg-[#EAE9DD]/60 px-3 py-2 text-xs">
                <span className="font-bold text-[#263F35]">Foto Sampah Turun (Sesudah / Descent)</span>
                <span className="font-mono text-[11px] text-[#607565]">
                  {descentPhotoInfo ?? 'Baru diunggah'}
                </span>
              </div>
              {descentPhotoUrl ? (
                <img
                  src={descentPhotoUrl}
                  alt="Foto Sampah Turun Pendaki"
                  referrerPolicy="no-referrer"
                  className="h-60 w-full object-contain bg-[#EAE9DD]/35"
                />
              ) : (
                <div className="flex h-60 items-center justify-center p-4 text-xs text-[#607565]">
                  Belum ada foto sampah turun.
                </div>
              )}
            </div>
          </div>

          {/* AI Explanation & Lighting / Damage Recognition Notes */}
          {descentAnalysis && (
            <div className="mt-4 space-y-2.5 rounded-xl border border-[#263F35]/15 bg-[#F7F5ED]/85 p-3.5">
              <div className="flex items-start gap-2.5">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#8C623D]" aria-hidden="true" />
                <div className="space-y-1 text-xs text-[#263F35]">
                  <p className="font-bold">Penjelasan Singkat Perbedaan Visual (Gemini Vision)</p>
                  <p className="leading-relaxed text-[#263F35]/90">
                    {descentAnalysis.ai_explanation}
                  </p>
                </div>
              </div>

              {descentAnalysis.lighting_or_damage_flags.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[#263F35]/10 pt-2 text-[11px] text-[#607565]">
                  {descentAnalysis.lighting_or_damage_flags.map((flag, idx) => (
                    <span key={`${flag}-${idx}`}>• {flag}</span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Item Comparison Table */}
          {activeComparisonRows.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-[#263F35]/15">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#263F35]/15 bg-[#EAE9DD]/70 text-[#263F35]">
                    <th className="px-3.5 py-2.5 font-semibold">Kategori Sampah</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Expected</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Terdeteksi Turun</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Selisih</th>
                    <th className="px-3.5 py-2.5 font-semibold">Catatan Kondisi Kemasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#263F35]/10 bg-white">
                  {activeComparisonRows.map((row) => {
                    const diffPrefix = row.difference > 0 ? '+' : '';
                    const diffTone =
                      row.difference < 0
                        ? 'text-[#8C3B2B] font-bold'
                        : row.difference > 0
                        ? 'text-[#8C623D] font-bold'
                        : 'text-[#263F35] font-semibold';

                    return (
                      <tr key={row.category}>
                        <td className="px-3.5 py-2.5 font-semibold text-[#263F35]">
                          {WASTE_CATEGORY_META[row.category].label}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#263F35]">
                          {row.expected_qty}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#263F35]">
                          {row.descent_detected_qty}
                        </td>
                        <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${diffTone}`}>
                          {diffPrefix}
                          {row.difference}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#607565]">
                          {row.condition_notes || 'Kondisi kemasan normal.'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Extra Plus-One Items List */}
          {descentAnalysis && descentAnalysis.extra_items_found.length > 0 && (
            <div className="mt-4 rounded-xl border border-[#8C623D]/30 bg-[#8C623D]/8 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#6F4C2D]">
                <Award className="h-4 w-4" aria-hidden="true" />
                <span>Sampah Ekstra Pungutan Jalur (Kandidat Plus-One)</span>
              </p>
              <ul className="mt-2 space-y-1 text-xs text-[#263F35]">
                {descentAnalysis.extra_items_found.map((ex) => (
                  <li key={ex.id} className="flex items-baseline justify-between gap-2">
                    <span>
                      {ex.item_label} · <span className="text-[#607565]">{ex.notes}</span>
                    </span>
                    <span className="font-mono font-bold tabular-nums">+{ex.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Ranger Note + 3 Final Human Decision Buttons */}
          <div className="mt-5 space-y-3 border-t border-[#263F35]/10 pt-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#263F35]">
                Catatan Verifikasi Petugas Basecamp (Opsional)
              </span>
              <input
                type="text"
                value={rangerNote}
                onChange={(e) => setRangerNote(e.target.value)}
                placeholder="Contoh: 2 bungkus sachet masih belum dikonsumsi & diperiksa fisik di carrier; disetujui Cleared."
                className="min-h-[44px] w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]/60 px-3 py-2 text-xs text-[#263F35] focus:border-[#263F35] focus:bg-white focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                disabled={isSavingDecision}
                onClick={() => void handleFinalizeDecision('Setujui Match')}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-3.5 py-2.5 text-xs font-bold text-[#F7F5ED] transition hover:bg-[#1E332A] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Setujui Match (Cleared)</span>
              </button>

              <button
                type="button"
                disabled={isSavingDecision}
                onClick={() => void handleFinalizeDecision('Catat Kekurangan / Tindak Lanjut')}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#8C3B2B]/40 bg-[#8C3B2B]/10 px-3.5 py-2.5 text-xs font-bold text-[#8C3B2B] transition hover:bg-[#8C3B2B]/15 disabled:opacity-60"
              >
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Catat Kekurangan / Tindak Lanjut</span>
              </button>

              <button
                type="button"
                disabled={isSavingDecision}
                onClick={() => void handleFinalizeDecision('Verifikasi Reward Plus-One')}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#8C623D]/40 bg-[#8C623D] px-3.5 py-2.5 text-xs font-bold text-[#F7F5ED] transition hover:bg-[#734F31] disabled:opacity-60"
              >
                <Award className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Verifikasi Reward Plus-One</span>
              </button>
            </div>
          </div>

          {savedSessionRecord && (
            <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-[#263F35]/25 bg-[#263F35]/8 p-3.5 sm:flex-row sm:items-center">
              <div className="space-y-0.5 text-xs text-[#263F35]">
                <p className="font-bold">
                  Ekspedisi Selesai (Cleared) &amp; Tersimpan ke Database
                </p>
                <p className="text-[#607565]">
                  {savedSessionRecord.hiker_id ?? ''} · {savedSessionRecord.group_name} · Keputusan:{' '}
                  <span className="font-semibold text-[#263F35]">
                    {savedSessionRecord.ranger_decision}
                  </span>{' '}
                  ({savedSessionRecord.final_status})
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenManagerDashboard}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#263F35] px-3.5 py-2 text-xs font-semibold text-[#F7F5ED] hover:bg-[#1E332A]"
              >
                <Trash2 className="hidden h-3.5 w-3.5" aria-hidden="true" />
                <span>Lihat di Dashboard Pengelola</span>
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
