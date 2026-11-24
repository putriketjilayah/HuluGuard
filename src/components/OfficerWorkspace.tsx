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
  Eye,
  LayoutGrid,
  ListChecks,
  LogOut,
  MapPin,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  CommunityPost,
  CommunityPostTag,
  GroupVerificationSession,
  OfficerTab,
  PrototypeAuthSession,
  PrototypeNotification,
  RangerFinalDecision,
  StewardLeaderboardEntry,
  VerificationStatus,
} from '../types/prototype';
import {
  WASTE_CATEGORY_META,
  aggregateManagerDashboardStats,
  buildDiscrepancyHighlights,
  computeHikerTrustScore,
  getTrustScoreBand,
  mapDecisionToFinalStatus,
} from '../utils/prototypeDomain';
import { parseHikerQrOrLookupInput } from '../utils/prototypeQr';
import { CommunityWorkspaceTab } from './CommunityWorkspaceTab';
import { HuluGuardLogo } from './HuluGuardLogo';
import { OfficerQrScannerModal } from './OfficerQrScannerModal';

interface OfficerWorkspaceProps {
  authSession: PrototypeAuthSession;
  allSessions: GroupVerificationSession[];
  notifications: PrototypeNotification[];
  communityPosts: CommunityPost[];
  stewardsLeaderboard: StewardLeaderboardEntry[];
  onUpsertSession: (session: GroupVerificationSession) => Promise<void>;
  onFinalizeTrustScore: (
    ownerUid: string | undefined,
    finalStatus: 'Match' | 'Review' | 'Plus-One'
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

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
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
  communityPosts,
  stewardsLeaderboard,
  onUpsertSession,
  onFinalizeTrustScore,
  onAddNotification,
  onMarkAllNotificationsRead,
  onUpdateProfile,
  onCreateCommunityPost,
  onToggleCommunitySupport,
  onLogout,
}: OfficerWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<OfficerTab>('beranda');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [officerNoteBySession, setOfficerNoteBySession] = useState<Record<string, string>>({});
  const [isUpdating, setIsUpdating] = useState(false);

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

