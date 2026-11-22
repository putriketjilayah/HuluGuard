import React, { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useI18n } from '../i18n/I18nContext';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useI18n();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <p className="text-xs text-[#3E5246]">
        {t('settings.pwaInstalled')}
      </p>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#263F35] px-5 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#263F35] whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        <span>{t('settings.installAppBtn')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2 text-sm font-medium text-[#263F35] transition-colors hover:bg-[#EAE9DD] whitespace-nowrap shrink-0"
        >
          <Share className="h-4 w-4" aria-hidden="true" />
          <span>{t('settings.iosInstallBtn')}</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#263F35]/40 p-4 backdrop-blur-xs"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-6 text-[#263F35]">
              <h3 id="ios-install-title" className="text-base font-semibold">
                {t('settings.iosInstallTitle')}
              </h3>
              <ol className="mt-3 space-y-2 text-sm leading-relaxed text-[#3E5246]">
                <li>{t('settings.iosInstallStep1')}</li>
                <li>{t('settings.iosInstallStep2')}</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-medium text-[#F7F5ED]"
              >
                {t('settings.closeBtn')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <p className="text-xs leading-relaxed text-[#3E5246]">
      {t('settings.pwaManualHint')}
    </p>
  );
};
