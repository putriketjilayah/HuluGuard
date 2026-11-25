import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Footprints,
  History,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Leaf,
  Loader2,
  LogOut,
  Minus,
  Mountain,
  PackageCheck,
  Plus,
  QrCode,
  RefreshCw,
  Settings,
  Shield,
  ShieldCheck,
  Star,
  Trash2,
  User,
  Wifi,
  WifiOff,
  X,
  ZoomIn,
} from 'lucide-react';
import { MOUNTAIN_REGISTRY } from '../constants/mountains';
import { LanguageSwitchButton, useAppLocale } from '../i18n/appLocale';
import {
  analyzeCheckinPhotoWithGemini,
  analyzeDescentPhotoWithGemini,
} from '../services/geminiVisionService';
import type {
  CheckinVisionAnalysis,
  CommunityPost,
  CommunityPostTag,
  ExcludedReusableGear,
  ExpectedWasteEntry,
  ExpeditionLifecycleStage,
  GroupVerificationSession,
  HikerBottomTab,
  PrototypeAuthSession,
  PrototypeNotification,
  StewardLeaderboardEntry,
  VerificationStatus,
  WasteCategoryId,
} from '../types/prototype';
import { compressImageFile } from '../utils/imageCapture';
import {
  SAMPLE_PROTOTYPE_SESSIONS,
  WASTE_CATEGORIES,
  WASTE_CATEGORY_META,
  buildActivityMonthBuckets,
  buildDetailedShortfallReport,
  buildDiscrepancyHighlights,
  buildOfflineDescentAnalysis,
  computeHikerTrustScore,
  filterSessionsByActivityMonth,
  getTrustScoreBand,
  sumExpectedByCategory,
} from '../utils/prototypeDomain';
import {
  buildCheckinQrPayload,
  buildDescentQrPayload,
  generateHikerUniqueId,
} from '../utils/prototypeQr';
import { HikerCameraModal } from './HikerCameraModal';
import { HuluGuardLogo } from './HuluGuardLogo';
import { PrototypeQrCard } from './PrototypeQrCard';
import { ZoomablePhotoViewer } from './ZoomablePhotoViewer';

interface HikerWorkspaceProps {
  authSession: PrototypeAuthSession;
  savedLiveSessions: GroupVerificationSession[];
  isOnline: boolean;
  notifications: PrototypeNotification[];
  communityPosts: CommunityPost[];
  stewardsLeaderboard: StewardLeaderboardEntry[];
  onMarkAllNotificationsRead: () => Promise<void>;
  onUpsertSession: (session: GroupVerificationSession) => Promise<void>;
  onAddNotification: (notif: PrototypeNotification) => Promise<void>;
  onUpdateProfile: (updates: {
    display_name?: string;
    bio?: string;
    phone?: string;
    city?: string;
    emergency_contact?: string;
  }) => Promise<void>;
  onCreateCommunityPost: (params: {
    tag: CommunityPostTag;
    mountain_name: string;
    trail_name?: string;
    content: string;
    photo_url?: string;
    pinned?: boolean;
  }) => Promise<void>;
  onToggleCommunitySupport: (post: CommunityPost) => Promise<void>;
  onClearCompletedPhotos: () => Promise<number>;
  onDeleteAccount: () => Promise<void>;
  onLogout: () => void;
}

type DocumentationStep = 1 | 2 | 3;

const MANUAL_OPTION = '__MANUAL__';
const DEFAULT_MOUNTAIN_ID = MOUNTAIN_REGISTRY[0]?.id ?? 'b8a1d7c0-1111-4000-8000-000000000001';

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `live-${crypto.randomUUID()}`;
  }
  return `live-${Date.now()}-${Math.round(Math.random() * 10000)}`;
}

function formatDateTimeId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getStageLabel(
  stage: ExpeditionLifecycleStage | undefined,
  finalStatus: VerificationStatus
): {
  text: string;
  tone: string;
} {
  if (stage === 'ACTIVE_HIKING') {
    return {
      text: 'Terverifikasi Naik · Sedang Mendaki',
      tone: 'bg-[#C8E3A6] text-[#1B3B2B]',
    };
  }
  if (stage === 'QR_CHECKIN_ISSUED') {
    return { text: 'Menunggu Cek Naik · QR Siap', tone: 'bg-[#E8F0E4] text-[#1B3B2B]' };
  }
  if (stage === 'DESCENT_ANALYZED') {
    return {
      text: `Menunggu Verifikasi Turun · ${finalStatus}`,
      tone:
        finalStatus === 'Review'
          ? 'bg-[#FDF1EF] text-[#B34232]'
          : 'bg-[#C8E3A6] text-[#1B3B2B]',
    };
  }
  if (stage === 'CLEARED') {
    return {
      text: `Selesai · ${finalStatus}`,
      tone:
        finalStatus === 'Review'
          ? 'bg-[#FDF1EF] text-[#B34232]'
          : finalStatus === 'Plus-One'
          ? 'bg-[#F8F2EC] text-[#8C623D]'
          : 'bg-[#C8E3A6] text-[#1B3B2B]',
    };
  }
  return { text: 'Tersimpan', tone: 'bg-[#E8F0E4] text-[#1B3B2B]' };
}

function getSessionCheckinPhotos(session: GroupVerificationSession): string[] {
  if (session.checkin_photo_urls && session.checkin_photo_urls.length > 0) {
    return session.checkin_photo_urls;
  }
  return session.checkin_photo_url ? [session.checkin_photo_url] : [];
}

function getSessionDescentPhotos(session: GroupVerificationSession): string[] {
  if (session.descent_photo_urls && session.descent_photo_urls.length > 0) {
    return session.descent_photo_urls;
  }
  return session.descent_photo_url ? [session.descent_photo_url] : [];
}

