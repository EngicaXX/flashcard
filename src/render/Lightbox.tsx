/**
 * Zoom a schermo intero per immagini e grafici.
 * Rotellina o pizzico per ingrandire, trascinamento per spostare,
 * doppio tocco/clic per passare tra 1× e 2,5×, Esc o tocco sullo sfondo per chiudere.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn, ZoomOut } from 'lucide-react';

let opener: ((html: string, isImg: boolean) => void) | null = null;

export function openZoom(el: HTMLElement): void {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.removeAttribute('style');
  clone.removeAttribute('loading'); // il caricamento pigro non scatterebbe dentro lo zoom
  clone.querySelectorAll('[loading]').forEach((n) => n.removeAttribute('loading'));
  clone.classList.remove('align-left', 'align-right');
  opener?.(clone.outerHTML, el.tagName === 'IMG');
}

export function LightboxHost() {
  const [content, setContent] = useState<{ html: string; isImg: boolean } | null>(null);
  const [t, setT] = useState({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number } | null>(null);
  const lastTap = useRef(0);
  const moved = useRef(false);

  useEffect(() => {
    opener = (html, isImg) => {
      setT({ s: 1, x: 0, y: 0 });
      setContent({ html, isImg });
    };
    return () => {
      opener = null;
    };
  }, []);

  useEffect(() => {
    if (!content) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContent(null);
      if (e.key === '+' || e.key === '=') setT((v) => ({ ...v, s: Math.min(8, v.s * 1.25) }));
      if (e.key === '-') setT((v) => ({ ...v, s: Math.max(0.5, v.s / 1.25) }));
    };
    window.addEventListener('keydown', onKey);
    // blocca lo scorrimento della pagina sotto lo zoom
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [content]);

  if (!content) return null;

  const zoomAt = (factor: number) => setT((v) => ({ ...v, s: Math.min(8, Math.max(0.5, v.s * factor)) }));

  return createPortal(
    <div
      className="lightbox"
      role="dialog"
      aria-label="Zoom"
      onWheel={(e) => zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12)}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moved.current = false;
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), s: t.s };
        }
      }}
      onPointerMove={(e) => {
        const prev = pointers.current.get(e.pointerId);
        if (!prev) return;
        const cur = { x: e.clientX, y: e.clientY };
        pointers.current.set(e.pointerId, cur);
        if (pointers.current.size === 2 && pinch.current) {
          const [a, b] = [...pointers.current.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          setT((v) => ({ ...v, s: Math.min(8, Math.max(0.5, (pinch.current!.s * d) / pinch.current!.d)) }));
          moved.current = true;
        } else if (pointers.current.size === 1) {
          const dx = cur.x - prev.x;
          const dy = cur.y - prev.y;
          if (Math.abs(dx) + Math.abs(dy) > 2) moved.current = true;
          setT((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
        }
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        if (moved.current) return;
        const now = Date.now();
        if (now - lastTap.current < 300) {
          setT((v) => (v.s > 1.05 ? { s: 1, x: 0, y: 0 } : { ...v, s: 2.5 }));
          lastTap.current = 0;
        } else {
          lastTap.current = now;
          // tocco singolo sullo sfondo: chiudi (dopo aver escluso il doppio tocco)
          if ((e.target as HTMLElement).classList.contains('lightbox')) {
            setTimeout(() => lastTap.current === now && setContent(null), 280);
          }
        }
      }}
      onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
    >
      <div
        className={`lightbox-content rich ${content.isImg ? 'is-img' : 'is-fig'}`}
        style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})` }}
        dangerouslySetInnerHTML={{ __html: content.html }}
      />
      <div className="lightbox-tools" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        <button className="icon-btn" onClick={() => zoomAt(1 / 1.3)} aria-label="Riduci">
          <ZoomOut size={20} />
        </button>
        <span className="lightbox-scale">{Math.round(t.s * 100)}%</span>
        <button className="icon-btn" onClick={() => zoomAt(1.3)} aria-label="Ingrandisci">
          <ZoomIn size={20} />
        </button>
        <button className="icon-btn" onClick={() => setContent(null)} aria-label="Chiudi">
          <X size={20} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
