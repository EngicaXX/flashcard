/**
 * Browser delle carte (pagina "Cerca"): ricerca con filtri, ordinamento per colonne,
 * selezione multipla e azioni in blocco; scheda "Duplicati".
 * Lo stato della ricerca sta nell'indirizzo (?q=…&mazzo=…), così tornando indietro
 * dall'editor si ritrova la stessa ricerca.
 */
import { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Copy,
  Filter,
  Flag,
  FolderInput,
  HelpCircle,
  MoreHorizontal,
  Pause,
  Play,
  Replace,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
  CalendarClock,
} from 'lucide-react';
import { db } from '../db/db';
import { CardState, type Card, type Deck, type Note, type ReviewLog } from '../db/types';
import { TYPE_BY_ID } from '../cards/model';
import { buildTree, deckPaths, flattenTree } from '../lib/deckTree';
import { dayStartHour } from '../lib/settings';
import { createDeck } from '../lib/decks';
import { FLAGS, moveCards, rescheduleCards, resetCards, restoreCards, setFlag, setSuspended } from '../study/cardActions';
import { restoreBatch } from '../lib/decks';
import { PageHeader } from '../ui/layout/AppShell';
import { Dialog, Menu, useDialogs, useToast, type MenuItem } from '../ui/components/overlays';
import { DeckSelect, NEW_DECK, TagInput } from '../editor/parts';
import { useDeckActions } from '../ui/deckActions';
import { homeDeck, noteTitle, parseQuery, revlogDaysNeeded, searchCards, sortCards, type SortKey } from './search';
import { addTags, applyReplace, previewReplace, removeTags, REPLACE_FIELDS, restoreNotes, trashNotes, type ReplaceSpec } from './bulk';
import { DuplicatesPanel } from './Duplicates';
import './browse.css';

const DAY = 86_400_000;
const PAGE = 200;
const SORT_KEY = 'fc.browseSort';

/* ---------------- filtri rapidi ---------------- */

const TYPE_FILTERS: [string, string][] = [
  ['base', 'Fronte/retro'],
  ['inversa', 'Con inversa'],
  ['scelta', 'Quiz (una risposta)'],
  ['multipla', 'Quiz (più risposte)'],
  ['vf', 'Vero/Falso'],
  ['cloze', 'Cloze'],
  ['scritta', 'Risposta scritta'],
];
const STATE_FILTERS: [string, string][] = [
  ['nuova', 'Nuove'],
  ['apprendimento', 'In apprendimento'],
  ['ripasso', 'In ripasso'],
  ['matura', 'Mature (≥ 21 giorni)'],
  ['scaduta', 'Da ripassare oggi'],
  ['sospesa', 'Sospese'],
  ['sepolta', 'Sepolte'],
  ['sanguisuga', 'Sanguisughe'],
  ['filtrata', 'In un mazzo filtrato'],
];

const EXAMPLES: [string, string][] = [
  ['sbagliate:7 tag:esame', 'sbagliate negli ultimi 7 giorni con tag esame'],
  ['mazzo:"Storia::Roma antica"', 'un mazzo con i suoi sottomazzi'],
  ['"primo re"', 'frase esatta'],
  ['roma -impero', 'con "roma" ma senza "impero"'],
  ['tipo:quiz OR tipo:vf', 'quiz e vero/falso'],
  ['errori:>3', 'più di 3 errori'],
  ['aggiunte:7', 'create negli ultimi 7 giorni'],
  ['scadenza:3', 'da ripassare entro 3 giorni'],
  ['bandiera:rossa', 'con bandierina rossa'],
  ['tag:nessuno', 'senza tag'],
  ['anat*', 'jolly: anatomia, anatomico…'],
  ['stato:sanguisuga', 'carte sanguisuga'],
];

