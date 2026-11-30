import React, { createContext, useContext, useEffect, useState } from 'react';
import { WEB_TRANSLATIONS, LANGUAGES } from '../i18n/translations';
import { INTERFACE_TRANSLATIONS } from '../i18n/interfaceTranslations';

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

  const t = (key, values) => {
    const lookup = (dictionary) => key.split('.').reduce((node, part) => node?.[part], dictionary);
    const message = lookup(INTERFACE_TRANSLATIONS[lang]) ?? lookup(WEB_TRANSLATIONS[lang])
      ?? lookup(INTERFACE_TRANSLATIONS.en) ?? lookup(WEB_TRANSLATIONS.en);
    const text = typeof message === 'string' ? message : key;
    return values ? text.replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token) : text;
  };

  const getCategoryLabel = (catId) => t(`categories.${catId}`);
  const getStatusLabel = (statusId) => t(`status.${statusId}`);
  const getDepartmentLabel = (department) => {
    const key = `staff.${department?.toLowerCase()}`;
    const translated = t(key);
    return key === translated ? department : translated;
  };

  return (
    <LanguageContext.Provider
      value={{ lang, locale: `${lang}-IN`, setLanguage, t, getCategoryLabel, getStatusLabel, getDepartmentLabel, languages: LANGUAGES }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);
