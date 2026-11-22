import React, { useId, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type { OfflineAppState } from '../hooks/useOfflineStatus';
import { useI18n } from '../i18n/I18nContext';
import { loadCustomOnnxModelFromFile } from '../services/onnxInferenceService';
import type {
  AppSettings,
  ExpeditionRecord,
  LanguageCode,
  SyncLogEntry,
  SyncQueueItem,
} from '../types/huluguard';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsPageProps {
  settings: AppSettings;
  expeditions: ExpeditionRecord[];
  syncQueue: SyncQueueItem[];
  syncLogs: SyncLogEntry[];
  offlineState: OfflineAppState;
  onChangeLanguage: (lang: LanguageCode) => void;
  onSimulateSync: () => Promise<{ ok: boolean; errorMessage: string | null }>;
  onSimulateConflict: () => Promise<void>;
  onResetDemo: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  expeditions,
  syncQueue,
  syncLogs,
  offlineState,
  onChangeLanguage,
  onSimulateSync,
  onSimulateConflict,
  onResetDemo,
  onClearAll,
  onLogout,
}) => {
  const { language, t, formatDateTime } = useI18n();
  const onnxInputId = useId();
  const [confirmClear, setConfirmClear] = useState(false);
  const [conflictTriggered, setConflictTriggered] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadingOnnx, setLoadingOnnx] = useState(false);
  const [onnxNotice, setOnnxNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const pendingItems = syncQueue.filter(
    (q) => q.status === 'PENDING' || q.status === 'FAILED'
  );
  const hasConflictRecord = expeditions.some(
    (e) => e.sync_status === 'CONFLICT_REVIEW'
  );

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

      {/* 1. Language Switcher (Instant Offline + Sync Queue) */}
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

      {/* 2. Hybrid Offline-First Synchronization Dashboard */}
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

      {/* 3. Offline PWA & Stage 5 ONNX Runtime Section */}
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

      {/* 4. Local Storage, Reset Demo, & Sign Out */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
          <Database className="h-5 w-5 text-[#607565]" aria-hidden="true" />
          <h2>{t('settings.storageSectionTitle')}</h2>
        </div>

        <p className="text-sm text-[#3E5246]">
          {t('settings.storageCountLabel', { count: expeditions.length })}
        </p>

        <div className="flex flex-wrap gap-3">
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

          <button
            type="button"
            onClick={() => void onLogout()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#263F35]/20 px-4 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD] sm:ml-auto"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{t('settings.logoutBtn')}</span>
          </button>
        </div>
      </section>
    </div>
  );
};
