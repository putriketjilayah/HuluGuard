import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Laptop,
  Phone,
  Settings,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import { getMountainName } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  AppPage,
  HikerPhone,
  HikerProfile,
  MountainRegistry,
  PointLedgerEntry,
  TrustedDevice,
} from '../types/huluguard';
import { formatSignedPoints, maskPhoneNumber, normalizePhoneE164 } from '../utils/hikerDomain';

interface ProfilePageProps {
  activeHiker: HikerProfile;
  phones: HikerPhone[];
  devices: TrustedDevice[];
  pointLedger: PointLedgerEntry[];
  mountainCatalog: MountainRegistry[];
  onUpdateFullName: (fullName: string) => Promise<void>;
  onUpdatePhone: (e164Phone: string) => Promise<void>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onNavigate: (page: AppPage) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  activeHiker,
  phones,
  devices,
  pointLedger,
  mountainCatalog,
  onUpdateFullName,
  onUpdatePhone,
  onRevokeDevice,
  onNavigate,
}) => {
  const { t, formatDateTime } = useI18n();
  const [nameInput, setNameInput] = useState(activeHiker.full_name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameNotice, setNameNotice] = useState<string | null>(null);

  const [phoneInput, setPhoneInput] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneNotice, setPhoneNotice] = useState<string | null>(null);

  useEffect(() => {
    setNameInput(activeHiker.full_name);
  }, [activeHiker.full_name]);

  const hikerPhones = phones.filter((p) => p.hiker_id === activeHiker.id);
  const primaryPhone = hikerPhones.find((p) => p.is_primary) ?? hikerPhones[0] ?? null;
  const hikerDevices = devices.filter((d) => d.hiker_id === activeHiker.id);
  const hikerPoints = pointLedger.filter((entry) => entry.hiker_uuid === activeHiker.id);
  const totalPoints = hikerPoints.reduce((sum, entry) => sum + entry.points_delta, 0);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setNameNotice(null);

    if (nameInput.trim().length < 2) {
      setNameError(t('profile.invalidNameError'));
      return;
    }

    await onUpdateFullName(nameInput.trim());
    setNameNotice(t('profile.nameSaved'));
  };

  const handleUpdatePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneError(null);
    setPhoneNotice(null);

    const e164 = normalizePhoneE164(phoneInput);
    if (!e164) {
      setPhoneError(t('profile.invalidPhoneError'));
      return;
    }

    await onUpdatePhone(e164);
    setPhoneInput('');
    setPhoneNotice(t('profile.phoneUpdated'));
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#263F35]">
          {t('profile.title')}
        </h1>
        <p className="text-sm text-[#3E5246] max-w-2xl">
          {t('profile.subtitle')}
        </p>
      </div>

      {/* Prominent Account Settings & Security Shortcut */}
      <section className="rounded-2xl border border-[#263F35]/15 bg-[#EAE9DD]/65 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
            <Settings className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
            <h2>{t('profile.settingsShortcutTitle')}</h2>
          </div>
          <p className="text-xs leading-relaxed text-[#3E5246] max-w-xl">
            {t('profile.settingsShortcutDesc')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('pengaturan')}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] hover:bg-[#1E332B] whitespace-nowrap shrink-0"
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          <span>{t('profile.openSettingsBtn')}</span>
        </button>
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Universal Identity & Editable Name */}
        <section className="lg:col-span-6 rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-5">
          <div className="flex items-center gap-3">
            {activeHiker.avatar_data_url ? (
              <img
                src={activeHiker.avatar_data_url}
                alt={activeHiker.full_name}
                className="h-12 w-12 rounded-full object-cover border border-[#263F35]/20"
              />
            ) : (
              <UserCircle2 className="h-10 w-10 text-[#607565]" aria-hidden="true" />
            )}
            <h2 className="text-base font-semibold text-[#263F35]">
              {t('profile.identityCardTitle')}
            </h2>
          </div>

          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-4 space-y-2.5 text-xs">
            <div>
              <div className="text-[#607565]">{t('profile.universalIdLabel')}</div>
              <div className="mt-0.5 text-lg font-mono font-bold text-[#263F35]">
                {activeHiker.hiker_id}
              </div>
            </div>
            <div>
              <div className="text-[#607565]">{t('profile.uuidLabel')}</div>
              <div className="mt-0.5 font-mono text-[#263F35] break-all">
                {activeHiker.id}
              </div>
            </div>
            <div>
              <div className="text-[#607565]">{t('profile.accountStatusLabel')}</div>
              <div className="mt-0.5 font-semibold text-[#263F35]">
                {t(`statuses.account.${activeHiker.account_status}`)}
              </div>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveName(e)} className="space-y-3">
            <div>
              <label
                htmlFor="profile-fullname-input"
                className="block text-sm font-medium text-[#263F35]"
              >
                {t('profile.fullNameLabel')}
              </label>
              <input
                id="profile-fullname-input"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
              />
            </div>

            {nameError && (
              <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
                {nameError}
              </p>
            )}
            {nameNotice && (
              <p className="text-xs font-medium text-[#263F35] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{nameNotice}</span>
              </p>
            )}

            <button
              type="submit"
              className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 px-4 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              {t('profile.saveNameBtn')}
            </button>
          </form>
        </section>

        {/* Verified Phone Number (Masked) & Update Flow */}
        <section className="lg:col-span-6 rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-5">
          <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
            <Phone className="h-5 w-5 text-[#607565]" aria-hidden="true" />
            <h2>{t('profile.phoneSectionTitle')}</h2>
          </div>

          <div className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/45 p-4 space-y-1.5">
            {primaryPhone ? (
              <div className="text-base font-mono font-semibold text-[#263F35]">
                {maskPhoneNumber(primaryPhone.phone_number)}
              </div>
            ) : (
              <p className="text-sm text-[#607565]">{t('profile.noPhoneLinked')}</p>
            )}
            <p className="text-xs leading-relaxed text-[#607565]">
              {t('profile.phonePrivacyNote')}
            </p>
          </div>

          <form onSubmit={(e) => void handleUpdatePhone(e)} className="space-y-3">
            <div>
              <label
                htmlFor="profile-phone-input"
                className="block text-sm font-medium text-[#263F35]"
              >
                {t('profile.updatePhoneLabel')}
              </label>
              <input
                id="profile-phone-input"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder={t('auth.phonePlaceholder')}
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
              />
            </div>

            {phoneError && (
              <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
                {phoneError}
              </p>
            )}
            {phoneNotice && (
              <p className="text-xs font-medium text-[#263F35] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{phoneNotice}</span>
              </p>
            )}

            <button
              type="submit"
              className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/70 px-4 py-2 text-sm font-medium text-[#263F35] hover:bg-[#EAE9DD]"
            >
              {t('profile.updatePhoneBtn')}
            </button>
          </form>
        </section>
      </div>

      {/* Trusted Devices List */}
      <section className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4">
        <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
          <ShieldCheck className="h-5 w-5 text-[#607565]" aria-hidden="true" />
          <h2>{t('profile.devicesSectionTitle')}</h2>
        </div>

        {hikerDevices.length === 0 ? (
          <p className="text-sm text-[#607565]">{t('profile.noDevices')}</p>
        ) : (
          <ul className="divide-y divide-[#263F35]/10">
            {hikerDevices.map((dev) => (
              <li
                key={dev.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <Laptop className="h-4 w-4 text-[#607565] mt-1 shrink-0" aria-hidden="true" />
                  <div className="space-y-0.5 text-sm">
                    <div className="font-medium text-[#263F35]">
                      {dev.device_name}
                      {dev.is_current_device && (
                        <span className="ml-2 text-xs text-[#607565]">
                          ({t('profile.currentDeviceTag')})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#607565]">
                      {formatDateTime(dev.last_active_at)} ·{' '}
                      <span
                        className={
                          dev.device_status === 'REVOKED'
                            ? 'text-[#8C3B2B] font-medium'
                            : 'text-[#263F35] font-medium'
                        }
                      >
                        {dev.device_status === 'REVOKED'
                          ? t('profile.deviceRevoked')
                          : t('profile.deviceTrusted')}
                      </span>
                    </div>
                  </div>
                </div>

                {dev.device_status === 'TRUSTED' && !dev.is_current_device && (
                  <button
                    type="button"
                    onClick={() => void onRevokeDevice(dev.id)}
                    className="min-h-[38px] rounded-lg border border-[#8C3B2B]/30 px-3 py-1.5 text-xs font-medium text-[#8C3B2B] hover:bg-[#F4E6E2] self-start sm:self-center"
                  >
                    {t('profile.revokeDeviceBtn')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Individual Points Ledger */}
      <section
        data-testid="individual-points-ledger"
        className="rounded-2xl border border-[#263F35]/12 bg-[#F7F5ED] p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-base font-semibold text-[#263F35]">
              <Award className="h-5 w-5 text-[#607565]" aria-hidden="true" />
              <h2>{t('profile.pointsHistoryTitle')}</h2>
            </div>
            <p className="text-xs text-[#3E5246]">
              {t('profile.pointsHistorySubtitle')}
            </p>
          </div>
          <div className="w-full sm:w-auto flex sm:block items-center justify-between rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/70 px-4 py-2.5 text-left sm:text-right">
            <div className="text-[11px] uppercase tracking-wider text-[#607565]">
              {t('profile.pointsTotalLabel')}
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums ${
                totalPoints < 0 ? 'text-[#8C3B2B]' : 'text-[#263F35]'
              }`}
            >
              {formatSignedPoints(totalPoints)}
            </div>
          </div>
        </div>

        {hikerPoints.length === 0 ? (
          <p className="text-sm text-[#607565]">{t('profile.pointsEmpty')}</p>
        ) : (
          <ul className="divide-y divide-[#263F35]/10">
            {hikerPoints.map((entry) => (
              <li
                key={entry.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#263F35]">
                    {getMountainName(entry.mountain_id, mountainCatalog)} ·{' '}
                    {t(`statuses.verification.${entry.verification_status}`)}
                  </div>
                  <div className="text-xs text-[#607565]">
                    {entry.reason_summary} · {entry.awarded_by_officer_id} ·{' '}
                    {formatDateTime(entry.created_at)}
                  </div>
                </div>
                <span
                  className={`font-mono text-sm font-bold tabular-nums ${
                    entry.points_delta < 0 ? 'text-[#8C3B2B]' : 'text-[#263F35]'
                  }`}
                >
                  {t('descentVerify.pointsBadge', {
                    points: formatSignedPoints(entry.points_delta),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
