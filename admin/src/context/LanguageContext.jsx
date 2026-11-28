import React, { createContext, useContext, useEffect, useState } from 'react';
import { WEB_TRANSLATIONS, LANGUAGES } from '../i18n/translations';

const LanguageContext = createContext();

export const LanguageProvider = ({ children }) => {
  const [lang, setLangState] = useState(() => {
    const saved = localStorage.getItem('app_language');
    return saved && WEB_TRANSLATIONS[saved] ? saved : 'en';
  });
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const setLanguage = (code) => {
    if (!WEB_TRANSLATIONS[code]) return;
    localStorage.setItem('app_language', code);
    setLangState(code);
  };

  const t = (key) => {
    const parts = key.split('.');
    let node = WEB_TRANSLATIONS[lang] || WEB_TRANSLATIONS.en;
    for (const part of parts) {
      node = node?.[part];
    }
    if (typeof node === 'string') return node;

    let fallback = WEB_TRANSLATIONS.en;
    for (const part of parts) {
      fallback = fallback?.[part];
    }
    return typeof fallback === 'string' ? fallback : key;
  };

  const getCategoryLabel = (catId) => t(`categories.${catId}`);
  const getStatusLabel = (statusId) => t(`status.${statusId}`);

  return (
    <LanguageContext.Provider
      value={{ lang, setLanguage, t, getCategoryLabel, getStatusLabel, languages: LANGUAGES }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);
