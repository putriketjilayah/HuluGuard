import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Eye,
  LayoutGrid,
  ListChecks,
  LogOut,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  X,
  ZoomIn,
} from 'lucide-react';
import { LanguageSwitchButton, useAppLocale } from '../i18n/appLocale';
import type {
  CommunityPost,
  CommunityPostTag,
  DescentComparisonRow,
  GroupVerificationSession,
  OfficerTab,
  PrototypeAuthSession,
  PrototypeNotification,
  RangerFinalDecision,
  StewardLeaderboardEntry,
  VerificationStatus,
  WasteCategoryId,
} from '../types/prototype';
import {
  WASTE_CATEGORY_META,
  aggregateManagerDashboardStats,
  buildDetailedShortfallReport,
  buildDiscrepancyHighlights,
  computeHikerTrustScore,
  computeSessionScoreAudit,
  findSessionExactOrFallback,
  getTrustScoreBand,
  mapDecisionToFinalStatus,
  recomputeComparisonRows,
  searchSessionsAutocomplete,
} from '../utils/prototypeDomain';
import { parseHikerQrOrLookupInput } from '../utils/prototypeQr';
import { HuluGuardLogo } from './HuluGuardLogo';
import { OfficerQrScannerModal } from './OfficerQrScannerModal';
import { ZoomablePhotoViewer } from './ZoomablePhotoViewer';

