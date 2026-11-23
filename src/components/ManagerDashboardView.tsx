import { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Database,
  Eye,
  Filter,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import type { GroupVerificationSession, VerificationStatus } from '../types/prototype';
import { WASTE_CATEGORY_META, aggregateManagerDashboardStats } from '../utils/prototypeDomain';

interface ManagerDashboardViewProps {
  sessions: GroupVerificationSession[];
  onSwitchToBasecamp: () => void;
}

type SourceFilter = 'all' | 'live' | 'sample';
type StatusFilter = 'all' | VerificationStatus;

function formatShortTimestamp(iso: string): string {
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

function statusTextColor(status: VerificationStatus): string {
  if (status === 'Match') return 'text-[#263F35]';
  if (status === 'Plus-One') return 'text-[#8C623D]';
  return 'text-[#8C3B2B]';
}

export function ManagerDashboardView({
  sessions,
  onSwitchToBasecamp,
}: ManagerDashboardViewProps) {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    sessions[0]?.id ?? null
  );

  const stats = useMemo(() => aggregateManagerDashboardStats(sessions), [sessions]);

  const filteredSessions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (sourceFilter === 'live' && s.is_sample) return false;
      if (sourceFilter === 'sample' && !s.is_sample) return false;
      if (statusFilter !== 'all' && s.final_status !== statusFilter) return false;
      if (query) {
        const hay =
          `${s.group_name} ${s.mountain_name} ${s.trail_name} ${s.ranger_name}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [sessions, sourceFilter, statusFilter, searchQuery]);

  const activeSession = useMemo(() => {
    return (
      filteredSessions.find((s) => s.id === selectedSessionId) ??
      filteredSessions[0] ??
      sessions[0] ??
      null
    );
  }, [filteredSessions, selectedSessionId, sessions]);

  return (
    <main className="mx-auto w-full max-w-7xl space-y-5 px-4 py-5 pb-16 sm:px-6">
      {/* Dashboard Top Title & Source Transparency Notice */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#263F35]/15 bg-white/85 p-4 sm:flex-row sm:items-center sm:p-5">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#607565]">
            Langkah 4 · Monitoring Taman Nasional
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[#263F35]">
            Dashboard Pengelola Kawasan Pendakian
          </h1>
          <p className="mt-0.5 text-xs text-[#607565]">
            Menampilkan statistik agregat seluruh kelompok pendaki dengan pemisahan jelas antara{' '}
            <span className="font-semibold text-[#263F35]">Verifikasi Live Gemini Vision</span>{' '}
            dan <span className="font-semibold text-[#8C623D]">Data Sampel / Simulasi</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={onSwitchToBasecamp}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2 text-xs font-semibold text-[#263F35] hover:bg-[#EAE9DD]"
        >
          <span>Buka Pemeriksaan Basecamp</span>
        </button>
      </div>

      {/* KPI Strip: Total Kelompok, Match, Review, Plus-One */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#263F35]/15 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#607565]">
            <span>Total Kelompok</span>
            <Users className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-[#263F35] tabular-nums">
            {stats.totalGroups}
          </p>
          <p className="mt-1 text-[11px] text-[#607565] tabular-nums">
            <span className="font-semibold text-[#263F35]">{stats.liveGroupsCount}</span> Live ·{' '}
            <span className="font-semibold text-[#8C623D]">{stats.sampleGroupsCount}</span> Sampel
          </p>
        </div>

        <div className="rounded-2xl border border-[#263F35]/15 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#607565]">
            <span>Match (Lengkap)</span>
            <CheckCircle2 className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-[#263F35] tabular-nums">
            {stats.matchCount}
          </p>
          <p className="mt-1 text-[11px] text-[#607565] tabular-nums">
            {stats.totalGroups > 0
              ? `${Math.round((stats.matchCount / stats.totalGroups) * 100)}%`
              : '0%'}{' '}
            kepatuhan target awal
          </p>
        </div>

        <div className="rounded-2xl border border-[#8C3B2B]/25 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#8C3B2B]">
            <span>Review (Butuh Cek)</span>
            <ShieldAlert className="h-4 w-4 text-[#8C3B2B]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-[#8C3B2B] tabular-nums">
            {stats.reviewCount}
          </p>
          <p className="mt-1 text-[11px] text-[#607565]">
            Selisih jumlah atau kemasan butuh tindak lanjut
          </p>
        </div>

        <div className="rounded-2xl border border-[#8C623D]/25 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#8C623D]">
            <span>Plus-One (Reward)</span>
            <Award className="h-4 w-4 text-[#8C623D]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-3xl font-bold text-[#8C623D] tabular-nums">
            {stats.plusOneCount}
          </p>
          <p className="mt-1 text-[11px] text-[#607565] tabular-nums">
            +{stats.totalPlusOneExtraItems} item sampah jalur dipungut
          </p>
        </div>
      </section>

      {/* Grafik Komposisi Jenis Sampah */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#263F35]/15 bg-white p-4 sm:p-5 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#263F35]/10 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#263F35]">
                Grafik Komposisi Jenis Sampah Terverifikasi
              </h2>
              <p className="text-xs text-[#607565]">
                Proporsi 4 kategori sampah turun dari seluruh kelompok tercatat
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-[#263F35] tabular-nums">
              Total: {stats.totalDescentItems || stats.totalExpectedItems} item
            </span>
          </div>

          {/* Stacked Proportional Bar */}
          <div
            aria-label="Diagram batang proporsi jenis sampah"
            className="mt-4 flex h-5 w-full overflow-hidden rounded-lg bg-[#EAE9DD]"
          >
            {stats.composition.map((slice) =>
              slice.percentage > 0 ? (
                <div
                  key={slice.category}
                  style={{
                    width: `${slice.percentage}%`,
                    backgroundColor: slice.chartColor,
                  }}
                  title={`${slice.label}: ${slice.count} item (${slice.percentage}%)`}
                  className="h-full transition-all"
                />
              ) : null
            )}
          </div>

          {/* Per-Category Horizontal Bars */}
          <div className="mt-4 space-y-3">
            {stats.composition.map((row) => (
              <div key={row.category} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: row.chartColor }}
                    />
                    <span className="font-semibold text-[#263F35]">{row.label}</span>
                  </div>
                  <span className="font-mono text-xs text-[#263F35] tabular-nums">
                    {row.count} item ({row.percentage}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EAE9DD]/75">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(row.percentage > 0 ? 4 : 0, row.percentage)}%`,
                      backgroundColor: row.chartColor,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Operational Safeguards & Reusable Exclusion Summary */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/55 p-4 sm:p-5 lg:col-span-5">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-[#263F35]">
              Ringkasan Pencegahan &amp; Transparansi Data
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#263F35]/12 bg-white/90 p-3">
                <p className="text-[11px] font-medium text-[#607565]">
                  Perlengkapan Reusable Dikecualikan
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-[#263F35] tabular-nums">
                  {stats.totalReusableExcluded} item
                </p>
              </div>
              <div className="rounded-xl border border-[#263F35]/12 bg-white/90 p-3">
                <p className="text-[11px] font-medium text-[#607565]">
                  Total Target Wajib Turun
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-[#263F35] tabular-nums">
                  {stats.totalExpectedItems} item
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[#263F35]/15 bg-white/85 p-3.5 text-xs text-[#263F35]">
            <p className="flex items-center gap-1.5 font-bold">
              <Database className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
              <span>Penanda Sumber Catatan</span>
            </p>
            <p className="text-[#607565] leading-relaxed">
              Baris bertanda <span className="font-semibold text-[#8C623D]">Data Sampel / Simulasi</span> adalah skenario awal untuk demonstrasi alur Match, Review, dan Plus-One. Setiap sesi yang Anda verifikasi di Pos Basecamp akan muncul sebagai{' '}
              <span className="font-semibold text-[#263F35]">Verifikasi Live Gemini Vision</span>.
            </p>
          </div>
        </div>
      </section>

      {/* Filter Bar + Sessions Table & Inspector */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Session History Table */}
        <div className="rounded-2xl border border-[#263F35]/15 bg-white p-4 sm:p-5 lg:col-span-7">
          <div className="flex flex-col gap-3 border-b border-[#263F35]/10 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#263F35]">
              <Filter className="h-4 w-4 text-[#607565]" aria-hidden="true" />
              <span>Riwayat Verifikasi Kelompok</span>
            </h2>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#607565]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kelompok / gunung..."
                className="min-h-[38px] w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]/60 pl-8 pr-3 text-xs text-[#263F35] focus:border-[#263F35] focus:bg-white focus:outline-none sm:w-56"
              />
            </div>
          </div>

          {/* Filter Buttons */}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <div className="flex flex-wrap gap-1 rounded-lg bg-[#EAE9DD]/75 p-1">
              {(
                [
                  ['all', 'Semua Data'],
                  ['live', 'Verifikasi Live Gemini Vision'],
                  ['sample', 'Data Sampel / Simulasi'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSourceFilter(key)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    sourceFilter === key
                      ? 'bg-[#263F35] text-[#F7F5ED]'
                      : 'text-[#263F35]/80 hover:bg-white/60'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1 rounded-lg bg-[#EAE9DD]/75 p-1">
              {(['all', 'Match', 'Review', 'Plus-One'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    statusFilter === st
                      ? 'bg-[#8C623D] text-[#F7F5ED]'
                      : 'text-[#263F35]/80 hover:bg-white/60'
                  }`}
                >
                  {st === 'all' ? 'Semua Status' : st}
                </button>
              ))}
            </div>
          </div>

          {/* Session Rows */}
          <div className="mt-3 divide-y divide-[#263F35]/10 overflow-hidden rounded-xl border border-[#263F35]/12">
            {filteredSessions.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#607565]">
                Belum ada sesi yang cocok dengan filter saat ini.
              </div>
            ) : (
              filteredSessions.map((session) => {
                const isSelected = activeSession?.id === session.id;
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => setSelectedSessionId(session.id)}
                    className={`flex w-full flex-col gap-1.5 px-3.5 py-3 text-left transition ${
                      isSelected ? 'bg-[#EAE9DD]/70' : 'bg-white hover:bg-[#F7F5ED]/75'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#263F35]">
                        {session.hiker_id ? `${session.hiker_id} · ` : ''}
                        {session.group_name}
                      </span>
                      <span className={`font-mono text-xs font-bold ${statusTextColor(session.final_status)}`}>
                        {session.final_status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#607565]">
                      <span>
                        {session.mountain_name} · Jalur {session.trail_name} · {session.ranger_name}
                      </span>
                      <span
                        className={`font-semibold ${
                          session.is_sample ? 'text-[#8C623D]' : 'text-[#263F35]'
                        }`}
                      >
                        {session.is_sample
                          ? 'Data Sampel / Simulasi'
                          : 'Verifikasi Live Gemini Vision'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Session Inspector */}
        <div className="rounded-2xl border border-[#263F35]/15 bg-white p-4 sm:p-5 lg:col-span-5">
          {!activeSession ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-center text-xs text-[#607565]">
              <Eye className="h-5 w-5 opacity-60" aria-hidden="true" />
              <span>Pilih kelompok di sebelah kiri untuk melihat detail verifikasi.</span>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="border-b border-[#263F35]/10 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      activeSession.is_sample ? 'text-[#8C623D]' : 'text-[#263F35]'
                    }`}
                  >
                    {activeSession.is_sample
                      ? 'DATA SAMPEL / SIMULASI'
                      : 'VERIFIKASI LIVE GEMINI VISION'}
                  </span>
                  <span className="font-mono text-[11px] text-[#607565]">
                    {formatShortTimestamp(activeSession.verified_at)}
                  </span>
                </div>
                <h3 className="mt-1 text-base font-bold text-[#263F35]">
                  {activeSession.hiker_id ? `${activeSession.hiker_id} · ` : ''}
                  {activeSession.group_name}
                </h3>
                <p className="text-xs text-[#607565]">
                  {activeSession.mountain_name} (Jalur {activeSession.trail_name}) · Keputusan:{' '}
                  <span className="font-semibold text-[#263F35]">
                    {activeSession.ranger_decision}
                  </span>
                </p>
                {(activeSession.checkin_qr_digest || activeSession.descent_qr_digest) && (
                  <p className="mt-1 font-mono text-[11px] text-[#607565]">
                    {activeSession.checkin_qr_digest
                      ? `QR Check-in: ${activeSession.checkin_qr_digest}`
                      : ''}
                    {activeSession.checkin_qr_digest && activeSession.descent_qr_digest
                      ? ' · '
                      : ''}
                    {activeSession.descent_qr_digest
                      ? `QR Descent: ${activeSession.descent_qr_digest}`
                      : ''}
                  </p>
                )}
              </div>

              {(activeSession.checkin_photo_url || activeSession.descent_photo_url) && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="overflow-hidden rounded-lg border border-[#263F35]/12 bg-[#EAE9DD]/40">
                    <p className="px-2 py-1 text-[10px] font-semibold text-[#607565]">
                      Check-in
                    </p>
                    {activeSession.checkin_photo_url ? (
                      <img
                        src={activeSession.checkin_photo_url}
                        alt="Check-in"
                        referrerPolicy="no-referrer"
                        className="h-28 w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-28 items-center justify-center text-[11px] text-[#607565]">
                        Tidak ada foto
                      </div>
                    )}
                  </div>
                  <div className="overflow-hidden rounded-lg border border-[#263F35]/12 bg-[#EAE9DD]/40">
                    <p className="px-2 py-1 text-[10px] font-semibold text-[#607565]">
                      Turun (Descent)
                    </p>
                    {activeSession.descent_photo_url ? (
                      <img
                        src={activeSession.descent_photo_url}
                        alt="Descent"
                        referrerPolicy="no-referrer"
                        className="h-28 w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-28 items-center justify-center text-[11px] text-[#607565]">
                        Tidak ada foto
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeSession.descent_analysis && (
                <div className="rounded-xl border border-[#263F35]/12 bg-[#F7F5ED]/75 p-3 text-xs text-[#263F35]">
                  <p className="mb-1 flex items-center gap-1.5 font-bold">
                    <Sparkles className="h-3.5 w-3.5 text-[#8C623D]" aria-hidden="true" />
                    <span>Analisis Perbandingan AI</span>
                  </p>
                  <p className="leading-relaxed text-[#263F35]/90">
                    {activeSession.descent_analysis.ai_explanation}
                  </p>
                </div>
              )}

              {activeSession.descent_analysis && (
                <div className="overflow-hidden rounded-xl border border-[#263F35]/12">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#263F35]/12 bg-[#EAE9DD]/60">
                        <th className="px-3 py-2 font-semibold">Kategori</th>
                        <th className="px-2 py-2 text-right font-semibold">Target</th>
                        <th className="px-2 py-2 text-right font-semibold">Turun</th>
                        <th className="px-3 py-2 text-right font-semibold">Selisih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#263F35]/10">
                      {activeSession.descent_analysis.comparison_rows.map((row) => (
                        <tr key={row.category}>
                          <td className="px-3 py-2 font-medium text-[#263F35]">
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
                                ? 'text-[#8C3B2B]'
                                : row.difference > 0
                                ? 'text-[#8C623D]'
                                : 'text-[#263F35]'
                            }`}
                          >
                            {row.difference > 0 ? `+${row.difference}` : row.difference}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 px-3 py-2.5 text-xs text-[#263F35]">
                <span className="font-semibold">Catatan Ranger: </span>
                <span className="text-[#607565]">{activeSession.ranger_note}</span>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
