/**
 * Diagrammi Mermaid (flussi, alberi, sequenze, linee del tempo, mappe mentali…).
 * La libreria è grande, quindi si carica solo quando serve; il service worker la
 * tiene in cache per l'uso offline. Modalità "strict": niente script nei diagrammi.
 */
import { esc } from './svgUtil';

type MermaidApi = typeof import('mermaid').default;

let loading: Promise<MermaidApi> | null = null;
let currentTheme: string | null = null;
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;
const cache = new Map<string, string>();

/** Colori delle sezioni (timeline, mindmap, journey…) leggibili in entrambi i temi. */
const LIGHT_SCALE = ['#e0e7ff', '#dcfce7', '#fef3c7', '#fce7f3', '#e0f2fe', '#ede9fe', '#ffedd5', '#ccfbf1', '#fee2e2', '#ecfccb', '#f3e8ff', '#e2e8f0'];
const DARK_SCALE = ['#3730a3', '#166534', '#92400e', '#9d174d', '#075985', '#5b21b6', '#9a3412', '#115e59', '#991b1b', '#3f6212', '#6b21a8', '#334155'];

function scaleVars(dark: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  (dark ? DARK_SCALE : LIGHT_SCALE).forEach((c, i) => {
    out[`cScale${i}`] = c;
    out[`cScaleLabel${i}`] = dark ? '#f5f5f4' : '#1c1b1a';
    out[`cScalePeer${i}`] = c;
  });
  return out;
}

async function load(theme: 'light' | 'dark'): Promise<MermaidApi> {
  if (!loading) loading = import('mermaid').then((m) => m.default);
  const mermaid = await loading;
  if (currentTheme !== theme) {
    const dark = theme === 'dark';
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: 'Inter Variable, system-ui, sans-serif',
      themeVariables: { ...scaleVars(dark), ...(dark
        ? {
            darkMode: true,
            background: '#1b1b1f',
            primaryColor: '#2e2b52',
            primaryTextColor: '#ecebe8',
            primaryBorderColor: '#8b85ff',
            lineColor: '#a9a7a2',
            secondaryColor: '#23303a',
            tertiaryColor: '#262629',
            noteBkgColor: '#3a3320',
            noteTextColor: '#ecebe8',
            fontSize: '15px',
          }
        : {
            background: '#ffffff',
            primaryColor: '#eef0ff',
            primaryTextColor: '#1c1b1a',
            primaryBorderColor: '#4f46e5',
            lineColor: '#5b5853',
            secondaryColor: '#e8f6f3',
            tertiaryColor: '#f7f6f3',
            noteBkgColor: '#fff6d6',
            fontSize: '15px',
          }) },
    });
    currentTheme = theme;
  }
  return mermaid;
}

/** Disegna un diagramma e restituisce l'SVG (o un riquadro di errore). Le chiamate sono in fila. */
export function renderMermaid(code: string, theme: 'light' | 'dark'): Promise<string> {
  const key = theme + '\n' + code;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const job = queue.then(async () => {
    try {
      const mermaid = await load(theme);
      const { svg } = await mermaid.render(`mmd-${++seq}`, code);
      cache.set(key, svg);
      return svg;
    } catch (e) {
      const msg = ((e as Error).message ?? String(e)).split('\n').slice(0, 4).join(' ');
      // mermaid a volte lascia nel documento un elemento d'errore: lo togliamo
      document.querySelectorAll(`[id^="dmmd-"]`).forEach((n) => n.remove());
      return `<div class="draw-error"><strong>Errore nel diagramma:</strong> ${esc(msg)}</div>`;
    }
  });
  queue = job.catch(() => undefined);
  return job;
}