const quote = (v: string) => (/[\s()"]/.test(v) ? `"${v.replace(/"/g, '')}"` : v);

/* ---------------- etichette ---------------- */

function dueLabel(c: Card, now: number): { text: string; cls: string } {
  if (c.suspended) return { text: 'Sospesa', cls: 'susp' };
  if (c.state === CardState.New) return { text: 'Nuova', cls: 'new' };
  if (c.state === CardState.Learning || c.state === CardState.Relearning) return { text: 'In apprendimento', cls: 'learn' };
  const days = Math.round((c.due - now) / DAY);
  if (days <= 0) return { text: days === 0 ? 'Oggi' : `Scaduta da ${-days} g`, cls: 'overdue' };
  if (days < 60) return { text: `Tra ${days} g`, cls: '' };
  return { text: new Date(c.due).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }), cls: '' };
}

function ivlLabel(c: Card): string {
  if (c.state === CardState.New) return '—';
  const d = c.interval;
  if (d < 1) return '< 1 g';
  if (d < 60) return `${Math.round(d)} g`;
  if (d < 365) return `${(d / 30).toFixed(1).replace('.', ',')} mesi`;
  return `${(d / 365).toFixed(1).replace('.', ',')} anni`;
}

function ordLabel(n: Note, c: Card): string {
  if (n.type === 'basic-reverse') return c.ord === 1 ? 'B→A' : 'A→B';
  if (n.type === 'cloze') return `c${c.ord}`;
  return '';
}

const shortDate = (ts: number) => new Date(ts).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' });

/* ---------------- pagina ---------------- */

export function BrowsePage() {
  const [params] = useSearchParams();
  const tab = params.get('vista') === 'duplicati' ? 'duplicati' : 'carte';
  const navigate = useNavigate();
  return (
    <div className="page browse-page">
      <PageHeader title="Cerca" />
      <div className="segmented browse-tabs" role="tablist" aria-label="Vista">
        <button role="tab" aria-selected={tab === 'carte'} className={tab === 'carte' ? 'active' : ''} onClick={() => navigate('/cerca', { replace: true })}>
          <Search size={15} /> Carte
        </button>
        <button role="tab" aria-selected={tab === 'duplicati'} className={tab === 'duplicati' ? 'active' : ''} onClick={() => navigate('/cerca?vista=duplicati', { replace: true })}>
          <Copy size={15} /> Duplicati
        </button>
      </div>
      {tab === 'carte' ? <CardBrowser /> : <DuplicatesPanel />}
    </div>
  );
}

interface Row {
  card: Card;
  note: Note;
}

function CardBrowser() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const fDeck = params.get('mazzo') ?? '';
  const fTag = params.get('tag') ?? '';
  const fType = params.get('tipo') ?? '';
  const fState = params.get('stato') ?? '';
  const fFlag = params.get('bandiera') ?? '';
  const [text, setText] = useState(q);
  const [help, setHelp] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sort, setSortState] = useState<{ key: SortKey; desc: boolean }>(() => {
    try {
      return JSON.parse(localStorage.getItem(SORT_KEY) ?? '') as { key: SortKey; desc: boolean };
    } catch {
      return { key: 'created', desc: true };
    }
  });
  const setSort = (key: SortKey) =>
    setSortState((s) => {
      const next = { key, desc: s.key === key ? !s.desc : key === 'created' || key === 'modified' || key === 'lapses' || key === 'interval' };
      localStorage.setItem(SORT_KEY, JSON.stringify(next));
      return next;
    });

  // il testo scritto finisce nell'indirizzo con un piccolo ritardo
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (text === q) return;
    const t = setTimeout(() => setParam('q', text), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  const setParam = (k: string, v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );

  const data = useLiveQuery(async () => {
    const [decks, cards, notes] = await Promise.all([db.decks.toArray(), db.cards.toArray(), db.notes.toArray()]);
    return { decks, cards, notes: new Map(notes.map((n) => [n.id, n])) };
  }, []);
  const paths = useMemo(() => (data ? deckPaths(data.decks) : new Map<string, string>()), [data]);

  const fullQuery = useMemo(() => {
    const parts = [q];
    if (fDeck && paths.has(fDeck)) parts.push(`mazzo:${quote(paths.get(fDeck)!)}`);
    if (fTag) parts.push(`tag:${quote(fTag)}`);
    if (fType) parts.push(`tipo:${fType}`);
    if (fState) parts.push(`stato:${fState}`);
    if (fFlag) parts.push(`bandiera:${fFlag}`);
    return parts.filter(Boolean).join(' ');
  }, [q, fDeck, fTag, fType, fState, fFlag, paths]);
  const deferred = useDeferredValue(fullQuery);
  const logDays = useMemo(() => revlogDaysNeeded(parseQuery(deferred)), [deferred]);
  const logs = useLiveQuery(
    async (): Promise<ReviewLog[]> => (logDays ? db.revlog.where('ts').aboveOrEqual(Date.now() - (logDays + 1) * DAY).toArray() : []),
    [logDays],
  );

  const results = useMemo<Row[] | null>(() => {
    if (!data || !logs) return null;
    const now = Date.now();
    const found = searchCards(deferred, { ...data, logs, now, dayStartHour: dayStartHour() });
    return sortCards(found, sort.key, sort.desc, data.notes, paths).map((card) => ({ card, note: data.notes.get(card.noteId)! }));
  }, [data, logs, deferred, sort, paths]);

  // la selezione resta solo sulle carte ancora nei risultati
  useEffect(() => {
    if (!results) return;
    setSel((s) => {
      if (!s.size) return s;
      const ids = new Set(results.map((r) => r.card.id));
      const next = new Set([...s].filter((id) => ids.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [results]);
  useEffect(() => setLimit(PAGE), [deferred]);

  const tags = useMemo(() => {
    if (!data) return [];
    const all = new Set<string>();
    for (const n of data.notes.values()) if (!n.deletedAt) n.tags.forEach((t) => all.add(t));
    return [...all].sort((a, b) => a.localeCompare(b, 'it'));
  }, [data]);
  const deckOptions = useMemo(() => (data ? flattenTree(buildTree(data.decks)) : []), [data]);

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allSelected = !!results?.length && sel.size === results.length;
  const activeFilters = [fDeck, fTag, fType, fState, fFlag].filter(Boolean).length;
  const filtersOn = activeFilters > 0;
  const now = Date.now();

  return (
    <>
      <div className="browse-search surface">
        <div className="search-field">
          <Search size={18} className="subtle" />
          <input
            className="search-input"
            type="search"
            placeholder="Cerca nel testo, nelle formule, nelle note…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Cerca"
            spellCheck={false}
          />
          {text && (
            <button className="icon-btn sm" onClick={() => setText('')} aria-label="Cancella la ricerca">
              <X size={16} />
            </button>
          )}
          <button
            className={`icon-btn sm filters-toggle ${filtersOpen || filtersOn ? 'active' : ''}`}
            onClick={() => setFiltersOpen((v) => !v)}
            aria-label={`Filtri${activeFilters ? ` (${activeFilters} attivi)` : ''}`}
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal size={17} />
            {activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}
          </button>
          <button className={`icon-btn sm ${help ? 'active' : ''}`} onClick={() => setHelp((h) => !h)} aria-label="Sintassi della ricerca" aria-expanded={help}>
            <HelpCircle size={18} />
          </button>
        </div>
        {help && (
          <div className="search-help">
            <p className="hint">
              Più parole: devono esserci tutte. Maiuscole e accenti non contano. Tocca un esempio per provarlo. La sintassi completa è in FORMATO_CARTE.md.
            </p>
            <div className="examples">
              {EXAMPLES.map(([ex, desc]) => (
                <button key={ex} className="example" onClick={() => setText(ex)}>
                  <code>{ex}</code>
                  <span>{desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className={`filters ${filtersOpen ? 'open' : ''}`}>
          <select className="input filter" value={fDeck} onChange={(e) => setParam('mazzo', e.target.value)} aria-label="Mazzo">
            <option value="">Tutti i mazzi</option>
            {deckOptions.map((n) => (
              <option key={n.deck.id} value={n.deck.id}>
                {'\u00a0\u00a0'.repeat(n.depth)}
                {n.deck.name}
              </option>
            ))}
          </select>
          <select className="input filter" value={fTag} onChange={(e) => setParam('tag', e.target.value)} aria-label="Tag">
            <option value="">Tutti i tag</option>
            <option value="nessuno">Senza tag</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select className="input filter" value={fType} onChange={(e) => setParam('tipo', e.target.value)} aria-label="Tipo">
            <option value="">Tutti i tipi</option>
            {TYPE_FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <select className="input filter" value={fState} onChange={(e) => setParam('stato', e.target.value)} aria-label="Stato">
            <option value="">Tutti gli stati</option>
            {STATE_FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <select className="input filter" value={fFlag} onChange={(e) => setParam('bandiera', e.target.value)} aria-label="Bandierina">
            <option value="">Bandierine</option>
            {FLAGS.map((f) => (
              <option key={f.n} value={String(f.n)}>
                {f.name}
              </option>
            ))}
            <option value="0">Nessuna</option>
          </select>
          {filtersOn && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                setParams(
                  (p) => {
                    const n = new URLSearchParams(p);
                    ['mazzo', 'tag', 'tipo', 'stato', 'bandiera'].forEach((k) => n.delete(k));
                    return n;
                  },
                  { replace: true },
                )
              }
            >
              <X size={15} /> Togli i filtri
            </button>
          )}
        </div>
      </div>

      <ResultsHead count={results?.length} query={fullQuery} sort={sort} setSort={setSort} />

      {!results ? null : results.length === 0 ? (
        <div className="empty surface">
          <div className="empty-icon">
            <Search size={28} />
          </div>
          <h3>Nessuna carta trovata</h3>
          <p>{fullQuery ? 'Prova a togliere qualche parola o filtro.' : 'Non ci sono ancora carte: aggiungine una con il pulsante +.'}</p>
        </div>
      ) : (
        <div className="surface browse-table" role="table" aria-label="Carte trovate">
          <div className="browse-row browse-headrow" role="row">
            <span role="columnheader" className="col-check">
              <input
                type="checkbox"
                aria-label={allSelected ? 'Deseleziona tutte' : `Seleziona tutte le ${results.length} carte`}
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = sel.size > 0 && !allSelected;
                }}
                onChange={() => setSel(allSelected ? new Set() : new Set(results.map((r) => r.card.id)))}
              />
            </span>
            <SortHead k="question" label="Domanda" sort={sort} setSort={setSort} cls="col-q" />
            <SortHead k="deck" label="Mazzo" sort={sort} setSort={setSort} cls="col-deck" />
            <SortHead k="due" label="Scadenza" sort={sort} setSort={setSort} cls="col-due" />
            <SortHead k="interval" label="Intervallo" sort={sort} setSort={setSort} cls="col-ivl" />
            <SortHead k="lapses" label="Errori" sort={sort} setSort={setSort} cls="col-lapses" />
            <SortHead k="created" label="Creata" sort={sort} setSort={setSort} cls="col-created" />
          </div>
          {results.slice(0, limit).map((r) => (
            <BrowseRow key={r.card.id} row={r} deckPath={paths.get(homeDeck(r.card)) ?? '—'} inFilter={r.card.originalDeckId ? paths.get(r.card.deckId) : undefined} selected={sel.has(r.card.id)} onToggle={toggle} now={now} />
          ))}
          {results.length > limit && (
            <div className="browse-more">
              <button className="btn btn-sm" onClick={() => setLimit((l) => l + PAGE)}>
                Mostra altre {Math.min(PAGE, results.length - limit)} (di {results.length - limit})
              </button>
            </div>
          )}
        </div>
      )}

      {sel.size > 0 && results && <SelectionBar rows={results.filter((r) => sel.has(r.card.id))} allRows={results} onClear={() => setSel(new Set())} />}
    </>
  );
}

function SortHead({ k, label, sort, setSort, cls }: { k: SortKey; label: string; sort: { key: SortKey; desc: boolean }; setSort: (k: SortKey) => void; cls: string }) {
  const active = sort.key === k;
  return (
    <span role="columnheader" className={cls} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button className={`sort-btn ${active ? 'active' : ''}`} onClick={() => setSort(k)}>
        {label} {active && (sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}
      </button>
    </span>
  );
}

const SORT_LABELS: [SortKey, string][] = [
  ['created', 'Data di creazione'],
  ['modified', 'Ultima modifica'],
  ['due', 'Scadenza'],
  ['interval', 'Intervallo'],
  ['lapses', 'Errori'],
  ['reviews', 'Ripassi fatti'],
  ['deck', 'Mazzo'],
  ['question', 'Domanda (A–Z)'],
  ['type', 'Tipo'],
];

function ResultsHead({ count, query, sort, setSort }: { count?: number; query: string; sort: { key: SortKey; desc: boolean }; setSort: (k: SortKey) => void }) {
  const actions = useDeckActions();
  return (
    <div className="results-head">
      <span className="results-count">{count == null ? 'Ricerca…' : `${count.toLocaleString('it-IT')} cart${count === 1 ? 'a' : 'e'}`}</span>
      <div className="results-tools">
        <select className="input sort-select" value={sort.key} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordina per">
          {SORT_LABELS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <button className="icon-btn sm sort-dir" onClick={() => setSort(sort.key)} aria-label={sort.desc ? 'Ordine decrescente' : 'Ordine crescente'}>
          {sort.desc ? <ArrowDown size={16} /> : <ArrowUp size={16} />}
        </button>
        <button className="btn btn-sm" onClick={() => actions.filter(null, query)} disabled={!count}>
          <Filter size={15} /> Crea mazzo filtrato
        </button>
      </div>
    </div>
  );
}

const BrowseRow = memo(function BrowseRow({
  row,
  deckPath,
  inFilter,
  selected,
  onToggle,
  now,
}: {
  row: Row;
  deckPath: string;
  inFilter?: string;
  selected: boolean;
  onToggle: (id: string) => void;
  now: number;
}) {
  const { card, note } = row;
  const due = dueLabel(card, now);
  const ord = ordLabel(note, card);
  const flag = FLAGS.find((f) => f.n === card.flag);
  return (
    <div className={`browse-row ${selected ? 'selected' : ''} ${card.suspended ? 'is-susp' : ''}`} role="row">
      <span className="col-check" role="cell">
        <input type="checkbox" checked={selected} onChange={() => onToggle(card.id)} aria-label="Seleziona" />
      </span>
      <Link to={`/carta/${note.id}`} className="col-q" role="cell">
        <span className="q-text">
          {flag && <Flag size={13} fill={flag.color} color={flag.color} className="q-flag" aria-label={`Bandierina ${flag.name}`} />}
          {card.leech && <Ban size={13} className="q-leech" aria-label="Sanguisuga" />}
          {noteTitle(note)}
        </span>
        <span className="q-meta">
          {TYPE_BY_ID[note.type]?.short}
          {ord && ` · ${ord}`}
          <span className="mobile-only">
            {' · '}
            {deckPath.split('::').pop()} · <span className={`due ${due.cls}`}>{due.text}</span>
          </span>
        </span>
      </Link>
      <span className="col-deck" role="cell" title={inFilter ? `${deckPath} (ora in «${inFilter}»)` : deckPath}>
        {deckPath.split('::').pop()}
        {inFilter && <Filter size={12} className="subtle" aria-label="in un mazzo filtrato" />}
      </span>
      <span className={`col-due due ${due.cls}`} role="cell">
        {due.text}
      </span>
      <span className="col-ivl" role="cell">
        {ivlLabel(card)}
      </span>
      <span className="col-lapses" role="cell">
        {card.lapses || ''}
      </span>
      <span className="col-created" role="cell">
        {shortDate(note.createdAt)}
      </span>
    </div>
  );
});

/* ---------------- barra delle azioni sulla selezione ---------------- */

function SelectionBar({ rows, allRows, onClear }: { rows: Row[]; allRows: Row[]; onClear: () => void }) {
  const toast = useToast();
  const { confirm, prompt } = useDialogs();
  const [flagAnchor, setFlagAnchor] = useState<HTMLElement | null>(null);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<'move' | 'tags' | 'replace' | null>(null);
  const cardIds = rows.map((r) => r.card.id);
  const noteIds = [...new Set(rows.map((r) => r.note.id))];
  const allSuspended = rows.every((r) => r.card.suspended);
  const n = rows.length;
  const carte = `${n} cart${n === 1 ? 'a' : 'e'}`;

  const fail = (e: unknown) => toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
  const withUndo = async (msg: string, run: () => Promise<Card[]>) => {
    try {
      const before = await run();
      toast.show(msg, { actionLabel: 'Annulla', onAction: () => void restoreCards(before).catch(fail) });
    } catch (e) {
      fail(e);
    }
  };

  const more: (MenuItem | 'sep')[] = [
    { label: 'Trova e sostituisci…', icon: <Replace size={17} />, onSelect: () => setDialog('replace') },
    {
      label: 'Riprogramma…',
      icon: <CalendarClock size={17} />,
      onSelect: async () => {
        const v = await prompt({ title: 'Riprogramma', label: 'Tra quanti giorni? (0 = oggi)', initial: '0', confirmLabel: 'Riprogramma' });
        if (v == null) return;
        const days = Math.max(0, Math.round(Number(v.replace(',', '.'))));
        if (!Number.isFinite(days)) return fail(new Error('Numero di giorni non valido'));
        await withUndo(`${carte} riprogrammat${n === 1 ? 'a' : 'e'}`, () => rescheduleCards(cardIds, days));
      },
    },
    {
      label: 'Reimposta come nuove',
      icon: <RotateCcw size={17} />,
      onSelect: async () => {
        const ok = await confirm({
          title: `Reimpostare ${carte}?`,
          message: 'Torneranno nuove e perderanno i progressi di studio. La cronologia delle risposte resta nelle statistiche.',
          confirmLabel: 'Reimposta',
          danger: true,
        });
        if (ok) await withUndo(`${carte} reimpostat${n === 1 ? 'a' : 'e'}`, () => resetCards(cardIds));
      },
    },
    'sep',
    {
      label: `Elimina ${noteIds.length === n ? carte : `${noteIds.length} note (${carte})`}`,
      icon: <Trash2 size={17} />,
      danger: true,
      onSelect: async () => {
        const ok = await confirm({
          title: `Eliminare ${noteIds.length === 1 ? 'la carta' : `${noteIds.length} carte`}?`,
          message: 'Si elimina la nota intera (anche le eventuali carte inverse o le altre lacune). Potrai recuperarle dal cestino per 30 giorni.',
          confirmLabel: 'Elimina',
          danger: true,
        });
        if (!ok) return;
        try {
          const batch = await trashNotes(noteIds);
          onClear();
          toast.show(`Spostat${noteIds.length === 1 ? 'a' : 'e'} nel cestino`, { actionLabel: 'Annulla', onAction: () => void restoreBatch(batch).catch(fail) });
        } catch (e) {
          fail(e);
        }
      },
    },
  ];

  return (
    <>
      <div className="selection-bar" role="toolbar" aria-label="Azioni sulle carte selezionate">
        <button className="icon-btn sm" onClick={onClear} aria-label="Deseleziona">
          <X size={18} />
        </button>
        <span className="sel-count">{n.toLocaleString('it-IT')} selezionat{n === 1 ? 'a' : 'e'}</span>
        <div className="sel-actions">
          <button className="btn btn-sm" onClick={() => setDialog('move')} aria-label="Sposta in un mazzo" title="Sposta">
            <FolderInput size={16} /> <span className="lbl">Sposta</span>
          </button>
          <button className="btn btn-sm" onClick={() => setDialog('tags')} aria-label="Aggiungi o togli tag" title="Tag">
            <Tag size={16} /> <span className="lbl">Tag</span>
          </button>
          <button className="btn btn-sm" aria-label={allSuspended ? 'Riattiva' : 'Sospendi'} title={allSuspended ? 'Riattiva' : 'Sospendi'} onClick={() => void withUndo(allSuspended ? `${carte} riattivat${n === 1 ? 'a' : 'e'}` : `${carte} sospes${n === 1 ? 'a' : 'e'}`, () => setSuspended(cardIds, !allSuspended))}>
            {allSuspended ? <Play size={16} /> : <Pause size={16} />} <span className="lbl">{allSuspended ? 'Riattiva' : 'Sospendi'}</span>
          </button>
          <button className="btn btn-sm" onClick={(e) => setFlagAnchor(e.currentTarget)} aria-label="Bandierina" title="Bandierina">
            <Flag size={16} /> <span className="lbl">Bandierina</span>
          </button>
          <button className="btn btn-sm" onClick={(e) => setMoreAnchor(e.currentTarget)} aria-label="Altre azioni" title="Altre azioni">
            <MoreHorizontal size={16} />
          </button>
        </div>
      </div>
      {flagAnchor && (
        <Menu
          anchor={flagAnchor}
          onClose={() => setFlagAnchor(null)}
          items={[
            ...FLAGS.map((f) => ({
              label: f.name,
              icon: <Flag size={17} fill={f.color} color={f.color} />,
              onSelect: () => void withUndo(`Bandierina ${f.name.toLowerCase()} su ${carte}`, () => setFlag(cardIds, f.n)),
            })),
            'sep' as const,
            { label: 'Togli la bandierina', icon: <X size={17} />, onSelect: () => void withUndo('Bandierine tolte', () => setFlag(cardIds, 0)) },
          ]}
        />
      )}
      {moreAnchor && <Menu anchor={moreAnchor} onClose={() => setMoreAnchor(null)} items={more} />}
      {dialog === 'move' && (
        <MoveCardsDialog
          count={n}
          onClose={() => setDialog(null)}
          onPick={(deckId, name) => {
            setDialog(null);
            void withUndo(`${carte} spostat${n === 1 ? 'a' : 'e'} in «${name}»`, () => moveCards(cardIds, deckId));
          }}
        />
      )}
      {dialog === 'tags' && <TagsDialog noteIds={noteIds} onClose={() => setDialog(null)} />}
      {dialog === 'replace' && (
        <ReplaceDialog selectedNotes={noteIds} allNotes={[...new Set(allRows.map((r) => r.note.id))]} onClose={() => setDialog(null)} />
      )}
    </>
  );
}

function MoveCardsDialog({ count, onClose, onPick }: { count: number; onClose: () => void; onPick: (deckId: string, name: string) => void }) {
  const [deckId, setDeckId] = useState('');
  const { prompt } = useDialogs();
  const toast = useToast();
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const pick = async (id: string) => {
    if (id !== NEW_DECK) return setDeckId(id);
    const name = await prompt({ title: 'Nuovo mazzo', label: 'Nome (usa :: per i sottomazzi)', confirmLabel: 'Crea' });
    if (!name) return;
    try {
      const d = await createDeck(name);
      setDeckId(d.id);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
    }
  };
  const target: Deck | undefined = decks?.find((d) => d.id === deckId);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Sposta ${count} cart${count === 1 ? 'a' : 'e'}`}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn btn-primary" disabled={!target || !!target.filter} onClick={() => target && onPick(target.id, target.name)}>
            Sposta
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label>Nel mazzo</label>
        <DeckSelect value={deckId} onChange={(id) => void pick(id)} />
        {target?.filter && <p className="hint">Per mettere carte in un mazzo filtrato usa «Modifica filtro».</p>}
      </div>
    </Dialog>
  );
}

function TagsDialog({ noteIds, onClose }: { noteIds: string[]; onClose: () => void }) {
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  const [tags, setTags] = useState<string[]>([]);
  const toast = useToast();
  const fail = (e: unknown) => toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
  const run = async () => {
    try {
      const before = mode === 'add' ? await addTags(noteIds, tags) : await removeTags(noteIds, tags);
      onClose();
      const k = before.length;
      toast.show(k ? `Tag ${mode === 'add' ? 'aggiunti' : 'tolti'}` : 'Nessuna carta da cambiare', {
        actionLabel: k ? 'Annulla' : undefined,
        onAction: k ? () => void restoreNotes(before).catch(fail) : undefined,
      });
    } catch (e) {
      fail(e);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Tag"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn btn-primary" disabled={!tags.length} onClick={() => void run()}>
            {mode === 'add' ? 'Aggiungi' : 'Togli'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="segmented" role="radiogroup" aria-label="Azione">
          <button role="radio" aria-checked={mode === 'add'} className={mode === 'add' ? 'active' : ''} onClick={() => setMode('add')}>
            Aggiungi tag
          </button>
          <button role="radio" aria-checked={mode === 'remove'} className={mode === 'remove' ? 'active' : ''} onClick={() => setMode('remove')}>
            Togli tag
          </button>
        </div>
        <TagInput value={tags} onChange={setTags} />
        <p className="hint">
          {mode === 'remove' ? 'Togliendo un tag si tolgono anche i suoi sotto-tag (es. storia toglie storia::roma).' : 'Premi Invio dopo ogni tag.'}
        </p>
      </div>
    </Dialog>
  );
}

function ReplaceDialog({ selectedNotes, allNotes, onClose }: { selectedNotes: string[]; allNotes: string[]; onClose: () => void }) {
  const [spec, setSpec] = useState<ReplaceSpec>({ find: '', replace: '', field: 'all', regex: false, matchCase: false });
  const [scope, setScope] = useState<'sel' | 'all'>('sel');
  const [preview, setPreview] = useState<{ notes: number; replacements: number } | string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const ids = scope === 'sel' ? selectedNotes : allNotes;
  const set = (p: Partial<ReplaceSpec>) => setSpec((s) => ({ ...s, ...p }));

  useEffect(() => {
    if (!spec.find) return setPreview(null);
    let alive = true;
    const t = setTimeout(() => {
      previewReplace(ids, spec)
        .then((r) => alive && setPreview(r))
        .catch((e: Error) => alive && setPreview(e.message));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, scope]);

  const fail = (e: unknown) => toast.show(e instanceof Error ? e.message : String(e), { tone: 'error' });
  const run = async () => {
    setBusy(true);
    try {
      const r = await applyReplace(ids, spec);
      onClose();
      const msg = `${r.replacements} sostituzion${r.replacements === 1 ? 'e' : 'i'} in ${r.notes} cart${r.notes === 1 ? 'a' : 'e'}${r.failed ? ` (${r.failed} non salvat${r.failed === 1 ? 'a' : 'e'}: un campo obbligatorio resterebbe vuoto)` : ''}`;
      toast.show(msg, { actionLabel: r.notes ? 'Annulla' : undefined, onAction: r.notes ? () => void restoreNotes(r.before).catch(fail) : undefined, duration: 8000 });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Trova e sostituisci"
      width={520}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button className="btn btn-primary" disabled={busy || !spec.find || typeof preview === 'string' || !preview?.notes} onClick={() => void run()}>
            Sostituisci
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label htmlFor="fr-find">Trova</label>
        <input id="fr-find" className="input mono" value={spec.find} onChange={(e) => set({ find: e.target.value })} data-autofocus spellCheck={false} />
        <label htmlFor="fr-rep">Sostituisci con</label>
        <input id="fr-rep" className="input mono" value={spec.replace} onChange={(e) => set({ replace: e.target.value })} spellCheck={false} />
        <div className="form-row">
          <div>
            <label htmlFor="fr-field">Dove</label>
            <select id="fr-field" className="input" value={spec.field} onChange={(e) => set({ field: e.target.value as ReplaceSpec['field'] })}>
              {REPLACE_FIELDS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="fr-scope">Su quali carte</label>
            <select id="fr-scope" className="input" value={scope} onChange={(e) => setScope(e.target.value as 'sel' | 'all')}>
              <option value="sel">Selezionate ({selectedNotes.length})</option>
              <option value="all">Tutti i risultati ({allNotes.length})</option>
            </select>
          </div>
        </div>
        <label className="check-label">
          <input type="checkbox" checked={spec.matchCase} onChange={(e) => set({ matchCase: e.target.checked })} /> Distingui maiuscole e minuscole
        </label>
        <label className="check-label">
          <input type="checkbox" checked={spec.regex} onChange={(e) => set({ regex: e.target.checked })} /> Espressione regolare (con $1, $2… nel testo sostitutivo)
        </label>
        <p className={`hint ${typeof preview === 'string' ? 'error-text' : ''}`} aria-live="polite">
          {preview == null
            ? 'Scrivi il testo da cercare.'
            : typeof preview === 'string'
              ? preview
              : preview.notes
                ? `${preview.replacements} sostituzion${preview.replacements === 1 ? 'e' : 'i'} in ${preview.notes} cart${preview.notes === 1 ? 'a' : 'e'}.`
                : 'Nessuna corrispondenza.'}
        </p>
      </div>
    </Dialog>
  );
}

