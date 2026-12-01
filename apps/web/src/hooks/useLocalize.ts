import { useCallback, useMemo } from 'react';
import en from '../locales/en/translation.json';
import zh from '../locales/zh-Hans/translation.json';

type Dict = Record<string, string>;

export type TranslationKeys = keyof typeof en;

function interpolate(template: string, options?: Record<string, string | number>): string {
  if (!options) {
    return template;
  }
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(options[key] ?? ''));
}

export function useLocalize() {
  const dict = useMemo<Dict>(() => {
    const lang = navigator.language.toLowerCase().startsWith('zh') ? zh : en;
    return lang as Dict;
  }, []);

  return useCallback(
    (key: string, options?: Record<string, string | number>) => {
      const value = dict[key] ?? key;
      return interpolate(value, options);
    },
    [dict],
  );
}