interface OfficerWorkspaceProps {
  authSession: PrototypeAuthSession;
  allSessions: GroupVerificationSession[];
  notifications: PrototypeNotification[];
  communityPosts: CommunityPost[];
  stewardsLeaderboard: StewardLeaderboardEntry[];
  onUpsertSession: (session: GroupVerificationSession) => Promise<void>;
  onFinalizeTrustScore: (
    ownerUid: string | undefined,
    finalStatus: VerificationStatus,
    previousFinalStatus?: VerificationStatus,
    wasAlreadyCleared?: boolean
  ) => Promise<void>;
  onAddNotification: (notif: PrototypeNotification) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onUpdateProfile: (updates: {
    display_name?: string;
    bio?: string;
    post_name?: string;
    notify_discrepancy?: boolean;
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
  onLogout: () => void;
}

type QueueFilter = 'all' | 'naik' | 'turun' | 'selesai';

function formatShortTime(iso: string, locale: 'id' | 'en'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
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

export function OfficerWorkspace({
  authSession,
  allSessions,
  notifications,
  onUpsertSession,
  onFinalizeTrustScore,
  onAddNotification,
  onMarkAllNotificationsRead,
  onUpdateProfile,
  onLogout,
}: OfficerWorkspaceProps) {
  const { locale, tr } = useAppLocale();
  const [activeTab, setActiveTab] = useState<OfficerTab>('beranda');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [officerNoteBySession, setOfficerNoteBySession] = useState<Record<string, string>>({});
  const [editedRowsBySession, setEditedRowsBySession] = useState<
    Record<string, DescentComparisonRow[]>
  >({});
  const [editingVerificationIds, setEditingVerificationIds] = useState<Record<string, boolean>>({});
  const [isUpdating, setIsUpdating] = useState(false);

  // Photo Zoom Modal State
  const [zoomGallery, setZoomGallery] = useState<{
    photos: string[];
    initialIndex: number;
    title: string;
  } | null>(null);

  // Officer Profile & Settings state
  const [editOfficerName, setEditOfficerName] = useState(authSession.display_name);
  const [editOfficerBio, setEditOfficerBio] = useState(authSession.bio ?? '');
  const [editPostName, setEditPostName] = useState(
    authSession.post_name ?? 'Pos Basecamp Cibodas'
  );
  const [editNotifyDiscrepancy, setEditNotifyDiscrepancy] = useState(
    authSession.notify_discrepancy ?? true
  );
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const isRestoringHistoryRef = useRef(false);
  const lastHistoryKeyRef = useRef<string>('');

  useEffect(() => {
    setEditOfficerName(authSession.display_name);
    setEditOfficerBio(authSession.bio ?? '');
    setEditPostName(authSession.post_name ?? 'Pos Basecamp Cibodas');
    setEditNotifyDiscrepancy(authSession.notify_discrepancy ?? true);
  }, [authSession]);

  // Browser back-button (popstate) management
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const initialSnap = {
      hgRole: 'PETUGAS' as const,
      tab: 'beranda' as OfficerTab,
      filter: 'all' as QueueFilter,
      expandedId: null as string | null,
      scanner: false,
      notif: false,
    };
    lastHistoryKeyRef.current = JSON.stringify(initialSnap);
    window.history.replaceState(initialSnap, '');

    const onPopState = (event: PopStateEvent) => {
      const st = event.state as Partial<typeof initialSnap> | null;
      isRestoringHistoryRef.current = true;
      if (st && st.hgRole === 'PETUGAS') {
        const safeTab: OfficerTab = st.tab === 'komunitas' ? 'beranda' : (st.tab ?? 'beranda');
        const nextSnap = {
          hgRole: 'PETUGAS' as const,
          tab: safeTab,
          filter: st.filter ?? 'all',
          expandedId: st.expandedId ?? null,
          scanner: Boolean(st.scanner),
          notif: Boolean(st.notif),
        };
        lastHistoryKeyRef.current = JSON.stringify(nextSnap);
        setActiveTab(nextSnap.tab);
        setQueueFilter(nextSnap.filter);
        setExpandedSessionId(nextSnap.expandedId);
        setShowScannerModal(nextSnap.scanner);
        setShowNotifications(nextSnap.notif);
      } else {
        lastHistoryKeyRef.current = JSON.stringify(initialSnap);
        setShowScannerModal(false);
        setShowNotifications(false);
        setExpandedSessionId(null);
        setActiveTab('beranda');
        setQueueFilter('all');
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
      hgRole: 'PETUGAS' as const,
      tab: activeTab,
      filter: queueFilter,
      expandedId: expandedSessionId,
      scanner: showScannerModal,
      notif: showNotifications,
    };
    const key = JSON.stringify(snap);
    if (key !== lastHistoryKeyRef.current) {
      lastHistoryKeyRef.current = key;
      window.history.pushState(snap, '');
    }
  }, [activeTab, queueFilter, expandedSessionId, showScannerModal, showNotifications]);

  const stats = useMemo(() => aggregateManagerDashboardStats(allSessions), [allSessions]);

  const naikSessions = useMemo(
    () =>
      allSessions.filter(
        (s) =>
          !s.is_sample &&
          s.expedition_stage !== 'CLEARED' &&
          s.expedition_stage !== 'DESCENT_ANALYZED' &&
          !s.descent_analysis
      ),
    [allSessions]
  );

  const awaitingDescentSessions = useMemo(
    () => allSessions.filter((s) => s.expedition_stage === 'DESCENT_ANALYZED'),
    [allSessions]
  );

  const clearedSessions = useMemo(
    () =>
      allSessions.filter(
        (s) => s.expedition_stage === 'CLEARED' || (s.is_sample && s.descent_analysis !== null)
      ),
    [allSessions]
  );

  const baseQueueByFilter = useMemo(() => {
    if (queueFilter === 'naik') return naikSessions;
    if (queueFilter === 'turun') return awaitingDescentSessions;
    if (queueFilter === 'selesai') return clearedSessions;
    return allSessions;
  }, [allSessions, awaitingDescentSessions, clearedSessions, naikSessions, queueFilter]);

  const queueAutocompleteMatches = useMemo(
    () => searchSessionsAutocomplete(allSessions, searchQuery, 6),
    [allSessions, searchQuery]
  );

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return baseQueueByFilter;
    return baseQueueByFilter.filter((s) => {
      const hay = [
        s.checkin_code,
        s.descent_code,
        s.hiker_id,
        s.group_name,
        s.mountain_name,
        s.trail_name,
        s.entry_post,
        s.exit_post,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [baseQueueByFilter, searchQuery]);

  // Compute Trust Score per session dynamically from hiker's history
  const trustBySessionId = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof computeHikerTrustScore> & {
        officerLabel: string;
        badgeClass: string;
      }
    >();
    for (const session of allSessions) {
      const hikerSessions = allSessions.filter((item) => {
        if (session.owner_uid && item.owner_uid === session.owner_uid) return true;
        if (session.hiker_id && item.hiker_id === session.hiker_id) return true;
        if (session.hiker_email && item.hiker_email === session.hiker_email) return true;
        return item.id === session.id;
      });
      const isDemoHiker =
        session.hiker_id === 'HGR-294624' ||
        session.hiker_email === 'pendaki@huluguard.id' ||
        session.is_sample;
      const summary = computeHikerTrustScore(hikerSessions, isDemoHiker);
      const bandInfo = getTrustScoreBand(summary.score, summary.isNewHiker);
      map.set(session.id, {
        ...summary,
        officerLabel: bandInfo.officerLabel,
        badgeClass: bandInfo.badgeClass,
      });
    }
    return map;
  }, [allSessions]);

  const desktopSelectedSession = useMemo(() => {
    if (filteredQueue.length === 0) return null;
    if (expandedSessionId) {
      const found = filteredQueue.find((s) => s.id === expandedSessionId);
      if (found) return found;
    }
    return filteredQueue[0];
  }, [expandedSessionId, filteredQueue]);

  const officerNotifications = useMemo(
    () =>
      notifications.filter((n) => {
        if (n.recipient_role !== 'PETUGAS') return false;
        if (!editNotifyDiscrepancy && n.tone === 'warning') return false;
        return true;
      }),
    [notifications, editNotifyDiscrepancy]
  );

  const unreadCount = officerNotifications.filter((n) => !n.read).length;

  const focusQueueItem = (sessionId: string, filter: QueueFilter = 'all') => {
    setActiveTab('antrean');
    setQueueFilter(filter);
    setSearchQuery('');
    setSearchFocused(false);
    setExpandedSessionId(sessionId);
    setTimeout(() => {
      requestAnimationFrame(() => {
        itemRefs.current[sessionId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      });
    }, 80);
  };

  /**
   * Multi-hike safe QR & Code Lookup:
   * 1) Exact session_id match first (never confuses multiple hikes of the same hiker!)
   * 2) Exact checkin_code / descent_code match
   * 3) Offline QR hydration when hiker created QR without signal
   */
  const handleScanOrLookupQr = (rawValue: string): { ok: boolean; message?: string } => {
    const parsed = parseHikerQrOrLookupInput(rawValue);
    if (!parsed.ok) {
      setScanMessage(parsed.message);
      return { ok: false, message: parsed.message };
    }

    if (parsed.kind === 'CHECKIN') {
      const match = findSessionExactOrFallback({
        sessions: allSessions,
        sessionId: parsed.payload.session_id,
        checkinCode: parsed.payload.checkin_code,
        hikerId: parsed.payload.hiker_id,
        preferStage: 'CHECKIN',
      });

      if (!match) {
        // Hydrate directly from QR payload so offline hikers can still be checked in!
        const now = new Date().toISOString();
        const reconstructed: GroupVerificationSession = {
          id: parsed.payload.session_id,
          hiker_id: parsed.payload.hiker_id,
          group_name: parsed.payload.hiker_name,
          ranger_name: authSession.display_name,
          mountain_id: `qr-${Date.now()}`,
          mountain_name: parsed.payload.mountain_name,
          trail_name: parsed.payload.trail_name,
          entry_post: authSession.post_name ?? `Pos ${parsed.payload.trail_name}`,
          expedition_stage: 'QR_CHECKIN_ISSUED',
          checkin_code: parsed.payload.checkin_code,
          checkin_photo_url: null,
          checkin_photo_urls: [],
          descent_photo_url: null,
          descent_photo_urls: [],
          checkin_analysis: null,
          expected_waste_list: parsed.payload.items_summary.map((it, idx) => ({
            id: `qr-item-${idx}`,
            category: it.category,
            item_label: it.label,
            quantity: it.qty,
            confidence: 1,
            visual_notes: 'Dimuat langsung dari QR Check-in offline pendaki.',
          })),
          excluded_reusable_gear: [],
          checkin_qr_payload: rawValue.trim(),
          checkin_qr_digest: parsed.digest,
          checkin_verified_at: null,
          descent_analysis: null,
          ai_recommended_status: 'Match',
          final_status: 'Match',
          ranger_decision: 'Setujui Match',
          ranger_note: '',
          cleared_at: null,
          is_sample: false,
          created_at: parsed.payload.issued_at || now,
          verified_at: now,
        };
        void onUpsertSession(reconstructed);
        const msg = tr(
          `QR Check-in offline dimuat: ${reconstructed.group_name} (${reconstructed.checkin_code}).`,
          `Offline Check-in QR loaded: ${reconstructed.group_name} (${reconstructed.checkin_code}).`
        );
        setScanMessage(msg);
        setShowScannerModal(false);
        focusQueueItem(reconstructed.id, 'naik');
        return { ok: true, message: msg };
      }

      const msg = tr(
        `QR Check-in ditemukan: ${match.group_name} (${match.checkin_code ?? match.hiker_id ?? ''}).`,
        `Check-in QR matched: ${match.group_name} (${match.checkin_code ?? match.hiker_id ?? ''}).`
      );
      setScanMessage(msg);
      setShowScannerModal(false);
      focusQueueItem(match.id, match.expedition_stage === 'CLEARED' ? 'all' : 'naik');
      return { ok: true, message: msg };
    }

    if (parsed.kind === 'DESCENT') {
      const match = findSessionExactOrFallback({
        sessions: allSessions,
        sessionId: parsed.payload.session_id,
        descentCode: parsed.payload.descent_code,
        hikerId: parsed.payload.hiker_id,
        preferStage: 'DESCENT',
      });

      if (!match) {
        const now = new Date().toISOString();
        const rows: DescentComparisonRow[] = parsed.payload.comparison_summary.map((c) => ({
          category: c.category,
          expected_qty: c.expected,
          descent_detected_qty: c.detected,
          difference: c.diff,
          confidence: 1,
          condition_notes: 'Dimuat dari QR Turun offline pendaki.',
        }));
        const reconstructed: GroupVerificationSession = {
          id: parsed.payload.session_id,
          hiker_id: parsed.payload.hiker_id,
          group_name: parsed.payload.hiker_name,
          ranger_name: authSession.display_name,
          mountain_id: `qr-${Date.now()}`,
          mountain_name: parsed.payload.mountain_name,
          trail_name: parsed.payload.trail_name,
          entry_post: `Pos ${parsed.payload.trail_name}`,
          exit_post: authSession.post_name ?? `Pos ${parsed.payload.trail_name}`,
          expedition_stage: 'DESCENT_ANALYZED',
          descent_code: parsed.payload.descent_code,
          checkin_photo_url: null,
          checkin_photo_urls: [],
          descent_photo_url: null,
          descent_photo_urls: [],
          checkin_analysis: null,
          expected_waste_list: rows
            .filter((r) => r.expected_qty > 0)
            .map((r, idx) => ({
              id: `qr-desc-exp-${idx}`,
              category: r.category,
              item_label: WASTE_CATEGORY_META[r.category].label,
              quantity: r.expected_qty,
              confidence: 1,
              visual_notes: 'Dari QR Turun pendaki.',
            })),
          excluded_reusable_gear: [],
          descent_analysis: {
            engine: 'QR Turun Offline Pendaki',
            analyzed_at: parsed.payload.issued_at || now,
            recommended_status: parsed.payload.recommended_status,
            comparison_rows: rows,
            extra_items_found: [],
            ai_explanation: 'Data perbandingan dimuat langsung dari QR Turun pendaki.',
            lighting_or_damage_flags: [],
          },
          descent_qr_payload: rawValue.trim(),
          descent_qr_digest: parsed.digest,
          ai_recommended_status: parsed.payload.recommended_status,
          final_status: parsed.payload.recommended_status,
          ranger_decision: 'Setujui Match',
          ranger_note: '',
          cleared_at: null,
          is_sample: false,
          created_at: parsed.payload.issued_at || now,
          verified_at: now,
        };
        void onUpsertSession(reconstructed);
        const msg = tr(
          `QR Turun offline dimuat: ${reconstructed.group_name} · Rekomendasi ${parsed.payload.recommended_status}.`,
          `Offline Descent QR loaded: ${reconstructed.group_name} · Suggested ${parsed.payload.recommended_status}.`
        );
        setScanMessage(msg);
        setShowScannerModal(false);
        focusQueueItem(reconstructed.id, 'turun');
        return { ok: true, message: msg };
      }

      const msg = tr(
        `QR Turun ditemukan: ${match.group_name} · Status ${parsed.payload.recommended_status}.`,
        `Descent QR matched: ${match.group_name} · Status ${parsed.payload.recommended_status}.`
      );
      setScanMessage(msg);
      setShowScannerModal(false);
      focusQueueItem(match.id, match.expedition_stage === 'CLEARED' ? 'selesai' : 'turun');
      return { ok: true, message: msg };
    }

    const byCodeOrId = findSessionExactOrFallback({
      sessions: allSessions,
      identifier: parsed.identifier,
    });

    if (!byCodeOrId) {
      const msg = tr(
        `Tidak ada pendaki dengan kode "${parsed.identifier}".`,
        `No hiker session found with code "${parsed.identifier}".`
      );
      setScanMessage(msg);
      return { ok: false, message: msg };
    }
    const msg = tr(`Sesi ${byCodeOrId.group_name} dibuka.`, `Opened session ${byCodeOrId.group_name}.`);
    setScanMessage(msg);
    setShowScannerModal(false);
    const targetFilter: QueueFilter =
      byCodeOrId.expedition_stage === 'CLEARED'
        ? 'selesai'
        : byCodeOrId.expedition_stage === 'DESCENT_ANALYZED'
        ? 'turun'
        : byCodeOrId.is_sample
        ? 'all'
        : 'naik';
    focusQueueItem(byCodeOrId.id, targetFilter);
    return { ok: true, message: msg };
  };

  const handleAdjustDescentRowQty = (
    session: GroupVerificationSession,
    category: WasteCategoryId,
    delta: number
  ) => {
    const baseRows =
      editedRowsBySession[session.id] ?? session.descent_analysis?.comparison_rows ?? [];
    const nextRawRows = baseRows.map((row) =>
      row.category === category
        ? { ...row, descent_detected_qty: Math.max(0, row.descent_detected_qty + delta) }
        : row
    );
    const recomputed = recomputeComparisonRows({
      expectedList: session.expected_waste_list,
      existingRows: nextRawRows,
      extraItems: session.descent_analysis?.extra_items_found,
    });
    setEditedRowsBySession((prev) => ({
      ...prev,
      [session.id]: recomputed.rows,
    }));
  };

  const handleVerifyCheckinBarangSesuai = async (session: GroupVerificationSession) => {
    setIsUpdating(true);
    try {
      const now = new Date().toISOString();
      await onUpsertSession({
        ...session,
        ranger_name: authSession.display_name,
        entry_post: session.entry_post ?? authSession.post_name ?? `Pos ${session.trail_name}`,
        expedition_stage: 'ACTIVE_HIKING',
        checkin_verified_at: now,
        verified_at: now,
      });
      await onAddNotification({
        id: `notif-checkin-ok-${session.id}-${Date.now()}`,
        recipient_role: 'PENDAKI',
        recipient_email: session.hiker_email,
        recipient_hiker_id: session.hiker_id,
        session_id: session.id,
        title: `Check-in Diverifikasi · ${session.mountain_name}`,
        message: `Petugas ${authSession.display_name} (${authSession.post_name ?? 'Pos Basecamp'}) memverifikasi barang bawaanmu. Status: Terverifikasi Naik / Sedang Mendaki.`,
        tone: 'success',
        read: false,
        created_at: now,
      });
      setScanMessage(
        tr(
          `Tersubmit! Check-in ${session.checkin_code ?? session.group_name} terverifikasi.`,
          `Submitted! Check-in ${session.checkin_code ?? session.group_name} verified.`
        )
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleFinalizeDescentDecision = async (
    session: GroupVerificationSession,
    decision: RangerFinalDecision
  ) => {
    setIsUpdating(true);
    try {
      const now = new Date().toISOString();
      const finalStatus: VerificationStatus = mapDecisionToFinalStatus(decision);
      const wasAlreadyCleared = session.expedition_stage === 'CLEARED';
      const previousFinalStatus = wasAlreadyCleared ? session.final_status : undefined;

      const editedRows = editedRowsBySession[session.id];
      let updatedDescentAnalysis = session.descent_analysis;
      if (editedRows && session.descent_analysis) {
        const recomputed = recomputeComparisonRows({
          expectedList: session.expected_waste_list,
          existingRows: editedRows,
          extraItems: session.descent_analysis.extra_items_found,
        });
        updatedDescentAnalysis = {
          ...session.descent_analysis,
          comparison_rows: recomputed.rows,
          recommended_status: recomputed.suggestedStatus,
        };
      }

      const workingSession: GroupVerificationSession = {
        ...session,
        descent_analysis: updatedDescentAnalysis,
      };
      const shortfallReport = buildDetailedShortfallReport(workingSession);
      const customNote = (officerNoteBySession[session.id] ?? '').trim();
      const resolvedExitPost =
        authSession.post_name || session.exit_post || session.entry_post || `Pos ${session.trail_name}`;

      const hikerSessions = allSessions.filter((item) => {
        if (session.owner_uid && item.owner_uid === session.owner_uid) return true;
        if (session.hiker_id && item.hiker_id === session.hiker_id) return true;
        if (session.hiker_email && item.hiker_email === session.hiker_email) return true;
        return item.id === session.id;
      });
      const isDemoHiker =
        session.hiker_id === 'HGR-294624' ||
        session.hiker_email === 'pendaki@huluguard.id' ||
        session.is_sample;

      const scoreAudit = computeSessionScoreAudit({
        allHikerSessions: hikerSessions,
        targetSession: workingSession,
        decision,
        verifierName: authSession.display_name,
        verifierPost: resolvedExitPost,
        verifiedAt: now,
        isDemo: isDemoHiker,
      });

      const resolvedNote =
        customNote ||
        (finalStatus === 'Review' && shortfallReport.hasShortfall
          ? shortfallReport.suggestedOfficerNoteId
          : `Keputusan Petugas (${authSession.display_name} · ${resolvedExitPost}): ${decision}.`);

      await onUpsertSession({
        ...workingSession,
        ranger_name: authSession.display_name,
        exit_post: resolvedExitPost,
        expedition_stage: 'CLEARED',
        ai_recommended_status:
          updatedDescentAnalysis?.recommended_status ?? session.ai_recommended_status,
        final_status: finalStatus,
        ranger_decision: decision,
        ranger_note: resolvedNote,
        score_audit: scoreAudit,
        cleared_at: now,
        verified_at: now,
      });

      if (!session.is_sample) {
        await onFinalizeTrustScore(
          session.owner_uid,
          finalStatus,
          previousFinalStatus,
          wasAlreadyCleared
        );
      }

      await onAddNotification({
        id: `notif-descent-final-${session.id}-${Date.now()}`,
        recipient_role: 'PENDAKI',
        recipient_email: session.hiker_email,
        recipient_hiker_id: session.hiker_id,
        session_id: session.id,
        title:
          finalStatus === 'Review'
            ? `Tindak Lanjut Sampah · ${session.mountain_name}`
            : finalStatus === 'Plus-One'
            ? `Reward Plus-One Diterima · ${session.mountain_name}`
            : `Pendakian Selesai · ${session.mountain_name}`,
        message: `${resolvedNote} (Skor: ${scoreAudit.score_before.toFixed(1)} → ${scoreAudit.score_after.toFixed(1)}).`,
        tone: finalStatus === 'Review' ? 'warning' : 'success',
        read: false,
        created_at: now,
      });

      setEditingVerificationIds((prev) => ({ ...prev, [session.id]: false }));
      setEditedRowsBySession((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setScanMessage(
        tr(
          `Verifikasi tersubmit (${decision}). Skor pendaki tercatat: ${scoreAudit.score_before.toFixed(1)} → ${scoreAudit.score_after.toFixed(1)}.`,
          `Verification submitted (${decision}). Score recorded: ${scoreAudit.score_before.toFixed(1)} → ${scoreAudit.score_after.toFixed(1)}.`
        )
      );
      if (queueFilter === 'turun') {
        focusQueueItem(session.id, 'selesai');
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const renderSessionReviewDetails = (
    session: GroupVerificationSession,
    isSplitWorkspace: boolean
  ) => {
    const checkinPhotos = getSessionCheckinPhotos(session);
    const descentPhotos = getSessionDescentPhotos(session);
    const isSubmittedCleared = session.expedition_stage === 'CLEARED';
    const isEditingThis = Boolean(editingVerificationIds[session.id]);
    const canModifyRows = !isSubmittedCleared || isEditingThis;

    const activeRows =
      editedRowsBySession[session.id] ?? session.descent_analysis?.comparison_rows ?? [];
    const recomputedLive = session.descent_analysis
      ? recomputeComparisonRows({
          expectedList: session.expected_waste_list,
          existingRows: activeRows,
          extraItems: session.descent_analysis.extra_items_found,
        })
      : null;

    const workingSession: GroupVerificationSession =
      session.descent_analysis && recomputedLive
        ? {
            ...session,
            descent_analysis: {
              ...session.descent_analysis,
              comparison_rows: recomputedLive.rows,
              recommended_status: recomputedLive.suggestedStatus,
            },
          }
        : session;

    const highlights = workingSession.descent_analysis
      ? buildDiscrepancyHighlights({
          recommendedStatus: workingSession.descent_analysis.recommended_status,
          comparisonRows: workingSession.descent_analysis.comparison_rows,
          extraItems: workingSession.descent_analysis.extra_items_found,
        })
      : null;
    const shortfallReport = buildDetailedShortfallReport(workingSession);
    const trustInfo = trustBySessionId.get(session.id);

    return (
      <div className="space-y-4">
        {/* Trust Score Banner + Cross-Trail Route */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE3D6] bg-white p-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#5C6F63]">
              <MapPin className="h-3.5 w-3.5 text-[#1B3B2B]" aria-hidden="true" />
              <span className="font-bold text-[#1B3B2B]">{session.mountain_name}</span>
              <span aria-hidden="true">·</span>
              <span>{session.entry_post ?? `Pos ${session.trail_name}`}</span>
              {session.exit_post && (
                <>
                  <ArrowRight className="h-3 w-3 text-[#1B3B2B]" aria-hidden="true" />
                  <span className="font-bold text-[#1B3B2B]">{session.exit_post}</span>
                </>
              )}
            </div>
            <h2 className="text-base font-bold text-[#1B3B2B] break-words">{session.group_name}</h2>
          </div>

          {trustInfo && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${trustInfo.badgeClass}`}
            >
              {trustInfo.band === 'priority' ? (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : trustInfo.band === 'attention' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Star className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
              )}
              <span className="font-mono tabular-nums">{trustInfo.score.toFixed(1)}</span>
              <span>· {trustInfo.officerLabel}</span>
            </div>
          )}
        </div>

        {/* Codes & Hiker ID */}
        <div className="flex flex-wrap gap-2 text-[11px]">
          {session.hiker_id && (
            <span className="rounded-lg border border-[#DCE3D6] bg-white px-2.5 py-1 font-mono font-bold text-[#1B3B2B]">
              ID: {session.hiker_id}
            </span>
          )}
          {session.checkin_code && (
            <span className="rounded-lg border border-[#DCE3D6] bg-white px-2.5 py-1 font-mono font-bold text-[#1B3B2B]">
              {tr('Naik', 'Ascent')}: {session.checkin_code}
            </span>
          )}
          {session.descent_code && (
            <span className="rounded-lg border border-[#DCE3D6] bg-white px-2.5 py-1 font-mono font-bold text-[#1B3B2B]">
              {tr('Turun', 'Descent')}: {session.descent_code}
            </span>
          )}
        </div>

        {/* Side-by-Side Foto Naik vs Foto Turun with Zoom In / Zoom Out Trigger */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-2">
              <p className="truncate text-[11px] font-bold text-[#1B3B2B]">
                {tr('Foto Naik', 'Check-in Photos')} ({checkinPhotos.length})
              </p>
              {checkinPhotos.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setZoomGallery({
                      photos: checkinPhotos,
                      initialIndex: 0,
                      title: `${tr('Foto Naik', 'Check-in Photos')} · ${session.group_name}`,
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1B3B2B] px-2 py-1 text-[10px] font-bold text-[#C8E3A6] hover:bg-[#142D20]"
                >
                  <ZoomIn className="h-3 w-3" aria-hidden="true" />
                  <span>{tr('Zoom', 'Zoom')}</span>
                </button>
              )}
            </div>
            {checkinPhotos.length > 0 ? (
              <div
                className={`grid gap-1.5 p-2 ${
                  checkinPhotos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {checkinPhotos.map((url, idx) => (
                  <button
                    key={`${idx}-${url.slice(0, 20)}`}
                    type="button"
                    onClick={() =>
                      setZoomGallery({
                        photos: checkinPhotos,
                        initialIndex: idx,
                        title: `${tr('Foto Naik', 'Check-in Photos')} · ${session.group_name}`,
                      })
                    }
                    className="group relative overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1B3B2B]"
                  >
                    <img
                      src={url}
                      alt={`Foto check-in ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className={`w-full rounded-xl object-cover transition group-hover:scale-[1.02] ${
                        isSplitWorkspace ? 'h-52' : 'h-36'
                      }`}
                    />
                    <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-lg bg-[#0F2419]/80 px-2 py-0.5 text-[10px] font-bold text-[#C8E3A6]">
                      <ZoomIn className="h-3 w-3" aria-hidden="true" />
                      <span>{tr('Perbesar', 'Zoom')}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div
                className={`flex flex-col items-center justify-center gap-1 p-4 text-center text-[11px] text-[#5C6F63] ${
                  isSplitWorkspace ? 'h-52' : 'h-36'
                }`}
              >
                <Eye className="h-5 w-5 opacity-60" aria-hidden="true" />
                <span>{tr('Tidak ada lampiran foto check-in', 'No check-in photos attached')}</span>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-2">
              <p className="truncate text-[11px] font-bold text-[#1B3B2B]">
                {tr('Foto Turun', 'Descent Photos')} ({descentPhotos.length})
              </p>
              {descentPhotos.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setZoomGallery({
                      photos: descentPhotos,
                      initialIndex: 0,
                      title: `${tr('Foto Turun', 'Descent Photos')} · ${session.group_name}`,
                    })
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1B3B2B] px-2 py-1 text-[10px] font-bold text-[#C8E3A6] hover:bg-[#142D20]"
                >
                  <ZoomIn className="h-3 w-3" aria-hidden="true" />
                  <span>{tr('Zoom', 'Zoom')}</span>
                </button>
              )}
            </div>
            {descentPhotos.length > 0 ? (
              <div
                className={`grid gap-1.5 p-2 ${
                  descentPhotos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {descentPhotos.map((url, idx) => (
                  <button
                    key={`${idx}-${url.slice(0, 20)}`}
                    type="button"
                    onClick={() =>
                      setZoomGallery({
                        photos: descentPhotos,
                        initialIndex: idx,
                        title: `${tr('Foto Turun', 'Descent Photos')} · ${session.group_name}`,
                      })
                    }
                    className="group relative overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1B3B2B]"
                  >
                    <img
                      src={url}
                      alt={`Foto turun ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className={`w-full rounded-xl object-cover transition group-hover:scale-[1.02] ${
                        isSplitWorkspace ? 'h-52' : 'h-36'
                      }`}
                    />
                    <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-lg bg-[#0F2419]/80 px-2 py-0.5 text-[10px] font-bold text-[#C8E3A6]">
                      <ZoomIn className="h-3 w-3" aria-hidden="true" />
                      <span>{tr('Perbesar', 'Zoom')}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div
                className={`flex flex-col items-center justify-center gap-1 p-4 text-center text-[11px] text-[#5C6F63] ${
                  isSplitWorkspace ? 'h-52' : 'h-36'
                }`}
              >
                <Eye className="h-5 w-5 opacity-60" aria-hidden="true" />
                <span>{tr('Belum ada foto sampah turun', 'No descent photos yet')}</span>
              </div>
            )}
          </div>
        </div>

        {/* Target Waste Items List */}
        <div className="divide-y divide-[#EEF2EB] rounded-2xl border border-[#DCE3D6] bg-white">
          <div className="bg-[#F8F9F5] px-3.5 py-2 text-[11px] font-bold text-[#1B3B2B]">
            {tr(
              `Daftar Target Barang Sampah Check-In (${session.expected_waste_list.length} jenis)`,
              `Check-in Target Waste List (${session.expected_waste_list.length} types)`
            )}
          </div>
          {session.expected_waste_list.map((w) => (
            <div key={w.id} className="flex items-center justify-between px-3.5 py-2 text-xs">
              <span className="font-medium text-[#1B3B2B]">
                {w.item_label}{' '}
                <span className="text-[10px] text-[#5C6F63]">
                  ({WASTE_CATEGORY_META[w.category].shortLabel})
                </span>
              </span>
              <span className="font-mono font-bold tabular-nums">×{w.quantity}</span>
            </div>
          ))}
        </div>

        {/* Check-in Verification Button (for Naik stage) */}
        {!session.is_sample && !session.descent_analysis && (
          <div className="space-y-2">
            {session.checkin_verified_at ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] px-3.5 py-3 text-xs text-[#1B3B2B]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B3B2B]" aria-hidden="true" />
                  <div>
                    <p className="font-bold">
                      {tr(
                        'Tersubmit · Check-in Terverifikasi ✓',
                        'Submitted · Check-in Verified ✓'
                      )}
                    </p>
                    <p className="text-[11px] text-[#5C6F63]">
                      {session.ranger_name} · {session.entry_post ?? `Pos ${session.trail_name}`} ·{' '}
                      {formatShortTime(session.checkin_verified_at, locale)}
                    </p>
                  </div>
                </div>
                <span className="rounded-lg bg-[#1B3B2B] px-2.5 py-1 text-[10px] font-bold text-[#C8E3A6]">
                  {tr('AKTIF MENDAKI', 'ACTIVE HIKE')}
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => void handleVerifyCheckinBarangSesuai(session)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B3B2B] px-4 py-2 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{tr('Verifikasi Barang Sesuai (ACC Naik)', 'Approve Check-in Items')}</span>
              </button>
            )}
          </div>
        )}

        {/* Descent Comparison, Automatic Discrepancy List, Anti-Pungli Rules, & Decision Controls */}
        {workingSession.descent_analysis && highlights && (
          <>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                highlights.hasShortfall
                  ? 'border-[#B34232]/25 bg-[#FDF1EF] text-[#B34232]'
                  : 'border-[#C8E3A6] bg-[#E8F0E4] text-[#1B3B2B]'
              }`}
            >
              <span className="font-bold">
                {tr('Rekomendasi Sistem', 'System Recommendation')}:{' '}
                {workingSession.descent_analysis.recommended_status}
              </span>
              <span className="font-mono font-bold">{highlights.headline}</span>
            </div>

            {/* Automatic Missing-Item Discrepancy Breakdown */}
            {shortfallReport.hasShortfall && (
              <div className="space-y-2 rounded-2xl border border-[#B34232]/30 bg-[#FDF1EF] p-3.5 text-xs text-[#1B3B2B]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 font-bold text-[#B34232]">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {tr(
                        `Daftar Selisih Sampah Otomatis (-${shortfallReport.totalShortfall} item belum turun)`,
                        `Automatic Missing Items List (-${shortfallReport.totalShortfall} unreturned)`
                      )}
                    </span>
                  </p>
                  {canModifyRows && (
                    <button
                      type="button"
                      onClick={() =>
                        setOfficerNoteBySession((prev) => ({
                          ...prev,
                          [session.id]:
                            locale === 'en'
                              ? shortfallReport.suggestedOfficerNoteEn
                              : shortfallReport.suggestedOfficerNoteId,
                        }))
                      }
                      className="rounded-lg border border-[#B34232]/30 bg-white px-2.5 py-1 text-[10px] font-bold text-[#B34232] hover:bg-[#FADFD9]"
                    >
                      {tr('Salin ke Catatan Audit', 'Insert into Audit Note')}
                    </button>
                  )}
                </div>

                <ul className="space-y-1.5">
                  {shortfallReport.missingCategories.map((miss) => (
                    <li
                      key={miss.category}
                      className="rounded-xl border border-[#B34232]/20 bg-white px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#1B3B2B]">{miss.categoryLabel}</span>
                        <span className="font-mono text-xs font-extrabold text-[#B34232]">
                          {tr('Kurang', 'Short')} {miss.shortfallQty} ({miss.descentQty}/
                          {miss.expectedQty})
                        </span>
                      </div>
                      {miss.affectedItemLabels.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-[#5C6F63]">
                          {tr('Item naik terkait', 'Related check-in items')}:{' '}
                          {miss.affectedItemLabels.join(', ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Comparison Table (Editable inline by Officer when verifying/editing) */}
            <div className="overflow-x-auto rounded-2xl border border-[#DCE3D6] bg-white">
              <div className="flex items-center justify-between border-b border-[#DCE3D6] bg-[#F8F9F5] px-3 py-2">
                <span className="text-[11px] font-bold text-[#1B3B2B]">
                  {tr('Perbandingan Barang Naik vs Turun', 'Ascent vs Descent Comparison')}
                </span>
                {canModifyRows && (
                  <span className="text-[10px] font-medium text-[#5C6F63]">
                    {tr('Gunakan +/- untuk koreksi hitung fisik', 'Use +/- for physical count adjustment')}
                  </span>
                )}
              </div>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE3D6] bg-[#E8F0E4]/70">
                    <th className="px-3 py-2 font-semibold">{tr('Kategori', 'Category')}</th>
                    <th className="px-2 py-2 text-right font-semibold">{tr('Naik', 'Ascent')}</th>
                    <th className="px-2 py-2 text-center font-semibold">{tr('Turun', 'Descent')}</th>
                    <th className="px-3 py-2 text-right font-semibold">{tr('Selisih', 'Diff')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EB]">
                  {workingSession.descent_analysis.comparison_rows.map((row) => (
                    <tr key={row.category}>
                      <td className="px-3 py-2 font-medium text-[#1B3B2B]">
                        {WASTE_CATEGORY_META[row.category].label}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {row.expected_qty}
                      </td>
                      <td className="px-2 py-2">
                        {canModifyRows ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Kurangi turun ${WASTE_CATEGORY_META[row.category].label}`}
                              onClick={() => handleAdjustDescentRowQty(session, row.category, -1)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#DCE3D6] bg-[#F8F9F5] text-[#1B3B2B] hover:bg-[#E8F0E4]"
                            >
                              <Minus className="h-3 w-3" aria-hidden="true" />
                            </button>
                            <span className="w-6 text-center font-mono font-bold tabular-nums">
                              {row.descent_detected_qty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Tambah turun ${WASTE_CATEGORY_META[row.category].label}`}
                              onClick={() => handleAdjustDescentRowQty(session, row.category, 1)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#DCE3D6] bg-[#F8F9F5] text-[#1B3B2B] hover:bg-[#E8F0E4]"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="text-center font-mono tabular-nums">
                            {row.descent_detected_qty}
                          </div>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${
                          row.difference < 0
                            ? 'text-[#B34232]'
                            : row.difference > 0
                            ? 'text-[#8C623D]'
                            : 'text-[#1B3B2B]'
                        }`}
                      >
                        {row.difference > 0 ? `+${row.difference}` : row.difference}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Open Scoring Policy & Anti-Pungli Transparency Panel */}
            <div className="rounded-2xl border border-[#DCE3D6] bg-[#F8F9F5] p-3 text-[11px] text-[#5C6F63] space-y-1.5">
              <p className="flex items-center gap-1.5 font-bold text-[#1B3B2B]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1B3B2B]" aria-hidden="true" />
                <span>
                  {tr(
                    'Aturan Penilaian Terbuka & Transparansi Anti-Pungli',
                    'Open Scoring Rules & Anti-Extortion Safeguard'
                  )}
                </span>
              </p>
              <div className="flex flex-wrap gap-1.5 font-mono text-[10px] font-bold">
                <span className="rounded-md bg-[#E8F0E4] px-2 py-0.5 text-[#1B3B2B]">
                  Match: +0.05
                </span>
                <span className="rounded-md bg-[#C8E3A6] px-2 py-0.5 text-[#1B3B2B]">
                  Plus-One: +0.15
                </span>
                <span className="rounded-md bg-[#FDF1EF] px-2 py-0.5 text-[#B34232]">
                  Review: -0.50
                </span>
              </div>
              <p className="leading-relaxed">
                {tr(
                  'Tidak ada denda tunai bebas di aplikasi. Setiap selisih dicatat transparan ke status tinjauan & skor teraudit lengkap dengan nama petugas, pos basecamp, dan waktu verifikasi.',
                  'No arbitrary cash fines in the app. Every shortfall is logged transparently to audited Review status & trust score with officer name, basecamp post, and timestamp.'
                )}
              </p>
            </div>

            {/* Submitted Indicator vs Active Verification Action Buttons */}
            <div className="space-y-2.5 pt-1">
              {isSubmittedCleared && !isEditingThis ? (
                <div className="space-y-3 rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4]/85 p-3.5 text-xs text-[#1B3B2B]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1B3B2B]" aria-hidden="true" />
                      <div>
                        <p className="font-bold">
                          {tr(
                            'Tersubmit · Verifikasi Turun Selesai ✓',
                            'Submitted · Descent Verification Saved ✓'
                          )}
                        </p>
                        <p className="text-[11px] text-[#5C6F63]">
                          {session.ranger_decision}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                        session.final_status === 'Review'
                          ? 'bg-[#B34232] text-white'
                          : 'bg-[#1B3B2B] text-[#C8E3A6]'
                      }`}
                    >
                      {session.final_status}
                    </span>
                  </div>

                  {session.score_audit && (
                    <div className="rounded-xl border border-[#DCE3D6] bg-white p-2.5 space-y-1 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#5C6F63]">
                          {tr('Dampak Skor Kepercayaan', 'Trust Score Impact')}
                        </span>
                        <span className="font-mono font-extrabold text-[#1B3B2B] tabular-nums">
                          {session.score_audit.score_before.toFixed(1)}{' '}
                          <span
                            className={
                              session.score_audit.delta < 0 ? 'text-[#B34232]' : 'text-[#1B3B2B]'
                            }
                          >
                            ({session.score_audit.delta > 0 ? '+' : ''}
                            {session.score_audit.delta.toFixed(2)})
                          </span>{' '}
                          → {session.score_audit.score_after.toFixed(1)}
                        </span>
                      </div>
                      <p className="text-[#5C6F63]">
                        {locale === 'en'
                          ? session.score_audit.reason_en
                          : session.score_audit.reason_id}
                      </p>
                      <p className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#5C6F63]">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {session.score_audit.verified_by} · {session.score_audit.verified_post} ·{' '}
                          {formatShortTime(session.score_audit.verified_at, locale)}
                        </span>
                      </p>
                    </div>
                  )}

                  {session.ranger_note && (
                    <p className="rounded-xl border border-[#DCE3D6] bg-white px-3 py-2 text-[11px] text-[#1B3B2B]">
                      <span className="font-bold">{tr('Catatan Audit:', 'Audit Note:')}</span>{' '}
                      {session.ranger_note}
                    </p>
                  )}

                  {!session.is_sample && (
                    <button
                      type="button"
                      onClick={() => {
                        setOfficerNoteBySession((prev) => ({
                          ...prev,
                          [session.id]: session.ranger_note || '',
                        }));
                        setEditingVerificationIds((prev) => ({ ...prev, [session.id]: true }));
                      }}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#1B3B2B]/25 bg-white px-3 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#F8F9F5]"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tr('Edit Verifikasi', 'Edit Verification')}</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {isEditingThis && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#8C623D]/30 bg-[#F8F2EC] px-3 py-2 text-xs text-[#8C623D]">
                      <span className="font-bold">
                        {tr(
                          'Mode Edit Verifikasi Aktif — Koreksi jumlah atau catatan lalu kirim ulang.',
                          'Editing Verification — Adjust counts or notes and resubmit.'
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVerificationIds((prev) => ({ ...prev, [session.id]: false }));
                          setEditedRowsBySession((prev) => {
                            const next = { ...prev };
                            delete next[session.id];
                            return next;
                          });
                        }}
                        className="shrink-0 font-bold underline"
                      >
                        {tr('Batal', 'Cancel')}
                      </button>
                    </div>
                  )}

                  <textarea
                    rows={2}
                    value={officerNoteBySession[session.id] ?? ''}
                    onChange={(e) =>
                      setOfficerNoteBySession((prev) => ({
                        ...prev,
                        [session.id]: e.target.value,
                      }))
                    }
                    placeholder={tr(
                      'Catatan audit petugas (mis. keterangan item kurang / sampah ekstra jalur)...',
                      'Officer audit note (e.g. missing item details or extra trail waste)...'
                    )}
                    className="w-full resize-none rounded-xl border border-[#DCE3D6] bg-white px-3 py-2 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none"
                  />

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleFinalizeDescentDecision(session, 'Setujui Match');
                      }}
                      className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 py-2 text-xs font-bold text-[#F8F9F5] transition hover:bg-[#142D20] active:scale-[0.98] disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr('Setujui Match', 'Approve Match')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleFinalizeDescentDecision(
                          session,
                          'Verifikasi Reward Plus-One'
                        );
                      }}
                      className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl bg-[#C8E3A6] px-3 py-2 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F] active:scale-[0.98] disabled:opacity-60"
                    >
                      <Award className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr('Verifikasi Plus-One', 'Verify Plus-One')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleFinalizeDescentDecision(
                          session,
                          'Catat Kekurangan / Tindak Lanjut'
                        );
                      }}
                      className="inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl border border-[#B34232]/35 bg-[#FDF1EF] px-3 py-2 text-xs font-bold text-[#B34232] transition hover:bg-[#FADFD9] active:scale-[0.98] disabled:opacity-60"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{tr('Catat Selisih / Review', 'Log Shortfall / Review')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-[#EDF1EA] md:px-4 md:py-5">
      {zoomGallery && (
        <ZoomablePhotoViewer
          photos={zoomGallery.photos}
          initialIndex={zoomGallery.initialIndex}
          title={zoomGallery.title}
          onClose={() => setZoomGallery(null)}
        />
      )}

      {showScannerModal && (
        <OfficerQrScannerModal
          pendingSessions={allSessions.filter((s) => !s.is_sample)}
          onClose={() => setShowScannerModal(false)}
          onOpenActiveList={() => {
            setShowScannerModal(false);
            setQueueFilter('naik');
            setActiveTab('antrean');
          }}
          onDetectedInput={(raw) => handleScanOrLookupQr(raw)}
        />
      )}

      <div className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col justify-between bg-[#F8F9F5] md:min-h-[840px] md:overflow-hidden md:rounded-3xl md:border md:border-[#DCE3D6] md:shadow-sm">
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {/* Header Top with Official HuluGuard Logo, 4-Tab Nav (Komunitas Hidden), & ID/EN Switch */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E7DE] pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <HuluGuardLogo size="sm" />
              <div className="hidden min-w-0 border-l border-[#DCE3D6] pl-3 sm:block">
                <p className="truncate text-xs font-bold text-[#1B3B2B]">
                  {tr('Portal Petugas', 'Officer Portal')} · {authSession.display_name}
                </p>
                <p className="truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5C6F63]">
                  {authSession.post_name ?? 'Pos Basecamp'}
                </p>
              </div>
            </div>

            {/* Desktop/Tablet Top Nav (4 Tabs — Community hidden) */}
            <nav aria-label="Navigasi Portal Petugas" className="hidden items-center gap-1 md:flex">
              {(
                [
                  ['beranda', tr('Beranda', 'Home'), LayoutGrid],
                  ['antrean', tr('Antrean', 'Queue'), ListChecks],
                  ['summary', tr('Ringkasan', 'Summary'), BarChart3],
                  ['profil', tr('Profil', 'Profile'), UserCheck],
                ] as const
              ).map(([tabKey, label, Icon]) => {
                const isSelected = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                      isSelected
                        ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                        : 'text-[#5C6F63] hover:bg-[#E8F0E4] hover:text-[#1B3B2B]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              <LanguageSwitchButton compact />
              <button
                type="button"
                onClick={() => setShowNotifications((p) => !p)}
                aria-label={tr('Notifikasi Petugas', 'Officer Notifications')}
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE3D6] bg-white text-[#1B3B2B] hover:bg-[#E8F0E4]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-[#B34232] ring-2 ring-white" />
                )}
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label={tr('Keluar', 'Sign Out')}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs font-semibold text-[#B34232] hover:bg-[#FDF1EF] whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{tr('Keluar', 'Sign Out')}</span>
              </button>
            </div>
          </header>

          {/* Officer Notifications Drawer */}
          {showNotifications && (
            <section className="space-y-2.5 rounded-2xl border border-[#DCE3D6] bg-white p-3.5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#EEF2EB] pb-2">
                <p className="text-xs font-bold text-[#1B3B2B]">
                  {tr('Peringatan & Notifikasi Pos', 'Basecamp Alerts')} ({officerNotifications.length})
                </p>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void onMarkAllNotificationsRead()}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1B3B2B] hover:underline"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>{tr('Tandai dibaca', 'Mark read')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNotifications(false)}
                    className="text-[#5C6F63]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              {officerNotifications.length === 0 ? (
                <p className="py-2 text-center text-xs text-[#5C6F63]">
                  {tr(
                    'Tidak ada peringatan selisih atau notifikasi baru.',
                    'No discrepancy alerts or new notifications.'
                  )}
                </p>
              ) : (
                <div className="max-h-48 space-y-2 overflow-y-auto">
                  {officerNotifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setShowNotifications(false);
                        if (n.session_id) focusQueueItem(n.session_id, 'turun');
                      }}
                      className="w-full rounded-xl border border-[#B34232]/25 bg-[#FDF1EF]/70 p-2.5 text-left"
                    >
                      <p className="text-xs font-bold text-[#1B3B2B]">{n.title}</p>
                      <p className="mt-0.5 text-[11px] text-[#5C6F63]">{n.message}</p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {scanMessage && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] px-3.5 py-2.5 text-xs font-medium text-[#1B3B2B]">
              <span>{scanMessage}</span>
              <button
                type="button"
                onClick={() => setScanMessage(null)}
                className="text-[#5C6F63] hover:text-[#1B3B2B]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* ================= TAB 1: BERANDA PETUGAS ================= */}
          {activeTab === 'beranda' && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-[#1B3B2B] p-5 text-[#F8F9F5] sm:p-6">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#C8E3A6] px-3 py-1 text-[11px] font-bold text-[#1B3B2B]">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{authSession.post_name ?? 'Pos Basecamp Cibodas'}</span>
                </span>
                <h1 className="mt-3 text-xl font-extrabold tracking-tight sm:text-2xl break-words">
                  {tr(`Halo, ${authSession.display_name}.`, `Hello, ${authSession.display_name}.`)}
                </h1>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#C8E3A6]/85 sm:text-sm">
                  {tr(
                    'Pantau pendaki aktif lintas jalur, pindai QR check-in/turun, dan audit foto sampah sebelum-sesudah secara transparan di basecamp.',
                    'Monitor cross-trail hikers, scan Check-in/Descent QR passes, and audit before-after waste photos transparently at basecamp.'
                  )}
                </p>

                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:max-w-2xl">
                  <button
                    type="button"
                    onClick={() => setShowScannerModal(true)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#C8E3A6] px-4 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F]"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    <span>{tr('Scan QR / Cari Kode Pendaki', 'Scan QR / Search Hiker Code')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQueueFilter('all');
                      setActiveTab('antrean');
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#C8E3A6]/40 bg-[#163124] px-4 text-xs font-bold text-[#F8F9F5] transition hover:bg-[#1E4432]"
                  >
                    <ListChecks className="h-4 w-4 text-[#C8E3A6]" aria-hidden="true" />
                    <span>{tr('Buka Antrean Verifikasi', 'Open Verification Queue')}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('naik');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#DCE3D6] bg-white p-4 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-xs font-medium text-[#5C6F63]">
                    {tr('Pendaki Naik', 'Ascending Hikers')}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {naikSessions.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5C6F63]">
                    {tr('Menunggu/sedang mendaki', 'Waiting or currently hiking')}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('turun');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] p-4 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-xs font-medium text-[#1B3B2B]">
                    {tr('Tunggu Verifikasi Turun', 'Awaiting Descent Audit')}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {awaitingDescentSessions.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5C6F63]">
                    {tr('Siap dicek foto Naik vs Turun', 'Ready for Ascent vs Descent check')}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('selesai');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#DCE3D6] bg-white p-4 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-xs font-medium text-[#5C6F63]">
                    {tr('Selesai Diverifikasi', 'Verified & Cleared')}
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {clearedSessions.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5C6F63]">
                    {tr('Tercatat lintas basecamp', 'Logged across basecamps')}
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* ================= TAB 2: ANTREAN VERIFIKASI ================= */}
          {activeTab === 'antrean' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="text-lg font-bold text-[#1B3B2B]">
                    {tr('Workspace Verifikasi Antrean', 'Verification Queue Workspace')}
                  </h1>
                  <p className="text-xs text-[#5C6F63]">
                    {tr(
                      'Ketik awalan kode (mis. HG-N) untuk saran otomatis, zoom foto naik-turun, dan catat selisih secara transparan.',
                      'Type a code prefix (e.g. HG-N) for smart autocomplete, zoom photos, and log discrepancies transparently.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScannerModal(true)}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3.5 text-xs font-bold text-[#F8F9F5] whitespace-nowrap"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr('Scan QR / Cari Kode', 'Scan QR / Code Search')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
                {/* LEFT PANE: Smart Autocomplete Search, Filter & Queue List */}
                <div className="space-y-3 lg:col-span-5">
                  <div className="relative space-y-2.5 rounded-2xl border border-[#DCE3D6] bg-white p-3">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C6F63]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={searchQuery}
                        onFocus={() => setSearchFocused(true)}
                        onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={tr(
                          'Ketik HG-N, HG-T, HGR-, nama, atau gunung...',
                          'Type HG-N, HG-T, HGR-, name, or mountain...'
                        )}
                        className="min-h-[38px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] pl-8 pr-8 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label={tr('Hapus pencarian', 'Clear search')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C6F63] hover:text-[#1B3B2B]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}

                      {/* Search-Engine Autocomplete Dropdown */}
                      {searchFocused &&
                        searchQuery.trim().length > 0 &&
                        queueAutocompleteMatches.length > 0 && (
                          <div className="absolute left-0 right-0 top-[42px] z-30 overflow-hidden rounded-2xl border border-[#1B3B2B]/20 bg-white shadow-lg">
                            <div className="border-b border-[#EEF2EB] bg-[#E8F0E4]/70 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#1B3B2B]">
                              {tr('Saran Kode Otomatis', 'Smart Code Suggestions')}
                            </div>
                            <div className="max-h-56 divide-y divide-[#EEF2EB] overflow-y-auto">
                              {queueAutocompleteMatches.map(({ session, primaryCode }) => (
                                <button
                                  key={session.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    focusQueueItem(session.id, 'all');
                                  }}
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#E8F0E4]/65"
                                >
                                  <div className="min-w-0">
                                    <p className="font-mono text-xs font-extrabold text-[#1B3B2B]">
                                      {primaryCode}
                                    </p>
                                    <p className="truncate text-[11px] font-semibold text-[#1B3B2B]">
                                      {session.group_name}
                                    </p>
                                    <p className="truncate text-[10px] text-[#5C6F63]">
                                      {session.mountain_name} ·{' '}
                                      {session.entry_post ?? `Pos ${session.trail_name}`}
                                    </p>
                                  </div>
                                  <ArrowRight
                                    className="h-3.5 w-3.5 shrink-0 text-[#5C6F63]"
                                    aria-hidden="true"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['all', `${tr('Semua', 'All')} (${allSessions.length})`],
                          ['naik', `${tr('Naik', 'Ascent')} (${naikSessions.length})`],
                          ['turun', `${tr('Turun', 'Descent')} (${awaitingDescentSessions.length})`],
                          ['selesai', `${tr('Selesai', 'Cleared')} (${clearedSessions.length})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setQueueFilter(key)}
                          className={`min-h-[32px] shrink-0 rounded-xl px-2.5 text-[11px] font-bold whitespace-nowrap transition ${
                            queueFilter === key
                              ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                              : 'border border-[#DCE3D6] bg-[#F8F9F5] text-[#5C6F63] hover:text-[#1B3B2B]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredQueue.length === 0 ? (
                    <div className="space-y-3 rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-6 text-center">
                      <p className="text-sm font-bold text-[#1B3B2B]">
                        {tr(
                          'Tidak ada sesi pendakian pada filter atau kata kunci ini',
                          'No hiking sessions match this filter or query'
                        )}
                      </p>
                      <div className="flex flex-wrap justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setQueueFilter('all');
                            setSearchQuery('');
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{tr('Reset Filter', 'Reset Filters')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowScannerModal(true)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-4 text-xs font-bold text-[#1B3B2B] hover:bg-[#E8F0E4]"
                        >
                          <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{tr('Scan QR', 'Scan QR')}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 lg:max-h-[680px] lg:overflow-y-auto lg:pr-1">
                      {filteredQueue.map((session) => {
                        const isMobileExpanded = expandedSessionId === session.id;
                        const isDesktopSelected = desktopSelectedSession?.id === session.id;
                        const trustInfo = trustBySessionId.get(session.id);

                        return (
                          <div
                            key={session.id}
                            ref={(el) => {
                              itemRefs.current[session.id] = el;
                            }}
                            className={`overflow-hidden rounded-2xl border bg-white transition ${
                              isDesktopSelected || isMobileExpanded
                                ? 'border-[#1B3B2B] shadow-sm'
                                : 'border-[#DCE3D6]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                const isDesktopViewport =
                                  typeof window !== 'undefined' && window.innerWidth >= 1024;
                                const nextId = isDesktopViewport
                                  ? session.id
                                  : isMobileExpanded
                                  ? null
                                  : session.id;
                                setExpandedSessionId(nextId);
                                if (nextId && !isDesktopViewport) {
                                  requestAnimationFrame(() => {
                                    itemRefs.current[nextId]?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'nearest',
                                    });
                                  });
                                }
                              }}
                              className={`flex w-full items-center justify-between gap-3 p-3.5 text-left transition ${
                                isDesktopSelected
                                  ? 'lg:bg-[#E8F0E4]/45'
                                  : 'hover:bg-[#F8F9F5]'
                              }`}
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-[11px] font-bold text-[#1B3B2B]">
                                    {session.descent_code ??
                                      session.checkin_code ??
                                      session.hiker_id ??
                                      (session.is_sample ? 'SAMPEL' : session.id.slice(0, 8))}
                                  </span>
                                  <span
                                    className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                                      session.expedition_stage === 'CLEARED'
                                        ? session.final_status === 'Review'
                                          ? 'bg-[#FDF1EF] text-[#B34232]'
                                          : 'bg-[#C8E3A6] text-[#1B3B2B]'
                                        : session.expedition_stage === 'DESCENT_ANALYZED'
                                        ? 'bg-[#F8F2EC] text-[#8C623D]'
                                        : session.checkin_verified_at
                                        ? 'bg-[#C8E3A6] text-[#1B3B2B]'
                                        : 'bg-[#E8F0E4] text-[#1B3B2B]'
                                    }`}
                                  >
                                    {session.expedition_stage === 'CLEARED'
                                      ? `${tr('Tersubmit', 'Verified')} · ${session.final_status}`
                                      : session.expedition_stage === 'DESCENT_ANALYZED'
                                      ? `${tr('Turun', 'Descent')} · ${session.ai_recommended_status}`
                                      : session.checkin_verified_at
                                      ? tr('Aktif Mendaki', 'Hiking')
                                      : tr('Menunggu Cek Naik', 'Awaiting Check-in')}
                                  </span>
                                  {trustInfo && (
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 font-mono text-[10px] font-bold ${trustInfo.badgeClass}`}
                                    >
                                      <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                                      <span>{trustInfo.score.toFixed(1)}</span>
                                    </span>
                                  )}
                                </div>
                                <p className="truncate text-sm font-bold text-[#1B3B2B]">
                                  {session.group_name}
                                </p>
                                <p className="truncate text-[11px] text-[#5C6F63]">
                                  {session.mountain_name} ·{' '}
                                  {session.entry_post ?? `Pos ${session.trail_name}`}
                                  {session.exit_post && session.exit_post !== session.entry_post
                                    ? ` → ${session.exit_post}`
                                    : ''}{' '}
                                  · {formatShortTime(session.verified_at, locale)}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-1 text-[#5C6F63] lg:hidden">
                                {isMobileExpanded ? (
                                  <ChevronUp className="h-5 w-5 text-[#1B3B2B]" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="h-5 w-5" aria-hidden="true" />
                                )}
                              </div>
                            </button>

                            {isMobileExpanded && (
                              <div className="border-t border-[#EEF2EB] bg-[#F8F9F5]/65 p-3.5 lg:hidden">
                                {renderSessionReviewDetails(session, false)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* RIGHT PANE: Large Side-by-Side Photo & Decision Workspace (lg+) */}
                <div className="hidden lg:sticky lg:top-4 lg:col-span-7 lg:block">
                  {desktopSelectedSession ? (
                    <div className="rounded-3xl border border-[#DCE3D6] bg-[#F8F9F5]/70 p-4">
                      {renderSessionReviewDetails(desktopSelectedSession, true)}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-8 text-center text-xs text-[#5C6F63]">
                      {tr(
                        'Pilih pendaki di antrean kiri untuk meninjau foto Naik & Turun.',
                        'Select a hiker on the left queue to inspect Ascent & Descent photos.'
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 3: RINGKASAN PENGELOLA ================= */}
          {activeTab === 'summary' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl bg-[#1B3B2B] p-4 text-[#F8F9F5]">
                  <p className="text-[11px] text-[#C8E3A6]">{tr('Total Sesi', 'Total Sessions')}</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                    {stats.totalGroups}
                  </p>
                  <p className="text-[10px] text-[#C8E3A6]/80">
                    {stats.liveGroupsCount} Live · {stats.sampleGroupsCount}{' '}
                    {tr('Sampel', 'Sample')}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4">
                  <p className="text-[11px] text-[#5C6F63]">Match</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {stats.matchCount}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#B34232]/25 bg-[#FDF1EF] p-4">
                  <p className="text-[11px] text-[#B34232]">Review</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#B34232] tabular-nums">
                    {stats.reviewCount}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] p-4">
                  <p className="text-[11px] text-[#1B3B2B]">Plus-One</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {stats.plusOneCount}
                  </p>
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-[#DCE3D6] bg-white p-4">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-[#1B3B2B]">
                    <BarChart3 className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {tr('Komposisi Jenis Sampah (4 Kategori)', 'Waste Composition (4 Categories)')}
                    </span>
                  </p>
                  <span className="font-mono text-xs text-[#5C6F63]">
                    Total: {stats.totalDescentItems || stats.totalExpectedItems}{' '}
                    {tr('item', 'items')}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stats.composition.map((row) => (
                    <div key={row.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-[#1B3B2B]">{row.label}</span>
                        <span className="font-mono text-[#5C6F63] tabular-nums">
                          {row.count} ({row.percentage}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E8F0E4]">
                        <div
                          className="h-full rounded-full bg-[#1B3B2B]"
                          style={{
                            width: `${Math.max(row.percentage > 0 ? 4 : 0, row.percentage)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 4: PROFIL & PENGATURAN PETUGAS ================= */}
          {activeTab === 'profil' && (
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-bold text-[#1B3B2B]">
                    {tr('Profil & Pengaturan Petugas', 'Officer Profile & Settings')}
                  </h1>
                  <p className="text-xs text-[#5C6F63]">
                    {tr(
                      'Kelola identitas petugas jaga, pos pendakian aktif, bahasa, dan notifikasi peringatan',
                      'Manage officer identity, active basecamp post, language, and discrepancy alerts'
                    )}
                  </p>
                </div>
                <LanguageSwitchButton />
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onUpdateProfile({
                    display_name: editOfficerName,
                    bio: editOfficerBio,
                    post_name: editPostName,
                    notify_discrepancy: editNotifyDiscrepancy,
                  });
                  setProfileSavedMsg(
                    tr('Pengaturan Petugas berhasil disimpan.', 'Officer settings saved.')
                  );
                  setTimeout(() => setProfileSavedMsg(null), 2400);
                }}
                className="space-y-3 rounded-2xl border border-[#DCE3D6] bg-white p-4"
              >
                <div className="flex items-center gap-3 border-b border-[#EEF2EB] pb-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1B3B2B] text-sm font-bold text-[#C8E3A6]">
                    {authSession.display_name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#1B3B2B]">
                      {authSession.display_name}
                    </p>
                    <p className="truncate text-xs text-[#5C6F63]">{authSession.email}</p>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    {tr('Nama Petugas', 'Officer Name')}
                  </span>
                  <input
                    type="text"
                    value={editOfficerName}
                    onChange={(e) => setEditOfficerName(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    {tr('Pos / Basecamp Aktif', 'Active Basecamp Post')}
                  </span>
                  <input
                    type="text"
                    value={editPostName}
                    onChange={(e) => setEditPostName(e.target.value)}
                    placeholder="Pos Basecamp Cibodas"
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    {tr('Status / Bio Petugas Pos', 'Officer Status / Bio')}
                  </span>
                  <input
                    type="text"
                    value={editOfficerBio}
                    onChange={(e) => setEditOfficerBio(e.target.value)}
                    placeholder={tr(
                      'Contoh: Siaga jalur pagi · Edukasi bawa turun sampah',
                      'e.g. Morning trail duty · Zero-waste education'
                    )}
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] p-3">
                  <div>
                    <p className="text-xs font-bold text-[#1B3B2B]">
                      {tr(
                        'Notifikasi Otomatis Selisih Sampah',
                        'Automatic Discrepancy Alerts'
                      )}
                    </p>
                    <p className="text-[11px] text-[#5C6F63]">
                      {tr(
                        'Tampilkan peringatan jika pendaki turun dengan selisih sampah',
                        'Alert when a hiker descends with missing waste items'
                      )}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={editNotifyDiscrepancy}
                    onChange={(e) => setEditNotifyDiscrepancy(e.target.checked)}
                    className="h-4 w-4 accent-[#1B3B2B]"
                  />
                </label>

                {profileSavedMsg && (
                  <p className="rounded-xl bg-[#E8F0E4] px-3 py-2 text-xs font-semibold text-[#1B3B2B]">
                    {profileSavedMsg}
                  </p>
                )}

                <button
                  type="submit"
                  className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
                >
                  {tr('Simpan Pengaturan Petugas', 'Save Officer Settings')}
                </button>
              </form>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#B34232]/30 bg-[#FDF1EF] px-4 text-xs font-bold text-[#B34232]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{tr('Keluar dari Sesi Petugas', 'Sign Out of Officer Portal')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Bottom 4-Tab Bar on Mobile (Community hidden) */}
        <nav
          aria-label="Navigasi Petugas"
          className="grid grid-cols-4 border-t border-[#E3E7DE] bg-white/95 px-1.5 py-2 pb-safe md:hidden"
        >
          {(
            [
              ['beranda', tr('Beranda', 'Home'), LayoutGrid],
              ['antrean', tr('Antrean', 'Queue'), ListChecks],
              ['summary', tr('Ringkasan', 'Summary'), BarChart3],
              ['profil', tr('Profil', 'Profile'), UserCheck],
            ] as const
          ).map(([tabKey, label, Icon]) => {
            const isSelected = activeTab === tabKey;
            return (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`flex min-h-[44px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-semibold whitespace-nowrap transition ${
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
