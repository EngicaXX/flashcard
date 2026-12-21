/**
 * Campo di testo Markdown con barra degli strumenti.
 *  - pulsanti per grassetto, titolo, elenchi, formule, immagini…; menu "Inserisci" per grafici, diagrammi, riquadri, colori
 *  - incolla o trascina immagini/audio: vengono salvati (e compressi) e inseriti come ![](nome)
 *  - fotocamera (telefono) e registrazione audio
 *  - scorciatoie: Ctrl+B/I/U, Ctrl+M formula, Ctrl+Shift+C lacuna (cloze), Invio continua gli elenchi, Tab rientra
 */
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import {
  Bold,
  Brackets,
  Camera,
  Code,
  Heading,
  Highlighter,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Mic,
  Plus,
  Sigma,
  SquareFunction,
  Strikethrough,
  Underline,
  CircleHelp,
} from 'lucide-react';
import { Menu, useToast, type MenuItem } from '../ui/components/overlays';
import { addMedia, mediaMarkdown } from '../lib/media';
import { cloze, insert, insertBlock, prefixLines, wrap, type TextState } from './textEdit';
import { AudioRecorder } from './AudioRecorder';
import { SyntaxHelp } from './SyntaxHelp';

export interface MarkdownFieldHandle {
  focus: () => void;
}

interface Props {
  id: string;
  label?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  /** pulsanti per le lacune {{c1::…}} */
  clozeTools?: boolean;
  /** barra ridotta, visibile solo quando il campo è attivo (opzioni dei quiz) */
  compact?: boolean;
  optional?: boolean;
  /** contenuto a destra dell'etichetta */
  aside?: React.ReactNode;
}

const COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
const CAN_RECORD = typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const SNIPPETS: Record<string, { block: string; sel?: [number, number] }> = {
  table: { block: '| Colonna 1 | Colonna 2 |\n|---|---|\n| a | b |' },
  plot: { block: '```plot\nx: -5, 5\ny = x^2 - 2\n```', sel: [21, 28] },
  chart: { block: '```chart\ntipo: barre\n| Voce | Valore |\n|---|---|\n| A | 3 |\n| B | 5 |\n```' },
  geo: { block: '```geo\nA = (0, 0)\nB = (4, 0)\nC = (1, 3)\npoligono A B C\n```' },
  mermaid: { block: '```mermaid\nflowchart LR\n  A[Inizio] --> B[Fine]\n```' },
  svg: { block: '```svg 40%\n<svg viewBox="0 0 100 100">\n  <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="4"/>\n</svg>\n```' },
  code: { block: '```python\n\n```', sel: [10, 10] },
  hr: { block: '---' },
};

const CALLOUTS = ['nota', 'attenzione', 'definizione', 'esempio', 'suggerimento', 'importante', 'teorema', 'ricorda'];
const COLORS = ['rosso', 'verde', 'blu', 'arancione', 'viola', 'rosa', 'grigio'];

