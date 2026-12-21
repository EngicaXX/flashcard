/**
 * Mostra il contenuto Markdown di una carta già formattato.
 * Dopo l'inserimento nella pagina:
 *  - collega immagini/audio locali ai file del database
 *  - disegna i diagrammi Mermaid
 *  - un tocco su immagine o grafico apre lo zoom a schermo intero
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { renderMarkdown } from './markdown';
import { renderMermaid } from './mermaid';
import { mediaUrl } from '../lib/media';
import { resolvedTheme } from '../lib/theme';
import { openZoom } from './Lightbox';
import './content.css';

function useResolvedTheme(): 'light' | 'dark' {
  const [t, setT] = useState(resolvedTheme());
  useEffect(() => {
    const h = () => setT(resolvedTheme());
    window.addEventListener('fc-theme', h);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', h);
    return () => {
      window.removeEventListener('fc-theme', h);
      mq?.removeEventListener('change', h);
    };
  }, []);
  return t;
}

interface Props {
  markdown: string;
  className?: string;
  /**
   * Se presente, le immagini si ridimensionano trascinandone il bordo destro
   * (usato nell'anteprima dell'editor). Riceve la posizione dell'immagine nel testo e la nuova larghezza in %.
   */
  onImageResize?: (index: number, pct: number) => void;
}

const EDGE = 22; // px dal bordo destro in cui inizia il ridimensionamento

function nearEdge(img: HTMLElement, clientX: number): boolean {
  const r = img.getBoundingClientRect();
  return clientX > r.right - Math.min(EDGE, r.width / 3) && clientX <= r.right + 4;
}

export const RichContent = memo(function RichContent({ markdown, className = '', onImageResize }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(markdown), [markdown]);
  const theme = useResolvedTheme();

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let cancelled = false;

    // media locali
    root.querySelectorAll<HTMLElement>('[data-media]').forEach((el) => {
      const name = el.getAttribute('data-media')!;
      void mediaUrl(name).then((url) => {
        if (cancelled) return;
        if (url) {
          (el as HTMLImageElement).src = url;
          el.classList.remove('media-missing');
        } else {
          el.classList.add('media-missing');
          el.setAttribute('title', `File non trovato: ${name}`);
          if (el.tagName === 'IMG') (el as HTMLImageElement).alt = `🖼 ${name} (file non trovato)`;
        }
      });
    });

    // diagrammi
    root.querySelectorAll<HTMLElement>('.mermaid-block').forEach((block) => {
      const code = block.querySelector('.mermaid-src')?.textContent ?? '';
      block.classList.add('loading');
      void renderMermaid(code, theme).then((svg) => {
        if (cancelled) return;
        block.innerHTML = svg;
        block.classList.remove('loading');
      });
    });
    return () => {
      cancelled = true;
    };
  }, [html, theme]);

  const resizing = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!onImageResize) return;
    const img = (e.target as HTMLElement).closest<HTMLImageElement>('img[data-img]');
    if (!img || !nearEdge(img, e.clientX)) return;
    e.preventDefault();
    e.stopPropagation();
    const index = Number(img.dataset.img);
    const container = img.parentElement as HTMLElement;
    const rect = img.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    const full = container.clientWidth || 1;
    // immagine centrata: cresce da entrambi i lati, quindi il bordo segue il dito solo se si misura dal centro
    const centered = Math.abs(rect.left - box.left - (box.right - rect.right)) < 4 && rect.width < box.width - 4;
    const cx = rect.left + rect.width / 2;
    resizing.current = true;
    const badge = document.createElement('div');
    badge.className = 'resize-badge';
    document.body.appendChild(badge);
    let pct = Math.round((img.getBoundingClientRect().width / full) * 100);
    const move = (ev: PointerEvent) => {
      const w = centered ? 2 * (ev.clientX - cx) : ev.clientX - rect.left;
      pct = Math.max(5, Math.min(100, Math.round((w / full) * 100)));
      img.style.width = `${pct}%`;
      badge.textContent = `${pct}%`;
      badge.style.left = `${ev.clientX + 12}px`;
      badge.style.top = `${ev.clientY + 12}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      badge.remove();
      onImageResize(index, pct);
      // il click che segue il rilascio non deve aprire lo zoom
      setTimeout(() => (resizing.current = false), 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!onImageResize || resizing.current) return;
    const img = (e.target as HTMLElement).closest<HTMLImageElement>('img[data-img]');
    if (img) img.style.cursor = nearEdge(img, e.clientX) ? 'ew-resize' : '';
  };

  return (
    <div
      ref={ref}
      className={`rich ${className}${onImageResize ? ' resizable' : ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onClick={(e) => {
        if (resizing.current) return;
        const target = (e.target as HTMLElement).closest<HTMLElement>('[data-zoom]');
        if (!target || (e.target as HTMLElement).closest('a, button, audio, video')) return;
        if (target.querySelector('.draw-error')) return;
        e.stopPropagation();
        openZoom(target);
      }}
    />
  );
});
