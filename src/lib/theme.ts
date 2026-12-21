/**
 * Tema chiaro / scuro / automatico e dimensione del testo.
 * Salvati in localStorage (impostazioni del singolo dispositivo) per applicarli
 * subito all'avvio, prima ancora che il database sia aperto.
 */
import { useEffect, useState } from 'react';

export type ThemePref = 'light' | 'dark' | 'auto';

const THEME_KEY = 'fc.theme';
const SCALE_KEY = 'fc.textScale';
const FONT_KEY = 'fc.font';

/** Caratteri disponibili: tutti funzionano offline (Inter è incluso nell'app, gli altri sono del sistema). */
export const FONTS = {
  inter: { label: 'Moderno', stack: "'Inter Variable', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  system: { label: 'Del dispositivo', stack: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif" },
  serif: { label: 'Classico', stack: "ui-serif, 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, 'Noto Serif', serif" },
  rounded: { label: 'Arrotondato', stack: "ui-rounded, 'SF Pro Rounded', 'Segoe UI Variable Display', 'Nunito', 'Varela Round', system-ui, sans-serif" },
} as const;
export type FontPref = keyof typeof FONTS;

export function getFontPref(): FontPref {
  const v = localStorage.getItem(FONT_KEY);
  return v && v in FONTS ? (v as FontPref) : 'inter';
}

export function setFontPref(f: FontPref): void {
  localStorage.setItem(FONT_KEY, f);
  applyTheme();
  window.dispatchEvent(new Event('fc-theme'));
}

export function getThemePref(): ThemePref {
  const v = localStorage.getItem(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'auto';
}

function systemDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function resolvedTheme(pref = getThemePref()): 'light' | 'dark' {
  return pref === 'auto' ? (systemDark() ? 'dark' : 'light') : pref;
}

export function applyTheme(): void {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', t === 'dark' ? '#121214' : '#f7f6f3');
  const scale = Number(localStorage.getItem(SCALE_KEY)) || 1;
  document.documentElement.style.setProperty('--text-scale', String(scale));
  document.documentElement.style.setProperty('--font-ui', FONTS[getFontPref()].stack);
}

export function setThemePref(p: ThemePref): void {
  localStorage.setItem(THEME_KEY, p);
  applyTheme();
  window.dispatchEvent(new Event('fc-theme'));
}

export function getTextScale(): number {
  return Number(localStorage.getItem(SCALE_KEY)) || 1;
}

export function setTextScale(s: number): void {
  localStorage.setItem(SCALE_KEY, String(s));
  applyTheme();
  window.dispatchEvent(new Event('fc-theme'));
}

/** Inizializza il tema e lo aggiorna se cambia quello di sistema. */
export function initTheme(): void {
  applyTheme();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
}

/** Hook React: preferenza corrente, si aggiorna quando cambia. */
export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState(getThemePref());
  useEffect(() => {
    const h = () => setPref(getThemePref());
    window.addEventListener('fc-theme', h);
    return () => window.removeEventListener('fc-theme', h);
  }, []);
  return [pref, setThemePref];
}