  // Browser back-button (popstate) management for mobile & desktop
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
        const nextSnap = {
          hgRole: 'PETUGAS' as const,
          tab: st.tab ?? 'beranda',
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

  // Desktop split-screen selected session defaults to expandedSessionId or first filtered item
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

  const handleScanOrLookupQr = (rawValue: string): { ok: boolean; message?: string } => {
    const parsed = parseHikerQrOrLookupInput(rawValue);
    if (!parsed.ok) {
      setScanMessage(parsed.message);
      return { ok: false, message: parsed.message };
    }

    if (parsed.kind === 'CHECKIN') {
      const match = allSessions.find(
        (s) =>
          s.id === parsed.payload.session_id ||
          (s.hiker_id && s.hiker_id === parsed.payload.hiker_id) ||
          (s.checkin_code && s.checkin_code === parsed.payload.checkin_code)
      );
      if (!match) {
        const msg = `QR Check-in (${parsed.payload.hiker_id}) belum tersinkron di pos ini.`;
        setScanMessage(msg);
        return { ok: false, message: msg };
      }
      const msg = `QR Check-in ditemukan: ${match.group_name} (${match.checkin_code ?? match.hiker_id ?? ''}).`;
      setScanMessage(msg);
      setShowScannerModal(false);
      focusQueueItem(match.id, match.expedition_stage === 'CLEARED' ? 'all' : 'naik');
      return { ok: true, message: msg };
    }

    if (parsed.kind === 'DESCENT') {
      const match = allSessions.find(
        (s) =>
          s.id === parsed.payload.session_id ||
          (s.hiker_id && s.hiker_id === parsed.payload.hiker_id) ||
          (s.descent_code && s.descent_code === parsed.payload.descent_code)
      );
      if (!match) {
        const msg = `QR Turun (${parsed.payload.hiker_id}) belum ditemukan di daftar sesi pos ini.`;
        setScanMessage(msg);
        return { ok: false, message: msg };
      }
      const msg = `QR Turun ditemukan: ${match.group_name} · Status ${parsed.payload.recommended_status}.`;
      setScanMessage(msg);
      setShowScannerModal(false);
      focusQueueItem(match.id, match.expedition_stage === 'CLEARED' ? 'selesai' : 'turun');
      return { ok: true, message: msg };
    }

    const normQuery = parsed.identifier.replace(/[^A-Z0-9]/g, '');
    const byCodeOrId = allSessions.find((s) => {
      const candidates = [
        s.checkin_code,
        s.descent_code,
        s.hiker_id,
        s.id,
        s.checkin_qr_digest,
        s.descent_qr_digest,
      ];
      return candidates.some((c) => {
        if (!c) return false;
        const upper = c.toUpperCase();
        if (upper === parsed.identifier) return true;
        return normQuery.length >= 4 && upper.replace(/[^A-Z0-9]/g, '') === normQuery;
      });
    });

    if (!byCodeOrId) {
      const msg = `Tidak ada pendaki dengan kode "${parsed.identifier}".`;
      setScanMessage(msg);
      return { ok: false, message: msg };
    }
    const msg = `Sesi ${byCodeOrId.group_name} dibuka.`;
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
        `Check-in ${session.checkin_code ?? session.group_name} terverifikasi! Status pendaki: Terverifikasi Naik / Sedang Mendaki.`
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
      const customNote = (officerNoteBySession[session.id] ?? '').trim();
      const resolvedExitPost =
        authSession.post_name || session.exit_post || session.entry_post || `Pos ${session.trail_name}`;

      await onUpsertSession({
        ...session,
        ranger_name: authSession.display_name,
        exit_post: resolvedExitPost,
        expedition_stage: 'CLEARED',
        final_status: finalStatus,
        ranger_decision: decision,
        ranger_note:
          customNote ||
          `Keputusan Petugas (${authSession.display_name} · ${resolvedExitPost}): ${decision}.`,
        cleared_at: now,
        verified_at: now,
      });

      if (!session.is_sample) {
        await onFinalizeTrustScore(session.owner_uid, finalStatus);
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
        message:
          customNote ||
          `Petugas ${authSession.display_name} (${resolvedExitPost}) menetapkan keputusan: ${decision} (${finalStatus}).`,
        tone: finalStatus === 'Review' ? 'warning' : 'success',
        read: false,
        created_at: now,
      });

      setOfficerNoteBySession((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setScanMessage(
        `Verifikasi turun ${session.descent_code ?? session.group_name} selesai (${decision}). Skor kepercayaan pendaki diperbarui.`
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
    const highlights = session.descent_analysis
      ? buildDiscrepancyHighlights({
          recommendedStatus: session.descent_analysis.recommended_status,
          comparisonRows: session.descent_analysis.comparison_rows,
          extraItems: session.descent_analysis.extra_items_found,
        })
      : null;
    const trustInfo = trustBySessionId.get(session.id);

    return (
      <div className="space-y-4">
        {/* Trust Score Banner + Cross-Trail Route */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE3D6] bg-white p-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#5C6F63]">
              <MapPin className="h-3.5 w-3.5 text-[#1B3B2B]" aria-hidden="true" />
              <span className="text-[#1B3B2B] font-bold">{session.mountain_name}</span>
              <span aria-hidden="true">·</span>
              <span>
                {session.entry_post ?? `Pos ${session.trail_name}`}
              </span>
              {session.exit_post && (
                <>
                  <ArrowRight className="h-3 w-3 text-[#1B3B2B]" aria-hidden="true" />
                  <span className="font-bold text-[#1B3B2B]">{session.exit_post}</span>
                </>
              )}
            </div>
            <h2 className="text-base font-bold text-[#1B3B2B]">{session.group_name}</h2>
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
              Naik: {session.checkin_code}
            </span>
          )}
          {session.descent_code && (
            <span className="rounded-lg border border-[#DCE3D6] bg-white px-2.5 py-1 font-mono font-bold text-[#1B3B2B]">
              Turun: {session.descent_code}
            </span>
          )}
        </div>

        {/* Large Side-by-Side Foto Naik vs Foto Turun */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white">
            <p className="border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-2 text-[11px] font-bold text-[#1B3B2B]">
              Foto Naik ({session.entry_post ?? `Pos ${session.trail_name}`}) · {checkinPhotos.length}
            </p>
            {checkinPhotos.length > 0 ? (
              <div
                className={`grid gap-1.5 p-2 ${
                  checkinPhotos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {checkinPhotos.map((url, idx) => (
                  <img
                    key={`${idx}-${url.slice(0, 20)}`}
                    src={url}
                    alt={`Foto check-in ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className={`w-full rounded-xl object-cover ${
                      isSplitWorkspace ? 'h-56' : 'h-36'
                    }`}
                  />
                ))}
              </div>
            ) : (
              <div
                className={`flex flex-col items-center justify-center gap-1 p-4 text-center text-[11px] text-[#5C6F63] ${
                  isSplitWorkspace ? 'h-56' : 'h-36'
                }`}
              >
                <Eye className="h-5 w-5 opacity-60" aria-hidden="true" />
                <span>Tidak ada lampiran foto check-in</span>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#DCE3D6] bg-white">
            <p className="border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-2 text-[11px] font-bold text-[#1B3B2B]">
              Foto Turun ({session.exit_post ?? authSession.post_name ?? 'Pos Keluar'}) ·{' '}
              {descentPhotos.length}
            </p>
            {descentPhotos.length > 0 ? (
              <div
                className={`grid gap-1.5 p-2 ${
                  descentPhotos.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {descentPhotos.map((url, idx) => (
                  <img
                    key={`${idx}-${url.slice(0, 20)}`}
                    src={url}
                    alt={`Foto turun ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className={`w-full rounded-xl object-cover ${
                      isSplitWorkspace ? 'h-56' : 'h-36'
                    }`}
                  />
                ))}
              </div>
            ) : (
              <div
                className={`flex flex-col items-center justify-center gap-1 p-4 text-center text-[11px] text-[#5C6F63] ${
                  isSplitWorkspace ? 'h-56' : 'h-36'
                }`}
              >
                <Eye className="h-5 w-5 opacity-60" aria-hidden="true" />
                <span>Belum ada foto sampah turun</span>
              </div>
            )}
          </div>
        </div>

        {/* Target Waste Items List */}
        <div className="divide-y divide-[#EEF2EB] rounded-2xl border border-[#DCE3D6] bg-white">
          <div className="bg-[#F8F9F5] px-3.5 py-2 text-[11px] font-bold text-[#1B3B2B]">
            Daftar Target Barang Sampah Check-In ({session.expected_waste_list.length} jenis)
          </div>
          {session.expected_waste_list.map((w) => (
            <div
              key={w.id}
              className="flex items-center justify-between px-3.5 py-2 text-xs"
            >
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
          <button
            type="button"
            disabled={isUpdating || Boolean(session.checkin_verified_at)}
            onClick={() => void handleVerifyCheckinBarangSesuai(session)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B3B2B] px-4 py-2 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20] disabled:bg-[#C8E3A6] disabled:text-[#1B3B2B]"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>
              {session.checkin_verified_at
                ? 'Barang Terverifikasi · Resmi Aktif Mendaki ✓'
                : 'Verifikasi Barang Sesuai'}
            </span>
          </button>
        )}

        {/* Discrepancy Highlight & Comparison Table + Quick Decision Panel */}
        {session.descent_analysis && highlights && (
          <>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                highlights.hasShortfall
                  ? 'border-[#B34232]/25 bg-[#FDF1EF] text-[#B34232]'
                  : 'border-[#C8E3A6] bg-[#E8F0E4] text-[#1B3B2B]'
              }`}
            >
              <span className="font-bold">
                Rekomendasi Sistem: {session.descent_analysis.recommended_status}
              </span>
              <span className="font-mono font-bold">{highlights.headline}</span>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[#DCE3D6] bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE3D6] bg-[#E8F0E4]/70">
                    <th className="px-3 py-2 font-semibold">Kategori</th>
                    <th className="px-2 py-2 text-right font-semibold">Target</th>
                    <th className="px-2 py-2 text-right font-semibold">Turun</th>
                    <th className="px-3 py-2 text-right font-semibold">Selisih</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2EB]">
                  {session.descent_analysis.comparison_rows.map((row) => (
                    <tr key={row.category}>
                      <td className="px-3 py-2 font-medium text-[#1B3B2B]">
                        {WASTE_CATEGORY_META[row.category].label}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {row.expected_qty}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {row.descent_detected_qty}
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

            <div className="space-y-2.5 pt-1">
              {session.expedition_stage === 'CLEARED' && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C8E3A6] bg-[#E8F0E4] px-3 py-2 text-xs text-[#1B3B2B]">
                  <span className="font-bold">
                    Keputusan Tersimpan: {session.ranger_decision}
                  </span>
                  <span className="rounded-full bg-[#1B3B2B] px-2 py-0.5 text-[10px] font-bold text-[#F8F9F5]">
                    {session.final_status}
                  </span>
                </div>
              )}

              <input
                type="text"
                value={officerNoteBySession[session.id] ?? ''}
                onChange={(e) =>
                  setOfficerNoteBySession((prev) => ({
                    ...prev,
                    [session.id]: e.target.value,
                  }))
                }
                placeholder="Catatan keputusan petugas (opsional)"
                className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none"
              />

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleFinalizeDescentDecision(session, 'Setujui Match');
                  }}
                  className={`inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 py-2 text-xs font-bold text-[#F8F9F5] transition hover:bg-[#142D20] active:scale-[0.98] disabled:opacity-60 ${
                    session.expedition_stage === 'CLEARED' &&
                    session.ranger_decision === 'Setujui Match'
                      ? 'ring-2 ring-[#C8E3A6] ring-offset-1'
                      : ''
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Setujui Match</span>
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
                  className={`inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl bg-[#C8E3A6] px-3 py-2 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F] active:scale-[0.98] disabled:opacity-60 ${
                    session.expedition_stage === 'CLEARED' &&
                    session.ranger_decision === 'Verifikasi Reward Plus-One'
                      ? 'ring-2 ring-[#1B3B2B] ring-offset-1'
                      : ''
                  }`}
                >
                  <Award className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Verifikasi Plus-One</span>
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
                  className={`inline-flex min-h-[44px] cursor-pointer touch-manipulation items-center justify-center gap-1.5 rounded-xl border border-[#B34232]/35 bg-[#FDF1EF] px-3 py-2 text-xs font-bold text-[#B34232] transition hover:bg-[#FADFD9] active:scale-[0.98] disabled:opacity-60 ${
                    session.expedition_stage === 'CLEARED' &&
                    session.ranger_decision === 'Catat Kekurangan / Tindak Lanjut'
                      ? 'ring-2 ring-[#B34232] ring-offset-1'
                      : ''
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Catat Kekurangan / Review</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-[#EDF1EA] md:px-4 md:py-5">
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
          {/* Header Top with Official HuluGuard Logo & Desktop Single-Line Navigation */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E7DE] pb-3.5">
            <div className="flex items-center gap-3">
              <HuluGuardLogo size="sm" />
              <div className="hidden sm:block border-l border-[#DCE3D6] pl-3">
                <p className="text-xs font-bold text-[#1B3B2B] whitespace-nowrap">
                  Portal Petugas · {authSession.display_name}
                </p>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5C6F63] whitespace-nowrap">
                  {authSession.post_name ?? 'Pos Basecamp'}
                </p>
              </div>
            </div>

            {/* Desktop/Tablet Top Nav */}
            <nav aria-label="Navigasi Portal Petugas" className="hidden md:flex items-center gap-1">
              {(
                [
                  ['beranda', 'Beranda', LayoutGrid],
                  ['antrean', 'Antrean', ListChecks],
                  ['komunitas', 'Komunitas', Users],
                  ['summary', 'Ringkasan', BarChart3],
                  ['profil', 'Profil', UserCheck],
                ] as const
              ).map(([tabKey, label, Icon]) => {
                const isSelected = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setActiveTab(tabKey)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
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

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowNotifications((p) => !p)}
                aria-label="Notifikasi Petugas"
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
                aria-label="Keluar"
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs font-semibold text-[#B34232] hover:bg-[#FDF1EF] whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </header>

          {/* Officer Notifications Drawer */}
          {showNotifications && (
            <section className="rounded-2xl border border-[#DCE3D6] bg-white p-3.5 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between border-b border-[#EEF2EB] pb-2">
                <p className="text-xs font-bold text-[#1B3B2B]">
                  Peringatan &amp; Notifikasi Pos ({officerNotifications.length})
                </p>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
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
                    onClick={() => setShowNotifications(false)}
                    className="text-[#5C6F63]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              {officerNotifications.length === 0 ? (
                <p className="py-2 text-center text-xs text-[#5C6F63]">
                  Tidak ada peringatan selisih atau notifikasi baru.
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
              <div className="rounded-3xl bg-[#1B3B2B] p-5 sm:p-6 text-[#F8F9F5]">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#C8E3A6] px-3 py-1 text-[11px] font-bold text-[#1B3B2B]">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{authSession.post_name ?? 'Pos Basecamp Cibodas'}</span>
                </span>
                <h1 className="mt-3 text-xl sm:text-2xl font-bold tracking-tight">
                  Halo, {authSession.display_name}.
                </h1>
                <p className="mt-1 max-w-2xl text-xs sm:text-sm text-[#C8E3A6]/85">
                  Pantau pendaki aktif lintas jalur, pindai QR check-in/turun, dan verifikasi foto sampah sebelum-sesudah secara langsung di basecamp.
                </p>

                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:max-w-2xl">
                  <button
                    type="button"
                    onClick={() => setShowScannerModal(true)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#C8E3A6] px-4 text-xs font-bold text-[#1B3B2B] transition hover:bg-[#BAE08F]"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    <span>Scan QR / Input Kode Pendaki</span>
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
                    <span>Buka Workspace Verifikasi Split-Screen</span>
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
                  <p className="text-xs font-medium text-[#5C6F63]">Pendaki Naik</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {naikSessions.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5C6F63]">Menunggu/sedang mendaki</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('turun');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] p-4 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-xs font-medium text-[#1B3B2B]">Tunggu Verifikasi Turun</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {awaitingDescentSessions.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5C6F63]">Siap dicek foto Naik vs Turun</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('selesai');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#DCE3D6] bg-white p-4 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-xs font-medium text-[#5C6F63]">Selesai Diverifikasi</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {clearedSessions.length}
                  </p>
                  <p className="mt-1 text-[11px] text-[#5C6F63]">Tercatat lintas basecamp</p>
                </button>
              </div>
            </div>
          )}

          {/* ================= TAB 2: ANTREAN VERIFIKASI (SPLIT-SCREEN ON TABLET/DESKTOP, INLINE ON MOBILE) ================= */}
          {activeTab === 'antrean' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-bold text-[#1B3B2B]">
                    Workspace Verifikasi Antrean
                  </h1>
                  <p className="text-xs text-[#5C6F63]">
                    Cari kode/nama pendaki, pantau Skor Kepercayaan, dan bandingkan foto Naik Pos A vs Turun Pos B berdampingan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScannerModal(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3.5 text-xs font-bold text-[#F8F9F5] whitespace-nowrap shrink-0"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Scan QR / Input Kode</span>
                </button>
              </div>

              {filteredQueue.length === 0 ? (
                <div className="space-y-4">
                  {/* Keep Filter & Search Controls Visible */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE3D6] bg-white p-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['all', `Semua (${allSessions.length})`],
                          ['naik', `Naik (${naikSessions.length})`],
                          ['turun', `Turun (${awaitingDescentSessions.length})`],
                          ['selesai', `Selesai (${clearedSessions.length})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setQueueFilter(key)}
                          className={`min-h-[34px] rounded-xl px-3 text-xs font-bold transition ${
                            queueFilter === key
                              ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                              : 'border border-[#DCE3D6] bg-[#F8F9F5] text-[#5C6F63] hover:text-[#1B3B2B]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C6F63]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari kode, nama, atau gunung..."
                        className="min-h-[36px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] pl-8 pr-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Actionable Fallback */}
                  <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-6 text-center space-y-3">
                    <p className="text-sm font-bold text-[#1B3B2B]">
                      Tidak ada sesi pendakian pada filter atau kata kunci ini
                    </p>
                    <p className="text-xs text-[#5C6F63]">
                      Coba reset filter pencarian, tampilkan seluruh antrean, atau pindai kode QR pendaki secara langsung.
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
                        <span>Reset Filter &amp; Tampilkan Semua</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowScannerModal(true)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-4 text-xs font-bold text-[#1B3B2B] hover:bg-[#E8F0E4]"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Scan QR / Input Kode</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
                  {/* LEFT PANE: Search, Filter & Queue List */}
                  <div className="space-y-3 lg:col-span-5">
                    <div className="rounded-2xl border border-[#DCE3D6] bg-white p-3 space-y-2.5">
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5C6F63]"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari kode NAIK/TURUN, ID, nama, pos..."
                          className="min-h-[38px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] pl-8 pr-8 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            aria-label="Hapus pencarian"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5C6F63] hover:text-[#1B3B2B]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ['all', `Semua (${allSessions.length})`],
                            ['naik', `Naik (${naikSessions.length})`],
                            ['turun', `Turun (${awaitingDescentSessions.length})`],
                            ['selesai', `Selesai (${clearedSessions.length})`],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setQueueFilter(key)}
                            className={`min-h-[32px] rounded-xl px-2.5 text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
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
                                      ? `Selesai · ${session.final_status}`
                                      : session.expedition_stage === 'DESCENT_ANALYZED'
                                      ? `Turun · ${session.ai_recommended_status}`
                                      : session.checkin_verified_at
                                      ? 'Aktif Mendaki'
                                      : 'Menunggu Scan Naik'}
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
                                  · {formatShortTime(session.verified_at)}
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

                            {/* Mobile Inline Accordion Details (< lg only) */}
                            {isMobileExpanded && (
                              <div className="border-t border-[#EEF2EB] bg-[#F8F9F5]/65 p-3.5 lg:hidden">
                                {renderSessionReviewDetails(session, false)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* RIGHT PANE: Large Side-by-Side Photo & Decision Workspace (lg+) */}
                  <div className="hidden lg:block lg:col-span-7 lg:sticky lg:top-4">
                    {desktopSelectedSession ? (
                      <div className="rounded-3xl border border-[#DCE3D6] bg-[#F8F9F5]/70 p-4">
                        {renderSessionReviewDetails(desktopSelectedSession, true)}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-8 text-center text-xs text-[#5C6F63]">
                        Pilih pendaki di antrean kiri untuk meninjau foto Naik &amp; Turun.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: KOMUNITAS BASECAMP & PENDAKI ================= */}
          {activeTab === 'komunitas' && (
            <CommunityWorkspaceTab
              authSession={authSession}
              posts={communityPosts}
              stewardsLeaderboard={stewardsLeaderboard}
              onCreatePost={onCreateCommunityPost}
              onToggleSupport={onToggleCommunitySupport}
            />
          )}

          {/* ================= TAB 4: RINGKASAN PENGELOLA ================= */}
          {activeTab === 'summary' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl bg-[#1B3B2B] p-4 text-[#F8F9F5]">
                  <p className="text-[11px] text-[#C8E3A6]">Total Sesi</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                    {stats.totalGroups}
                  </p>
                  <p className="text-[10px] text-[#C8E3A6]/80">
                    {stats.liveGroupsCount} Live · {stats.sampleGroupsCount} Sampel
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

              <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-[#1B3B2B]">
                    <BarChart3 className="h-4 w-4" aria-hidden="true" />
                    <span>Komposisi Jenis Sampah (4 Kategori)</span>
                  </p>
                  <span className="font-mono text-xs text-[#5C6F63]">
                    Total: {stats.totalDescentItems || stats.totalExpectedItems} item
                  </span>
                </div>

                <div className="space-y-2.5">
                  {stats.composition.map((row) => (
                    <div key={row.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-[#1B3B2B]">{row.label}</span>
                        <span className="font-mono tabular-nums text-[#5C6F63]">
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

          {/* ================= TAB 5: PROFIL & PENGATURAN PETUGAS ================= */}
          {activeTab === 'profil' && (
            <div className="mx-auto max-w-2xl space-y-4">
              <div>
                <h1 className="text-lg font-bold text-[#1B3B2B]">
                  Profil &amp; Pengaturan Petugas
                </h1>
                <p className="text-xs text-[#5C6F63]">
                  Kelola identitas petugas jaga, pos pendakian aktif, dan notifikasi peringatan
                </p>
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
                  setProfileSavedMsg('Pengaturan Petugas berhasil disimpan.');
                  setTimeout(() => setProfileSavedMsg(null), 2400);
                }}
                className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3"
              >
                <div className="flex items-center gap-3 border-b border-[#EEF2EB] pb-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1B3B2B] text-sm font-bold text-[#C8E3A6]">
                    {authSession.display_name.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#1B3B2B]">{authSession.display_name}</p>
                    <p className="text-xs text-[#5C6F63]">{authSession.email}</p>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">Nama Petugas</span>
                  <input
                    type="text"
                    value={editOfficerName}
                    onChange={(e) => setEditOfficerName(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    Pos / Basecamp Aktif
                  </span>
                  <input
                    type="text"
                    value={editPostName}
                    onChange={(e) => setEditPostName(e.target.value)}
                    placeholder="Contoh: Pos Basecamp Cibodas"
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#5C6F63]">
                    Status / Bio Petugas Pos
                  </span>
                  <input
                    type="text"
                    value={editOfficerBio}
                    onChange={(e) => setEditOfficerBio(e.target.value)}
                    placeholder="Contoh: Siaga jalur pagi · Edukasi bawa turun sampah"
                    className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] p-3">
                  <div>
                    <p className="text-xs font-bold text-[#1B3B2B]">
                      Notifikasi Otomatis Selisih Sampah
                    </p>
                    <p className="text-[11px] text-[#5C6F63]">
                      Tampilkan peringatan jika pendaki turun dengan selisih sampah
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
                  Simpan Pengaturan Petugas
                </button>
              </form>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-[#B34232]/30 bg-[#FDF1EF] px-4 text-xs font-bold text-[#B34232]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Keluar dari Sesi Petugas</span>
              </button>
            </div>
          )}
        </div>

        {/* Bottom 5-Tab Bar on Mobile (hidden on Tablet/Desktop where top nav is active) */}
        <nav
          aria-label="Navigasi Petugas"
          className="grid grid-cols-5 border-t border-[#E3E7DE] bg-white/95 px-1.5 py-2 pb-safe md:hidden"
        >
          {(
            [
              ['beranda', 'Beranda', LayoutGrid],
              ['antrean', 'Antrean', ListChecks],
              ['komunitas', 'Komunitas', Users],
              ['summary', 'Ringkasan', BarChart3],
              ['profil', 'Profil', UserCheck],
            ] as const
          ).map(([tabKey, label, Icon]) => {
            const isSelected = activeTab === tabKey;
            return (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] font-semibold transition whitespace-nowrap shrink-0 ${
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
