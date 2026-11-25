import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type AppLocale = 'id' | 'en';

const LOCALE_STORAGE_KEY = 'huluguard.app_locale.v1';

interface AppLocaleContextValue {
  locale: AppLocale;
  setLocale: (next: AppLocale) => void;
  toggleLocale: () => void;
  tr: (idText: string, enText: string) => string;
}

const AppLocaleContext = createContext<AppLocaleContextValue>({
  locale: 'id',
  setLocale: () => {},
  toggleLocale: () => {},
  tr: (idText) => idText,
});

function readStoredLocale(): AppLocale {
  if (typeof window === 'undefined') return 'id';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return saved === 'en' ? 'en' : 'id';
  } catch {
    return 'id';
  }
}

export function AppLocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => readStoredLocale());

  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions
      }
      document.documentElement.lang = next === 'en' ? 'en' : 'id';
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale === 'en' ? 'en' : 'id';
    }
  }, [locale]);

  const toggleLocale = useCallback(() => {
    setLocale(locale === 'id' ? 'en' : 'id');
  }, [locale, setLocale]);

  const tr = useCallback(
    (idText: string, enText: string) => (locale === 'en' ? enText : idText),
    [locale]
  );

  return (
    <AppLocaleContext.Provider value={{ locale, setLocale, toggleLocale, tr }}>
      {children}
    </AppLocaleContext.Provider>
  );
}

export function useAppLocale(): AppLocaleContextValue {
  return useContext(AppLocaleContext);
}

export function LanguageSwitchButton({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const { locale, setLocale } = useAppLocale();

  return (
    <div
      role="group"
      aria-label="Pilih Bahasa / Select Language"
      className={`inline-flex shrink-0 items-center rounded-xl border border-[#DCE3D6] bg-white p-0.5 ${
        compact ? 'text-[10px]' : 'text-[11px]'
      } ${className}`}
    >
      <button
        type="button"
        onClick={() => setLocale('id')}
        aria-pressed={locale === 'id'}
        className={`rounded-lg px-2 py-1 font-bold transition whitespace-nowrap ${
          locale === 'id'
            ? 'bg-[#1B3B2B] text-[#F8F9F5]'
            : 'text-[#5C6F63] hover:text-[#1B3B2B]'
        }`}
      >
        ID
      </button>
      <button
        type="button"
        onClick={() => setLocale('en')}
        aria-pressed={locale === 'en'}
        className={`rounded-lg px-2 py-1 font-bold transition whitespace-nowrap ${
          locale === 'en'
            ? 'bg-[#1B3B2B] text-[#F8F9F5]'
            : 'text-[#5C6F63] hover:text-[#1B3B2B]'
        }`}
      >
        EN
      </button>
    </div>
  );
}
