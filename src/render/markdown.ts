/**
 * Motore di resa del contenuto delle carte: Markdown → HTML sicuro.
 *
 * Pipeline:
 *  1. markdown-it trasforma il testo; formule, grafici e codice colorato vengono generati
 *     da noi e messi da parte come "slot" (HTML fidato), lasciando un segnaposto.
 *  2. DOMPurify ripulisce l'HTML del Markdown (niente script, niente eventi).
 *  3. I segnaposto vengono sostituiti con l'HTML fidato degli slot.
 * Così nessun contenuto della carta può eseguire codice, ma formule e grafici restano intatti.
 *
 * Le immagini locali (es. "cuore.png") restano come <img data-media="cuore.png">:
 * il componente RichContent le collega ai file salvati nel database.
 */
import MarkdownIt, { type MarkdownIt as MD, type Token } from 'markdown-it';
import markPlugin from 'markdown-it-mark';
import insPlugin from 'markdown-it-ins';
import containerPlugin from 'markdown-it-container';
import attrsPlugin from 'markdown-it-attrs';
import spansPlugin from 'markdown-it-bracketed-spans';
import hljs from './highlight';
import DOMPurify from 'dompurify';
import { mathPlugin } from './math';
import { findClozes } from '../cards/cloze';
import { renderPlot } from './plot';
import { renderChart } from './chart';
import { renderGeo } from './geo';
import { esc } from './svgUtil';

/* ------------------------------------------------------------------ */
/* Riquadri (callout)                                                 */
/* ------------------------------------------------------------------ */

export const CALLOUTS: Record<string, { title: string; cls: string }> = {
  nota: { title: 'Nota', cls: 'info' },
  note: { title: 'Nota', cls: 'info' },
  info: { title: 'Info', cls: 'info' },
  attenzione: { title: 'Attenzione', cls: 'warning' },
  warning: { title: 'Attenzione', cls: 'warning' },
  pericolo: { title: 'Pericolo', cls: 'danger' },
  danger: { title: 'Pericolo', cls: 'danger' },
  errore: { title: 'Errore comune', cls: 'danger' },
  suggerimento: { title: 'Suggerimento', cls: 'tip' },
  tip: { title: 'Suggerimento', cls: 'tip' },
  importante: { title: 'Importante', cls: 'important' },
  important: { title: 'Importante', cls: 'important' },
  definizione: { title: 'Definizione', cls: 'definition' },
  teorema: { title: 'Teorema', cls: 'definition' },
  esempio: { title: 'Esempio', cls: 'example' },
  example: { title: 'Esempio', cls: 'example' },
  ricorda: { title: 'Ricorda', cls: 'tip' },
};

/** Colori del testo: [testo]{.rosso} */
export const TEXT_COLORS = ['rosso', 'verde', 'blu', 'arancione', 'viola', 'rosa', 'giallo', 'grigio', 'ciano'];

/* ------------------------------------------------------------------ */
/* Media                                                               */
/* ------------------------------------------------------------------ */

const AUDIO_EXT = /\.(mp3|ogg|oga|wav|m4a|aac|flac|opus|weba)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;

/** È un riferimento a un file locale (da cercare nel database)? */
export function isLocalMedia(src: string): boolean {
  return !!src && !/^(https?:|data:|blob:|\/\/)/i.test(src);
}

