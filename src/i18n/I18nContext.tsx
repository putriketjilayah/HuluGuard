import React, { createContext, useContext } from 'react';
import enDict from './en.json';
import idDict from './id.json';
import type { LanguageCode } from '../types/huluguard';

type TranslationDict = typeof idDict;

const DICTIONARIES: Record<LanguageCode, TranslationDict> = {
  'id-ID': idDict,
  en: enDict,
};

interface I18nContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (path: string, vars?: Record<string, string | number>) => string;
  formatDate: (dateStr: string) => string;
  formatDateTime: (isoStr: string | null) => string;
  formatNumber: (num: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function resolveKey(dict: TranslationDict, path: string): string {
  const parts = path.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return path;
    }
  }
  return typeof current === 'string' ? current : path;
}

export const I18nProvider: React.FC<{
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  children: React.ReactNode;
}> = ({ language, onChangeLanguage, children }) => {
  const dict = DICTIONARIES[language] ?? DICTIONARIES['id-ID'];
  const locale = language === 'en' ? 'en-US' : 'id-ID';

  const t = (path: string, vars?: Record<string, string | number>): string => {
    let text = resolveKey(dict, path);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  };

  const formatDate = (dateStr: string): string => {
    if (!dateStr) return '-';
    const datePart = dateStr.split('T')[0];
    const [y, m, d] = datePart.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(date);
  };

  const formatDateTime = (isoStr: string | null): string => {
    if (!isoStr) return '-';
    const date = new Date(isoStr);
    if (Number.isNaN(date.getTime())) return isoStr;
    const formatted = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(date);
    return language === 'id-ID' ? `${formatted} WIB` : `${formatted} WIB`;
  };

  const formatNumber = (num: number): string => {
    return new Intl.NumberFormat(locale).format(num);
  };

  return (
    <I18nContext.Provider
      value={{
        language,
        setLanguage: onChangeLanguage,
        t,
        formatDate,
        formatDateTime,
        formatNumber,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
