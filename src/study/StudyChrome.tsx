/** Parti comuni delle schermate di studio: barra in alto, caricamento della nota, scorciatoie. */
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { db } from '../db/db';
import type { Note } from '../db/types';

/** Barra in alto comune alle modalità. */
export function StudyTop({ title, subtitle, onClose, children, progress }: { title: string; subtitle?: React.ReactNode; onClose: () => void; children?: React.ReactNode; progress?: number }) {
  return (
    <header className="study-top">
      <button className="icon-btn" onClick={onClose} aria-label="Termina sessione" title="Termina (Esc)">
        <X size={20} />
      </button>
      <div className="study-title">
        <span className="study-deck">{title}</span>
        {subtitle && <span className="study-sub">{subtitle}</span>}
      </div>
      <div className="study-top-actions">{children}</div>
      {progress != null && (
        <div className="study-progress" aria-hidden>
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
    </header>
  );
}

export function useNote(noteId: string | undefined): [Note | null | undefined, () => void] {
  const [note, setNote] = useState<Note | null | undefined>(undefined);
  const [v, setV] = useState(0);
  useEffect(() => {
    let ok = true;
    if (!noteId) return setNote(undefined);
    void db.notes.get(noteId).then((n) => ok && setNote(n && !n.deletedAt ? n : null));
    return () => {
      ok = false;
    };
  }, [noteId, v]);
  return [note, () => setV((x) => x + 1)];
}

/** true se il fuoco è in un campo di testo o è aperto un dialogo (le scorciatoie si fermano). */
export function typingOrDialog(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || t.tagName === 'SELECT')) return true;
  return !!document.querySelector('.dialog-overlay, .menu-overlay, .lightbox');
}