/** Normalizza un nome di file referenziato ("./img/Cuore.png" → "img/Cuore.png"). */
export function mediaName(src: string): string {
  let s = src.trim().replace(/^\.\//, '').replace(/\\/g, '/');
  try {
    s = decodeURIComponent(s);
  } catch {
    /* lascia com'è */
  }
  return s;
}

const ALIGN: Record<string, string> = {
  left: 'left',
  sinistra: 'left',
  center: 'center',
  centro: 'center',
  centrato: 'center',
  right: 'right',
  destra: 'right',
};

/** Larghezza "60%", "300", "300px" → valore CSS. */
function cssSize(v: string | null | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  if (/^\d+(\.\d+)?%$/.test(t)) return t;
  if (/^\d+(\.\d+)?(px)?$/.test(t)) return `${parseFloat(t)}px`;
  if (/^\d+(\.\d+)?(em|rem|vw)$/.test(t)) return t;
  return null;
}

/* ------------------------------------------------------------------ */
/* Istanza markdown-it                                                 */
/* ------------------------------------------------------------------ */

interface RenderEnv {
  slots: string[];
  /** contatore delle immagini, per ridimensionarle dall'editor (data-img = posizione nel testo) */
  images: number;
}

const SLOT_RE = /<(span|div) class="slot" data-slot="(\d+)"><\/\1>/g;

function makeSlot(env: RenderEnv, html: string, block: boolean): string {
  env.slots.push(html);
  const tag = block ? 'div' : 'span';
  return `<${tag} class="slot" data-slot="${env.slots.length - 1}"></${tag}>`;
}

/** Opzioni nella riga di apertura dei blocchi: ```plot width=60% center */
function fenceAttrs(info: string): { lang: string; width: string | null; align: string | null; height: string | null } {
  const parts = info
    .replace(/[{}]/g, ' ')
    .trim()
    .split(/\s+/);
  const lang = (parts.shift() ?? '').toLowerCase();
  let width: string | null = null;
  let height: string | null = null;
  let align: string | null = null;
  for (const p of parts) {
    const kv = /^(width|larghezza|w|height|altezza|h)=(.+)$/i.exec(p);
    if (kv) {
      if (/^(width|larghezza|w)$/i.test(kv[1])) width = cssSize(kv[2]);
      else height = cssSize(kv[2]);
      continue;
    }
    const a = ALIGN[p.replace(/^\./, '').toLowerCase()];
    if (a) align = a;
    else if (/^\d+(\.\d+)?%$/.test(p)) width = p;
  }
  return { lang, width, align, height };
}

function figure(inner: string, kind: string, a: { width: string | null; align: string | null }): string {
  const style = a.width ? ` style="width:${esc(a.width)}"` : '';
  return `<figure class="fig fig-${kind} align-${a.align ?? 'center'}" data-zoom${style}>${inner}</figure>`;
}

function drawError(kind: string, e: unknown): string {
  return `<div class="draw-error"><strong>Errore nel ${kind}:</strong> ${esc((e as Error).message ?? String(e))}</div>`;
}

let purifier: ReturnType<typeof DOMPurify> | null = null;
function purify(): ReturnType<typeof DOMPurify> {
  if (!purifier) {
    purifier = DOMPurify(window);
    // i link si aprono in una nuova scheda e non possono accedere alla pagina
    purifier.addHook('afterSanitizeAttributes', (node) => {
      if (node.tagName === 'A' && node.getAttribute('href')) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    });
  }
  return purifier;
}

/** Ripulisce un SVG scritto a mano nella carta: solo grafica, niente script, eventi o link esterni. */
export function sanitizeSvg(src: string): string {
  const clean = purify().sanitize(src, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'a', 'use', 'image', 'animate', 'set'],
    FORBID_ATTR: ['href', 'xlink:href'],
  });
  if (!/<svg[\s>]/i.test(clean)) throw new Error('il blocco svg deve contenere un elemento <svg>');
  return clean;
}

