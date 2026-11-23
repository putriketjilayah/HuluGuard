import { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Eye,
  LogOut,
  QrCode,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  GroupVerificationSession,
  PrototypeAuthSession,
  RangerFinalDecision,
  VerificationStatus,
} from '../types/prototype';
import {
  WASTE_CATEGORY_META,
  aggregateManagerDashboardStats,
  mapDecisionToFinalStatus,
} from '../utils/prototypeDomain';
import { parseHikerQrOrLookupInput } from '../utils/prototypeQr';

interface OfficerWorkspaceProps {
  authSession: PrototypeAuthSession;
  allSessions: GroupVerificationSession[];
  onUpsertSession: (session: GroupVerificationSession) => Promise<void>;
  onSwitchToHikerPortal: () => void;
  onLogout: () => void;
}

type OfficerTab = 'checkin' | 'descent' | 'summary';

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

export function OfficerWorkspace({
  authSession,
  allSessions,
  onUpsertSession,
  onSwitchToHikerPortal,
  onLogout,
}: OfficerWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<OfficerTab>('checkin');
  const [qrInput, setQrInput] = useState('');
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    allSessions.find((s) => !s.is_sample)?.id ?? allSessions[0]?.id ?? null
  );
  const [officerNote, setOfficerNote] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const stats = useMemo(() => aggregateManagerDashboardStats(allSessions), [allSessions]);

  const checkinQueue = useMemo(
    () =>
      allSessions.filter(
        (s) =>
          !s.is_sample &&
          (s.expedition_stage === 'QR_CHECKIN_ISSUED' || s.expedition_stage === 'ACTIVE_HIKING')
      ),
    [allSessions]
  );

  const descentQueue = useMemo(
    () =>
      allSessions.filter(
        (s) =>
          s.expedition_stage === 'DESCENT_ANALYZED' ||
          s.expedition_stage === 'CLEARED' ||
          s.descent_analysis !== null
      ),
    [allSessions]
  );

  const selectedSession = useMemo(
    () => allSessions.find((s) => s.id === selectedSessionId) ?? allSessions[0] ?? null,
    [allSessions, selectedSessionId]
  );

  const handleScanOrLookupQr = () => {
    const parsed = parseHikerQrOrLookupInput(qrInput);
    if (!parsed.ok) {
      setScanMessage(parsed.message);
      return;
    }

    if (parsed.kind === 'CHECKIN') {
      const match = allSessions.find(
        (s) =>
          s.id === parsed.payload.session_id ||
          (s.hiker_id && s.hiker_id === parsed.payload.hiker_id)
      );
      if (!match) {
        setScanMessage(
          `QR Check-in (${parsed.payload.hiker_id}) tidak ditemukan di database sesi lokal.`
        );
        return;
      }
      setSelectedSessionId(match.id);
      setActiveTab('checkin');
      setScanMessage(
        `QR Check-in terdeteksi: ${match.group_name} (${match.hiker_id ?? ''}) — ${parsed.payload.total_expected} item.`
      );
      return;
    }

    if (parsed.kind === 'DESCENT') {
      const match = allSessions.find(
        (s) =>
          s.id === parsed.payload.session_id ||
          (s.hiker_id && s.hiker_id === parsed.payload.hiker_id)
      );
      if (!match) {
        setScanMessage(
          `QR Turun (${parsed.payload.hiker_id}) tidak ditemukan di database sesi lokal.`
        );
        return;
      }
      setSelectedSessionId(match.id);
      setActiveTab('descent');
      setScanMessage(
        `QR Turun terdeteksi: Status AI "${parsed.payload.recommended_status}" untuk ${match.group_name}.`
      );
      return;
    }

    const byId = allSessions.find(
      (s) =>
        s.hiker_id?.toUpperCase() === parsed.identifier ||
        s.id.toUpperCase() === parsed.identifier ||
        s.checkin_qr_digest?.toUpperCase() === parsed.identifier ||
        s.descent_qr_digest?.toUpperCase() === parsed.identifier
    );
    if (!byId) {
      setScanMessage(`Tidak ada catatan untuk "${parsed.identifier}".`);
      return;
    }
    setSelectedSessionId(byId.id);
    setActiveTab(byId.descent_analysis ? 'descent' : 'checkin');
    setScanMessage(`Sesi ${byId.hiker_id ?? byId.group_name} dibuka.`);
  };

  const handleVerifyCheckinBarangSesuai = async (session: GroupVerificationSession) => {
    setIsUpdating(true);
    const now = new Date().toISOString();
    await onUpsertSession({
      ...session,
      ranger_name: authSession.display_name,
      expedition_stage: 'ACTIVE_HIKING',
      checkin_verified_at: now,
      verified_at: now,
    });
    setScanMessage(
      `Check-in ${session.hiker_id ?? session.group_name} diverifikasi! Status resmi AKTIF MENDAKI.`
    );
    setIsUpdating(false);
  };

  const handleFinalizeDescentDecision = async (
    session: GroupVerificationSession,
    decision: RangerFinalDecision
  ) => {
    setIsUpdating(true);
    const now = new Date().toISOString();
    const finalStatus: VerificationStatus = mapDecisionToFinalStatus(decision);
    await onUpsertSession({
      ...session,
      ranger_name: authSession.display_name,
      expedition_stage: 'CLEARED',
      final_status: finalStatus,
      ranger_decision: decision,
      ranger_note:
        officerNote.trim() ||
        `Keputusan akhir Petugas (${authSession.display_name}): ${decision}.`,
      cleared_at: now,
      verified_at: now,
    });
    setOfficerNote('');
    setScanMessage(
      `QR Turun ${session.hiker_id ?? session.group_name} selesai (${decision}).`
    );
    setIsUpdating(false);
  };

  return (
    <div className="min-h-dvh bg-[#EDF1EA] sm:py-6">
      <div className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col justify-between bg-[#F8F9F5] sm:min-h-[840px] sm:rounded-3xl sm:border sm:border-[#DCE3D6] sm:shadow-sm">
        <div className="space-y-5 p-4 sm:p-6">
          {/* Header Top */}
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
                onClick={onSwitchToHikerPortal}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs font-bold text-[#1B3B2B] hover:bg-[#E8F0E4]"
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mode Pendaki</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Keluar"
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DCE3D6] bg-white px-3 text-xs font-semibold text-[#B34232] hover:bg-[#FDF1EF]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </header>

          {/* Officer QR Scan / Lookup Input */}
          <div className="rounded-2xl border border-[#DCE3D6] bg-white p-3.5 space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-bold text-[#1B3B2B]">
              <QrCode className="h-4 w-4 text-[#1B3B2B]" aria-hidden="true" />
              <span>Pindai / Muat QR Check-in atau QR Turun Pendaki</span>
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                placeholder="Tempel teks QR HuluGuard, ID Pendaki (HGR-...), atau Digest (HG-...)"
                className="min-h-[42px] flex-1 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={handleScanOrLookupQr}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
              >
                <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cari &amp; Buka Sesi</span>
              </button>
            </div>
            {scanMessage && (
              <p className="rounded-xl bg-[#E8F0E4] px-3 py-2 text-xs font-medium text-[#1B3B2B]">
                {scanMessage}
              </p>
            )}
          </div>

          {/* Officer Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#E8F0E4] p-1">
            {(
              [
                ['checkin', `Verifikasi Naik (${checkinQueue.length})`],
                ['descent', `Verifikasi Turun (${descentQueue.length})`],
                ['summary', 'Ringkasan'],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`min-h-[40px] rounded-xl px-2 py-1.5 text-xs font-bold transition ${
                  activeTab === tabKey
                    ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                    : 'text-[#1B3B2B]/80 hover:bg-white/60'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* ================= OFFICER TAB 1: VERIFIKASI QR CHECK-IN ================= */}
          {activeTab === 'checkin' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="space-y-2 md:col-span-5">
                <p className="text-xs font-bold text-[#1B3B2B]">
                  Antrean Check-in Pendaki
                </p>
                {checkinQueue.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-4 text-xs text-[#5C6F63]">
                    Belum ada pendaki menunggu verifikasi naik. Buat check-in dari akun Pendaki atau gunakan tab Verifikasi Turun.
                  </p>
                ) : (
                  checkinQueue.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedSessionId(item.id)}
                      className={`w-full rounded-2xl border p-3 text-left transition ${
                        selectedSession?.id === item.id
                          ? 'border-[#1B3B2B] bg-[#E8F0E4]/75'
                          : 'border-[#DCE3D6] bg-white hover:bg-[#F8F9F5]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[#1B3B2B]">
                          {item.hiker_id ?? item.id.slice(0, 10)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            item.checkin_verified_at
                              ? 'bg-[#C8E3A6] text-[#1B3B2B]'
                              : 'bg-[#F8F2EC] text-[#8C623D]'
                          }`}
                        >
                          {item.checkin_verified_at ? 'Aktif Mendaki' : 'Menunggu Scan'}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-[#1B3B2B]">{item.group_name}</p>
                      <p className="text-[11px] text-[#5C6F63]">
                        {item.mountain_name} · {item.expected_waste_list.reduce((a, b) => a + b.quantity, 0)} item
                      </p>
                    </button>
                  ))
                )}
              </div>

              <div className="md:col-span-7">
                {selectedSession ? (
                  <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EEF2EB] pb-2.5">
                      <div>
                        <p className="font-mono text-[11px] font-bold text-[#5C6F63]">
                          {selectedSession.hiker_id ?? selectedSession.id}
                        </p>
                        <h2 className="text-base font-bold text-[#1B3B2B]">
                          {selectedSession.group_name}
                        </h2>
                        <p className="text-xs text-[#5C6F63]">
                          {selectedSession.mountain_name} (Jalur {selectedSession.trail_name})
                        </p>
                      </div>
                      {selectedSession.checkin_qr_digest && (
                        <span className="rounded-lg bg-[#E8F0E4] px-2.5 py-1 font-mono text-[11px] font-bold text-[#1B3B2B]">
                          {selectedSession.checkin_qr_digest}
                        </span>
                      )}
                    </div>

                    {selectedSession.checkin_photo_url && (
                      <img
                        src={selectedSession.checkin_photo_url}
                        alt="Foto barang bawaan pendaki"
                        referrerPolicy="no-referrer"
                        className="max-h-56 w-full rounded-xl bg-[#1B3B2B]/5 object-contain"
                      />
                    )}

                    <div className="divide-y divide-[#EEF2EB] rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]">
                      {selectedSession.expected_waste_list.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-center justify-between px-3 py-2 text-xs"
                        >
                          <span className="font-medium text-[#1B3B2B]">
                            {w.item_label}{' '}
                            <span className="text-[10px] text-[#5C6F63]">
                              ({WASTE_CATEGORY_META[w.category].label})
                            </span>
                          </span>
                          <span className="font-mono font-bold tabular-nums">×{w.quantity}</span>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={isUpdating || Boolean(selectedSession.checkin_verified_at)}
                      onClick={() => void handleVerifyCheckinBarangSesuai(selectedSession)}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1B3B2B] px-4 py-2 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20] disabled:bg-[#C8E3A6] disabled:text-[#1B3B2B]"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {selectedSession.checkin_verified_at
                          ? 'Barang Terverifikasi · Resmi Aktif Mendaki ✓'
                          : 'Verifikasi Barang Sesuai (Aktifkan Pendakian)'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-[#DCE3D6] bg-white text-xs text-[#5C6F63]">
                    Pilih pendaki di sebelah kiri atau pindai QR Check-in.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= OFFICER TAB 2: VERIFIKASI QR TURUN (SIDE-BY-SIDE) ================= */}
          {activeTab === 'descent' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="space-y-2 md:col-span-4">
                <p className="text-xs font-bold text-[#1B3B2B]">Sesi Turun Gunung</p>
                {descentQueue.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedSessionId(item.id)}
                    className={`w-full rounded-2xl border p-3 text-left transition ${
                      selectedSession?.id === item.id
                        ? 'border-[#1B3B2B] bg-[#E8F0E4]/75'
                        : 'border-[#DCE3D6] bg-white hover:bg-[#F8F9F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#1B3B2B]">
                        {item.hiker_id ?? (item.is_sample ? 'SAMPEL' : item.id.slice(0, 8))}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          item.final_status === 'Review'
                            ? 'bg-[#FDF1EF] text-[#B34232]'
                            : item.final_status === 'Plus-One'
                            ? 'bg-[#F8F2EC] text-[#8C623D]'
                            : 'bg-[#C8E3A6] text-[#1B3B2B]'
                        }`}
                      >
                        {item.final_status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-[#1B3B2B]">{item.group_name}</p>
                    <p className="text-[10px] text-[#5C6F63]">
                      {item.mountain_name} · {formatShortTime(item.verified_at)}
                    </p>
                  </button>
                ))}
              </div>

              <div className="md:col-span-8">
                {selectedSession ? (
                  <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2EB] pb-2.5">
                      <div>
                        <h2 className="text-base font-bold text-[#1B3B2B]">
                          {selectedSession.hiker_id ? `${selectedSession.hiker_id} · ` : ''}
                          {selectedSession.group_name}
                        </h2>
                        <p className="text-xs text-[#5C6F63]">
                          {selectedSession.mountain_name} · Jalur {selectedSession.trail_name}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#E8F0E4] px-3 py-1 text-[11px] font-bold text-[#1B3B2B]">
                        AI: {selectedSession.ai_recommended_status}
                      </span>
                    </div>

                    {/* Side-by-Side Before & After Comparison Photos */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]">
                        <p className="border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-1.5 text-[11px] font-bold text-[#1B3B2B]">
                          Foto Sebelum (Check-in)
                        </p>
                        {selectedSession.checkin_photo_url ? (
                          <img
                            src={selectedSession.checkin_photo_url}
                            alt="Foto sebelum mendaki"
                            referrerPolicy="no-referrer"
                            className="h-44 w-full object-contain"
                          />
                        ) : (
                          <div className="flex h-44 flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-[#5C6F63]">
                            <Eye className="h-4 w-4 opacity-60" aria-hidden="true" />
                            <span>Data simulasi tanpa foto lampiran</span>
                          </div>
                        )}
                      </div>

                      <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]">
                        <p className="border-b border-[#DCE3D6] bg-[#E8F0E4]/65 px-3 py-1.5 text-[11px] font-bold text-[#1B3B2B]">
                          Foto Sesudah (Sampah Turun)
                        </p>
                        {selectedSession.descent_photo_url ? (
                          <img
                            src={selectedSession.descent_photo_url}
                            alt="Foto sampah turun"
                            referrerPolicy="no-referrer"
                            className="h-44 w-full object-contain"
                          />
                        ) : (
                          <div className="flex h-44 flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-[#5C6F63]">
                            <Eye className="h-4 w-4 opacity-60" aria-hidden="true" />
                            <span>Data simulasi / belum unggah foto turun</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* AI Explanation */}
                    {selectedSession.descent_analysis && (
                      <>
                        <div className="rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] p-3 text-xs text-[#1B3B2B]">
                          <p className="flex items-center gap-1.5 font-bold">
                            <Sparkles className="h-3.5 w-3.5 text-[#8C623D]" aria-hidden="true" />
                            <span>Penjelasan Singkat Gemini Vision</span>
                          </p>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#5C6F63]">
                            {selectedSession.descent_analysis.ai_explanation}
                          </p>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-[#DCE3D6]">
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
                              {selectedSession.descent_analysis.comparison_rows.map((row) => (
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
                      </>
                    )}

                    {/* Final Human Decision Controls */}
                    <div className="space-y-2.5 border-t border-[#EEF2EB] pt-3">
                      <input
                        type="text"
                        value={officerNote}
                        onChange={(e) => setOfficerNote(e.target.value)}
                        placeholder="Catatan keputusan petugas (opsional)"
                        className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:outline-none"
                      />

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() =>
                            void handleFinalizeDescentDecision(selectedSession, 'Setujui Match')
                          }
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#1B3B2B] px-3 py-2 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Setujui Match</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() =>
                            void handleFinalizeDescentDecision(
                              selectedSession,
                              'Catat Kekurangan / Tindak Lanjut'
                            )
                          }
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#B34232]/35 bg-[#FDF1EF] px-3 py-2 text-xs font-bold text-[#B34232]"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Catat Kekurangan</span>
                        </button>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() =>
                            void handleFinalizeDescentDecision(
                              selectedSession,
                              'Verifikasi Reward Plus-One'
                            )
                          }
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#C8E3A6] px-3 py-2 text-xs font-bold text-[#1B3B2B]"
                        >
                          <Award className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reward Plus-One</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-[#DCE3D6] bg-white text-xs text-[#5C6F63]">
                    Pilih sesi di sebelah kiri untuk melihat foto sebelum-sesudah.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= OFFICER TAB 3: RINGKASAN PENGELOLA ================= */}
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
                          style={{ width: `${Math.max(row.percentage > 0 ? 4 : 0, row.percentage)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="border-t border-[#E3E7DE] bg-[#E8F0E4]/55 px-4 py-3 text-center text-[10px] text-[#5C6F63]">
          Active Engine: Gemini Multimodal Vision (Semifinal Prototype) | Edge YOLOv11n Offline Mode: Scheduled for Final Day
        </footer>
      </div>
    </div>
  );
}
