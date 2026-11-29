import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getThemeById, THEMES, type AppTheme } from '@/theme/themes';

const THEME_STORAGE_KEY = 'nextorder.themeId';

interface ThemeContextValue {
  theme: AppTheme;
  themes: AppTheme[];
  themeId: string;
  setThemeId: (id: string) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: THEMES[0],
  themes: THEMES,
  themeId: THEMES[0].id,
  setThemeId: () => undefined,
});

function readStoredThemeId(): string {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) || THEMES[0].id;
  } catch {
    return THEMES[0].id;
  }
}

function applyCssTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--no-bg', theme.colors.background);
  root.style.setProperty('--no-bg-glow', theme.colors.sky);
  root.style.setProperty('--no-primary', theme.colors.primary);
  root.style.setProperty('--no-primary-dark', theme.colors.primaryDark);
  root.style.setProperty('--no-text', theme.colors.text);
  root.style.colorScheme = theme.isDark ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeId, setThemeIdState] = useState<string>(readStoredThemeId);

  const theme = useMemo(() => getThemeById(themeId), [themeId]);

  useEffect(() => {
    applyCssTheme(theme);
  }, [theme]);

  const setThemeId = useCallback((id: string) => {
    const resolved = getThemeById(id).id;
    setThemeIdState(resolved);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, resolved);
    } catch { /* ignore storage restrictions */ }
  }, []);

  const value = useMemo(() => ({ theme, themes: THEMES, themeId: theme.id, setThemeId }), [theme, setThemeId]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
