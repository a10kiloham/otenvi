import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';
const KEY = 'inv.theme';

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'dark' || v === 'light' ? v : 'system';
  } catch { return 'system'; }
}

export function applyTheme(t: Theme) {
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

export function useTheme(): [Theme, (t: Theme) => void, () => void] {
  const [theme, setThemeState] = useState<Theme>(read);
  useEffect(() => { applyTheme(theme); }, [theme]);
  const setTheme = useCallback((t: Theme) => {
    try { if (t === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* ignore */ }
    setThemeState(t);
  }, []);
  const cycle = useCallback(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme(theme === 'system' ? (dark ? 'light' : 'dark') : theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);
  return [theme, setTheme, cycle];
}