function createMd(): MD {
  const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

  md.use(markPlugin) // ==evidenziato==
    .use(insPlugin) // ++sottolineato++
    .use(spansPlugin) // [testo]{.rosso}
    .use(attrsPlugin, { allowedAttributes: ['width', 'height', 'class'] });

  // formule (slot fidati)
  mathPlugin(
    md,
    (html) => {
      // l'ambiente viene passato tramite una variabile di modulo durante il render
      return makeSlot(currentEnv!, html, false);
    },
    (tex, display) => (exportMode ? makeSlot(currentEnv!, esc(display ? `\\[${tex}\\]` : `\\(${tex}\\)`), !!display) : null),
  );

  // riquadri ::: nota Titolo
  md.use(containerPlugin, 'callout', {
    validate: (params: string) => {
      const name = params.trim().split(/\s+/)[0]?.toLowerCase();
      return !!name && name in CALLOUTS;
    },
    render: (tokens: Token[], idx: number) => {
      const t = tokens[idx];
      if (t.nesting === 1) {
        const [name, ...rest] = t.info.trim().split(/\s+/);
        const c = CALLOUTS[name.toLowerCase()];
        const title = rest.join(' ') || c.title;
        return `<div class="callout callout-${c.cls}"><div class="callout-title">${md.renderInline(title)}</div><div class="callout-body">\n`;
      }
      return '</div></div>\n';
    },
  });

  // blocchi di codice e grafici
  md.renderer.rules.fence = (tokens, idx, _opts, envArg) => {
    const env = envArg as unknown as RenderEnv;
    const tok = tokens[idx];
    const a = fenceAttrs(tok.info);
    const code = tok.content;
    const slot = (html: string) => makeSlot(env, html, true);
    try {
      switch (a.lang) {
        case 'svg':
          return slot(figure(sanitizeSvg(code), 'svg', a));
        case 'plot':
        case 'grafico':
        case 'funzione':
        case 'funzioni':
          return slot(figure(renderPlot(code), 'plot', a));
        case 'chart':
        case 'dati':
        case 'grafico-dati':
          return slot(figure(renderChart(code), 'chart', a));
        case 'geo':
        case 'geometria':
          return slot(figure(renderGeo(code), 'geo', a));
        case 'mermaid':
        case 'diagramma':
          if (exportMode) return slot(`<pre class="mermaid-src">${esc(code)}</pre>`);
          return slot(figure(`<div class="mermaid-block"><pre class="mermaid-src">${esc(code)}</pre></div>`, 'mermaid', a));
      }
    } catch (e) {
      const kind = a.lang === 'svg' ? 'disegno SVG' : a.lang === 'chart' || a.lang === 'dati' ? 'grafico di dati' : a.lang === 'geo' || a.lang === 'geometria' ? 'disegno geometrico' : 'grafico';
      return slot(drawError(kind, e));
    }
    // codice normale con colorazione della sintassi
    const lang = a.lang && hljs.getLanguage(a.lang) ? a.lang : '';
    const body = lang ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : esc(code);
    return slot(`<pre class="code"><code class="hljs${lang ? ` language-${lang}` : ''}">${body}</code>${lang ? `<span class="code-lang">${esc(lang)}</span>` : ''}</pre>`);
  };

  md.renderer.rules.code_block = (tokens, idx) => `<pre class="code"><code class="hljs">${esc(tokens[idx].content)}</code></pre>`;

  // immagini, audio e video
  md.renderer.rules.image = (tokens, idx) => {
    const tok = tokens[idx];
    const imgIndex = currentEnv ? currentEnv.images++ : 0;
    const src = String(tok.attrGet('src') ?? '');
    const alt = tok.children ? md.renderer.renderInlineAsText(tok.children, md.options, {}) : tok.content;
    const classes = String(tok.attrGet('class') ?? '').split(/\s+/).filter(Boolean);
    const align = classes.map((c) => ALIGN[c.toLowerCase()]).find(Boolean);
    const width = cssSize(String(tok.attrGet('width') ?? ''));
    const height = cssSize(String(tok.attrGet('height') ?? ''));
    const style = [width ? `width:${width}` : '', height ? `height:${height}` : ''].filter(Boolean).join(';');
    const local = isLocalMedia(src);
    if (exportMode) {
      // Anki: file citati per nome, audio come [sound:…]
      const name = local ? mediaName(src) : src;
      if (AUDIO_EXT.test(src)) return local ? `[sound:${esc(name)}]` : '';
      return `<img src="${esc(name)}" alt="${esc(alt)}"${style ? ` style="${style}"` : ''}>`;
    }
    const srcAttr = local ? `data-media="${esc(mediaName(src))}"` : `src="${esc(src)}"`;
    if (AUDIO_EXT.test(src)) return `<audio controls preload="metadata" class="media-audio" ${srcAttr}></audio>`;
    if (VIDEO_EXT.test(src)) return `<video controls preload="metadata" class="media-video${align ? ` align-${align}` : ''}" ${srcAttr}${style ? ` style="${style}"` : ''}></video>`;
    return `<img ${srcAttr} alt="${esc(alt)}" class="media-img${align ? ` align-${align}` : ''}" loading="lazy" data-zoom data-img="${imgIndex}"${style ? ` style="${style}"` : ''}>`;
  };

  // paragrafi di sole immagini → affiancate; checklist "- [ ]" / "- [x]"
  md.core.ruler.push('fc_post', (state) => {
    const toks = state.tokens;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.type === 'inline' && toks[i - 1]?.type === 'paragraph_open') {
        const kids = (t.children ?? []).filter((k) => !(k.type === 'text' && !k.content.trim()) && k.type !== 'softbreak' && k.type !== 'hardbreak');
        if (kids.length >= 1 && kids.every((k) => k.type === 'image')) {
          toks[i - 1].attrJoin('class', kids.length > 1 ? 'img-row' : 'img-single');
        }
      }
      // checklist: l'inline del primo paragrafo di un elemento di elenco inizia con [ ] o [x]
      if (t.type === 'inline' && toks[i - 1]?.type === 'paragraph_open' && toks[i - 2]?.type === 'list_item_open') {
        const first = t.children?.[0];
        const m = first?.type === 'text' ? /^\[([ xX])\]\s+/.exec(first.content) : null;
        if (m && first) {
          first.content = first.content.slice(m[0].length);
          const box = new state.Token('html_inline', '', 0);
          box.content = `<input type="checkbox" disabled${m[1] !== ' ' ? ' checked' : ''}> `;
          t.children!.unshift(box);
          toks[i - 2].attrJoin('class', 'task-item');
          // segna anche l'elenco
          for (let j = i - 3; j >= 0; j--) {
            if (toks[j].type === 'bullet_list_open' || toks[j].type === 'ordered_list_open') {
              toks[j].attrJoin('class', 'task-list');
              break;
            }
          }
        }
      }
    }
  });

  return md;
}

