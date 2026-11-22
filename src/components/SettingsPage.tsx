import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  KeyRound,
  LogOut,
  Mountain,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  UserCircle2,
} from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import { loadCustomOnnxModelFromFile } from '../services/onnxInferenceService';
import type {
  AppSettings,
  ExpeditionRecord,
  HikerPhone,
  HikerProfile,
  LanguageCode,
  MountainCatalogAuditEntry,
  MountainRegistry,
  OfficerSession,
  SyncLogEntry,
  SyncQueueItem,
  TrailOperationalStatus,
  UserRole,
} from '../types/huluguard';
import { maskPhoneNumber, normalizePhoneE164 } from '../utils/hikerDomain';
import { compressImageFile } from '../utils/imageCapture';
import {
  getCatalogCompletenessStats,
  validateMountainImportPayload,
} from '../utils/mountainCatalogDomain';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsPageProps {
  role: UserRole;
  activeHiker: HikerProfile;
  phones: HikerPhone[];
  settings: AppSettings;
  officerSession: OfficerSession | null;
  expeditions: ExpeditionRecord[];
  syncQueue: SyncQueueItem[];
  syncLogs: SyncLogEntry[];
  mountainCatalog: MountainRegistry[];
  catalogAudits: MountainCatalogAuditEntry[];
  offlineState: OfflineAppState;
  onChangeLanguage: (lang: LanguageCode) => void;
  onUpdateFullName: (fullName: string) => Promise<void>;
  onUpdatePhone: (e164Phone: string) => Promise<void>;
  onUpdateAvatar: (dataUrl: string | null) => Promise<void>;
  onUpdatePassword: (newPassword: string) => Promise<{ ok: boolean; errorMessage?: string }>;
  onUpdateTrailStatus: (params: {
    mountainId: string;
    trailId: string;
    operationalStatus: TrailOperationalStatus;
    reason: string;
  }) => Promise<{ ok: boolean; errorMessage?: string }>;
  onImportMountainCatalog: (params: {
    entries: MountainRegistry[];
    reason: string;
  }) => Promise<{ ok: boolean; errorMessage?: string }>;
  onSimulateSync: () => Promise<{ ok: boolean; errorMessage: string | null }>;
  onSimulateConflict: () => Promise<void>;
  onResetDemo: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  role,
  activeHiker,
  phones,
  settings,
  officerSession,
  expeditions,
  syncQueue,
  syncLogs,
  mountainCatalog,
  catalogAudits,
  offlineState,
  onChangeLanguage,
  onUpdateFullName,
  onUpdatePhone,
  onUpdateAvatar,
  onUpdatePassword,
  onUpdateTrailStatus,
  onImportMountainCatalog,
  onSimulateSync,
  onSimulateConflict,
  onResetDemo,
  onClearAll,
  onDeleteAccount,
  onLogout,
}) => {
  const { language, t, formatDateTime } = useI18n();
  const onnxInputId = useId();
  const avatarInputId = useId();

  // Hiker Account & Profile editing
  const [nameInput, setNameInput] = useState(activeHiker.full_name);
  const [nameNotice, setNameNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneNotice, setPhoneNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Hiker Password update
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordNotice, setPasswordNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [savingPassword, setSavingPassword] = useState(false);

  // Sync & ONNX states
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [conflictTriggered, setConflictTriggered] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadingOnnx, setLoadingOnnx] = useState(false);
  const [onnxNotice, setOnnxNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Officer Mountain Catalog Admin states
  const [adminMountainId, setAdminMountainId] = useState(mountainCatalog[0]?.id ?? '');
  const adminMountain = useMemo(
    () =>
      mountainCatalog.find((m) => m.id === adminMountainId) ?? mountainCatalog[0],
    [mountainCatalog, adminMountainId]
  );
  const [adminTrailId, setAdminTrailId] = useState(adminMountain?.trails[0]?.id ?? '');
  const adminTrail = useMemo(
    () =>
      adminMountain?.trails.find((tr) => tr.id === adminTrailId) ??
      adminMountain?.trails[0],
    [adminMountain, adminTrailId]
  );
  const [adminStatus, setAdminStatus] = useState<TrailOperationalStatus>(
    adminTrail?.operational_status ?? 'OPEN'
  );
  const [adminReason, setAdminReason] = useState('');
  const [adminNotice, setAdminNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  const [importJsonText, setImportJsonText] = useState('');
  const [importReason, setImportReason] = useState('');
  const [importNotice, setImportNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setNameInput(activeHiker.full_name);
  }, [activeHiker.full_name]);

  useEffect(() => {
    if (adminMountain && !adminMountain.trails.some((tr) => tr.id === adminTrailId)) {
      const firstTrail = adminMountain.trails[0];
      if (firstTrail) {
        setAdminTrailId(firstTrail.id);
        setAdminStatus(firstTrail.operational_status);
      }
    }
  }, [adminMountain, adminTrailId]);

  useEffect(() => {
    if (adminTrail) {
      setAdminStatus(adminTrail.operational_status);
    }
  }, [adminTrail]);

  const hikerPhones = phones.filter((p) => p.hiker_id === activeHiker.id);
  const primaryPhone = hikerPhones.find((p) => p.is_primary) ?? hikerPhones[0] ?? null;

  const pendingItems = syncQueue.filter(
    (q) => q.status === 'PENDING' || q.status === 'FAILED'
  );
  const hasConflictRecord = expeditions.some(
    (e) => e.sync_status === 'CONFLICT_REVIEW'
  );
  const catalogStats = useMemo(
    () => getCatalogCompletenessStats(mountainCatalog),
    [mountainCatalog]
  );

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarNotice(null);
    try {
      const compressed = await compressImageFile(file, 256, 0.8);
      await onUpdateAvatar(compressed.dataUrl);
      setAvatarNotice({ ok: true, text: t('settings.avatarSaved') });
    } catch {
      setAvatarNotice({ ok: false, text: t('settings.avatarError') });
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameNotice(null);
    if (nameInput.trim().length < 2) {
      setNameNotice({ ok: false, text: t('profile.invalidNameError') });
      return;
    }
    await onUpdateFullName(nameInput.trim());
    setNameNotice({ ok: true, text: t('profile.nameSaved') });
  };

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneNotice(null);
    const e164 = normalizePhoneE164(phoneInput);
    if (!e164) {
      setPhoneNotice({ ok: false, text: t('profile.invalidPhoneError') });
      return;
    }
    await onUpdatePhone(e164);
    setPhoneInput('');
    setPhoneNotice({ ok: true, text: t('profile.phoneUpdated') });
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);
    if (!offlineState.isOnline) {
      setPasswordNotice({ ok: false, text: t('settings.passwordOfflineError') });
      return;
    }
    if (newPassword.trim().length < 6) {
      setPasswordNotice({ ok: false, text: t('settings.passwordLengthError') });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordNotice({ ok: false, text: t('settings.passwordMismatchError') });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await onUpdatePassword(newPassword);
      if (res.ok) {
        setNewPassword('');
        setConfirmPassword('');
        setPasswordNotice({ ok: true, text: t('settings.passwordSaved') });
      } else {
        setPasswordNotice({
          ok: false,
          text: res.errorMessage ?? t('settings.passwordOfflineError'),
        });
      }
    } finally {
      setSavingPassword(false);
    }
  };

  const handleUpdateTrailStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminMountain || !adminTrail) return;
    setAdminNotice(null);
    if (adminReason.trim().length < 3) {
      setAdminNotice({ ok: false, text: t('descentVerify.reviseErrorReason') });
      return;
    }
    setAdminBusy(true);
    try {
      const res = await onUpdateTrailStatus({
        mountainId: adminMountain.id,
        trailId: adminTrail.id,
        operationalStatus: adminStatus,
        reason: adminReason.trim(),
      });
      if (res.ok) {
        setAdminReason('');
        setAdminNotice({
          ok: true,
          text: `${adminMountain.mountain_name} (${adminTrail.trail_name}) → ${adminStatus}`,
        });
      } else {
        setAdminNotice({
          ok: false,
          text: res.errorMessage ?? 'Gagal memperbarui status jalur.',
        });
      }
    } finally {
      setAdminBusy(false);
    }
  };

  const handleImportCatalogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportNotice(null);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(importJsonText);
    } catch {
      setImportNotice({ ok: false, text: 'JSON tidak valid.' });
      return;
    }
    const validated = validateMountainImportPayload(parsedJson);
    if (!validated.ok) {
      setImportNotice({
        ok: false,
        text: validated.errors.join(' ') || 'Format katalog gunung tidak valid.',
      });
      return;
    }
    if (importReason.trim().length < 3) {
      setImportNotice({ ok: false, text: t('descentVerify.reviseErrorReason') });
      return;
    }
    setAdminBusy(true);
    try {
      const res = await onImportMountainCatalog({
        entries: validated.items,
        reason: importReason.trim(),
      });
      if (res.ok) {
        setImportJsonText('');
        setImportReason('');
        setImportNotice({
          ok: true,
          text: `Berhasil mengimpor ${validated.items.length} data gunung.`,
        });
      } else {
        setImportNotice({ ok: false, text: res.errorMessage ?? 'Gagal impor katalog.' });
      }
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRunSync = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await onSimulateSync();
      if (res.ok) {
        setSyncNotice({ ok: true, text: t('settings.syncSuccessNotice') });
      } else {
        setSyncNotice({
          ok: false,
          text: t('settings.syncFailureNotice', { reason: res.errorMessage ?? '' }),
        });
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleTriggerConflict = async () => {
    await onSimulateConflict();
    setConflictTriggered(true);
  };

  const handleUploadOnnxFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingOnnx(true);
    setOnnxNotice(null);
    try {
      const res = await loadCustomOnnxModelFromFile(file);
      await offlineState.refreshCapabilities();
      if (res.ok) {
        setOnnxNotice({
          ok: true,
          text: t('settings.onnxUploadSuccess', { name: file.name }),
        });
      } else {
        setOnnxNotice({
          ok: false,
          text: t('settings.onnxUploadError', { reason: res.message ?? 'INVALID_ONNX' }),
        });
      }
    } finally {
      setLoadingOnnx(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
          {t('settings.title')}
        </h1>
        <p className="text-sm text-[#3E5246] max-w-2xl">
          {t('settings.subtitle')}
        </p>
      </div>

      {/* 1. Hiker Account, Avatar, Name, Phone & Password */}
      {role === 'pendaki' && (
        <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5">
          <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
            <UserCircle2 className="h-5 w-5 text-[#607565]" aria-hidden="true" />
            <h2>{t('settings.accountSectionTitle')}</h2>
          </div>

          {/* Avatar & Permanent IDs */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-4">
            <div className="shrink-0">
              {activeHiker.avatar_data_url ? (
                <img
                  src={activeHiker.avatar_data_url}
                  alt={activeHiker.full_name}
                  data-testid="settings-avatar-img"
                  className="h-16 w-16 rounded-full object-cover border border-[#263F35]/20"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[#263F35]/15 bg-[#F7F5ED]">
                  <UserCircle2 className="h-9 w-9 text-[#607565]" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="flex-1 space-y-1 text-xs">
              <div className="font-mono text-sm font-bold text-[#263F35]">
                {activeHiker.hiker_id}
              </div>
              <div className="font-mono text-[#607565] break-all">
                UUID: {activeHiker.id}
              </div>
              <div className="flex flex-wrap gap-2 pt-1.5">
                <label
                  htmlFor={avatarInputId}
                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('settings.uploadAvatarBtn')}</span>
                </label>
                <input
                  id={avatarInputId}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleAvatarUpload(e)}
                  className="sr-only"
                />
                {activeHiker.avatar_data_url && (
                  <button
                    type="button"
                    onClick={() => void onUpdateAvatar(null)}
                    className="min-h-[38px] rounded-lg border border-[#8C3B2B]/30 px-3 py-1.5 text-xs font-medium text-[#8C3B2B] hover:bg-[#F4E6E2]"
                  >
                    {t('settings.removeAvatarBtn')}
                  </button>
                )}
              </div>
              {avatarNotice && (
                <p
                  role={avatarNotice.ok ? 'status' : 'alert'}
                  className={`text-xs font-medium ${
                    avatarNotice.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                  }`}
                >
                  {avatarNotice.text}
                </p>
              )}
            </div>
          </div>

          {/* Name & Phone Forms */}
          <div className="grid gap-5 md:grid-cols-2">
            <form onSubmit={(e) => void handleSaveName(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="settings-fullname-input"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('profile.fullNameLabel')}
                </label>
                <input
                  id="settings-fullname-input"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>
              {nameNotice && (
                <p
                  role={nameNotice.ok ? 'status' : 'alert'}
                  className={`text-xs font-medium ${
                    nameNotice.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                  }`}
                >
                  {nameNotice.text}
                </p>
              )}
              <button
                type="submit"
                className="min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 px-4 py-2 text-xs sm:text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
              >
                {t('profile.saveNameBtn')}
              </button>
            </form>

            <form onSubmit={(e) => void handleSavePhone(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="settings-phone-input"
                  className="block text-sm font-medium text-[#263F35]"
                >
                  {t('profile.updatePhoneLabel')}{' '}
                  {primaryPhone && (
                    <span className="font-mono text-xs text-[#607565]">
                      ({maskPhoneNumber(primaryPhone.phone_number)})
                    </span>
                  )}
                </label>
                <input
                  id="settings-phone-input"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder={t('auth.phonePlaceholder')}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>
              {phoneNotice && (
                <p
                  role={phoneNotice.ok ? 'status' : 'alert'}
                  className={`text-xs font-medium ${
                    phoneNotice.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                  }`}
                >
                  {phoneNotice.text}
                </p>
              )}
              <button
                type="submit"
                className="min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 px-4 py-2 text-xs sm:text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
              >
                {t('profile.updatePhoneBtn')}
              </button>
            </form>
          </div>

          {/* Account Password Management */}
          <form
            onSubmit={(e) => void handleSavePassword(e)}
            className="border-t border-[#263F35]/10 pt-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#263F35]">
                <KeyRound className="h-4 w-4 text-[#607565]" aria-hidden="true" />
                <h3>{t('settings.passwordSectionTitle')}</h3>
              </div>
              <span className="rounded-md border border-[#263F35]/15 bg-[#EAE9DD]/70 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#263F35]">
                {activeHiker.password_configured
                  ? t('settings.passwordConfiguredBadge')
                  : t('settings.passwordNotConfiguredBadge')}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="settings-new-password"
                  className="block text-xs font-medium text-[#263F35]"
                >
                  {t('settings.newPasswordLabel')}
                </label>
                <input
                  id="settings-new-password"
                  data-testid="settings-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="settings-confirm-password"
                  className="block text-xs font-medium text-[#263F35]"
                >
                  {t('settings.confirmPasswordLabel')}
                </label>
                <input
                  id="settings-confirm-password"
                  data-testid="settings-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
                />
              </div>
            </div>

            {passwordNotice && (
              <p
                role={passwordNotice.ok ? 'status' : 'alert'}
                data-testid="settings-password-notice"
                className={`text-xs font-medium ${
                  passwordNotice.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                }`}
              >
                {passwordNotice.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingPassword}
              data-testid="save-password-btn"
              className="min-h-[44px] rounded-xl bg-[#263F35] px-4 py-2 text-xs sm:text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
            >
              {t('settings.savePasswordBtn')}
            </button>
          </form>
        </section>
      )}

      {/* 2. Officer-Only National Mountain & Trail Registry Admin */}
      {role === 'petugas' && officerSession && (
        <section
          data-testid="officer-catalog-admin-panel"
          className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
              <Mountain className="h-5 w-5 text-[#607565]" aria-hidden="true" />
              <h2>{t('settings.catalogAdminTitle')}</h2>
            </div>
            <p className="text-xs text-[#3E5246]">{t('settings.catalogAdminSubtitle')}</p>
            <p className="text-xs font-mono text-[#607565]">
              {t('settings.catalogStatsSummary', {
                mountains: catalogStats.totalMountains,
                trails: catalogStats.totalTrails,
                open: catalogStats.openTrails,
                closed: catalogStats.closedTrails,
                unknown: catalogStats.unknownTrails,
                provinces: catalogStats.provincesCovered,
                islands: catalogStats.islandsCovered,
              })}
            </p>
          </div>

          <form
            onSubmit={(e) => void handleUpdateTrailStatusSubmit(e)}
            className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-4 space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="admin-mountain-select"
                  className="block text-xs font-medium text-[#263F35]"
                >
                  {t('settings.catalogSelectMountainLabel')}
                </label>
                <select
                  id="admin-mountain-select"
                  value={adminMountain?.id ?? ''}
                  onChange={(e) => setAdminMountainId(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs text-[#263F35]"
                >
                  {mountainCatalog.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.mountain_name} ({m.province})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="admin-trail-select"
                  className="block text-xs font-medium text-[#263F35]"
                >
                  {t('settings.catalogSelectTrailLabel')}
                </label>
                <select
                  id="admin-trail-select"
                  value={adminTrail?.id ?? ''}
                  onChange={(e) => setAdminTrailId(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs text-[#263F35]"
                >
                  {(adminMountain?.trails ?? []).map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.trail_name} ({tr.operational_status})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="admin-status-select"
                  className="block text-xs font-medium text-[#263F35]"
                >
                  {t('settings.catalogSelectStatusLabel')}
                </label>
                <select
                  id="admin-status-select"
                  value={adminStatus}
                  onChange={(e) => setAdminStatus(e.target.value as TrailOperationalStatus)}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs text-[#263F35]"
                >
                  <option value="OPEN">{t('expeditions.trailStatus.OPEN')}</option>
                  <option value="CLOSED">{t('expeditions.trailStatus.CLOSED')}</option>
                  <option value="TEMPORARILY_CLOSED">
                    {t('expeditions.trailStatus.TEMPORARILY_CLOSED')}
                  </option>
                  <option value="UNKNOWN">{t('expeditions.trailStatus.UNKNOWN')}</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-status-reason"
                className="block text-xs font-medium text-[#263F35]"
              >
                {t('settings.catalogReasonLabel')}
              </label>
              <input
                id="admin-status-reason"
                type="text"
                value={adminReason}
                onChange={(e) => setAdminReason(e.target.value)}
                placeholder={t('settings.catalogReasonPlaceholder')}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs text-[#263F35]"
              />
            </div>

            {adminNotice && (
              <p
                role={adminNotice.ok ? 'status' : 'alert'}
                className={`text-xs font-medium ${
                  adminNotice.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                }`}
              >
                {adminNotice.text}
              </p>
            )}

            <button
              type="submit"
              disabled={adminBusy}
              className="min-h-[42px] rounded-xl bg-[#263F35] px-4 py-2 text-xs font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
            >
              {t('settings.catalogUpdateBtn')}
            </button>
          </form>

          <form
            onSubmit={(e) => void handleImportCatalogSubmit(e)}
            className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-4 space-y-3"
          >
            <label
              htmlFor="admin-catalog-import"
              className="block text-xs font-medium text-[#263F35]"
            >
              {t('settings.catalogImportLabel')}
            </label>
            <textarea
              id="admin-catalog-import"
              rows={3}
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              placeholder='[{"id":"...","mountain_name":"Gunung ...","province":"...","trails":[{"id":"...","trail_name":"...","operational_status":"OPEN"}]}]'
              className="w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 font-mono text-xs text-[#263F35]"
            />
            <input
              type="text"
              value={importReason}
              onChange={(e) => setImportReason(e.target.value)}
              placeholder={t('settings.catalogImportReasonPlaceholder')}
              className="w-full min-h-[40px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-xs text-[#263F35]"
            />
            {importNotice && (
              <p
                role={importNotice.ok ? 'status' : 'alert'}
                className={`text-xs font-medium ${
                  importNotice.ok ? 'text-[#263F35]' : 'text-[#8C3B2B]'
                }`}
              >
                {importNotice.text}
              </p>
            )}
            <button
              type="submit"
              disabled={adminBusy}
              className="min-h-[42px] rounded-xl border border-[#263F35]/25 bg-[#F7F5ED] px-4 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD] disabled:opacity-50"
            >
              {t('settings.catalogImportBtn')}
            </button>
          </form>

          {catalogAudits.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#607565]">
                {t('settings.catalogAuditTitle', { count: catalogAudits.length })}
              </h3>
              <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1 text-xs">
                {catalogAudits.slice(0, 10).map((aud) => (
                  <li
                    key={aud.id}
                    className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/35 px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-[#263F35]">
                      <span>
                        {aud.action} · {aud.officer_id}
                      </span>
                      <span className="text-[11px] font-normal text-[#607565]">
                        {formatDateTime(aud.created_at)}
                      </span>
                    </div>
                    <p className="text-[#3E5246]">{aud.reason}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* 3. Language Switcher (Instant Offline + Sync Queue) */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
          <Globe className="h-5 w-5 text-[#607565]" aria-hidden="true" />
          <h2>{t('settings.languageSectionTitle')}</h2>
        </div>
        <p className="text-sm text-[#3E5246]">{t('settings.languageSectionDesc')}</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              { code: 'id-ID', labelKey: 'settings.langIdLabel' },
              { code: 'en', labelKey: 'settings.langEnLabel' },
            ] as const
          ).map((opt) => {
            const active = language === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => onChangeLanguage(opt.code)}
                aria-pressed={active}
                className={`min-h-[48px] flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors ${
                  active
                    ? 'border-[#263F35] bg-[#263F35] text-[#F7F5ED]'
                    : 'border-[#263F35]/20 bg-[#EAE9DD]/45 text-[#263F35] hover:bg-[#EAE9DD]'
                }`}
              >
                <span>{t(opt.labelKey)}</span>
                {active && (
                  <span className="text-xs font-semibold opacity-90">
                    {t('settings.activeLanguageLabel')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Hybrid Offline-First Synchronization Dashboard */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
            <RefreshCw className="h-5 w-5 text-[#607565]" aria-hidden="true" />
            <h2>{t('settings.syncSectionTitle')}</h2>
          </div>
          {settings.last_sync_at && (
            <span className="text-xs text-[#607565]">
              {formatDateTime(settings.last_sync_at)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('settings.syncConnectionLabel')}</div>
            <div className="mt-1 font-semibold text-[#263F35]">
              {offlineState.isOnline ? t('app.onlineStatus') : t('app.offlineStatus')}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('settings.syncQueueLabel')}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums text-[#263F35]">
              {pendingItems.length}
            </div>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5">
            <div className="text-xs text-[#607565]">{t('settings.syncLogsLabel')}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums text-[#263F35]">
              {syncLogs.length}
            </div>
          </div>
        </div>

        {hasConflictRecord && (
          <div
            role="alert"
            className="rounded-xl border border-[#8C3B2B]/35 bg-[#F4E6E2] p-4 flex items-start gap-3 text-xs text-[#6B2D20]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">{t('settings.conflictAlert')}</p>
              {conflictTriggered && <p>{t('settings.conflictTriggeredNotice')}</p>}
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#B78D68]/35 bg-[#EAE9DD]/60 p-3.5 text-xs text-[#3E5246] space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-[#8C623D]">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('app.demoBadge')}</span>
          </div>
          <p>{t('settings.syncBackendNote')}</p>
          <p className="text-[#607565]">{t('settings.syncOfflineHint')}</p>
        </div>

        {syncNotice && (
          <div
            role={syncNotice.ok ? 'status' : 'alert'}
            data-testid="sync-status-notice"
            className={`rounded-xl border p-3.5 text-xs font-medium flex items-center gap-2 ${
              syncNotice.ok
                ? 'border-[#263F35]/20 bg-[#EAE9DD]/75 text-[#263F35]'
                : 'border-[#8C3B2B]/35 bg-[#F4E6E2] text-[#8C3B2B]'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{syncNotice.text}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!offlineState.isOnline || syncing}
            data-testid="run-sync-btn"
            onClick={() => void handleRunSync()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('settings.syncDemoBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTriggerConflict()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/60 px-4 py-2.5 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
          >
            <AlertTriangle className="h-4 w-4 text-[#8C623D]" aria-hidden="true" />
            <span>{t('settings.simulateConflictBtn')}</span>
          </button>
        </div>

        {/* Queue & Logs Lists */}
        <div className="grid gap-4 md:grid-cols-2 pt-1">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#607565]">
              {t('settings.syncQueueLabel')}
            </h3>
            {syncQueue.length === 0 ? (
              <p className="text-xs text-[#607565]">{t('settings.noQueueItems')}</p>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {syncQueue.slice(0, 8).map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/35 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 font-medium text-[#263F35]">
                      <span>{item.record_type}</span>
                      <span className="font-mono text-[11px]">{item.status}</span>
                    </div>
                    <p className="text-[#3E5246]">{item.action_summary}</p>
                    <p className="font-mono text-[10px] text-[#607565]">
                      {item.idempotency_key}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#607565]">
              {t('settings.syncLogsLabel')}
            </h3>
            {syncLogs.length === 0 ? (
              <p className="text-xs text-[#607565]">{t('settings.noLogsYet')}</p>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {syncLogs.slice(0, 8).map((log) => (
                  <li
                    key={log.id}
                    className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/35 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 font-medium text-[#263F35]">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                        <span>{log.record_type}</span>
                      </span>
                      <span className="font-mono text-[11px]">{log.sync_status}</span>
                    </div>
                    {log.error_message && (
                      <p className="text-[#8C3B2B]">{log.error_message}</p>
                    )}
                    <p className="text-[11px] text-[#607565]">
                      {formatDateTime(log.synced_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* 5. Offline PWA & ONNX Runtime Section */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4">
        <h2 className="text-base font-semibold text-[#263F35]">
          {t('settings.pwaSectionTitle')}
        </h2>
        <p className="text-xs text-[#3E5246]">
          <span className="font-medium">{t('settings.pwaCacheLabel')}: </span>
          {offlineState.swActive
            ? t('settings.pwaCacheActive')
            : t('settings.pwaCachePending')}
        </p>
        <div className="pt-1">
          <PWAInstallButton />
        </div>

        <div className="border-t border-[#263F35]/10 pt-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#263F35]">
            <Cpu className="h-4 w-4 text-[#607565]" aria-hidden="true" />
            <h3>{t('settings.onnxSectionTitle')}</h3>
          </div>
          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-3.5 text-xs space-y-1.5">
            <p className="font-medium text-[#263F35]">
              {offlineState.modelReadyOffline
                ? t('settings.onnxStatusReady')
                : t('settings.onnxStatusFallback')}
            </p>
            <p className="text-[#3E5246]">
              <span className="text-[#607565]">{t('settings.onnxModelFileLabel')}: </span>
              <span className="font-mono">
                {offlineState.customModelName
                  ? `${offlineState.customModelName} (9 kelas)`
                  : offlineState.modelReadyOffline
                  ? t('settings.onnxModelDefaultPath')
                  : t('settings.onnxModelFallbackPath')}
              </span>
            </p>
            <p className="text-[#607565]">{t('settings.onnxUploadHint')}</p>
          </div>

          {onnxNotice && (
            <div
              role={onnxNotice.ok ? 'status' : 'alert'}
              className={`rounded-xl border p-3 text-xs font-medium ${
                onnxNotice.ok
                  ? 'border-[#263F35]/20 bg-[#EAE9DD]/75 text-[#263F35]'
                  : 'border-[#8C3B2B]/35 bg-[#F4E6E2] text-[#8C3B2B]'
              }`}
            >
              {onnxNotice.text}
            </div>
          )}

          <div>
            <label
              htmlFor={onnxInputId}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/60 px-4 py-2 text-xs sm:text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>{loadingOnnx ? '...' : t('settings.onnxUploadLabel')}</span>
            </label>
            <input
              id={onnxInputId}
              type="file"
              accept=".onnx"
              disabled={loadingOnnx}
              onChange={(e) => void handleUploadOnnxFile(e)}
              className="sr-only"
            />
          </div>
        </div>
      </section>

      {/* 6. Local Storage, Reset Demo, Delete Account & Logout */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
          <Database className="h-5 w-5 text-[#607565]" aria-hidden="true" />
          <h2>{t('settings.storageSectionTitle')}</h2>
        </div>

        <p className="text-sm text-[#3E5246]">
          {t('settings.storageCountLabel', { count: expeditions.length })}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void onResetDemo()}
            className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/60 px-4 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
          >
            {t('settings.resetDemoBtn')}
          </button>

          {confirmClear ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#8C3B2B]">
                {t('settings.confirmClearText')}
              </span>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[40px] rounded-lg border border-[#263F35]/20 px-3 py-1.5 text-xs font-medium text-[#263F35]"
              >
                {t('history.cancelBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  void onClearAll();
                  setConfirmClear(false);
                }}
                className="min-h-[40px] rounded-lg bg-[#8C3B2B] px-3 py-1.5 text-xs font-medium text-[#F7F5ED]"
              >
                {t('history.confirmBtn')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#8C3B2B]/30 px-4 py-2 text-sm font-medium text-[#8C3B2B] hover:bg-[#F4E6E2]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('settings.clearAllBtn')}</span>
            </button>
          )}

          {role === 'pendaki' &&
            (confirmDeleteAccount ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#8C3B2B]/30 bg-[#F4E6E2]/60 px-3 py-2">
                <span className="text-xs text-[#8C3B2B]">
                  {t('settings.confirmDeleteAccountText')}
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAccount(false)}
                  className="min-h-[38px] rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1 text-xs font-medium text-[#263F35]"
                >
                  {t('history.cancelBtn')}
                </button>
                <button
                  type="button"
                  data-testid="confirm-delete-account-btn"
                  onClick={() => {
                    void onDeleteAccount();
                    setConfirmDeleteAccount(false);
                  }}
                  className="min-h-[38px] rounded-lg bg-[#8C3B2B] px-3 py-1 text-xs font-medium text-[#F7F5ED]"
                >
                  {t('settings.confirmDeleteAccountBtn')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="delete-account-btn"
                onClick={() => setConfirmDeleteAccount(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#8C3B2B]/30 px-4 py-2 text-sm font-medium text-[#8C3B2B] hover:bg-[#F4E6E2]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{t('settings.deleteAccountBtn')}</span>
              </button>
            ))}

          {confirmLogout ? (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 px-3 py-2">
              <span className="text-xs text-[#263F35]">
                {t('settings.confirmLogoutText')}
              </span>
              <button
                type="button"
                onClick={() => setConfirmLogout(false)}
                className="min-h-[38px] rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1 text-xs font-medium text-[#263F35]"
              >
                {t('history.cancelBtn')}
              </button>
              <button
                type="button"
                data-testid="confirm-logout-btn"
                onClick={() => {
                  void onLogout();
                  setConfirmLogout(false);
                }}
                className="min-h-[38px] rounded-lg bg-[#263F35] px-3 py-1 text-xs font-medium text-[#F7F5ED]"
              >
                {t('settings.confirmLogoutBtn')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="logout-btn"
              onClick={() => setConfirmLogout(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 px-4 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD] sm:ml-auto"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{t('settings.logoutBtn')}</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
