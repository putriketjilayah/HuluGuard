import { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeNotification,
  RangerFinalDecision,
  VerificationStatus,
} from '../types/prototype';
import {
  WASTE_CATEGORY_META,
  aggregateManagerDashboardStats,
  buildDiscrepancyHighlights,
  mapDecisionToFinalStatus,
} from '../utils/prototypeDomain';
import { parseHikerQrOrLookupInput } from '../utils/prototypeQr';
import { OfficerQrScannerModal } from './OfficerQrScannerModal';

interface OfficerWorkspaceProps {
  authSession: PrototypeAuthSession;
  allSessions: GroupVerificationSession[];
  notifications: PrototypeNotification[];
  onUpsertSession: (session: GroupVerificationSession) => Promise<void>;
  onAddNotification: (notif: PrototypeNotification) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onUpdateProfile: (updates: {
    display_name?: string;
    bio?: string;
    post_name?: string;
    notify_discrepancy?: boolean;
  }) => Promise<void>;
  onLogout: () => void;
}

type OfficerTab = 'beranda' | 'antrean' | 'summary' | 'profil';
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
  onUpsertSession,
  onAddNotification,
  onMarkAllNotificationsRead,
  onUpdateProfile,
  onLogout,
}: OfficerWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<OfficerTab>('beranda');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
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

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'naik') return naikSessions;
    if (queueFilter === 'turun') return awaitingDescentSessions;
    if (queueFilter === 'selesai') return clearedSessions;
    return allSessions;
  }, [allSessions, awaitingDescentSessions, clearedSessions, naikSessions, queueFilter]);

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
        const msg = `QR Check-in (${parsed.payload.hiker_id}) belum tersimpan di daftar sesi pos ini.`;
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

      await onUpsertSession({
        ...session,
        ranger_name: authSession.display_name,
        expedition_stage: 'CLEARED',
        final_status: finalStatus,
        ranger_decision: decision,
        ranger_note:
          customNote ||
          `Keputusan Petugas (${authSession.display_name}): ${decision}.`,
        cleared_at: now,
        verified_at: now,
      });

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
          `Petugas ${authSession.display_name} menetapkan keputusan: ${decision} (${finalStatus}).`,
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
        `Verifikasi turun ${session.descent_code ?? session.group_name} selesai (${decision}). Notifikasi terkirim ke pendaki.`
      );
      if (queueFilter === 'turun') {
        focusQueueItem(session.id, 'selesai');
      }
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#EDF1EA] sm:py-6">
      {showScannerModal && (
        <OfficerQrScannerModal
          pendingSessions={allSessions.filter((s) => !s.is_sample)}
          onClose={() => setShowScannerModal(false)}
          onDetectedInput={(raw) => handleScanOrLookupQr(raw)}
        />
      )}

      <div className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col justify-between bg-[#F8F9F5] sm:min-h-[840px] sm:overflow-hidden sm:rounded-3xl sm:border sm:border-[#DCE3D6] sm:shadow-sm">
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {/* Header Top (No Role-Switch Button) */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E7DE] pb-3.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-extrabold tracking-tight text-[#1B3B2B]">
                  hulu guard
                </span>
                <span className="rounded-full bg-[#C8E3A6] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1B3B2B]">
                  PETUGAS
                </span>
              </div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5C6F63]">
                {authSession.display_name} · {authSession.post_name ?? 'Pos Basecamp'}
              </p>
            </div>

            <div className="flex items-center gap-2">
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
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs font-semibold text-[#B34232] hover:bg-[#FDF1EF]"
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

          {/* ================= TAB 1: BERANDA PETUGAS (FIELD-FRIENDLY HOME) ================= */}
          {activeTab === 'beranda' && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-[#1B3B2B] p-5 text-[#F8F9F5]">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C8E3A6] px-3 py-1 text-[10px] font-bold text-[#1B3B2B]">
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  <span>{authSession.post_name ?? 'Pos Basecamp Cibodas'}</span>
                </span>
                <h1 className="mt-3 text-xl font-bold tracking-tight">
                  Halo, {authSession.display_name}.
                </h1>
                <p className="mt-1 text-xs text-[#C8E3A6]/85">
                  Pantau pendaki aktif, pindai QR check-in/turun, dan verifikasi sampah pendakian dengan cepat dari pos.
                </p>

                {/* 2 Main CTA Buttons */}
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                    <span>Daftar Antrean Verifikasi</span>
                  </button>
                </div>
              </div>

              {/* 3 Daily Metric Cards */}
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('naik');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#DCE3D6] bg-white p-3.5 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-[11px] font-medium text-[#5C6F63]">Pendaki Naik</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {naikSessions.length}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('turun');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#C8E3A6] bg-[#E8F0E4] p-3.5 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-[11px] font-medium text-[#1B3B2B]">Tunggu Turun</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {awaitingDescentSessions.length}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setQueueFilter('selesai');
                    setActiveTab('antrean');
                  }}
                  className="rounded-2xl border border-[#DCE3D6] bg-white p-3.5 text-left transition hover:border-[#1B3B2B]"
                >
                  <p className="text-[11px] font-medium text-[#5C6F63]">Selesai</p>
                  <p className="mt-1 font-mono text-2xl font-extrabold text-[#1B3B2B] tabular-nums">
                    {clearedSessions.length}
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* ================= TAB 2: ANTREAN VERIFIKASI (SHOPEE-STYLE INLINE EXPAND) ================= */}
          {activeTab === 'antrean' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-bold text-[#1B3B2B]">Antrean Verifikasi</h1>
                  <p className="text-xs text-[#5C6F63]">
                    Ketuk kartu pendaki untuk membuka rincian &amp; tombol verifikasi langsung di tempat.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowScannerModal(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 text-xs font-bold text-[#F8F9F5]"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Scan QR</span>
                </button>
              </div>

              {/* Filter Pills */}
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
                        : 'border border-[#DCE3D6] bg-white text-[#5C6F63] hover:text-[#1B3B2B]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Inline Accordion Queue List */}
              {filteredQueue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-6 text-center text-xs text-[#5C6F63]">
                  Belum ada data antrean pada filter ini.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredQueue.map((session) => {
                    const isExpanded = expandedSessionId === session.id;
                    const checkinPhotos = getSessionCheckinPhotos(session);
                    const descentPhotos = getSessionDescentPhotos(session);
                    const highlights = session.descent_analysis
                      ? buildDiscrepancyHighlights({
                          recommendedStatus: session.descent_analysis.recommended_status,
                          comparisonRows: session.descent_analysis.comparison_rows,
                          extraItems: session.descent_analysis.extra_items_found,
                        })
                      : null;

                    return (
                      <div
                        key={session.id}
                        ref={(el) => {
                          itemRefs.current[session.id] = el;
                        }}
                        className={`overflow-hidden rounded-2xl border bg-white transition ${
                          isExpanded ? 'border-[#1B3B2B] shadow-sm' : 'border-[#DCE3D6]'
                        }`}
                      >
                        {/* Card Summary Header */}
                        <button
                          type="button"
                          onClick={() => {
                            const nextId = isExpanded ? null : session.id;
                            setExpandedSessionId(nextId);
                            if (nextId) {
                              requestAnimationFrame(() => {
                                itemRefs.current[nextId]?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'nearest',
                                });
                              });
                            }
                          }}
                          className="flex w-full items-center justify-between gap-3 p-3.5 text-left hover:bg-[#F8F9F5]"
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
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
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
                            </div>
                            <p className="text-sm font-bold text-[#1B3B2B]">
                              {session.group_name}
                            </p>
                            <p className="text-[11px] text-[#5C6F63]">
                              {session.mountain_name} · Jalur {session.trail_name} ·{' '}
                              {formatShortTime(session.verified_at)}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1 text-[#5C6F63]">
                            {isExpanded ? (
                              <ChevronUp className="h-5 w-5 text-[#1B3B2B]" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-5 w-5" aria-hidden="true" />
                            )}
                          </div>
                        </button>

                        {/* Shopee-Style Inline Expanded Detail Panel */}
                        {isExpanded && (
                          <div className="border-t border-[#EEF2EB] bg-[#F8F9F5]/65 p-4 space-y-3.5">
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

                            {/* Side-by-Side Before & After Photos */}
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-white">
                                <p className="border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-1.5 text-[11px] font-bold text-[#1B3B2B]">
                                  Foto Sebelum ({checkinPhotos.length})
                                </p>
                                {checkinPhotos.length > 0 ? (
                                  <div className="grid grid-cols-2 gap-1 p-1.5">
                                    {checkinPhotos.map((url, idx) => (
                                      <img
                                        key={`${idx}-${url.slice(0, 20)}`}
                                        src={url}
                                        alt={`Foto check-in ${idx + 1}`}
                                        referrerPolicy="no-referrer"
                                        className="h-36 w-full rounded-lg object-cover"
                                      />
                                    ))}
                                  </div>
                                ) : (
                                  <div className="flex h-36 flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-[#5C6F63]">
                                    <Eye className="h-4 w-4 opacity-60" aria-hidden="true" />
                                    <span>Tidak ada lampiran foto check-in</span>
                                  </div>
                                )}
                              </div>

                              <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-white">
                                <p className="border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-1.5 text-[11px] font-bold text-[#1B3B2B]">
                                  Foto Sesudah ({descentPhotos.length})
                                </p>
                                {descentPhotos.length > 0 ? (
                                  <div className="grid grid-cols-2 gap-1 p-1.5">
                                    {descentPhotos.map((url, idx) => (
                                      <img
                                        key={`${idx}-${url.slice(0, 20)}`}
                                        src={url}
                                        alt={`Foto turun ${idx + 1}`}
                                        referrerPolicy="no-referrer"
                                        className="h-36 w-full rounded-lg object-cover"
                                      />
                                    ))}
                                  </div>
                                ) : (
                                  <div className="flex h-36 flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-[#5C6F63]">
                                    <Eye className="h-4 w-4 opacity-60" aria-hidden="true" />
                                    <span>Belum ada foto sampah turun</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Target Waste Items List */}
                            <div className="divide-y divide-[#EEF2EB] rounded-xl border border-[#DCE3D6] bg-white">
                              {session.expected_waste_list.map((w) => (
                                <div
                                  key={w.id}
                                  className="flex items-center justify-between px-3 py-2 text-xs"
                                >
                                  <span className="font-medium text-[#1B3B2B]">
                                    {w.item_label}{' '}
                                    <span className="text-[10px] text-[#5C6F63]">
                                      ({WASTE_CATEGORY_META[w.category].shortLabel})
                                    </span>
                                  </span>
                                  <span className="font-mono font-bold tabular-nums">
                                    ×{w.quantity}
                                  </span>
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

                            {/* Concise Discrepancy Highlight & Comparison Table (No AI Narrative Box) */}
                            {session.descent_analysis && highlights && (
                              <>
                                <div
                                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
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

                                <div className="overflow-x-auto rounded-xl border border-[#DCE3D6] bg-white">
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

                                {/* Decision Buttons */}
                                <div className="space-y-2 pt-1">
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
                                        void handleFinalizeDescentDecision(
                                          session,
                                          'Setujui Match'
                                        );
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
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: RINGKASAN PENGELOLA ================= */}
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

          {/* ================= TAB 4: PROFIL & PENGATURAN PETUGAS ================= */}
          {activeTab === 'profil' && (
            <div className="space-y-4">
              <div>
                <h1 className="text-lg font-bold text-[#1B3B2B]">Profil &amp; Pengaturan Petugas</h1>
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

        {/* Bottom 4-Tab Bar for Petugas */}
        <nav
          aria-label="Navigasi Petugas"
          className="grid grid-cols-4 border-t border-[#E3E7DE] bg-white/95 px-2 py-2 pb-safe"
        >
          {(
            [
              ['beranda', 'Beranda', LayoutGrid],
              ['antrean', 'Antrean', ListChecks],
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
                className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-semibold transition ${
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