export function HikerWorkspace({
  authSession,
  savedLiveSessions,
  isOnline,
  notifications,
  onMarkAllNotificationsRead,
  onUpsertSession,
  onAddNotification,
  onUpdateProfile,
  onClearCompletedPhotos,
  onDeleteAccount,
  onLogout,
}: HikerWorkspaceProps) {
  const { locale, tr } = useAppLocale();
  const [activeTab, setActiveTab] = useState<HikerBottomTab>('dashboard');
  const [inDocumentationFlow, setInDocumentationFlow] = useState(false);
  const [docStep, setDocStep] = useState<DocumentationStep>(1);
  const [exitPostBySession, setExitPostBySession] = useState<Record<string, string>>({});
  const [selectedActivityMonth, setSelectedActivityMonth] = useState<string>('all');
  const [zoomGallery, setZoomGallery] = useState<{
    images: string[];
    initialIndex: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Notification drawer state
  const [showNotificationsDrawer, setShowNotificationsDrawer] = useState(false);

  // Camera modal state
  const [cameraContext, setCameraContext] = useState<
    null | { mode: 'checkin' } | { mode: 'descent'; sessionId: string }
  >(null);

  // Documentation Check-in Wizard state (multi-photo + manual mountain/trail)
  const [draftSessionId, setDraftSessionId] = useState<string>(() => createSessionId());
  const [mountainId, setMountainId] = useState(DEFAULT_MOUNTAIN_ID);
  const [manualMountainName, setManualMountainName] = useState('');
  const selectedMountain = useMemo(
    () =>
      mountainId === MANUAL_OPTION
        ? undefined
        : MOUNTAIN_REGISTRY.find((m) => m.id === mountainId) ?? MOUNTAIN_REGISTRY[0],
    [mountainId]
  );
  const [trailName, setTrailName] = useState(
    selectedMountain?.trails[0]?.trail_name ?? 'Cibodas'
  );
  const [manualTrailName, setManualTrailName] = useState('');

  const [checkinPhotoUrls, setCheckinPhotoUrls] = useState<string[]>([]);
  const [, setCheckinPhotoInfo] = useState<string | null>(null);
  const [isAnalyzingCheckin, setIsAnalyzingCheckin] = useState(false);
  const [checkinError, setCheckinError] = useState<string | null>(null);
  const [offlineCheckinNotice, setOfflineCheckinNotice] = useState<string | null>(null);
  const [checkinAnalysis, setCheckinAnalysis] = useState<CheckinVisionAnalysis | null>(null);
  const [expectedWasteList, setExpectedWasteList] = useState<ExpectedWasteEntry[]>([]);
  const [excludedReusableGear, setExcludedReusableGear] = useState<ExcludedReusableGear[]>([]);
  const [savedCheckinSession, setSavedCheckinSession] = useState<GroupVerificationSession | null>(
    null
  );

  // Quick add missed item form in Tinjau step
  const [newItemLabel, setNewItemLabel] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<WasteCategoryId>('food_wrapper');
  const [newItemQty, setNewItemQty] = useState(1);

  // Riwayat Detail & Multi-Photo Descent Upload state
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [stagedDescentBySession, setStagedDescentBySession] = useState<Record<string, string[]>>({});
  const [isAnalyzingDescentId, setIsAnalyzingDescentId] = useState<string | null>(null);
  const [descentError, setDescentError] = useState<string | null>(null);
  const [offlineDescentNotice, setOfflineDescentNotice] = useState<string | null>(null);
  const [lastDescentAttempt, setLastDescentAttempt] = useState<{
    sessionId: string;
    photoDataUrls: string[];
  } | null>(null);
  const [toastNotice, setToastNotice] = useState<string | null>(null);

  // Profil & Pengaturan Tab State
  const [editDisplayName, setEditDisplayName] = useState(authSession.display_name);
  const [editBio, setEditBio] = useState(authSession.bio ?? '');
  const [editPhone, setEditPhone] = useState(authSession.phone ?? '');
  const [editCity, setEditCity] = useState(authSession.city ?? '');
  const [editEmergencyContact, setEditEmergencyContact] = useState(
    authSession.emergency_contact ?? ''
  );
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [profileBioSavedMsg, setProfileBioSavedMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const checkinGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const descentGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const descentTargetIdRef = useRef<string | null>(null);
  const isRestoringHistoryRef = useRef(false);
  const lastHistoryKeyRef = useRef<string>('');

  useEffect(() => {
    setEditDisplayName(authSession.display_name);
    setEditBio(authSession.bio ?? '');
    setEditPhone(authSession.phone ?? '');
    setEditCity(authSession.city ?? '');
    setEditEmergencyContact(authSession.emergency_contact ?? '');
  }, [authSession]);

  // Browser back-button (popstate) management for mobile & desktop
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialSnap = {
      hgRole: 'PENDAKI' as const,
      tab: 'dashboard' as HikerBottomTab,
      doc: false,
      docStep: 1 as DocumentationStep,
      historyId: null as string | null,
      cameraMode: null as 'checkin' | 'descent' | null,
      cameraSessionId: null as string | null,
      notif: false,
    };
    lastHistoryKeyRef.current = JSON.stringify(initialSnap);
    window.history.replaceState(initialSnap, '');

    const onPopState = (event: PopStateEvent) => {
      const st = event.state as Partial<typeof initialSnap> | null;
      isRestoringHistoryRef.current = true;
      if (st && st.hgRole === 'PENDAKI') {
        const safeTab: HikerBottomTab =
          st.tab && st.tab !== 'komunitas' ? st.tab : 'dashboard';
        const nextSnap = {
          hgRole: 'PENDAKI' as const,
          tab: safeTab,
          doc: Boolean(st.doc),
          docStep: (st.docStep ?? 1) as DocumentationStep,
          historyId: st.historyId ?? null,
          cameraMode: st.cameraMode ?? null,
          cameraSessionId: st.cameraSessionId ?? null,
          notif: Boolean(st.notif),
        };
        lastHistoryKeyRef.current = JSON.stringify(nextSnap);
        setActiveTab(nextSnap.tab);
        setInDocumentationFlow(nextSnap.doc);
        setDocStep(nextSnap.docStep);
        setSelectedHistoryId(nextSnap.historyId);
        setShowNotificationsDrawer(nextSnap.notif);
        setCameraContext(
          nextSnap.cameraMode === 'checkin'
            ? { mode: 'checkin' }
            : nextSnap.cameraMode === 'descent' && nextSnap.cameraSessionId
            ? { mode: 'descent', sessionId: nextSnap.cameraSessionId }
            : null
        );
      } else {
        lastHistoryKeyRef.current = JSON.stringify(initialSnap);
        setCameraContext(null);
        setShowNotificationsDrawer(false);
        setInDocumentationFlow(false);
        setSelectedHistoryId(null);
        setActiveTab('dashboard');
        window.history.pushState(initialSnap, '');
      }
      setTimeout(() => {
        isRestoringHistoryRef.current = false;
      }, 0);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || isRestoringHistoryRef.current) return;
    const snap = {
      hgRole: 'PENDAKI' as const,
      tab: activeTab,
      doc: inDocumentationFlow,
      docStep,
      historyId: selectedHistoryId,
      cameraMode: cameraContext?.mode ?? null,
      cameraSessionId: cameraContext?.mode === 'descent' ? cameraContext.sessionId : null,
      notif: showNotificationsDrawer,
    };
    const key = JSON.stringify(snap);
    if (key !== lastHistoryKeyRef.current) {
      lastHistoryKeyRef.current = key;
      window.history.pushState(snap, '');
    }
  }, [
    activeTab,
    inDocumentationFlow,
    docStep,
    selectedHistoryId,
    cameraContext,
    showNotificationsDrawer,
  ]);

  const hikerUniqueId = authSession.hiker_id ?? generateHikerUniqueId();

  // Strictly scope live hikes to this hiker account across all devices
  const hikerLiveSessions = useMemo(
    () =>
      savedLiveSessions.filter(
        (s) =>
          (s.hiker_email && s.hiker_email.toLowerCase() === authSession.email.toLowerCase()) ||
          s.hiker_id === hikerUniqueId ||
          (Boolean(s.owner_uid) &&
            (s.owner_uid === authSession.firebase_uid || s.owner_uid === authSession.user_id))
      ),
    [
      savedLiveSessions,
      authSession.email,
      authSession.firebase_uid,
      authSession.user_id,
      hikerUniqueId,
    ]
  );

  // Demo account keeps showcase sample items in Riwayat; newly signed-up accounts stay 100% clean
  const visibleHistorySessions = useMemo(
    () =>
      authSession.is_demo
        ? [...hikerLiveSessions, ...SAMPLE_PROTOTYPE_SESSIONS]
        : hikerLiveSessions,
    [authSession.is_demo, hikerLiveSessions]
  );

  // Hiker notifications filtered to this account
  const hikerNotifications = useMemo(
    () =>
      notifications.filter(
        (n) =>
          n.recipient_role === 'PENDAKI' &&
          ((!n.recipient_email && !n.recipient_hiker_id) ||
            n.recipient_email?.toLowerCase() === authSession.email.toLowerCase() ||
            n.recipient_hiker_id === hikerUniqueId)
      ),
    [notifications, authSession.email, hikerUniqueId]
  );

  const unreadNotifCount = useMemo(
    () => hikerNotifications.filter((n) => !n.read).length,
    [hikerNotifications]
  );

  const trustSummary = useMemo(
    () => computeHikerTrustScore(hikerLiveSessions, authSession.is_demo),
    [hikerLiveSessions, authSession.is_demo]
  );

  const trustBandInfo = useMemo(
    () => getTrustScoreBand(trustSummary.score, trustSummary.isNewHiker),
    [trustSummary.score, trustSummary.isNewHiker]
  );

  const totalHikesCount = authSession.is_demo
    ? 12 + hikerLiveSessions.length
    : hikerLiveSessions.length;

  const monthlyActivity = useMemo(
    () =>
      buildActivityMonthBuckets({
        sessions: hikerLiveSessions,
        isDemo: authSession.is_demo,
      }),
    [hikerLiveSessions, authSession.is_demo]
  );

  const filteredActivitySessions = useMemo(
    () => filterSessionsByActivityMonth(visibleHistorySessions, selectedActivityMonth),
    [visibleHistorySessions, selectedActivityMonth]
  );

  const selectedMonthBucket = useMemo(
    () => monthlyActivity.find((m) => m.key === selectedActivityMonth) ?? null,
    [monthlyActivity, selectedActivityMonth]
  );

  const maxActivity = useMemo(
    () => Math.max(3, ...monthlyActivity.map((m) => m.count)),
    [monthlyActivity]
  );

  const earnedBadges = useMemo(() => {
    const hasFirstHike = totalHikesCount >= 1;
    const hasPlusOne = trustSummary.plusOneCount >= 1;
    const has10Hikes = totalHikesCount >= 10;
    return [
      {
        title: 'Langkah awal',
        desc: 'Pendakian pertama',
        earned: hasFirstHike,
        icon: Footprints,
        bgClass: 'bg-[#F0F4ED]',
      },
      {
        title: 'Sahabat alam',
        desc: 'Aksi Plus-One',
        earned: hasPlusOne,
        icon: Leaf,
        bgClass: 'bg-[#E8F0E4]',
      },
      {
        title: 'Penjaga jalur',
        desc: '10 pendakian',
        earned: has10Hikes,
        icon: Shield,
        bgClass: 'bg-[#F0F4ED]',
      },
    ];
  }, [totalHikesCount, trustSummary.plusOneCount]);

  const earnedBadgeCount = earnedBadges.filter((b) => b.earned).length;

  const selectedHistorySession = useMemo(
    () => visibleHistorySessions.find((s) => s.id === selectedHistoryId) ?? null,
    [visibleHistorySessions, selectedHistoryId]
  );

  const activeInProgressHike = useMemo(
    () =>
      hikerLiveSessions.find(
        (s) =>
          s.expedition_stage === 'QR_CHECKIN_ISSUED' ||
          s.expedition_stage === 'ACTIVE_HIKING' ||
          s.expedition_stage === 'DESCENT_ANALYZED'
      ) ?? null,
    [hikerLiveSessions]
  );

  const resolvedMountainName =
    mountainId === MANUAL_OPTION
      ? manualMountainName.trim() || 'Gunung Lainnya'
      : selectedMountain?.mountain_name ?? 'Gunung Gede Pangrango';

  const resolvedTrailName =
    mountainId === MANUAL_OPTION || trailName === MANUAL_OPTION
      ? manualTrailName.trim() || 'Jalur Umum'
      : trailName || 'Jalur Utama';

  const startNewDocumentation = () => {
    setDraftSessionId(createSessionId());
    setCheckinPhotoUrls([]);
    setCheckinPhotoInfo(null);
    setCheckinError(null);
    setOfflineCheckinNotice(null);
    setCheckinAnalysis(null);
    setExpectedWasteList([]);
    setExcludedReusableGear([]);
    setSavedCheckinSession(null);
    setDocStep(1);
    setInDocumentationFlow(true);
  };

  const handleMountainChange = (nextId: string) => {
    setMountainId(nextId);
    if (nextId === MANUAL_OPTION) {
      setTrailName(MANUAL_OPTION);
      return;
    }
    const found = MOUNTAIN_REGISTRY.find((m) => m.id === nextId);
    if (found && found.trails.length > 0) {
      setTrailName(found.trails[0].trail_name);
    } else {
      setTrailName(MANUAL_OPTION);
    }
  };

  const handleAddCheckinPhotos = (newUrls: string[], infoLabel: string) => {
    setCheckinPhotoUrls((prev) => [...prev, ...newUrls].slice(0, 6));
    setCheckinPhotoInfo(infoLabel);
    setCheckinError(null);
  };

  const processCheckinImages = async (urlsToAnalyze: string[]) => {
    if (urlsToAnalyze.length === 0) return;
    setDocStep(2);
    setCheckinError(null);
    setOfflineCheckinNotice(null);

    // Offline-first architecture: NEVER attempt remote AI/vision analysis when offline.
    const currentlyOffline =
      !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    if (currentlyOffline) {
      setIsAnalyzingCheckin(false);
      setOfflineCheckinNotice(
        tr(
          'Mode Offline Aktif — Foto tersimpan aman di perangkat. Analisis foto otomatis akan diproses & disinkronkan saat koneksi kembali. Kamu tetap bisa mencatat item manual dan langsung membuat QR Check-in sekarang.',
          'Offline Mode Active — Photos are saved safely on your device. Automatic photo analysis will run and sync once you are back online. You can still add items manually and generate your Check-in QR now.'
        )
      );
      return;
    }

    setIsAnalyzingCheckin(true);
    const result = await analyzeCheckinPhotoWithGemini({
      imageDataUrls: urlsToAnalyze,
      imageDataUrl: urlsToAnalyze[0],
      groupName: `${authSession.display_name} (${hikerUniqueId})`,
      mountainName: resolvedMountainName,
    });

    setIsAnalyzingCheckin(false);

    if (!result.ok) {
      if (result.offline) {
        setOfflineCheckinNotice(
          tr(
            'Mode Offline Aktif — Foto tersimpan aman di perangkat. Analisis foto akan diproses saat koneksi kembali; kamu tetap bisa menambah item manual & membuat QR Check-in.',
            'Offline Mode Active — Photos are safely saved on device. Photo analysis will process when connection returns; you can still add items manually and create your Check-in QR.'
          )
        );
        return;
      }
      setCheckinError(result.errorMessage);
      return;
    }

    setCheckinAnalysis(result.analysis);
    setExpectedWasteList(result.analysis.expected_waste_list);
    setExcludedReusableGear(result.analysis.excluded_reusable_gear);
  };

  const handleSaveCheckinAndIssueQr = async () => {
    const now = new Date().toISOString();
    const currentlyOffline =
      !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    const qr = buildCheckinQrPayload({
      sessionId: draftSessionId,
      hikerId: hikerUniqueId,
      hikerName: authSession.display_name,
      mountainName: resolvedMountainName,
      trailName: resolvedTrailName,
      expectedWasteList,
      issuedAt: checkinAnalysis?.analyzed_at ?? now,
    });

    const entryPostLabel = resolvedTrailName.toLowerCase().startsWith('pos')
      ? resolvedTrailName
      : `Pos ${resolvedTrailName}`;

    const record: GroupVerificationSession = {
      id: draftSessionId,
      owner_uid: authSession.firebase_uid || authSession.user_id,
      hiker_id: hikerUniqueId,
      hiker_email: authSession.email,
      group_name: authSession.display_name,
      ranger_name: 'Menunggu Petugas Basecamp',
      mountain_id: mountainId === MANUAL_OPTION ? `manual-${Date.now()}` : mountainId,
      mountain_name: resolvedMountainName,
      trail_name: resolvedTrailName,
      entry_post: entryPostLabel,
      expedition_stage: 'QR_CHECKIN_ISSUED',
      checkin_code: qr.uniqueCode,
      checkin_photo_url: checkinPhotoUrls[0] ?? null,
      checkin_photo_urls: checkinPhotoUrls,
      descent_photo_url: null,
      descent_photo_urls: [],
      checkin_analysis: checkinAnalysis,
      expected_waste_list: expectedWasteList,
      excluded_reusable_gear: excludedReusableGear,
      checkin_qr_payload: qr.payloadJson,
      checkin_qr_digest: qr.digest,
      checkin_verified_at: null,
      descent_analysis: null,
      descent_qr_payload: null,
      descent_qr_digest: null,
      ai_recommended_status: 'Match',
      final_status: 'Match',
      ranger_decision: 'Setujui Match',
      ranger_note: '',
      cleared_at: null,
      is_sample: false,
      pending_sync: currentlyOffline,
      offline_pending_vision: Boolean(offlineCheckinNotice || currentlyOffline),
      created_at: now,
      verified_at: now,
    };

    await onUpsertSession(record);
    setSavedCheckinSession(record);
    setDocStep(3);
  };

  const stageDescentPhotos = (sessionId: string, newUrls: string[]) => {
    setStagedDescentBySession((prev) => ({
      ...prev,
      [sessionId]: [...(prev[sessionId] ?? []), ...newUrls].slice(0, 6),
    }));
    setDescentError(null);
    setOfflineDescentNotice(null);
  };

  const processDescentImagesForSession = async (
    targetSession: GroupVerificationSession,
    descentDataUrls: string[]
  ) => {
    if (descentDataUrls.length === 0) return;
    setLastDescentAttempt({
      sessionId: targetSession.id,
      photoDataUrls: descentDataUrls,
    });
    setDescentError(null);
    setOfflineDescentNotice(null);

    const rawExit = (exitPostBySession[targetSession.id] ?? '').trim();
    const resolvedExitPost = rawExit
      ? rawExit.toLowerCase().startsWith('pos')
        ? rawExit
        : `Pos ${rawExit}`
      : targetSession.exit_post || targetSession.entry_post || `Pos ${targetSession.trail_name}`;

    const saveOfflineDescentRecord = async () => {
      const nowIso = new Date().toISOString();
      const offlineAnalysis = buildOfflineDescentAnalysis({
        expectedWasteList: targetSession.expected_waste_list,
        analyzedAt: nowIso,
      });
      const descentQr = buildDescentQrPayload({
        sessionId: targetSession.id,
        hikerId: targetSession.hiker_id ?? hikerUniqueId,
        hikerName: targetSession.group_name,
        mountainName: targetSession.mountain_name,
        trailName: targetSession.trail_name,
        recommendedStatus: offlineAnalysis.recommended_status,
        comparisonRows: offlineAnalysis.comparison_rows,
        extraCount: 0,
        issuedAt: nowIso,
      });

      const updatedRecord: GroupVerificationSession = {
        ...targetSession,
        exit_post: resolvedExitPost,
        descent_code: descentQr.uniqueCode,
        descent_photo_url: descentDataUrls[0] ?? null,
        descent_photo_urls: descentDataUrls,
        descent_analysis: offlineAnalysis,
        descent_qr_payload: descentQr.payloadJson,
        descent_qr_digest: descentQr.digest,
        ai_recommended_status: offlineAnalysis.recommended_status,
        final_status: offlineAnalysis.recommended_status,
        expedition_stage: 'DESCENT_ANALYZED',
        pending_sync: true,
        offline_pending_vision: true,
        verified_at: nowIso,
      };

      await onUpsertSession(updatedRecord);
      setStagedDescentBySession((prev) => {
        const next = { ...prev };
        delete next[targetSession.id];
        return next;
      });
      setOfflineDescentNotice(
        tr(
          'Mode Offline Aktif — Foto sampah turun tersimpan di perangkat dan QR Code Turun sudah siap ditunjukkan ke Petugas Basecamp. Analisis foto & sinkronisasi akan diproses saat sinyal kembali.',
          'Offline Mode Active — Descent photos are saved on your device and your Descent QR Code is ready to show to the Basecamp Officer. Photo analysis and sync will complete once signal returns.'
        )
      );
      setToastNotice(
        tr(
          `Foto turun tersimpan offline. Kode Turun ${descentQr.uniqueCode} siap dipindai Petugas.`,
          `Descent photos saved offline. Descent code ${descentQr.uniqueCode} is ready for Officer scan.`
        )
      );
    };

    // Offline-first guard: never attempt AI vision call when offline
    const currentlyOffline =
      !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    if (currentlyOffline) {
      await saveOfflineDescentRecord();
      return;
    }

    setIsAnalyzingDescentId(targetSession.id);
    const checkinPhotos = getSessionCheckinPhotos(targetSession);
    const result = await analyzeDescentPhotoWithGemini({
      descentImageDataUrls: descentDataUrls,
      descentImageDataUrl: descentDataUrls[0],
      checkinImageDataUrls: checkinPhotos,
      checkinImageDataUrl: checkinPhotos[0] ?? null,
      expectedWasteList: targetSession.expected_waste_list,
      groupName: `${targetSession.group_name} (${targetSession.hiker_id ?? hikerUniqueId})`,
      mountainName: targetSession.mountain_name,
    });

    setIsAnalyzingDescentId(null);

    if (!result.ok) {
      if (result.offline) {
        await saveOfflineDescentRecord();
        return;
      }
      setDescentError(result.errorMessage);
      return;
    }

    const extraCount = result.analysis.extra_items_found.reduce(
      (sum, x) => sum + Math.max(0, x.quantity),
      0
    );
    const descentQr = buildDescentQrPayload({
      sessionId: targetSession.id,
      hikerId: targetSession.hiker_id ?? hikerUniqueId,
      hikerName: targetSession.group_name,
      mountainName: targetSession.mountain_name,
      trailName: targetSession.trail_name,
      recommendedStatus: result.analysis.recommended_status,
      comparisonRows: result.analysis.comparison_rows,
      extraCount,
      issuedAt: result.analysis.analyzed_at,
    });

    const nowIso = new Date().toISOString();
    const updatedRecord: GroupVerificationSession = {
      ...targetSession,
      exit_post: resolvedExitPost,
      descent_code: descentQr.uniqueCode,
      descent_photo_url: descentDataUrls[0] ?? null,
      descent_photo_urls: descentDataUrls,
      descent_analysis: result.analysis,
      descent_qr_payload: descentQr.payloadJson,
      descent_qr_digest: descentQr.digest,
      ai_recommended_status: result.analysis.recommended_status,
      final_status: result.analysis.recommended_status,
      expedition_stage: 'DESCENT_ANALYZED',
      pending_sync: false,
      offline_pending_vision: false,
      verified_at: nowIso,
    };

    await onUpsertSession(updatedRecord);
    setStagedDescentBySession((prev) => {
      const next = { ...prev };
      delete next[targetSession.id];
      return next;
    });

    const summary = buildDiscrepancyHighlights({
      recommendedStatus: result.analysis.recommended_status,
      comparisonRows: result.analysis.comparison_rows,
      extraItems: result.analysis.extra_items_found,
    });

    if (summary.hasShortfall) {
      await onAddNotification({
        id: `notif-hiker-rev-${Date.now()}`,
        recipient_role: 'PENDAKI',
        recipient_email: authSession.email,
        recipient_hiker_id: hikerUniqueId,
        session_id: targetSession.id,
        title: `Perlu Tinjauan Turun · ${targetSession.mountain_name}`,
        message: `${summary.headline}. Tunjukkan kode ${descentQr.uniqueCode} ke Petugas Pos.`,
        tone: 'warning',
        read: false,
        created_at: nowIso,
      });
      await onAddNotification({
        id: `notif-ptg-rev-${Date.now()}`,
        recipient_role: 'PETUGAS',
        session_id: targetSession.id,
        title: `Selisih Sampah Turun · ${targetSession.group_name}`,
        message: `${summary.headline} di ${targetSession.mountain_name} (${descentQr.uniqueCode}).`,
        tone: 'warning',
        read: false,
        created_at: nowIso,
      });
    }

    setToastNotice(
      `Sampah turun dicocokkan: ${summary.headline}. Kode Turun ${descentQr.uniqueCode} siap dipindai Petugas.`
    );
  };

  const handleAdjustExpectedQty = (itemId: string, delta: number) => {
    setExpectedWasteList((prev) =>
      prev
        .map((item) =>
          item.id === itemId
            ? {
                ...item,
                quantity: Math.max(0, item.quantity + delta),
                manual_adjusted: true,
              }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleAddManualItem = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newItemLabel.trim();
    if (!clean) return;
    setExpectedWasteList((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}`,
        category: newItemCategory,
        item_label: clean,
        quantity: Math.max(1, newItemQty),
        confidence: 1,
        visual_notes: 'Ditambahkan manual oleh pendaki.',
        manual_adjusted: true,
      },
    ]);
    setNewItemLabel('');
    setNewItemQty(1);
  };

  const expectedTotalsByCat = useMemo(
    () => sumExpectedByCategory(expectedWasteList),
    [expectedWasteList]
  );

  // =========================================================================
  // RENDER SUB-FLOW: DOKUMENTASI (3 LANGKAH: 1 FOTO BARANG -> 2 TINJAU -> 3 SIMPAN)
  // =========================================================================
  if (inDocumentationFlow) {
    return (
      <div className="min-h-dvh bg-[#EDF1EA] sm:py-6">
        <input
          ref={checkinGalleryInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []).slice(0, 6);
            e.target.value = '';
            if (files.length === 0) return;
            const targetMaxEdge = files.length >= 4 ? 720 : 896;
            const targetQuality = files.length >= 4 ? 0.65 : 0.72;
            try {
              const compressed = await Promise.all(
                files.map((f) => compressImageFile(f, targetMaxEdge, targetQuality))
              );
              handleAddCheckinPhotos(
                compressed.map((c) => c.dataUrl),
                `${compressed.length} foto ditambahkan`
              );
            } catch {
              setCheckinError('Salah satu foto gagal dibaca oleh perangkat. Gunakan format JPEG atau PNG.');
            }
          }}
        />

        {cameraContext?.mode === 'checkin' && (
          <HikerCameraModal
            stageLabel="Sebelum mendaki"
            subtitle="Ambil foto bawaanmu (bisa tambah beberapa sudut)"
            onClose={() => setCameraContext(null)}
            onCaptureDataUrl={(dataUrl, info) => {
              setCameraContext(null);
              handleAddCheckinPhotos([dataUrl], info);
            }}
          />
        )}

        {zoomGallery && (
          <ZoomablePhotoViewer
            photos={zoomGallery.images}
            initialIndex={zoomGallery.initialIndex}
            title={
              zoomGallery.subtitle
                ? `${zoomGallery.title} · ${zoomGallery.subtitle}`
                : zoomGallery.title
            }
            onClose={() => setZoomGallery(null)}
          />
        )}

        <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col bg-[#F8F9F5] px-4 py-5 sm:min-h-[820px] sm:rounded-3xl sm:border sm:border-[#DCE3D6] sm:px-6 sm:shadow-sm">
          {/* Header Dokumentasi */}
          <header className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setInDocumentationFlow(false)}
                aria-label={tr('Kembali ke Dashboard', 'Back to Dashboard')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE3D6] bg-white text-[#1B3B2B] hover:bg-[#E8F0E4]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <div>
                <h1 className="text-base font-bold text-[#1B3B2B]">
                  {tr('Dokumentasi', 'Documentation')}
                </h1>
                <p className="text-xs text-[#5C6F63]">
                  {tr('Pendakian baru', 'New hike')} · {hikerUniqueId}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <LanguageSwitchButton compact />
              <span
                className={`rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold ${
                  isOnline
                    ? 'bg-[#E8F0E4] text-[#1B3B2B]'
                    : 'border border-[#D9B88F] bg-[#FFF8EB] text-[#8C5A2B]'
                }`}
              >
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
            </div>
          </header>

          {/* 3-Step Horizontal Bar (Clean labels without leading numbers) */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {(
              [
                [1, 'Foto Barang'],
                [2, 'Tinjau'],
                [3, 'Simpan'],
              ] as const
            ).map(([stepNum, label]) => {
              const isCurrent = docStep === stepNum;
              const isDone = docStep > stepNum;
              return (
                <button
                  key={stepNum}
                  type="button"
                  disabled={
                    stepNum > 1 && checkinPhotoUrls.length === 0 && expectedWasteList.length === 0
                  }
                  onClick={() => setDocStep(stepNum)}
                  className={`min-h-[36px] rounded-xl px-2.5 py-1.5 text-xs font-bold transition whitespace-nowrap ${
                    isCurrent
                      ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                      : isDone
                      ? 'bg-[#C8E3A6] text-[#1B3B2B]'
                      : 'border border-[#DCE3D6] bg-white text-[#5C6F63]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* STEP 1: FOTO BARANG (MULTI-FOTO + GUNUNG/JALUR MANUAL) */}
          {docStep === 1 && (
            <div className="mt-5 flex flex-1 flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#1B3B2B]">
                    Catat bawaanmu dulu.
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#5C6F63]">
                    Foto barang sebelum mendaki (bisa lebih dari satu foto) untuk mencatat kemasan yang wajib dibawa turun.
                  </p>
                </div>

                {/* Mountain / Trail Select + Manual Option */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={mountainId}
                      onChange={(e) => handleMountainChange(e.target.value)}
                      aria-label="Pilih Gunung"
                      className="min-h-[40px] rounded-xl border border-[#DCE3D6] bg-white px-2.5 text-xs font-medium text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none"
                    >
                      {MOUNTAIN_REGISTRY.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.mountain_name}
                        </option>
                      ))}
                      <option value={MANUAL_OPTION}>Lainnya (Ketik Manual)</option>
                    </select>
                    <select
                      value={mountainId === MANUAL_OPTION ? MANUAL_OPTION : trailName}
                      disabled={mountainId === MANUAL_OPTION}
                      onChange={(e) => setTrailName(e.target.value)}
                      aria-label="Pilih Jalur"
                      className="min-h-[40px] rounded-xl border border-[#DCE3D6] bg-white px-2.5 text-xs font-medium text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none disabled:opacity-60"
                    >
                      {(selectedMountain?.trails ?? []).map((t) => (
                        <option key={t.id} value={t.trail_name}>
                          Jalur {t.trail_name}
                        </option>
                      ))}
                      <option value={MANUAL_OPTION}>Lainnya (Ketik Manual)</option>
                    </select>
                  </div>

                  {(mountainId === MANUAL_OPTION || trailName === MANUAL_OPTION) && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {mountainId === MANUAL_OPTION && (
                        <input
                          type="text"
                          value={manualMountainName}
                          onChange={(e) => setManualMountainName(e.target.value)}
                          placeholder="Ketik nama gunung..."
                          className="min-h-[38px] rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none"
                        />
                      )}
                      <input
                        type="text"
                        value={manualTrailName}
                        onChange={(e) => setManualTrailName(e.target.value)}
                        placeholder="Ketik nama jalur / pos..."
                        className={`min-h-[38px] rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none ${
                          mountainId !== MANUAL_OPTION ? 'sm:col-span-2' : ''
                        }`}
                      />
                    </div>
                  )}
                </div>

                {/* Unified Dark Green Camera Capture Card */}
                <div className="space-y-3 rounded-3xl bg-[#1B3B2B] p-4 text-[#F8F9F5] shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="inline-block rounded-full bg-[#C8E3A6] px-3 py-1 text-[11px] font-bold text-[#1B3B2B]">
                      Sebelum mendaki
                    </span>
                    {checkinPhotoUrls.length > 0 && (
                      <span className="font-mono text-[11px] font-bold text-[#C8E3A6]">
                        {checkinPhotoUrls.length}/6 foto
                      </span>
                    )}
                  </div>

                  {checkinPhotoUrls.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setCameraContext({ mode: 'checkin' })}
                      className="flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-[#C8E3A6]/45 bg-[#163124] px-4 py-8 text-center transition hover:border-[#C8E3A6] hover:bg-[#193A2B]"
                    >
                      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C8E3A6]/35 bg-[#1B3B2B]">
                        <Camera className="h-5 w-5 text-[#C8E3A6]" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-bold text-[#F8F9F5]">
                        Foto semua bawaanmu.
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#C8E3A6]/80">
                        Makanan, minuman, dan kemasannya (bisa lebih dari 1 foto).
                      </p>
                    </button>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      {checkinPhotoUrls.map((url, idx) => (
                        <div
                          key={`${idx}-${url.slice(0, 24)}`}
                          className="group relative aspect-square overflow-hidden rounded-xl border border-[#C8E3A6]/35 bg-[#163124]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setZoomGallery({
                                images: checkinPhotoUrls,
                                initialIndex: idx,
                                title: tr('Foto Bawaan Sebelum Mendaki', 'Pre-Hike Gear Photos'),
                                subtitle: `${resolvedMountainName} · ${resolvedTrailName}`,
                              })
                            }
                            aria-label={tr(`Perbesar foto bawaan ${idx + 1}`, `Zoom gear photo ${idx + 1}`)}
                            className="block h-full w-full"
                          >
                            <img
                              src={url}
                              alt={`Foto bawaan ${idx + 1}`}
                              className="h-full w-full object-cover transition group-hover:scale-105"
                            />
                            <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded-md bg-[#0F2419]/80 px-1.5 py-0.5 text-[9px] font-bold text-[#C8E3A6]">
                              <ZoomIn className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Zoom</span>
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus foto ${idx + 1}`}
                            onClick={() =>
                              setCheckinPhotoUrls((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#0F2419]/85 text-white hover:bg-[#B34232]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                      {checkinPhotoUrls.length < 6 && (
                        <button
                          type="button"
                          onClick={() => setCameraContext({ mode: 'checkin' })}
                          className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#C8E3A6]/50 bg-[#163124] text-[10px] font-bold text-[#C8E3A6] hover:bg-[#1E4432]"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          <span>Tambah</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Integrated Camera & Gallery Controls Right Inside Capture Card */}
                  {checkinPhotoUrls.length === 0 ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setCameraContext({ mode: 'checkin' })}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C8E3A6] px-4 py-2.5 text-sm font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F]"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>Buka kamera</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => checkinGalleryInputRef.current?.click()}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-[#C8E3A6]/40 bg-[#163124] px-4 py-2.5 text-xs font-bold text-[#C8E3A6] transition hover:bg-[#1E4432]"
                      >
                        <ImageIcon className="h-4 w-4" aria-hidden="true" />
                        <span>Pilih dari galeri (multi-foto)</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setCameraContext({ mode: 'checkin' })}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#C8E3A6]/40 bg-[#163124] px-3 text-xs font-bold text-[#C8E3A6] transition hover:bg-[#1E4432]"
                        >
                          <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tambah Kamera</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => checkinGalleryInputRef.current?.click()}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#C8E3A6]/40 bg-[#163124] px-3 text-xs font-bold text-[#C8E3A6] transition hover:bg-[#1E4432]"
                        >
                          <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tambah Galeri</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void processCheckinImages(checkinPhotoUrls)}
                        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C8E3A6] px-4 py-2.5 text-sm font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F]"
                      >
                        <span>Analisis &amp; Tinjau ({checkinPhotoUrls.length} Foto)</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Biar fotonya mudah dicek */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#1B3B2B]">Biar fotonya mudah dicek</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex items-start gap-3 rounded-2xl border border-[#DCE3D6] bg-white p-3.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#E8F0E4] text-[#1B3B2B]">
                        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-xs font-bold text-[#1B3B2B]">Susun semua barang</p>
                        <p className="text-[11px] text-[#5C6F63]">
                          Letakkan bawaan di permukaan datar, atau pisah ke beberapa foto.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3 rounded-2xl border border-[#DCE3D6] bg-white p-3.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#E8F0E4] text-[#1B3B2B]">
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div>
                        <p className="text-xs font-bold text-[#1B3B2B]">Pastikan terlihat jelas</p>
                        <p className="text-[11px] text-[#5C6F63]">
                          Gunakan cahaya cukup, hindari tumpukan kemasan.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: TINJAU (4 KATEGORI SINKRON, TANPA ESTIMASI KG) */}
          {docStep === 2 && (
            <div className="mt-5 flex-1 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#1B3B2B]">Tinjau deteksi barang</h2>
                  <p className="text-xs text-[#5C6F63]">
                    {checkinPhotoUrls.length} foto dikelompokkan (termasuk botol plastik &amp; kaca); perlengkapan pakai ulang dikecualikan.
                  </p>
                </div>
                {checkinPhotoUrls.length > 0 && (
                  <button
                    type="button"
                    disabled={isAnalyzingCheckin}
                    onClick={() => void processCheckinImages(checkinPhotoUrls)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#DCE3D6] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1B3B2B]"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isAnalyzingCheckin ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Periksa Ulang</span>
                  </button>
                )}
              </div>

              {checkinPhotoUrls.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {checkinPhotoUrls.map((url, idx) => (
                    <button
                      key={`${idx}-${url.slice(0, 20)}`}
                      type="button"
                      onClick={() =>
                        setZoomGallery({
                          images: checkinPhotoUrls,
                          initialIndex: idx,
                          title: tr('Foto Check-in Bawaan', 'Check-in Gear Photos'),
                          subtitle: `${resolvedMountainName} · ${resolvedTrailName}`,
                        })
                      }
                      className="group relative overflow-hidden rounded-xl border border-[#DCE3D6] bg-[#1B3B2B] text-left"
                    >
                      <img
                        src={url}
                        alt={`Foto check-in ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="h-24 w-full object-cover transition group-hover:scale-105"
                      />
                      <span className="absolute bottom-1 right-1 inline-flex items-center gap-1 rounded-md bg-[#0F2419]/80 px-1.5 py-0.5 text-[9px] font-bold text-[#F8F9F5]">
                        <ZoomIn className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>Zoom</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {offlineCheckinNotice && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#D9B88F] bg-[#FFF8EB] p-3.5 text-xs text-[#6E451E]">
                  <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8C5A2B]" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-bold text-[#5A3716]">
                      {tr('Tersimpan Offline · Siap Lanjut', 'Saved Offline · Ready to Continue')}
                    </p>
                    <p className="leading-relaxed">{offlineCheckinNotice}</p>
                  </div>
                </div>
              )}

              {isAnalyzingCheckin && (
                <div className="flex items-center gap-3 rounded-2xl border border-[#DCE3D6] bg-[#E8F0E4] p-3.5 text-xs text-[#1B3B2B]">
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                  <div>
                    <p className="font-bold">Memeriksa {checkinPhotoUrls.length} foto bawaan...</p>
                    <p className="text-[11px] text-[#5C6F63]">
                      Mengelompokkan Botol Plastik/Kaca, Bungkus/Sachet, Kaleng, dan Sampah Lainnya serta mengecualikan wadah pakai ulang.
                    </p>
                  </div>
                </div>
              )}

              {checkinError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-[#B34232]/30 bg-[#FDF1EF] p-3 text-xs text-[#B34232]"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="flex-1 space-y-2">
                    <div>
                      <p className="font-bold">Pemeriksaan Foto Memerlukan Perhatian</p>
                      <p className="mt-0.5">{checkinError}</p>
                      <p className="mt-1 text-[11px] text-[#5C6F63]">
                        Kamu tetap bisa menambahkan atau mengoreksi item secara manual di bawah.
                      </p>
                    </div>
                    {checkinPhotoUrls.length > 0 && (
                      <button
                        type="button"
                        disabled={isAnalyzingCheckin}
                        onClick={() => void processCheckinImages(checkinPhotoUrls)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 py-1.5 text-[11px] font-bold text-[#F8F9F5] transition hover:bg-[#142D20] disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${isAnalyzingCheckin ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>Coba Periksa Ulang</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Dynamic Proportional Category Pills (No 4-box grid) */}
              {(() => {
                const activeCats = WASTE_CATEGORIES.filter((cat) => expectedTotalsByCat[cat] > 0);
                const excludedQty = excludedReusableGear.reduce(
                  (sum, g) => sum + Math.max(0, g.quantity),
                  0
                );
                return (
                  <div className="rounded-2xl border border-[#DCE3D6] bg-white p-3 space-y-2">
                    <p className="text-[11px] font-bold text-[#5C6F63]">
                      Ringkasan Kategori Terdeteksi
                    </p>
                    {activeCats.length === 0 && excludedQty === 0 ? (
                      <p className="text-xs text-[#5C6F63]">
                        Belum ada kategori terdeteksi. Tambah item di bawah jika diperlukan.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {activeCats.map((cat) => (
                          <span
                            key={cat}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE3D6] bg-[#F8F9F5] px-3 py-1 text-xs font-semibold text-[#1B3B2B]"
                          >
                            <span>{WASTE_CATEGORY_META[cat].shortLabel}</span>
                            <span className="rounded-full bg-[#1B3B2B] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#F8F9F5] tabular-nums">
                              ×{expectedTotalsByCat[cat]}
                            </span>
                          </span>
                        ))}
                        {excludedQty > 0 && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C8E3A6] bg-[#E8F0E4] px-3 py-1 text-xs font-semibold text-[#1B3B2B]">
                            <span>Pakai Ulang Dikecualikan</span>
                            <span className="rounded-full bg-[#C8E3A6] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1B3B2B] tabular-nums">
                              ×{excludedQty}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Expected Waste Items List with (+/-), NO kg weights */}
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-bold text-[#1B3B2B]">
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Barang Berpotensi Sampah</span>
                </p>

                {expectedWasteList.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#DCE3D6] bg-white p-3 text-center text-xs text-[#5C6F63]">
                    Belum ada item sampah terdeteksi. Tambahkan item secara manual di bawah.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF2EB] overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white">
                    {expectedWasteList.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#1B3B2B]">
                            {item.item_label}
                          </p>
                          <p className="text-[10px] text-[#5C6F63]">
                            {WASTE_CATEGORY_META[item.category].label}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Kurangi ${item.item_label}`}
                            onClick={() => handleAdjustExpectedQty(item.id, -1)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3D6] bg-[#F8F9F5] text-[#1B3B2B]"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Tambah ${item.item_label}`}
                            onClick={() => handleAdjustExpectedQty(item.id, 1)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3D6] bg-[#F8F9F5] text-[#1B3B2B]"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Quick Add Manual Item */}
                <form
                  onSubmit={handleAddManualItem}
                  className="grid grid-cols-12 gap-1.5 rounded-xl border border-[#DCE3D6] bg-white p-2"
                >
                  <input
                    type="text"
                    value={newItemLabel}
                    onChange={(e) => setNewItemLabel(e.target.value)}
                    placeholder="Tambah item (mis. Botol Air Mineral)"
                    className="col-span-6 min-h-[36px] rounded-lg border border-[#DCE3D6] bg-[#F8F9F5] px-2.5 text-xs focus:border-[#1B3B2B] focus:outline-none"
                  />
                  <select
                    value={newItemCategory}
                    onChange={(e) => setNewItemCategory(e.target.value as WasteCategoryId)}
                    className="col-span-4 min-h-[36px] rounded-lg border border-[#DCE3D6] bg-[#F8F9F5] px-1.5 text-[11px] focus:border-[#1B3B2B] focus:outline-none"
                  >
                    {WASTE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {WASTE_CATEGORY_META[c].shortLabel}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="col-span-2 inline-flex min-h-[36px] items-center justify-center rounded-lg bg-[#1B3B2B] text-xs font-bold text-[#F8F9F5]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              </div>

              {/* Excluded Reusable Gear */}
              {excludedReusableGear.length > 0 && (
                <div className="space-y-1.5 rounded-2xl border border-[#DCE3D6] bg-[#E8F0E4]/65 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-[#1B3B2B]">
                    <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Perlengkapan Pakai Ulang Dikecualikan ({excludedReusableGear.length})</span>
                  </p>
                  {excludedReusableGear.map((gear) => (
                    <p key={gear.id} className="text-[11px] text-[#5C6F63]">
                      • {gear.item_name} (×{gear.quantity}) — {gear.reason}
                    </p>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={isAnalyzingCheckin}
                onClick={() => void handleSaveCheckinAndIssueQr()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1B3B2B] px-4 py-2.5 text-sm font-semibold text-[#F8F9F5] hover:bg-[#142D20] disabled:opacity-60"
              >
                <span>Simpan &amp; Buat QR Check-in</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* STEP 3: SIMPAN & QR CODE CHECK-IN (TANPA TOMBOL VERIFIKASI PETUGAS LANGSUNG) */}
          {docStep === 3 && savedCheckinSession && savedCheckinSession.checkin_qr_payload && (
            <div className="mt-5 flex-1 space-y-4">
              <div className="rounded-2xl border border-[#DCE3D6] bg-[#E8F0E4] p-3.5 text-xs text-[#1B3B2B]">
                <p className="font-bold">Pendakian tersimpan &amp; masuk ke Riwayat</p>
                <p className="mt-0.5 text-[#5C6F63]">
                  Tunjukkan QR Code Check-in atau kode unik di bawah kepada Petugas Basecamp saat berangkat mendaki.
                </p>
              </div>

              <PrototypeQrCard
                title="QR Code Check-in"
                subtitle={`${savedCheckinSession.mountain_name} · Jalur ${savedCheckinSession.trail_name}`}
                payloadJson={savedCheckinSession.checkin_qr_payload}
                digest={savedCheckinSession.checkin_qr_digest ?? ''}
                uniqueCode={savedCheckinSession.checkin_code}
                hikerId={savedCheckinSession.hiker_id ?? hikerUniqueId}
                downloadFileName={`huluguard-checkin-${savedCheckinSession.hiker_id ?? hikerUniqueId}.png`}
                badgeText="SIAP VERIFIKASI PETUGAS"
                badgeTone="earth"
                entryPost={savedCheckinSession.entry_post}
                exitPost={savedCheckinSession.exit_post}
              />

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setInDocumentationFlow(false);
                    setActiveTab('riwayat');
                    setSelectedHistoryId(savedCheckinSession.id);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl bg-[#1B3B2B] px-3 py-2 text-xs font-bold text-[#F8F9F5]"
                >
                  <History className="h-4 w-4" aria-hidden="true" />
                  <span>Buka di Tab Riwayat</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInDocumentationFlow(false);
                    setActiveTab('dashboard');
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-[#DCE3D6] bg-white px-3 py-2 text-xs font-bold text-[#1B3B2B]"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Kembali ke Dashboard</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN HIKER SHELL (RESPONSIVE: MOBILE BOTTOM BAR + TABLET/DESKTOP TOP NAV)
  // =========================================================================
  return (
    <div className="min-h-dvh bg-[#EDF1EA] md:py-6">
      {/* Hidden Gallery Input for Multi-Photo Descent Upload inside Riwayat */}
      <input
        ref={descentGalleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []).slice(0, 6);
          e.target.value = '';
          const targetId = descentTargetIdRef.current;
          if (files.length === 0 || !targetId) return;
          const targetMaxEdge = files.length >= 4 ? 720 : 896;
          const targetQuality = files.length >= 4 ? 0.65 : 0.72;
          try {
            const compressed = await Promise.all(
              files.map((f) => compressImageFile(f, targetMaxEdge, targetQuality))
            );
            stageDescentPhotos(
              targetId,
              compressed.map((c) => c.dataUrl)
            );
          } catch {
            setDescentError('Salah satu foto gagal dibaca oleh perangkat. Gunakan format JPEG atau PNG.');
          }
        }}
      />

      {cameraContext?.mode === 'descent' && (
        <HikerCameraModal
          stageLabel="Sampah turun"
          subtitle="Foto sampah turun gunung"
          onClose={() => setCameraContext(null)}
          onCaptureDataUrl={(dataUrl) => {
            const targetId = cameraContext.sessionId;
            setCameraContext(null);
            stageDescentPhotos(targetId, [dataUrl]);
          }}
        />
      )}

      {zoomGallery && (
        <ZoomablePhotoViewer
          photos={zoomGallery.images}
          initialIndex={zoomGallery.initialIndex}
          title={
            zoomGallery.subtitle
              ? `${zoomGallery.title} · ${zoomGallery.subtitle}`
              : zoomGallery.title
          }
          onClose={() => setZoomGallery(null)}
        />
      )}

      <div className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col justify-between bg-[#F8F9F5] md:min-h-[820px] md:overflow-hidden md:rounded-3xl md:border md:border-[#DCE3D6] md:shadow-sm">
        <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-6 pt-4 sm:px-6 sm:pt-5">
          {/* Header Top (3-Zone Contract on Desktop/Tablet — Community temporarily hidden) */}
          <header className="flex items-center justify-between gap-3 border-b border-[#E3E7DE] pb-3.5">
            <HuluGuardLogo size="sm" />

            <nav
              aria-label={tr('Navigasi Desktop Pendaki', 'Hiker Desktop Navigation')}
              className="hidden md:flex items-center gap-5 text-xs font-semibold text-[#5C6F63]"
            >
              {(
                [
                  ['dashboard', tr('Dashboard', 'Dashboard')],
                  ['riwayat', tr('Riwayat', 'History')],
                  ['pengaturan', tr('Pengaturan', 'Settings')],
                  ['profil', tr('Profil', 'Profile')],
                ] as const
              ).map(([tabKey, label]) => {
                const isSelected = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'border-b-2 border-[#1B3B2B] font-bold text-[#1B3B2B]'
                        : 'hover:text-[#1B3B2B]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <LanguageSwitchButton compact />
              <button
                type="button"
                onClick={() => setShowNotificationsDrawer((prev) => !prev)}
                aria-label={tr('Buka notifikasi', 'Open notifications')}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE3D6] bg-white text-[#1B3B2B] hover:bg-[#E8F0E4]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadNotifCount > 0 && (
                  <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-[#B34232] ring-2 ring-white" />
                )}
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label={tr('Keluar', 'Sign out')}
                title={tr('Keluar sesi', 'Sign out')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE3D6] bg-white text-[#5C6F63] hover:text-[#B34232]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Working Notifications Panel */}
          {showNotificationsDrawer && (
            <section
              aria-label="Panel Notifikasi"
              className="rounded-2xl border border-[#DCE3D6] bg-white p-3.5 shadow-sm space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#EEF2EB] pb-2">
                <p className="text-xs font-bold text-[#1B3B2B]">
                  Notifikasi ({hikerNotifications.length})
                </p>
                <div className="flex items-center gap-2">
                  {unreadNotifCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void onMarkAllNotificationsRead()}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1B3B2B] hover:underline"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Tandai dibaca</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNotificationsDrawer(false)}
                    aria-label="Tutup notifikasi"
                    className="text-[#5C6F63] hover:text-[#1B3B2B]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {hikerNotifications.length === 0 ? (
                <p className="py-3 text-center text-xs text-[#5C6F63]">
                  Belum ada notifikasi dari Petugas atau status verifikasi.
                </p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto">
                  {hikerNotifications.map((notif) => (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => {
                        setShowNotificationsDrawer(false);
                        if (notif.session_id) {
                          setActiveTab('riwayat');
                          setSelectedHistoryId(notif.session_id);
                        }
                      }}
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        notif.tone === 'warning'
                          ? 'border-[#B34232]/25 bg-[#FDF1EF]/70'
                          : notif.tone === 'success'
                          ? 'border-[#C8E3A6] bg-[#E8F0E4]/65'
                          : 'border-[#DCE3D6] bg-[#F8F9F5]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1B3B2B]">{notif.title}</span>
                        {!notif.read && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#1B3B2B]" />
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-[#5C6F63]">
                        {notif.message}
                      </p>
                      <p className="mt-1 text-[10px] text-[#8E9E93]">
                        {formatDateTimeId(notif.created_at)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {toastNotice && (
            <div className="rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] px-3.5 py-2.5 text-xs font-medium text-[#1B3B2B]">
              {toastNotice}
            </div>
          )}

          {/* ================= TAB 1: DASHBOARD PENDAKI ================= */}
          {activeTab === 'dashboard' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <h1 className="text-[22px] sm:text-[26px] font-extrabold leading-[1.2] tracking-[-0.025em] text-[#1B3B2B] text-balance break-words">
                    {tr(
                      'Biar keindahannya nggak berhenti di kita.',
                      "So the beauty doesn't end with us."
                    )}
                  </h1>
                  <p className="text-xs leading-relaxed text-[#5C6F63] break-words">
                    {tr(
                      'Setiap langkah, berarti untuk alam · ',
                      'Every step matters for nature · '
                    )}
                    <span className="font-mono font-semibold text-[#1B3B2B]">
                      {authSession.display_name} ({hikerUniqueId})
                    </span>
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold ${trustBandInfo.badgeClass}`}
                >
                  <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span className="font-mono tabular-nums">{trustSummary.score.toFixed(1)}</span>
                  <span>· {trustBandInfo.label}</span>
                </span>
              </div>

              {/* 3 Stat Cards (Skor Kepercayaan + Pendakian + Aksi Plus-One — NO kg metrics) */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="flex flex-col justify-between rounded-2xl bg-[#1B3B2B] p-4 text-[#F8F9F5]">
                  <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#C8E3A6]">
                    <span>Rating Pendaki</span>
                    <span className="inline-flex items-center gap-0.5" aria-label={`Rating ${trustSummary.score.toFixed(1)} dari 5`}>
                      {[1, 2, 3, 4, 5].map((starIdx) => (
                        <Star
                          key={starIdx}
                          className={`h-3 w-3 ${
                            trustSummary.score >= starIdx - 0.2
                              ? 'fill-[#C8E3A6] text-[#C8E3A6]'
                              : 'text-[#C8E3A6]/35'
                          }`}
                          aria-hidden="true"
                        />
                      ))}
                    </span>
                  </div>
                  <div className="mt-3">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-2xl font-extrabold tabular-nums">
                        {trustSummary.score.toFixed(1)}
                      </span>
                      <span className="text-xs text-[#C8E3A6]/90">/ 5.0 ★</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#C8E3A6]/90">
                      {trustSummary.isNewHiker ? 'Pendaki Baru · Skor Awal' : trustBandInfo.label}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-[#DCE3D6] bg-[#EEF3EA] p-4 text-[#1B3B2B]">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#5C6F63]">
                    <Mountain className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Total Pendakian</span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-extrabold tabular-nums">
                      {totalHikesCount}
                    </span>
                    <span className="text-xs font-semibold text-[#5C6F63]">Pendakian</span>
                  </div>
                </div>

                <div className="col-span-2 flex flex-col justify-between rounded-2xl border border-[#DCE3D6] bg-white p-4 text-[#1B3B2B] sm:col-span-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#5C6F63]">
                    <Award className="h-3.5 w-3.5 text-[#8C623D]" aria-hidden="true" />
                    <span>Aksi Plus-One</span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-extrabold tabular-nums">
                      {trustSummary.plusOneCount}
                    </span>
                    <span className="text-xs font-semibold text-[#5C6F63]">Kali bersih ekstra</span>
                  </div>
                </div>
              </div>

              {/* Multi-column Responsive Grid on Tablet & Desktop for Activity + Active Hike + CTA */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                {/* Aktivitas Pendakian Interactive Bar Chart + Month Filter */}
                <section className="rounded-2xl border border-[#DCE3D6] bg-white p-4 md:col-span-7 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[#1B3B2B]">
                        {tr('Aktivitas pendakian', 'Hiking activity')}
                      </h2>
                      <p className="text-[11px] text-[#5C6F63] tabular-nums">
                        {selectedMonthBucket
                          ? tr(
                              `${filteredActivitySessions.length} pendakian pada ${selectedMonthBucket.labelId} ${selectedMonthBucket.year}`,
                              `${filteredActivitySessions.length} hikes in ${selectedMonthBucket.labelEn} ${selectedMonthBucket.year}`
                            )
                          : tr(
                              `${filteredActivitySessions.length} catatan tercatat · 6 bulan terakhir`,
                              `${filteredActivitySessions.length} recorded hikes · Last 6 months`
                            )}
                      </p>
                    </div>
                    <div className="relative">
                      <select
                        aria-label={tr('Filter bulan aktivitas pendakian', 'Filter hiking activity month')}
                        value={selectedActivityMonth}
                        onChange={(e) => setSelectedActivityMonth(e.target.value)}
                        className="min-h-[34px] cursor-pointer appearance-none rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] pl-3 pr-7 text-[11px] font-bold text-[#1B3B2B] transition hover:border-[#1B3B2B]/50 focus:border-[#1B3B2B] focus:outline-none"
                      >
                        <option value="all">{tr('6 bulan terakhir', 'Last 6 months')}</option>
                        {monthlyActivity.map((m) => (
                          <option key={m.key} value={m.key}>
                            {locale === 'en' ? m.labelEn : m.labelId} {m.year} ({m.count})
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C6F63]"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-6 items-end gap-2 pt-2">
                    {monthlyActivity.map((bar) => {
                      const isSelected = selectedActivityMonth === bar.key;
                      const heightPct =
                        bar.count === 0
                          ? 8
                          : Math.max(18, Math.round((bar.count / maxActivity) * 86));
                      return (
                        <button
                          key={bar.key}
                          type="button"
                          onClick={() =>
                            setSelectedActivityMonth((prev) =>
                              prev === bar.key ? 'all' : bar.key
                            )
                          }
                          aria-pressed={isSelected}
                          className={`group flex flex-col items-center gap-1.5 rounded-xl p-1 transition ${
                            isSelected ? 'bg-[#E8F0E4]/80 ring-1 ring-[#1B3B2B]/30' : 'hover:bg-[#F8F9F5]'
                          }`}
                        >
                          <span className="font-mono text-[10px] font-bold text-[#5C6F63] tabular-nums">
                            {bar.count}
                          </span>
                          <div className="flex h-20 w-full items-end justify-center">
                            <div
                              style={{ height: `${heightPct}%` }}
                              className={`w-6 rounded-t-lg transition-all ${
                                bar.count === 0
                                  ? 'bg-[#E8F0E4]'
                                  : isSelected
                                  ? 'bg-[#1B3B2B]'
                                  : selectedActivityMonth === 'all' && bar.isCurrent
                                  ? 'bg-[#1B3B2B]'
                                  : 'bg-[#C4D6B6] group-hover:bg-[#8FB37C]'
                              }`}
                            />
                          </div>
                          <span
                            className={`text-[10px] ${
                              isSelected || (selectedActivityMonth === 'all' && bar.isCurrent)
                                ? 'font-bold text-[#1B3B2B]'
                                : 'text-[#5C6F63]'
                            }`}
                          >
                            {locale === 'en' ? bar.labelEn : bar.labelId}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Filtered Monthly Activity List */}
                  {selectedMonthBucket && (
                    <div className="space-y-1.5 border-t border-[#EEF2EB] pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-[#1B3B2B]">
                          {tr(
                            `Riwayat bulan ${selectedMonthBucket.labelId} ${selectedMonthBucket.year}`,
                            `Hikes in ${selectedMonthBucket.labelEn} ${selectedMonthBucket.year}`
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={() => setSelectedActivityMonth('all')}
                          className="text-[10px] font-semibold text-[#5C6F63] hover:text-[#1B3B2B] hover:underline"
                        >
                          {tr('Tampilkan 6 bulan', 'Show all 6 months')}
                        </button>
                      </div>
                      {filteredActivitySessions.length === 0 ? (
                        <p className="rounded-xl bg-[#F8F9F5] px-3 py-2 text-[11px] text-[#5C6F63]">
                          {tr(
                            `Belum ada pendakian tercatat pada ${selectedMonthBucket.labelId} ${selectedMonthBucket.year}.`,
                            `No hikes recorded in ${selectedMonthBucket.labelEn} ${selectedMonthBucket.year}.`
                          )}
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                          {filteredActivitySessions.slice(0, 5).map((item) => {
                            const stage = getStageLabel(item.expedition_stage, item.final_status);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setActiveTab('riwayat');
                                  setSelectedHistoryId(item.id);
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-2.5 py-2 text-left transition hover:border-[#1B3B2B]/50 hover:bg-white"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-bold text-[#1B3B2B]">
                                    {item.mountain_name}
                                  </p>
                                  <p className="truncate text-[10px] text-[#5C6F63]">
                                    {item.entry_post ?? `Pos ${item.trail_name}`} ·{' '}
                                    {formatDateTimeId(item.created_at)}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded-md px-2 py-0.5 text-[9px] font-bold ${stage.tone}`}
                                >
                                  {item.final_status}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Right Column: Badge & Ready to Hike CTA */}
                <div className="space-y-4 md:col-span-5">
                  <section className="space-y-2.5 rounded-2xl border border-[#DCE3D6] bg-white p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-[#1B3B2B]">Badge kamu</h2>
                      <span className="text-[11px] font-medium text-[#5C6F63]">
                        {earnedBadgeCount} diraih
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {earnedBadges.map((b) => {
                        const Icon = b.icon;
                        return (
                          <div
                            key={b.title}
                            className={`flex flex-col items-center rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] p-2.5 text-center ${
                              b.earned ? '' : 'opacity-55'
                            }`}
                          >
                            <div
                              className={`mb-1.5 flex h-8 w-8 items-center justify-center rounded-xl text-[#1B3B2B] ${b.bgClass}`}
                            >
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </div>
                            <p className="text-[11px] font-bold text-[#1B3B2B]">{b.title}</p>
                            <p className="text-[9px] text-[#5C6F63]">{b.desc}</p>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <div className="rounded-3xl bg-[#1B3B2B] p-4 text-[#F8F9F5]">
                    <p className="text-base font-bold">Siap mendaki lagi?</p>
                    <p className="mt-0.5 text-xs text-[#C8E3A6]/85">
                      Catat barang bawaan &amp; dapatkan QR lintas pos.
                    </p>
                    <button
                      type="button"
                      onClick={startNewDocumentation}
                      className="mt-3.5 inline-flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-[#C8E3A6] px-4 py-2.5 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        <span>Mulai foto</span>
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Shortcut if an active hike is ongoing */}
              {activeInProgressHike && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('riwayat');
                    setSelectedHistoryId(activeInProgressHike.id);
                  }}
                  className="flex w-full items-center justify-between rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] p-3.5 text-left transition hover:border-[#1B3B2B]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1B3B2B]">
                      Pendakian Aktif: {activeInProgressHike.mountain_name}
                    </p>
                    <p className="text-[11px] text-[#5C6F63]">
                      {getStageLabel(
                        activeInProgressHike.expedition_stage,
                        activeInProgressHike.final_status
                      ).text}{' '}
                      ·{' '}
                      {activeInProgressHike.expedition_stage === 'DESCENT_ANALYZED'
                        ? 'Ketuk untuk lihat QR Turun'
                        : 'Ketuk untuk Upload Foto Sampah Turun'}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#1B3B2B]" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* ================= TAB 2: RIWAYAT & DESCENT FLOW ================= */}
          {activeTab === 'riwayat' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-bold text-[#1B3B2B]">Riwayat Pendakian</h1>
                  <p className="text-xs text-[#5C6F63]">
                    Tersimpan aman &amp; siap akses offline ({visibleHistorySessions.length} catatan)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startNewDocumentation}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#1B3B2B] px-3 py-1.5 text-[11px] font-bold text-[#F8F9F5]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Check-in</span>
                </button>
              </div>

              {selectedHistorySession ? (
                <div className="space-y-3.5">
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryId(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1B3B2B] hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kembali ke daftar Riwayat</span>
                  </button>

                  <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[11px] font-semibold text-[#5C6F63]">
                          {selectedHistorySession.hiker_id ?? selectedHistorySession.id.slice(0, 12)}
                        </p>
                        <h2 className="text-base font-bold text-[#1B3B2B]">
                          {selectedHistorySession.mountain_name}
                        </h2>
                        <p className="text-xs text-[#5C6F63]">
                          {selectedHistorySession.entry_post ?? `Pos ${selectedHistorySession.trail_name}`}
                          {selectedHistorySession.exit_post
                            ? ` → ${selectedHistorySession.exit_post}`
                            : ''}{' '}
                          · {formatDateTimeId(selectedHistorySession.created_at)}
                        </p>
                      </div>
                      <span
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                          getStageLabel(
                            selectedHistorySession.expedition_stage,
                            selectedHistorySession.final_status
                          ).tone
                        }`}
                      >
                        {
                          getStageLabel(
                            selectedHistorySession.expedition_stage,
                            selectedHistorySession.final_status
                          ).text
                        }
                      </span>
                    </div>

                    {/* Check-in Photos (Multi-photo support + Zoom) */}
                    {getSessionCheckinPhotos(selectedHistorySession).length > 0 && (() => {
                      const checkinPhotos = getSessionCheckinPhotos(selectedHistorySession);
                      return (
                        <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]">
                          <div className="flex items-center justify-between border-b border-[#DCE3D6] px-3 py-1.5">
                            <p className="text-[11px] font-bold text-[#1B3B2B]">
                              {tr('Foto Sebelum Mendaki', 'Pre-Hike Photos')} ({checkinPhotos.length})
                            </p>
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#5C6F63]">
                              <ZoomIn className="h-3 w-3" aria-hidden="true" />
                              <span>{tr('Ketuk untuk Zoom', 'Tap to Zoom')}</span>
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 p-2">
                            {checkinPhotos.map((url, idx) => (
                              <button
                                key={`${idx}-${url.slice(0, 20)}`}
                                type="button"
                                onClick={() =>
                                  setZoomGallery({
                                    images: checkinPhotos,
                                    initialIndex: idx,
                                    title: tr('Foto Sebelum Mendaki', 'Pre-Hike Gear Photos'),
                                    subtitle: `${selectedHistorySession.mountain_name} · ${selectedHistorySession.entry_post ?? `Pos ${selectedHistorySession.trail_name}`}`,
                                  })
                                }
                                className="group relative overflow-hidden rounded-lg bg-[#1B3B2B]/5 text-left"
                              >
                                <img
                                  src={url}
                                  alt={`Foto sebelum mendaki ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="h-32 w-full object-cover transition group-hover:scale-105"
                                />
                                <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-[#0F2419]/80 px-1.5 py-0.5 text-[9px] font-bold text-[#F8F9F5]">
                                  <ZoomIn className="h-2.5 w-2.5" aria-hidden="true" />
                                  <span>Zoom</span>
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Expected Waste List + Synced Category Pills (No kg weight) */}
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-[#1B3B2B]">
                        Daftar Barang Target Sampah ({selectedHistorySession.expected_waste_list.length} jenis)
                      </p>
                      <div className="divide-y divide-[#EEF2EB] rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]/60">
                        {selectedHistorySession.expected_waste_list.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[#1B3B2B]">
                                {item.item_label}
                              </span>
                              <span className="ml-1.5 text-[10px] text-[#5C6F63]">
                                · {WASTE_CATEGORY_META[item.category].label}
                              </span>
                            </div>
                            <span className="font-mono font-bold tabular-nums">
                              ×{item.quantity}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Check-in QR Code */}
                    {selectedHistorySession.checkin_qr_payload && (
                      <PrototypeQrCard
                        title="QR Code Check-in"
                        subtitle={`${selectedHistorySession.group_name} · ${selectedHistorySession.mountain_name}`}
                        payloadJson={selectedHistorySession.checkin_qr_payload}
                        digest={selectedHistorySession.checkin_qr_digest ?? ''}
                        uniqueCode={selectedHistorySession.checkin_code}
                        hikerId={selectedHistorySession.hiker_id ?? hikerUniqueId}
                        downloadFileName={`huluguard-checkin-${selectedHistorySession.hiker_id ?? 'qr'}.png`}
                        badgeText={
                          selectedHistorySession.checkin_verified_at
                            ? 'AKTIF MENDAKI'
                            : 'SIAP VERIFIKASI'
                        }
                        badgeTone={
                          selectedHistorySession.checkin_verified_at ? 'forest' : 'earth'
                        }
                        entryPost={selectedHistorySession.entry_post}
                        exitPost={selectedHistorySession.exit_post}
                      />
                    )}

                    {/* Descent Reporting Section (Always active even after Check-in ACC by Officer, supports Cross-Trail Pos Turun) */}
                    {!selectedHistorySession.is_sample &&
                      selectedHistorySession.expedition_stage !== 'CLEARED' && (
                        <div className="space-y-3 rounded-2xl border border-[#1B3B2B]/20 bg-[#E8F0E4]/75 p-3.5">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-[#1B3B2B]">
                                {selectedHistorySession.expedition_stage === 'DESCENT_ANALYZED'
                                  ? 'Perbarui Foto Sampah Turun (Opsional)'
                                  : 'Turun Gunung? Upload Foto Sampah Turun'}
                              </p>
                              {selectedHistorySession.checkin_verified_at && (
                                <span className="rounded-lg bg-[#C8E3A6] px-2 py-0.5 text-[10px] font-bold text-[#1B3B2B]">
                                  Check-in Terverifikasi ✓
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#5C6F63]">
                              Unggah 1 atau beberapa foto sampah turun. Bisa turun dari pos basecamp berbeda (Lintas Jalur).
                            </p>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-[#1B3B2B]">
                              Pos Turun / Basecamp Keluar (Lintas Jalur)
                            </span>
                            <input
                              type="text"
                              value={
                                exitPostBySession[selectedHistorySession.id] ??
                                selectedHistorySession.exit_post ??
                                selectedHistorySession.entry_post ??
                                `Pos ${selectedHistorySession.trail_name}`
                              }
                              onChange={(e) =>
                                setExitPostBySession((prev) => ({
                                  ...prev,
                                  [selectedHistorySession.id]: e.target.value,
                                }))
                              }
                              placeholder="Mis. Pos Gunung Putri / Pos Suwanting"
                              className="min-h-[38px] w-full rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none"
                            />
                          </label>

                          {(stagedDescentBySession[selectedHistorySession.id] ?? []).length > 0 && (
                            <div className="space-y-2">
                              <div className="grid grid-cols-3 gap-1.5">
                                {(stagedDescentBySession[selectedHistorySession.id] ?? []).map(
                                  (url, idx) => (
                                    <div
                                      key={`${idx}-${url.slice(0, 20)}`}
                                      className="group relative aspect-square overflow-hidden rounded-xl border border-[#DCE3D6] bg-white"
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setZoomGallery({
                                            images:
                                              stagedDescentBySession[selectedHistorySession.id] ??
                                              [],
                                            initialIndex: idx,
                                            title: tr(
                                              'Pratinjau Foto Sampah Turun',
                                              'Staged Descent Photos'
                                            ),
                                            subtitle: selectedHistorySession.mountain_name,
                                          })
                                        }
                                        className="block h-full w-full"
                                      >
                                        <img
                                          src={url}
                                          alt={`Foto turun ${idx + 1}`}
                                          className="h-full w-full object-cover transition group-hover:scale-105"
                                        />
                                        <span className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded bg-[#0F2419]/80 px-1 py-0.5 text-[8px] font-bold text-[#F8F9F5]">
                                          <ZoomIn className="h-2.5 w-2.5" aria-hidden="true" />
                                          <span>Zoom</span>
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Hapus foto turun ${idx + 1}`}
                                        onClick={() =>
                                          setStagedDescentBySession((prev) => ({
                                            ...prev,
                                            [selectedHistorySession.id]: (
                                              prev[selectedHistorySession.id] ?? []
                                            ).filter((_, i) => i !== idx),
                                          }))
                                        }
                                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#0F2419]/85 text-white hover:bg-[#B34232]"
                                      >
                                        <X className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={isAnalyzingDescentId === selectedHistorySession.id}
                                onClick={() =>
                                  void processDescentImagesForSession(
                                    selectedHistorySession,
                                    stagedDescentBySession[selectedHistorySession.id] ?? []
                                  )
                                }
                                className="inline-flex min-h-[44px] w-full cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-xl bg-[#1B3B2B] px-3 text-xs font-bold text-[#F8F9F5]"
                              >
                                <Award className="h-4 w-4" aria-hidden="true" />
                                <span>
                                  Cocokkan{' '}
                                  {(stagedDescentBySession[selectedHistorySession.id] ?? []).length}{' '}
                                  Foto Turun
                                </span>
                              </button>
                            </div>
                          )}

                          {isAnalyzingDescentId === selectedHistorySession.id ? (
                            <div className="flex items-center gap-2 rounded-xl bg-white p-3 text-xs text-[#1B3B2B]">
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              <span>Mencocokkan foto sebelum-sesudah...</span>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setCameraContext({
                                    mode: 'descent',
                                    sessionId: selectedHistorySession.id,
                                  })
                                }
                                className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 py-2 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
                              >
                                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Upload Foto Turun</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  descentTargetIdRef.current = selectedHistorySession.id;
                                  descentGalleryInputRef.current?.click();
                                }}
                                className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-white px-3 py-2 text-xs font-bold text-[#1B3B2B] hover:bg-[#F8F9F5]"
                              >
                                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Dari Galeri</span>
                              </button>
                            </div>
                          )}

                          {offlineDescentNotice && (
                            <div className="flex items-start gap-2 rounded-xl border border-[#D9B88F] bg-[#FFF8EB] px-3 py-2.5 text-[11px] text-[#6E451E]">
                              <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8C5A2B]" aria-hidden="true" />
                              <p className="leading-relaxed">{offlineDescentNotice}</p>
                            </div>
                          )}

                          {descentError && (
                            <div className="space-y-2 rounded-xl border border-[#B34232]/25 bg-[#FDF1EF] px-3 py-2.5 text-[11px] font-medium text-[#B34232]">
                              <p>{descentError}</p>
                              {lastDescentAttempt &&
                                lastDescentAttempt.sessionId === selectedHistorySession.id && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void processDescentImagesForSession(
                                        selectedHistorySession,
                                        lastDescentAttempt.photoDataUrls
                                      )
                                    }
                                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1B3B2B] px-3 py-1.5 text-[11px] font-bold text-[#F8F9F5] transition hover:bg-[#142D20]"
                                  >
                                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                    <span>Periksa Ulang</span>
                                  </button>
                                )}
                            </div>
                          )}
                        </div>
                      )}

                    {/* Descent Photo + Transparent Scoring Breakdown + Descent QR */}
                    {selectedHistorySession.descent_analysis && (() => {
                      const summary = buildDiscrepancyHighlights({
                        recommendedStatus: selectedHistorySession.descent_analysis.recommended_status,
                        comparisonRows: selectedHistorySession.descent_analysis.comparison_rows,
                        extraItems: selectedHistorySession.descent_analysis.extra_items_found,
                      });
                      const shortfallReport = buildDetailedShortfallReport(selectedHistorySession);
                      const descentPhotos = getSessionDescentPhotos(selectedHistorySession);
                      const scoreAudit = selectedHistorySession.score_audit;
                      return (
                        <div className="space-y-3 border-t border-[#EEF2EB] pt-3">
                          {selectedHistorySession.offline_pending_vision && (
                            <div className="flex items-start gap-2 rounded-xl border border-[#D9B88F] bg-[#FFF8EB] px-3 py-2 text-[11px] text-[#6E451E]">
                              <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8C5A2B]" aria-hidden="true" />
                              <p>
                                {tr(
                                  'Tercatat saat offline — foto tersimpan di perangkat dan akan tersinkronisasi otomatis saat koneksi kembali. Petugas Pos tetap bisa memindai QR Turun di bawah.',
                                  'Recorded offline — photos are saved on device and will sync automatically once online. The Basecamp Officer can scan your Descent QR below right away.'
                                )}
                              </p>
                            </div>
                          )}

                          {descentPhotos.length > 0 && (
                            <div className="overflow-hidden rounded-xl border border-[#DCE3D6]">
                              <div className="flex items-center justify-between border-b border-[#DCE3D6] bg-[#F8F9F5] px-3 py-1.5">
                                <p className="text-[11px] font-bold text-[#1B3B2B]">
                                  {tr('Foto Sampah Turun', 'Descent Waste Photos')} ({descentPhotos.length})
                                </p>
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#5C6F63]">
                                  <ZoomIn className="h-3 w-3" aria-hidden="true" />
                                  <span>{tr('Ketuk untuk Zoom', 'Tap to Zoom')}</span>
                                </span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 p-2">
                                {descentPhotos.map((url, idx) => (
                                  <button
                                    key={`${idx}-${url.slice(0, 20)}`}
                                    type="button"
                                    onClick={() =>
                                      setZoomGallery({
                                        images: descentPhotos,
                                        initialIndex: idx,
                                        title: tr('Foto Sampah Turun', 'Descent Waste Photos'),
                                        subtitle: `${selectedHistorySession.mountain_name} · ${selectedHistorySession.exit_post ?? selectedHistorySession.entry_post ?? ''}`,
                                      })
                                    }
                                    className="group relative overflow-hidden rounded-lg bg-[#1B3B2B]/5 text-left"
                                  >
                                    <img
                                      src={url}
                                      alt={`Foto sampah turun ${idx + 1}`}
                                      referrerPolicy="no-referrer"
                                      className="h-32 w-full object-cover transition group-hover:scale-105"
                                    />
                                    <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-[#0F2419]/80 px-1.5 py-0.5 text-[9px] font-bold text-[#F8F9F5]">
                                      <ZoomIn className="h-2.5 w-2.5" aria-hidden="true" />
                                      <span>Zoom</span>
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Transparent Comparison & Scoring Breakdown Card */}
                          <div className="rounded-2xl border border-[#DCE3D6] bg-[#F8F9F5] p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <ShieldCheck className="h-4 w-4 text-[#1B3B2B]" aria-hidden="true" />
                                <p className="text-xs font-bold text-[#1B3B2B]">
                                  {tr('Rincian Penilaian & Transparansi', 'Scoring & Transparency Breakdown')}
                                </p>
                              </div>
                              <span
                                className={`rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold ${
                                  selectedHistorySession.final_status === 'Review'
                                    ? 'bg-[#FDF1EF] text-[#B34232]'
                                    : selectedHistorySession.final_status === 'Plus-One'
                                    ? 'bg-[#F8F2EC] text-[#8C623D]'
                                    : 'bg-[#C8E3A6] text-[#1B3B2B]'
                                }`}
                              >
                                {selectedHistorySession.final_status} · {summary.headline}
                              </span>
                            </div>

                            {/* Naik vs Turun Comparison Table */}
                            <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-white">
                              <div className="grid grid-cols-12 border-b border-[#EEF2EB] bg-[#F8F9F5] px-3 py-1.5 text-[10px] font-bold text-[#5C6F63]">
                                <span className="col-span-5">{tr('Kategori', 'Category')}</span>
                                <span className="col-span-2 text-center">{tr('Naik', 'Up')}</span>
                                <span className="col-span-2 text-center">{tr('Turun', 'Down')}</span>
                                <span className="col-span-3 text-right">{tr('Selisih', 'Diff')}</span>
                              </div>
                              <div className="divide-y divide-[#EEF2EB]">
                                {selectedHistorySession.descent_analysis.comparison_rows.map((row) => (
                                  <div
                                    key={row.category}
                                    className="grid grid-cols-12 items-center px-3 py-2 text-[11px]"
                                  >
                                    <span className="col-span-5 font-semibold text-[#1B3B2B]">
                                      {WASTE_CATEGORY_META[row.category].shortLabel}
                                    </span>
                                    <span className="col-span-2 text-center font-mono tabular-nums text-[#5C6F63]">
                                      {row.expected_qty}
                                    </span>
                                    <span className="col-span-2 text-center font-mono font-bold tabular-nums text-[#1B3B2B]">
                                      {row.descent_detected_qty}
                                    </span>
                                    <span
                                      className={`col-span-3 text-right font-mono font-bold tabular-nums ${
                                        row.difference < 0
                                          ? 'text-[#B34232]'
                                          : row.difference > 0
                                          ? 'text-[#8C623D]'
                                          : 'text-[#1B3B2B]'
                                      }`}
                                    >
                                      {row.difference < 0
                                        ? `${row.difference} (${tr('kurang', 'short')})`
                                        : row.difference > 0
                                        ? `+${row.difference}`
                                        : '0 (✓)'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Automatic Missing Items Highlight */}
                            {shortfallReport.hasShortfall && (
                              <div className="rounded-xl border border-[#B34232]/25 bg-[#FDF1EF] p-3 space-y-1.5 text-[11px] text-[#7D2C20]">
                                <p className="font-bold text-[#B34232]">
                                  {tr(
                                    `Item Belum Lengkap (${shortfallReport.totalShortfall} item kurang)`,
                                    `Missing Items (${shortfallReport.totalShortfall} short)`
                                  )}
                                </p>
                                {shortfallReport.missingCategories.map((entry) => (
                                  <p key={entry.category} className="leading-snug">
                                    • <strong>{entry.categoryLabel}</strong>: {tr('kurang', 'short')}{' '}
                                    {entry.shortfallQty} ({tr('naik', 'up')} {entry.expectedQty},{' '}
                                    {tr('turun', 'down')} {entry.descentQty})
                                    {entry.affectedItemLabels.length > 0
                                      ? ` — ${entry.affectedItemLabels.join(', ')}`
                                      : ''}
                                  </p>
                                ))}
                              </div>
                            )}

                            {/* Explicit Score Formula & Audit Log */}
                            {scoreAudit ? (
                              <div className="rounded-xl border border-[#C8E3A6] bg-white p-3 space-y-2 text-[11px]">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-[#1B3B2B]">
                                    {tr('Dampak Skor Kepercayaan', 'Trust Score Impact')}
                                  </span>
                                  <span className="font-mono font-extrabold text-[#1B3B2B] tabular-nums">
                                    {scoreAudit.score_before.toFixed(1)}{' '}
                                    <span
                                      className={
                                        scoreAudit.delta < 0
                                          ? 'text-[#B34232]'
                                          : 'text-[#2D6A4F]'
                                      }
                                    >
                                      ({scoreAudit.delta >= 0 ? '+' : ''}
                                      {scoreAudit.delta.toFixed(2).replace(/0$/, '')})
                                    </span>{' '}
                                    → {scoreAudit.score_after.toFixed(1)} / 5.0
                                  </span>
                                </div>
                                <p className="text-[#5C6F63]">
                                  {tr('Alasan', 'Basis')}:{' '}
                                  <strong className="text-[#1B3B2B]">
                                    {locale === 'en' ? scoreAudit.reason_en : scoreAudit.reason_id}
                                  </strong>
                                </p>
                                <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-[#EEF2EB] pt-1.5 text-[10px] text-[#5C6F63]">
                                  <span>
                                    {tr('Petugas', 'Officer')}: <strong>{scoreAudit.verified_by}</strong>
                                  </span>
                                  <span>
                                    {tr('Pos', 'Post')}: <strong>{scoreAudit.verified_post}</strong>
                                  </span>
                                  <span>
                                    {tr('Waktu', 'Time')}: <strong>{formatDateTimeId(scoreAudit.verified_at)}</strong>
                                  </span>
                                </div>
                                {selectedHistorySession.ranger_note && (
                                  <p className="rounded-lg bg-[#F8F9F5] px-2.5 py-1.5 text-[11px] text-[#1B3B2B]">
                                    <span className="font-bold">{tr('Catatan Petugas', 'Officer Note')}:</span>{' '}
                                    {selectedHistorySession.ranger_note}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="rounded-xl border border-[#DCE3D6] bg-white px-3 py-2 text-[11px] text-[#5C6F63]">
                                {tr(
                                  'Skor akhir & catatan audit akan dikunci setelah Petugas Basecamp memindai QR Code Turun kamu.',
                                  'Final score impact and audit log will lock after the Basecamp Officer scans your Descent QR Code.'
                                )}
                              </p>
                            )}

                            <p className="text-[10px] leading-relaxed text-[#5C6F63]">
                              {tr(
                                'Aturan terbuka: Match (+0.05), Plus-One (+0.15), Selisih/Review (-0.5). Tidak ada denda tunai bebas di aplikasi — semua selisih tercatat transparan untuk evaluasi pos resmi.',
                                'Open scoring rules: Match (+0.05), Plus-One (+0.15), Shortfall/Review (-0.5). No informal cash fines in app — all discrepancies are logged transparently for official post review.'
                              )}
                            </p>
                          </div>

                          {selectedHistorySession.descent_qr_payload && (
                            <PrototypeQrCard
                              title="QR Code Turun"
                              subtitle={`Status: ${selectedHistorySession.final_status}`}
                              payloadJson={selectedHistorySession.descent_qr_payload}
                              digest={selectedHistorySession.descent_qr_digest ?? ''}
                              uniqueCode={selectedHistorySession.descent_code}
                              hikerId={selectedHistorySession.hiker_id ?? hikerUniqueId}
                              downloadFileName={`huluguard-turun-${selectedHistorySession.hiker_id ?? 'qr'}.png`}
                              badgeText={`QR TURUN · ${selectedHistorySession.final_status.toUpperCase()}`}
                              badgeTone={
                                selectedHistorySession.final_status === 'Review'
                                  ? 'alert'
                                  : 'forest'
                              }
                              entryPost={selectedHistorySession.entry_post}
                              exitPost={selectedHistorySession.exit_post}
                            />
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : visibleHistorySessions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-6 text-center space-y-3">
                  <p className="text-sm font-bold text-[#1B3B2B]">Belum ada riwayat pendakian</p>
                  <p className="text-xs text-[#5C6F63]">
                    Mulai dokumentasi sebelum mendaki untuk mendapatkan QR Check-in &amp; melacak sampahmu.
                  </p>
                  <button
                    type="button"
                    onClick={startNewDocumentation}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-2xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5]"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    <span>Buat Check-In Baru</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {visibleHistorySessions.map((session) => {
                    const badge = getStageLabel(session.expedition_stage, session.final_status);
                    return (
                      <button
                        key={session.id}
                        type="button"
                        onClick={() => setSelectedHistoryId(session.id)}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#DCE3D6] bg-white p-3.5 text-left transition hover:border-[#1B3B2B]/40 hover:bg-[#F8F9F5]"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-[#1B3B2B]">
                              {session.mountain_name}
                            </span>
                            {session.is_sample && (
                              <span className="font-mono text-[10px] text-[#8C623D]">
                                · Sampel
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[11px] text-[#5C6F63]">
                            {session.checkin_code ?? session.hiker_id ?? session.group_name} ·{' '}
                            {session.entry_post ?? `Pos ${session.trail_name}`}
                            {session.exit_post && session.exit_post !== session.entry_post
                              ? ` → ${session.exit_post}`
                              : ''}{' '}
                            · {session.expected_waste_list.reduce((s, x) => s + x.quantity, 0)} item
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold ${badge.tone}`}
                            >
                              {badge.text}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] text-[#5C6F63]">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              <span>{formatDateTimeId(session.created_at)}</span>
                            </span>
                          </div>
                        </div>
                        <QrCode className="h-5 w-5 shrink-0 text-[#1B3B2B]/65" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: PENGATURAN ================= */}
          {activeTab === 'pengaturan' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-bold text-[#1B3B2B]">
                    {tr('Pengaturan Akun', 'Account Settings')}
                  </h1>
                  <p className="text-xs text-[#5C6F63]">
                    {tr(
                      'Ubah nama akun, bahasa tampilan, data diri pendaki, dan kelola riwayat',
                      'Update your profile details, display language, and offline storage'
                    )}
                  </p>
                </div>
                <LanguageSwitchButton />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#DCE3D6] bg-white p-3.5">
                <div>
                  <p className="text-xs font-bold text-[#1B3B2B]">
                    {tr('Bahasa Aplikasi', 'App Language')}
                  </p>
                  <p className="text-[11px] text-[#5C6F63]">
                    {locale === 'id'
                      ? 'Bahasa Indonesia aktif — ganti ke Bahasa Inggris kapan saja.'
                      : 'English is active — switch to Bahasa Indonesia anytime.'}
                  </p>
                </div>
                <LanguageSwitchButton />
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onUpdateProfile({
                    display_name: editDisplayName,
                    phone: editPhone,
                    city: editCity,
                    emergency_contact: editEmergencyContact,
                  });
                  setSettingsSavedMsg('Perubahan profil pendaki tersimpan.');
                  setTimeout(() => setSettingsSavedMsg(null), 2500);
                }}
                className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3"
              >
                <p className="text-xs font-bold text-[#1B3B2B]">Identitas &amp; Data Pendaki</p>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    Nama Lengkap / Username
                  </span>
                  <input
                    type="text"
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#5C6F63]">No. HP / WA</span>
                    <input
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="0812..."
                      className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#5C6F63]">Kota Domisili</span>
                    <input
                      type="text"
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      placeholder="Bandung / Jakarta"
                      className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    Kontak Darurat Keluarga
                  </span>
                  <input
                    type="text"
                    value={editEmergencyContact}
                    onChange={(e) => setEditEmergencyContact(e.target.value)}
                    placeholder="Nama & nomor keluarga"
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                {settingsSavedMsg && (
                  <p className="rounded-xl bg-[#E8F0E4] px-3 py-2 text-xs font-semibold text-[#1B3B2B]">
                    {settingsSavedMsg}
                  </p>
                )}

                <button
                  type="submit"
                  className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
                >
                  Simpan Perubahan Profil
                </button>
              </form>

              {/* Kelola Data & Foto Selesai */}
              <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#1B3B2B]">Kelola Foto Pendakian Selesai</p>
                <p className="text-[11px] leading-relaxed text-[#5C6F63]">
                  Hapus lampiran foto dari pendakian yang sudah berstatus Selesai agar ruang perangkat tetap ringan tanpa menghapus catatan riwayat.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    const count = await onClearCompletedPhotos();
                    setSettingsSavedMsg(
                      count > 0
                        ? `Berhasil membersihkan foto pada ${count} pendakian selesai.`
                        : 'Tidak ada foto pendakian selesai yang perlu dibersihkan.'
                    );
                    setTimeout(() => setSettingsSavedMsg(null), 2600);
                  }}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs font-bold text-[#1B3B2B] hover:bg-[#E8F0E4]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Bersihkan Foto Pendakian Selesai</span>
                </button>
              </div>

              {/* Hapus Akun */}
              <div className="rounded-2xl border border-[#B34232]/25 bg-[#FDF1EF]/70 p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#B34232]">Hapus Akun Pendaki</p>
                <p className="text-[11px] text-[#5C6F63]">
                  Menghapus akun akan menghapus profil serta seluruh riwayat pendakian dari perangkat ini.
                </p>
                {!confirmDeleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-[#B34232]/35 bg-white px-3 text-xs font-bold text-[#B34232] hover:bg-[#FDF1EF]"
                  >
                    Hapus Akun Saya
                  </button>
                ) : (
                  <div className="space-y-2 rounded-xl border border-[#B34232]/30 bg-white p-3">
                    <p className="text-[11px] font-bold text-[#B34232]">
                      Konfirmasi penghapusan akun permanen untuk {authSession.email}?
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(false)}
                        className="min-h-[36px] rounded-lg border border-[#DCE3D6] bg-[#F8F9F5] text-xs font-semibold text-[#1B3B2B]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={isDeletingAccount}
                        onClick={async () => {
                          setIsDeletingAccount(true);
                          await onDeleteAccount();
                        }}
                        className="min-h-[36px] rounded-lg bg-[#B34232] text-xs font-bold text-white disabled:opacity-60"
                      >
                        {isDeletingAccount ? 'Menghapus...' : 'Ya, Hapus Akun'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= TAB 4: PROFIL ================= */}
          {activeTab === 'profil' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-bold text-[#1B3B2B]">Profil Pendaki</h1>
                <p className="text-xs text-[#5C6F63]">
                  Satu akun individu lintas seluruh gunung di Indonesia
                </p>
              </div>

              <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1B3B2B] text-base font-bold text-[#C8E3A6]">
                    {authSession.display_name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-[#1B3B2B]">
                      {authSession.display_name}
                    </p>
                    <p className="truncate text-xs text-[#5C6F63]">{authSession.email}</p>
                    {authSession.bio && (
                      <p className="mt-1 text-xs italic text-[#1B3B2B]/85">
                        “{authSession.bio}”
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-[#EEF2EB] pt-3 text-xs sm:grid-cols-3">
                  <div className="rounded-xl bg-[#1B3B2B] p-2.5 text-[#F8F9F5]">
                    <span className="block text-[10px] text-[#C8E3A6]">Rating Pendaki</span>
                    <span className="inline-flex items-center gap-1 font-mono text-sm font-extrabold tabular-nums">
                      <Star className="h-3.5 w-3.5 fill-[#C8E3A6] text-[#C8E3A6]" aria-hidden="true" />
                      <span>{trustSummary.score.toFixed(1)} / 5.0</span>
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#F8F9F5] p-2.5">
                    <span className="block text-[10px] text-[#5C6F63]">ID Pendaki Unik</span>
                    <span className="font-mono font-bold text-[#1B3B2B]">{hikerUniqueId}</span>
                  </div>
                  <div className="col-span-2 rounded-xl bg-[#F8F9F5] p-2.5 sm:col-span-1">
                    <span className="block text-[10px] text-[#5C6F63]">Status Koneksi</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1B3B2B]">
                      {isOnline ? (
                        <Wifi className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <WifiOff className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{isOnline ? 'Online · Aktif' : 'Mode Offline Aman'}</span>
                    </span>
                  </div>
                </div>

                {(authSession.phone || authSession.city) && (
                  <div className="space-y-1 border-t border-[#EEF2EB] pt-2.5 text-xs text-[#5C6F63]">
                    {authSession.phone && (
                      <p>
                        No. HP:{' '}
                        <span className="font-semibold text-[#1B3B2B]">{authSession.phone}</span>
                      </p>
                    )}
                    {authSession.city && (
                      <p>
                        Domisili:{' '}
                        <span className="font-semibold text-[#1B3B2B]">{authSession.city}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Bio / Status Pendaki & Kontak Darurat (Editable & Personal) */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onUpdateProfile({
                    bio: editBio,
                    emergency_contact: editEmergencyContact,
                  });
                  setProfileBioSavedMsg('Bio & kontak darurat pendaki tersimpan.');
                  setTimeout(() => setProfileBioSavedMsg(null), 2400);
                }}
                className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3"
              >
                <div>
                  <p className="text-xs font-bold text-[#1B3B2B]">
                    Bio / Status Singkat Pendaki
                  </p>
                  <p className="text-[11px] text-[#5C6F63]">
                    Tulis kutipan pendakian, gunung favorit, atau kesiapan mendaki bersih
                  </p>
                </div>

                <textarea
                  rows={2}
                  maxLength={180}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Contoh: Bawa turun semua sampah · Favorit jalur Merbabu & Prau"
                  className="w-full resize-none rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] p-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                />

                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Siap mendaki bersih',
                    'Bawa turun 100% sampah',
                    'Relawan Plus-One',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEditBio(preset)}
                      className="rounded-full border border-[#DCE3D6] bg-[#F8F9F5] px-2.5 py-1 text-[10px] font-semibold text-[#1B3B2B] hover:bg-[#E8F0E4]"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>

                <label className="block space-y-1 border-t border-[#EEF2EB] pt-2.5">
                  <span className="text-[11px] font-bold text-[#1B3B2B]">
                    Kontak Darurat Keluarga (Keselamatan Jalur)
                  </span>
                  <input
                    type="text"
                    value={editEmergencyContact}
                    onChange={(e) => setEditEmergencyContact(e.target.value)}
                    placeholder="Contoh: Ibu Rina · 0812-3456-7890"
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                {profileBioSavedMsg && (
                  <p className="rounded-xl bg-[#E8F0E4] px-3 py-2 text-xs font-semibold text-[#1B3B2B]">
                    {profileBioSavedMsg}
                  </p>
                )}

                <button
                  type="submit"
                  className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
                >
                  Simpan Bio &amp; Kontak Darurat
                </button>
              </form>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#B34232]/30 bg-[#FDF1EF] px-4 py-2 text-xs font-bold text-[#B34232]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Keluar dari Sesi Pendaki</span>
              </button>
            </div>
          )}
        </div>

        {/* Fixed 4-Tab Bottom Navigation Bar on Mobile (Community temporarily hidden) */}
        <nav
          aria-label={tr('Navigasi Utama Pendaki', 'Hiker Main Navigation')}
          className="grid grid-cols-4 border-t border-[#E3E7DE] bg-white/95 px-1.5 py-2 pb-safe md:hidden"
        >
          {(
            [
              ['dashboard', tr('Dashboard', 'Dashboard'), LayoutGrid],
              ['riwayat', tr('Riwayat', 'History'), History],
              ['pengaturan', tr('Pengaturan', 'Settings'), Settings],
              ['profil', tr('Profil', 'Profile'), User],
            ] as const
          ).map(([tabKey, label, Icon]) => {
            const isSelected = activeTab === tabKey;
            return (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-semibold transition whitespace-nowrap shrink-0 ${
                  isSelected ? 'text-[#1B3B2B]' : 'text-[#8E9E93] hover:text-[#5C6F63]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${isSelected ? 'stroke-[2.4]' : 'stroke-[1.8]'}`}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
