/**
 * Impostazioni di studio dell'utente (salvate sul dispositivo; la sincronizzazione arriva nella fase 6).
 *  - ora di inizio del nuovo giorno di studio
 *  - gesti di scorrimento in studio
 *  - promemoria giornaliero
 */
import { useEffect, useState } from 'react';
import type { Rating } from '../study/scheduler';

export type SwipeAction = Rating | 0; // 0 = nessuna azione
export interface StudySettings {
  dayStartHour: number;
  swipe: { left: SwipeAction; right: SwipeAction; up: SwipeAction; down: SwipeAction };
  reminder: { enabled: boolean; hour: number };
  /** mostra l'intervallo sopra i pulsanti di valutazione */
  showIntervals: boolean;
}

const KEY = 'fc.study';

export const DEFAULT_SETTINGS: StudySettings = {
  dayStartHour: 4,
  swipe: { left: 1, right: 3, up: 4, down: 2 },
  reminder: { enabled: false, hour: 19 },
  showIntervals: true,
};

export function getSettings(): StudySettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const v = JSON.parse(raw) as Partial<StudySettings>;
    return { ...DEFAULT_SETTINGS, ...v, swipe: { ...DEFAULT_SETTINGS.swipe, ...v.swipe }, reminder: { ...DEFAULT_SETTINGS.reminder, ...v.reminder } };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function setSettings(patch: Partial<StudySettings>): StudySettings {
  const next = { ...getSettings(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('fc-settings'));
  return next;
}

export function dayStartHour(): number {
  return getSettings().dayStartHour;
}

export function useSettings(): [StudySettings, (p: Partial<StudySettings>) => void] {
  const [s, setS] = useState(getSettings);
  useEffect(() => {
    const h = () => setS(getSettings());
    window.addEventListener('fc-settings', h);
    return () => window.removeEventListener('fc-settings', h);
  }, []);
  return [s, (p) => setS(setSettings(p))];
}
