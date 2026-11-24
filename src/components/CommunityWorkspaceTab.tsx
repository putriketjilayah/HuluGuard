import { useMemo, useRef, useState } from 'react';
import {
  Award,
  Camera,
  Image as ImageIcon,
  Leaf,
  Megaphone,
  Mountain,
  Pin,
  RotateCcw,
  Send,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { MOUNTAIN_REGISTRY } from '../constants/mountains';
import type {
  CommunityPost,
  CommunityPostTag,
  PrototypeAuthSession,
  StewardLeaderboardEntry,
} from '../types/prototype';
import { compressImageFile } from '../utils/imageCapture';
import { HuluGuardLogo } from './HuluGuardLogo';

interface CommunityWorkspaceTabProps {
  authSession: PrototypeAuthSession;
  posts: CommunityPost[];
  stewardsLeaderboard: StewardLeaderboardEntry[];
  onCreatePost: (params: {
    tag: CommunityPostTag;
    mountain_name: string;
    trail_name?: string;
    content: string;
    photo_url?: string;
    pinned?: boolean;
  }) => Promise<void>;
  onToggleSupport: (post: CommunityPost) => Promise<void>;
}

const HIKER_TAGS: CommunityPostTag[] = [
  'Info Jalur',
  'Aksi Bersih Gunung',
  'Tips Zero-Waste',
];

const OFFICER_TAGS: CommunityPostTag[] = [
  'Pengumuman Basecamp',
  'Info Jalur',
  'Aksi Bersih Gunung',
  'Tips Zero-Waste',
];

function formatRelativeDate(iso: string): string {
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

export function CommunityWorkspaceTab({
  authSession,
  posts,
  stewardsLeaderboard,
  onCreatePost,
  onToggleSupport,
}: CommunityWorkspaceTabProps) {
  const availableTags = authSession.role === 'PETUGAS' ? OFFICER_TAGS : HIKER_TAGS;

  const [selectedTag, setSelectedTag] = useState<CommunityPostTag>(
    authSession.role === 'PETUGAS' ? 'Pengumuman Basecamp' : 'Info Jalur'
  );
  const [mountainChoice, setMountainChoice] = useState<string>(
    MOUNTAIN_REGISTRY[0]?.mountain_name ?? 'Gunung Gede Pangrango'
  );
  const [manualMountain, setManualMountain] = useState('');
  const [trailName, setTrailName] = useState('');
  const [content, setContent] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [pinAnnouncement, setPinAnnouncement] = useState(authSession.role === 'PETUGAS');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [composerNotice, setComposerNotice] = useState<string | null>(null);

  const [filterTag, setFilterTag] = useState<'ALL' | CommunityPostTag>('ALL');
  const [filterMountain, setFilterMountain] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const actorUid = authSession.firebase_uid || authSession.user_id;

  const pinnedAnnouncements = useMemo(
    () =>
      posts.filter((p) => p.pinned || p.kind === 'announcement').slice(0, 3),
    [posts]
  );

  const filteredPosts = useMemo(() => {
    const queryLower = filterMountain.trim().toLowerCase();
    return posts.filter((p) => {
      if (filterTag !== 'ALL' && p.tag !== filterTag) return false;
      if (queryLower) {
        const hay = `${p.mountain_name} ${p.trail_name ?? ''} ${p.content} ${p.author_name}`.toLowerCase();
        if (!hay.includes(queryLower)) return false;
      }
      return true;
    });
  }, [posts, filterTag, filterMountain]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanContent = content.trim();
    if (!cleanContent) {
      setComposerNotice('Tulis pembaruan jalur, laporan aksi bersih, atau tips terlebih dahulu.');
      return;
    }

    const resolvedMountain =
      mountainChoice === '__MANUAL__'
        ? manualMountain.trim() || 'Gunung Indonesia'
        : mountainChoice;

    setIsSubmitting(true);
    setComposerNotice(null);
    try {
      await onCreatePost({
        tag: selectedTag,
        mountain_name: resolvedMountain,
        trail_name: trailName.trim() || undefined,
        content: cleanContent,
        photo_url: photoUrl,
        pinned:
          authSession.role === 'PETUGAS' &&
          (selectedTag === 'Pengumuman Basecamp' || pinAnnouncement),
      });
      setContent('');
      setTrailName('');
      setPhotoUrl(undefined);
      setComposerNotice('Kiriman berhasil dibagikan ke Komunitas HuluGuard.');
      setTimeout(() => setComposerNotice(null), 2600);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE3D6] bg-white px-4 py-3.5">
        <div className="flex items-center gap-3">
          <HuluGuardLogo size="sm" compactMarkOnly />
          <div>
            <h1 className="text-lg font-bold text-[#1B3B2B]">
              Komunitas Pendaki &amp; Basecamp
            </h1>
            <p className="text-xs text-[#5C6F63]">
              Kabar jalur terkini, aksi bersih gunung, pengumuman pos, dan apresiasi Zero-Waste Stewards.
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-[#5C6F63] tabular-nums">
          {posts.length} kiriman komunitas
        </span>
      </div>

      {/* Pinned Basecamp Announcements */}
      {pinnedAnnouncements.length > 0 && (
        <section aria-label="Pengumuman Basecamp" className="space-y-2.5">
          {pinnedAnnouncements.map((ann) => (
            <article
              key={ann.id}
              className="rounded-2xl border border-[#C8E3A6] bg-[#1B3B2B] p-4 text-[#F8F9F5]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#C8E3A6]">
                  <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Pengumuman Basecamp</span>
                  <span aria-hidden="true">·</span>
                  <span>{ann.mountain_name}</span>
                  {ann.trail_name && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{ann.trail_name}</span>
                    </>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C8E3A6]">
                  <Pin className="h-3 w-3" aria-hidden="true" />
                  <span>Disematkan Petugas</span>
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#F8F9F5]/95 sm:text-sm">
                {ann.content}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#C8E3A6]/85">
                <span>
                  {ann.author_name} · {formatRelativeDate(ann.created_at)}
                </span>
                <button
                  type="button"
                  onClick={() => void onToggleSupport(ann)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#264F3B] px-3 py-1 text-[11px] font-bold text-[#C8E3A6] transition hover:bg-[#2F5F48]"
                >
                  <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dukung</span>
                  <span className="font-mono tabular-nums">({ann.supporter_uids.length})</span>
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Multi-column Layout on Tablet & Desktop */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left Main Feed & Composer (8 cols) */}
        <div className="space-y-4 lg:col-span-8">
          {/* Composer Card */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3"
          >
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const compressed = await compressImageFile(file, 1024, 0.75);
                setPhotoUrl(compressed.dataUrl);
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#1B3B2B]">
                {authSession.role === 'PETUGAS'
                  ? 'Bagikan Pengumuman Basecamp / Info Jalur'
                  : 'Bagikan Info Jalur atau Aksi Bersih'}
              </p>
              <span className="text-[11px] text-[#5C6F63]">
                {authSession.display_name}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {availableTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(tag)}
                  className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    selectedTag === tag
                      ? 'bg-[#1B3B2B] text-[#F8F9F5]'
                      : 'border border-[#DCE3D6] bg-[#F8F9F5] text-[#5C6F63] hover:text-[#1B3B2B]'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={mountainChoice}
                onChange={(e) => setMountainChoice(e.target.value)}
                aria-label="Pilih gunung untuk kiriman"
                className="min-h-[40px] rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs font-medium text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
              >
                {MOUNTAIN_REGISTRY.map((m) => (
                  <option key={m.id} value={m.mountain_name}>
                    {m.mountain_name}
                  </option>
                ))}
                <option value="__MANUAL__">Gunung Lainnya (Ketik Manual)</option>
              </select>

              <input
                type="text"
                value={trailName}
                onChange={(e) => setTrailName(e.target.value)}
                placeholder="Jalur / Pos (mis. Selo → Suwanting)"
                className="min-h-[40px] rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
              />
            </div>

            {mountainChoice === '__MANUAL__' && (
              <input
                type="text"
                value={manualMountain}
                onChange={(e) => setManualMountain(e.target.value)}
                placeholder="Ketik nama gunung..."
                className="min-h-[40px] w-full rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
              />
            )}

            <textarea
              rows={3}
              maxLength={1000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                authSession.role === 'PETUGAS'
                  ? 'Tulis pengumuman cuaca, jam buka pos, atau informasi lintas jalur...'
                  : 'Ceritakan kondisi jalur, aksi bersih bersih, atau tips zero-waste untuk pendaki lain...'
              }
              className="w-full resize-none rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] p-3 text-xs leading-relaxed text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
            />

            {photoUrl && (
              <div className="relative overflow-hidden rounded-xl border border-[#DCE3D6]">
                <img
                  src={photoUrl}
                  alt="Pratinjau foto komunitas"
                  referrerPolicy="no-referrer"
                  className="max-h-52 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPhotoUrl(undefined)}
                  aria-label="Hapus foto kiriman"
                  className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-[#1B3B2B]/85 text-white hover:bg-[#B34232]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {authSession.role === 'PETUGAS' && (
              <label className="flex items-center gap-2 text-xs text-[#1B3B2B]">
                <input
                  type="checkbox"
                  checked={pinAnnouncement}
                  onChange={(e) => setPinAnnouncement(e.target.checked)}
                  className="h-4 w-4 accent-[#1B3B2B]"
                />
                <span className="font-semibold">
                  Sematkan di atas sebagai Pengumuman Basecamp
                </span>
              </label>
            )}

            {composerNotice && (
              <p className="rounded-xl border border-[#C8E3A6] bg-[#E8F0E4] px-3 py-2 text-xs font-medium text-[#1B3B2B]">
                {composerNotice}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs font-semibold text-[#1B3B2B] hover:bg-[#E8F0E4]"
              >
                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{photoUrl ? 'Ganti Foto' : 'Lampirkan Foto'}</span>
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] transition hover:bg-[#142D20] disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSubmitting ? 'Mengirim...' : 'Bagikan ke Komunitas'}</span>
              </button>
            </div>
          </form>

          {/* Filter Bar */}
          <div className="rounded-2xl border border-[#DCE3D6] bg-white p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={filterMountain}
                onChange={(e) => setFilterMountain(e.target.value)}
                placeholder="Cari gunung, jalur, atau kata kunci..."
                className="min-h-[38px] flex-1 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs text-[#1B3B2B] focus:border-[#1B3B2B] focus:bg-white focus:outline-none"
              />
              {(filterTag !== 'ALL' || filterMountain.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterTag('ALL');
                    setFilterMountain('');
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#DCE3D6] bg-[#F8F9F5] px-3 text-xs font-semibold text-[#1B3B2B] hover:bg-[#E8F0E4] whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Filter</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['ALL', ...OFFICER_TAGS] as const).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setFilterTag(tag)}
                  className={`min-h-[32px] rounded-lg px-2.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                    filterTag === tag
                      ? 'bg-[#C8E3A6] text-[#1B3B2B]'
                      : 'bg-[#F8F9F5] text-[#5C6F63] hover:text-[#1B3B2B]'
                  }`}
                >
                  {tag === 'ALL' ? 'Semua Topik' : tag}
                </button>
              ))}
            </div>
          </div>

          {/* Community Feed */}
          {filteredPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE3D6] bg-white p-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E8F0E4] text-[#1B3B2B]">
                <Mountain className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-bold text-[#1B3B2B]">
                  Tidak ada kiriman yang cocok dengan filter ini
                </p>
                <p className="mt-1 text-xs text-[#5C6F63]">
                  Coba reset filter pencarian atau bagikan info jalur terbaru dari pendakianmu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFilterTag('ALL');
                  setFilterMountain('');
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Filter</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-1">
              {filteredPosts.map((post) => {
                const isSupported = post.supporter_uids.includes(actorUid);
                return (
                  <article
                    key={post.id}
                    className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-[#1B3B2B]">{post.author_name}</span>
                          {post.author_role === 'PETUGAS' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#1B3B2B]">
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Petugas Basecamp</span>
                            </span>
                          ) : (
                            <span className="font-mono text-[11px] text-[#5C6F63]">
                              {post.author_hiker_id ?? ''}
                              {typeof post.author_trust_score === 'number'
                                ? ` · ★ ${post.author_trust_score.toFixed(1)}`
                                : ''}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5C6F63]">
                          <span className="font-semibold text-[#1B3B2B]">{post.tag}</span>
                          <span aria-hidden="true">·</span>
                          <span>{post.mountain_name}</span>
                          {post.trail_name && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{post.trail_name}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 text-[10px] text-[#8E9E93]">
                        {formatRelativeDate(post.created_at)}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-[#1B3B2B] sm:text-[13px]">
                      {post.content}
                    </p>

                    {post.photo_url && (
                      <div className="overflow-hidden rounded-xl border border-[#DCE3D6] bg-[#F8F9F5]">
                        <img
                          src={post.photo_url}
                          alt={`Foto ${post.mountain_name}`}
                          referrerPolicy="no-referrer"
                          className="max-h-60 w-full object-cover"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-[#EEF2EB] pt-2.5">
                      <span className="text-[11px] text-[#5C6F63]">
                        {post.pending_sync ? 'Menunggu sinkronisasi saat online' : 'Tersinkron ke komunitas'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onToggleSupport(post)}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition ${
                          isSupported
                            ? 'border-[#1B3B2B] bg-[#C8E3A6] text-[#1B3B2B]'
                            : 'border-[#DCE3D6] bg-[#F8F9F5] text-[#1B3B2B] hover:bg-[#E8F0E4]'
                        }`}
                      >
                        <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isSupported ? 'Didukung' : 'Dukung'}</span>
                        <span className="font-mono tabular-nums">
                          {post.supporter_uids.length}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Sticky Leaderboard: Papan Apresiasi Zero-Waste Stewards (4 cols) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-6">
          <div className="rounded-2xl border border-[#DCE3D6] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-[#EEF2EB] pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F0E4] text-[#1B3B2B]">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#1B3B2B]">
                    Zero-Waste Stewards
                  </h2>
                  <p className="text-[11px] text-[#5C6F63]">
                    Peringkat aksi Plus-One &amp; skor kepercayaan
                  </p>
                </div>
              </div>
              <Camera className="hidden" aria-hidden="true" />
            </div>

            {stewardsLeaderboard.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#5C6F63]">
                Belum ada data stewards tercatat.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF2EB]">
                {stewardsLeaderboard.slice(0, 8).map((entry, idx) => {
                  const isSelf =
                    (authSession.hiker_id && entry.hiker_id === authSession.hiker_id) ||
                    entry.uid === actorUid;
                  return (
                    <div
                      key={`${entry.hiker_id}-${entry.uid}`}
                      className={`flex items-center justify-between gap-2 py-2.5 ${
                        isSelf ? 'rounded-xl bg-[#E8F0E4]/65 px-2' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-extrabold tabular-nums ${
                            idx === 0
                              ? 'bg-[#1B3B2B] text-[#C8E3A6]'
                              : idx <= 2
                              ? 'bg-[#C8E3A6] text-[#1B3B2B]'
                              : 'bg-[#F8F9F5] text-[#5C6F63]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#1B3B2B]">
                            {entry.display_name} {isSelf ? '(Kamu)' : ''}
                          </p>
                          <p className="truncate text-[11px] text-[#5C6F63]">
                            {entry.city} · {entry.verified_hikes_count} pendakian
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="inline-flex items-center gap-1 font-mono text-xs font-extrabold text-[#1B3B2B] tabular-nums">
                          <Star className="h-3 w-3 fill-[#1B3B2B] text-[#1B3B2B]" aria-hidden="true" />
                          <span>{entry.trust_score.toFixed(1)}</span>
                        </p>
                        <p className="font-mono text-[10px] font-semibold text-[#8C623D] tabular-nums">
                          {entry.plus_one_count} Plus-One
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