let currentEnv: RenderEnv | null = null;
/** modalità esportazione (Anki): formule come testo MathJax, immagini per nome */
let exportMode = false;
let mdInstance: MD | null = null;

const cache = new Map<string, string>();
const CACHE_MAX = 400;

/** Converte il Markdown di una carta in HTML sicuro e pronto da mostrare. */
export function renderMarkdown(src: string): string {
  const hit = cache.get(src);
  if (hit !== undefined) return hit;
  if (!mdInstance) mdInstance = createMd();
  const env: RenderEnv = { slots: [], images: 0 };
  currentEnv = env;
  let raw: string;
  try {
    raw = mdInstance.render(src, env as unknown as Record<string, unknown>);
  } finally {
    currentEnv = null;
  }
  const clean = purify().sanitize(raw, {
    ADD_ATTR: ['target', 'data-media', 'data-zoom', 'data-slot', 'data-img'],
    FORBID_TAGS: ['style', 'form', 'iframe', 'object', 'embed'],
  });
  const html = clean.replace(SLOT_RE, (_m, _tag, n) => env.slots[Number(n)] ?? '');
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(src, html);
  return html;
}

/**
 * HTML per esportare verso Anki: formule \\(…\\) / \\[…\\] (MathJax di Anki), immagini per nome,
 * audio [sound:…], grafici come SVG, lacune {{c1::…}} lasciate intatte.
 */
export function renderMarkdownForExport(src: string): string {
  if (!mdInstance) mdInstance = createMd();
  // le lacune restano testo: segnaposto che il Markdown non tocca
  // caratteri di punteggiatura rari: non disturbano grassetto/corsivo attorno alla risposta
  const T = { open: '\u2E28\u2E28', hint: '\u2E29\u2E28', close: '\u2E29\u2E29' };
  let text = src;
  const cl = findClozes(src);
  for (let i = cl.length - 1; i >= 0; i--) {
    const c = cl[i];
    text = `${text.slice(0, c.start)}${T.open}${c.n}\u2E29${c.answer}${c.hint !== undefined ? T.hint + c.hint : ''}${T.close}${text.slice(c.end)}`;
  }
  const env: RenderEnv = { slots: [], images: 0 };
  currentEnv = env;
  exportMode = true;
  let raw: string;
  try {
    raw = mdInstance.render(text, env as unknown as Record<string, unknown>);
  } finally {
    currentEnv = null;
    exportMode = false;
  }
  const clean = purify().sanitize(raw, { ADD_ATTR: ['data-slot'], FORBID_TAGS: ['style', 'form', 'iframe', 'object', 'embed'] });
  return clean
    .replace(SLOT_RE, (_m, _tag, n) => env.slots[Number(n)] ?? '')
    .replace(/\u2E28\u2E28(\d+)\u2E29/g, '{{c$1::')
    .replaceAll(T.close, '}}')
    .replaceAll(T.hint, '::');
}

/** Nasconde codice in linea e blocchi di codice (stessa lunghezza) per cercare la sintassi Markdown fuori dal codice. */
function maskCode(src: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return src.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(^\1[^\n]*$|(?![\s\S]))/gm, blank).replace(/`[^`\n]*`/g, blank);
}

const IMAGE_SRC_RE = /!\[[^\]\n]*\]\([^)\n]*\)(\{[^}\n]*\})?/g;

/**
 * Imposta la larghezza (in %) dell'immagine numero `index` nel testo Markdown,
 * aggiungendo o aggiornando {width=…}. Le altre proprietà tra graffe restano.
 */
export function setImageWidth(src: string, index: number, pct: number): string {
  const masked = maskCode(src);
  let i = 0;
  let m: RegExpExecArray | null;
  IMAGE_SRC_RE.lastIndex = 0;
  while ((m = IMAGE_SRC_RE.exec(masked))) {
    if (i++ !== index) continue;
    const start = m.index;
    const text = src.slice(start, start + m[0].length);
    const attrs = m[1];
    const w = `width=${Math.round(pct)}%`;
    let next: string;
    if (!attrs) next = `${text}{${w}}`;
    else {
      const inner = attrs.slice(1, -1).trim();
      const replaced = /(^|\s)width=\S+/.test(inner) ? inner.replace(/(^|\s)width=\S+/, `$1${w}`) : `${w} ${inner}`.trim();
      next = text.slice(0, text.length - attrs.length) + `{${replaced}}`;
    }
    IMAGE_SRC_RE.lastIndex = 0;
    return src.slice(0, start) + next + src.slice(start + m[0].length);
  }
  return src;
}

/** Solo il testo (per ricerche e anteprime brevi). */
export function markdownToText(src: string): string {
  return src
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)(\{[^}]*\})?/g, ' ')
    .replace(/[*_~=+#>`|-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
