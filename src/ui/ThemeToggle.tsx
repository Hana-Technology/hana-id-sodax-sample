import { Desktop, Moon, Sun } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

// System, light or dark. The choice sets data-theme on <html> (styles.css) and is remembered in this browser when
// storage is allowed. UI only.
type Theme = 'system' | 'light' | 'dark';
const KEY = 'sample.theme';
const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<Theme, string> = { system: 'Theme: system', light: 'Theme: light', dark: 'Theme: dark' };

function initial(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(initial);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    try {
      if (theme === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, theme);
    } catch {
      // Storage blocked: the choice lasts for this page view.
    }
  }, [theme]);
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Desktop;
  return (
    <button type="button" className="theme-toggle" onClick={() => setTheme(NEXT[theme])} aria-label={`${LABEL[theme]}. Change theme`} title={LABEL[theme]}>
      <Icon size={18} aria-hidden />
    </button>
  );
}