export const MarkdownField = forwardRef<MarkdownFieldHandle, Props>(function MarkdownField(
  { id, label, value, onChange, placeholder, rows = 3, clozeTools, compact, optional, aside },
  ref,
) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const pendingSel = useRef<[number, number] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; items: (MenuItem | 'sep')[] } | null>(null);
  const [busy, setBusy] = useState(0);
  const [recording, setRecording] = useState(false);
  const [help, setHelp] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const toast = useToast();

  useImperativeHandle(ref, () => ({ focus: () => ta.current?.focus() }), []);

  // altezza automatica + ripristino della selezione dopo un'operazione della barra
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
    if (pendingSel.current) {
      const [a, b] = pendingSel.current;
      pendingSel.current = null;
      el.focus();
      el.setSelectionRange(a, b);
    }
  }, [value]);

  const state = (): TextState => {
    const el = ta.current!;
    return { value, start: el.selectionStart, end: el.selectionEnd };
  };
  const apply = (next: TextState) => {
    pendingSel.current = [next.start, next.end];
    if (next.value === value) {
      // nessun cambio di testo: aggiorna solo la selezione
      ta.current?.focus();
      ta.current?.setSelectionRange(next.start, next.end);
      pendingSel.current = null;
    } else onChange(next.value);
  };
  const act = (fn: (s: TextState) => TextState) => () => apply(fn(state()));

  // ---- file multimediali ----
  const addFiles = async (files: File[] | FileList, at?: TextState) => {
    const list = [...files].filter((f) => /^(image|audio|video)\//.test(f.type));
    if (!list.length) {
      toast.show('Formato non supportato: usa immagini, audio o video.', { tone: 'error' });
      return;
    }
    const base = at ?? (ta.current ? state() : { value, start: value.length, end: value.length });
    setBusy((n) => n + 1);
    try {
      const names: string[] = [];
      for (const f of list) {
        const name = f.name && f.name !== 'image.png' ? f.name : `immagine-${stamp()}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`;
        names.push(await addMedia(f, name));
      }
      const md = names.map((n) => mediaMarkdown(n)).join(' ');
      const only = base.value.trim() === '';
      apply(only ? insert(base, md) : insertBlock(base, md));
    } catch (e) {
      toast.show(`Impossibile aggiungere il file: ${(e as Error).message}`, { tone: 'error' });
    } finally {
      setBusy((n) => n - 1);
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (files.length && files.some((f) => /^(image|audio|video)\//.test(f.type))) {
      e.preventDefault();
      void addFiles(files);
    }
  };
  const onDrop = (e: React.DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    void addFiles(e.dataTransfer.files);
  };

  // ---- tastiera ----
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && !e.shiftKey && !e.altKey) {
      if (k === 'b') return e.preventDefault(), act((s) => wrap(s, '**'))();
      if (k === 'i') return e.preventDefault(), act((s) => wrap(s, '*'))();
      if (k === 'u') return e.preventDefault(), act((s) => wrap(s, '++'))();
      if (k === 'm') return e.preventDefault(), act((s) => wrap(s, '$', '$', 'x'))();
    }
    if (mod && e.shiftKey && k === 'c' && clozeTools) {
      e.preventDefault();
      return act((s) => cloze(s, e.altKey))();
    }
    if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey) {
      const s = state();
      if (s.start !== s.end) return;
      const lineStart = value.lastIndexOf('\n', s.start - 1) + 1;
      const line = value.slice(lineStart, s.start);
      const m = /^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) |> )/.exec(line);
      if (!m) return;
      e.preventDefault();
      if (line.trim() === m[2].trim()) {
        // elemento vuoto: termina l'elenco
        return apply({ value: value.slice(0, lineStart) + value.slice(s.start), start: lineStart, end: lineStart });
      }
      let marker = m[2];
      if (m[3]) marker = `${Number(m[3]) + 1}${m[4]} `;
      else if (/\[[xX]\]/.test(marker)) marker = marker.replace(/\[[xX]\]/, '[ ]');
      return apply(insert(s, `\n${m[1]}${marker}`));
    }
    if (e.key === 'Tab' && !mod) {
      const s = state();
      const lineStart = value.lastIndexOf('\n', s.start - 1) + 1;
      if (!/^\s*([-*+]|\d+[.)]) /.test(value.slice(lineStart))) return; // fuori dagli elenchi Tab sposta il focus
      e.preventDefault();
      return apply(e.shiftKey ? prefixLines(s, () => '', /^ {1,2}/) : prefixLines(s, () => '  ', /^(?!)/));
    }
  };

  // ---- menu ----
  const insertMenu = (anchor: HTMLElement) =>
    setMenu({
      anchor,
      items: [
        { label: 'Grafico di funzione', onSelect: () => snippet('plot') },
        { label: 'Grafico di dati', onSelect: () => snippet('chart') },
        { label: 'Diagramma', onSelect: () => snippet('mermaid') },
        { label: 'Figura geometrica', onSelect: () => snippet('geo') },
        { label: 'Disegno SVG', onSelect: () => snippet('svg') },
        'sep',
        { label: 'Tabella', onSelect: () => snippet('table') },
        { label: 'Riquadro…', onSelect: () => setTimeout(() => calloutMenu(anchor), 0) },
        { label: 'Testo colorato…', onSelect: () => setTimeout(() => colorMenu(anchor), 0) },
        { label: 'Blocco di codice', onSelect: () => snippet('code') },
        { label: 'Citazione', onSelect: act((s) => prefixLines(s, () => '> ', /^>\s?/)) },
        { label: 'Checklist', onSelect: act((s) => prefixLines(s, () => '- [ ] ', /^- \[[ xX]\] /)) },
        { label: 'Link', onSelect: act((s) => wrap(s, '[', '](https://)', 'testo del link')) },
        { label: 'Linea di separazione', onSelect: () => snippet('hr') },
        ...(!(COARSE && CAN_RECORD) ? [] : (['sep', { label: 'Registra audio', onSelect: () => setRecording(true) }] as (MenuItem | 'sep')[])),
      ],
    });
  const calloutMenu = (anchor: HTMLElement) =>
    setMenu({
      anchor,
      items: CALLOUTS.map((c) => ({
        label: c[0].toUpperCase() + c.slice(1),
        onSelect: () => {
          const s = state();
          const sel = s.value.slice(s.start, s.end) || 'Testo';
          const head = `::: ${c}\n`;
          apply(insertBlock(s, `${head}${sel}\n:::`, [head.length, head.length + sel.length]));
        },
      })),
    });
  const colorMenu = (anchor: HTMLElement) =>
    setMenu({
      anchor,
      items: COLORS.map((c) => ({
        label: c[0].toUpperCase() + c.slice(1),
        icon: <span className="color-dot" data-c={c} />,
        onSelect: () => apply(wrap(state(), '[', `]{.${c}}`)),
      })),
    });
  const snippet = (key: keyof typeof SNIPPETS) => {
    const sn = SNIPPETS[key];
    apply(insertBlock(state(), sn.block, sn.sel));
  };

  return (
    <div className={`md-field ${compact ? 'compact' : ''} ${dragOver ? 'drag-over' : ''}`}>
      {(label || aside) && (
        <div className="md-label-row">
          {label && (
            <label htmlFor={id} className="md-label">
              {label}
              {optional && <span className="md-optional">facoltativo</span>}
            </label>
          )}
          {aside}
        </div>
      )}
      <div className="md-box">
        <div className="md-toolbar" role="toolbar" aria-label={`Formattazione ${label ?? ''}`}>
          {clozeTools && (
            <B title="Nuova lacuna (Ctrl+Maiusc+C)" onClick={act((s) => cloze(s))} className="tb-cloze">
              <Brackets size={16} /> <span className="tb-text">Lacuna</span>
            </B>
          )}
          <B title="Grassetto (Ctrl+B)" onClick={act((s) => wrap(s, '**'))}>
            <Bold size={16} />
          </B>
          <B title="Corsivo (Ctrl+I)" onClick={act((s) => wrap(s, '*'))}>
            <Italic size={16} />
          </B>
          {!compact && (
            <>
              <B title="Sottolineato (Ctrl+U)" onClick={act((s) => wrap(s, '++'))}>
                <Underline size={16} />
              </B>
              <B title="Barrato" onClick={act((s) => wrap(s, '~~'))}>
                <Strikethrough size={16} />
              </B>
              <B title="Evidenziato" onClick={act((s) => wrap(s, '=='))}>
                <Highlighter size={16} />
              </B>
              <B title="Titolo" onClick={act((s) => prefixLines(s, () => '## ', /^#{1,6}\s+/))}>
                <Heading size={16} />
              </B>
              <B title="Elenco puntato" onClick={act((s) => prefixLines(s, () => '- ', /^[-*+]\s+(?!\[)/))}>
                <List size={16} />
              </B>
              <B title="Elenco numerato" onClick={act((s) => prefixLines(s, (i) => `${i + 1}. `, /^\d+[.)]\s+/))}>
                <ListOrdered size={16} />
              </B>
            </>
          )}
          <span className="tb-sep" />
          <B title="Formula in linea (Ctrl+M)" onClick={act((s) => wrap(s, '$', '$', 'x^2'))}>
            <Sigma size={16} />
          </B>
          {!compact && (
            <>
              <B
                title="Formula a blocco"
                onClick={act((s) => {
                  const sel = s.value.slice(s.start, s.end) || '\\frac{a}{b}';
                  return insertBlock(s, `$$\n${sel}\n$$`, [3, 3 + sel.length]);
                })}
              >
                <SquareFunction size={16} />
              </B>
              <B title="Codice in linea" onClick={act((s) => wrap(s, '`', '`', 'codice'))}>
                <Code size={16} />
              </B>
            </>
          )}
          <span className="tb-sep" />
          <B title="Immagine, audio o video da file" onClick={() => fileInput.current?.click()}>
            {busy > 0 ? <Loader2 size={16} className="spin" /> : <ImagePlus size={16} />}
          </B>
          {COARSE && (
            <B title="Scatta una foto" onClick={() => cameraInput.current?.click()}>
              <Camera size={16} />
            </B>
          )}
          {CAN_RECORD && !compact && !COARSE && (
            <B title="Registra audio" onClick={() => setRecording(true)}>
              <Mic size={16} />
            </B>
          )}
          {!compact && (
            <>
              <B title="Inserisci grafico, diagramma, tabella, riquadro…" onClick={(e) => insertMenu(e.currentTarget)}>
                <Plus size={16} /> <span className="tb-text">Inserisci</span>
              </B>
              <span className="tb-spacer" />
              <B title="Guida alla sintassi" onClick={() => setHelp(true)}>
                <CircleHelp size={16} />
              </B>
            </>
          )}
        </div>
        <textarea
          id={id}
          ref={ta}
          className="md-textarea"
          value={value}
          rows={rows}
          placeholder={placeholder}
          spellCheck
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        />
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*,audio/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          if (e.target.files?.length) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {menu && <Menu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} />}
      {recording && (
        <AudioRecorder
          onClose={() => setRecording(false)}
          onDone={(file) => {
            setRecording(false);
            void addFiles([file]);
          }}
        />
      )}
      <SyntaxHelp open={help} onClose={() => setHelp(false)} />
    </div>
  );
});

/** Pulsante della barra (fuori dal componente: resta lo stesso elemento tra un aggiornamento e l'altro). */
function B({ title, onClick, children, className = '' }: { title: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      className={`tb-btn ${className}`}
      title={title}
      aria-label={title}
      // non togliere il focus al campo: la selezione resta
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
