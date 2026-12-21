/**
 * Modello delle note e generazione delle carte.
 * Una nota (contenuto) genera una o più carte (stato di studio):
 *   basic          1 carta  (ord 0)
 *   basic-reverse  2 carte  (ord 0 = fronte→retro, ord 1 = retro→fronte)
 *   cloze          1 carta per numero di lacuna (ord = numero, es. c1 → 1)
 *   altri tipi     1 carta  (ord 0)
 * Salvare una nota crea le carte mancanti e mette nel cestino quelle non più previste,
 * senza toccare i progressi di quelle che restano (anche quando si cambia il testo).
 */
import { db, hlcNow } from '../db/db';
import { newId } from '../db/hlc';
import { CardState, type Card, type Note, type NoteType, type QuizOption } from '../db/types';
import { clozeNumbers } from './cloze';

export interface FieldDef {
  key: string;
  label: string;
  placeholder: string;
  /** campo facoltativo */
  optional?: boolean;
  rows?: number;
}

export interface TypeDef {
  type: NoteType;
  label: string;
  short: string;
  description: string;
  fields: FieldDef[];
}

export const TYPES: TypeDef[] = [
  {
    type: 'basic',
    label: 'Fronte / retro',
    short: 'Base',
    description: 'Domanda sul fronte, risposta sul retro.',
    fields: [
      { key: 'front', label: 'Fronte', placeholder: 'Domanda…', rows: 4 },
      { key: 'back', label: 'Retro', placeholder: 'Risposta…', rows: 5 },
    ],
  },
  {
    type: 'basic-reverse',
    label: 'Fronte / retro + inversa',
    short: 'Inversa',
    description: 'Crea due carte: A→B e B→A (utile per vocaboli e definizioni).',
    fields: [
      { key: 'front', label: 'Lato A', placeholder: 'es. cane', rows: 4 },
      { key: 'back', label: 'Lato B', placeholder: 'es. dog', rows: 4 },
    ],
  },
  {
    type: 'quiz-single',
    label: 'Quiz (una risposta)',
    short: 'Quiz',
    description: 'Domanda con opzioni; una sola è corretta.',
    fields: [
      { key: 'question', label: 'Domanda', placeholder: 'Scrivi la domanda…', rows: 3 },
      { key: 'explanation', label: 'Spiegazione', placeholder: 'Facoltativa: mostrata dopo la risposta', optional: true, rows: 3 },
    ],
  },
  {
    type: 'quiz-multi',
    label: 'Quiz (risposta multipla)',
    short: 'Multipla',
    description: 'Più opzioni corrette da selezionare, poi "Conferma".',
    fields: [
      { key: 'question', label: 'Domanda', placeholder: 'Scrivi la domanda…', rows: 3 },
      { key: 'explanation', label: 'Spiegazione', placeholder: 'Facoltativa: mostrata dopo la risposta', optional: true, rows: 3 },
    ],
  },
  {
    type: 'true-false',
    label: 'Vero / Falso',
    short: 'V/F',
    description: 'Un\'affermazione e due pulsanti.',
    fields: [
      { key: 'statement', label: 'Affermazione', placeholder: 'es. Il cuore ha quattro cavità.', rows: 3 },
      { key: 'explanation', label: 'Spiegazione', placeholder: 'Facoltativa', optional: true, rows: 3 },
    ],
  },
  {
    type: 'cloze',
    label: 'Completamento (cloze)',
    short: 'Cloze',
    description: 'Testo con parti nascoste: {{c1::risposta}}. Ogni numero è una carta.',
    fields: [
      { key: 'text', label: 'Testo', placeholder: 'Roma fu fondata nel {{c1::753 a.C.}}', rows: 5 },
      { key: 'extra', label: 'Extra', placeholder: 'Facoltativo: mostrato sul retro', optional: true, rows: 3 },
    ],
  },
  {
    type: 'typed',
    label: 'Risposta scritta',
    short: 'Scritta',
    description: 'Si digita la risposta; l\'app evidenzia le differenze.',
    fields: [
      { key: 'front', label: 'Domanda', placeholder: 'es. Capitale dell\'Australia?', rows: 3 },
      { key: 'back', label: 'Risposta esatta', placeholder: 'es. Canberra', rows: 2 },
      { key: 'extra', label: 'Extra', placeholder: 'Facoltativo: mostrato dopo la risposta', optional: true, rows: 3 },
    ],
  },
];

export const TYPE_BY_ID = Object.fromEntries(TYPES.map((t) => [t.type, t])) as Record<NoteType, TypeDef>;

export const isQuiz = (t: NoteType) => t === 'quiz-single' || t === 'quiz-multi';

export function defaultOptions(): QuizOption[] {
  return [
    { text: '', correct: true },
    { text: '', correct: false },
    { text: '', correct: false },
    { text: '', correct: false },
  ];
}

/** Contenuto modificabile di una nota (quello che l'editor gestisce). */
export interface NoteDraft {
  type: NoteType;
  fields: Record<string, string>;
  options?: QuizOption[];
  lockOrder?: boolean;
  truth?: boolean;
  tags: string[];
  personal: string;
  source: string;
}

export function emptyDraft(type: NoteType = 'basic'): NoteDraft {
  return {
    type,
    fields: {},
    options: isQuiz(type) ? defaultOptions() : undefined,
    lockOrder: false,
    truth: type === 'true-false' ? true : undefined,
    tags: [],
    personal: '',
    source: '',
  };
}

/** Quali carte (ord) deve avere la nota. */
export function cardOrds(n: Pick<NoteDraft, 'type' | 'fields'>): number[] {
  switch (n.type) {
    case 'basic-reverse':
      return [0, 1];
    case 'cloze':
      return clozeNumbers(n.fields.text ?? '');
    default:
      return [0];
  }
}

/** Controlla che la nota sia salvabile; restituisce il messaggio d'errore o null. */
export function validateDraft(d: NoteDraft): string | null {
  const f = (k: string) => (d.fields[k] ?? '').trim();
  switch (d.type) {
    case 'basic':
    case 'basic-reverse':
      if (!f('front')) return 'Scrivi il fronte della carta.';
      if (!f('back')) return 'Scrivi il retro della carta.';
      return null;
    case 'typed':
      if (!f('front')) return 'Scrivi la domanda.';
      if (!f('back')) return 'Scrivi la risposta esatta.';
      return null;
    case 'quiz-single':
    case 'quiz-multi': {
      if (!f('question')) return 'Scrivi la domanda.';
      const opts = (d.options ?? []).filter((o) => o.text.trim());
      if (opts.length < 2) return 'Servono almeno 2 opzioni.';
      if (opts.length > 8) return 'Al massimo 8 opzioni.';
      const correct = opts.filter((o) => o.correct).length;
      if (correct === 0) return 'Segna almeno un\'opzione corretta.';
      if (d.type === 'quiz-single' && correct > 1) return 'Nel quiz a una risposta solo un\'opzione può essere corretta.';
      return null;
    }
    case 'true-false':
      if (!f('statement')) return 'Scrivi l\'affermazione.';
      if (d.truth === undefined) return 'Indica se è vera o falsa.';
      return null;
    case 'cloze':
      if (!f('text')) return 'Scrivi il testo.';
      if (clozeNumbers(f('text')).length === 0) return 'Aggiungi almeno una lacuna, es. {{c1::risposta}}.';
      return null;
  }
}

/** Una carta nuova, pronta da studiare. */
export function newCard(noteId: string, deckId: string, ord: number, position = Date.now()): Card {
  return {
    id: newId(),
    updatedAt: hlcNow(),
    deletedAt: null,
    trashBatch: null,
    noteId,
    ord,
    deckId,
    originalDeckId: null,
    state: CardState.New,
    due: 0,
    newPosition: position + ord / 100,
    stability: 0,
    difficulty: 0,
    interval: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    step: 0,
    lastReview: null,
    suspended: false,
    buriedUntil: null,
    flag: 0,
    leech: false,
  };
}

/** Pulisce la bozza prima del salvataggio (opzioni vuote tolte, campi non del tipo rimossi). */
export function cleanDraft(d: NoteDraft): Omit<NoteDraft, 'tags'> & { tags: string[] } {
  const keys = new Set(TYPE_BY_ID[d.type].fields.map((f) => f.key));
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.fields)) if (keys.has(k)) fields[k] = v.replace(/\s+$/, '');
  return {
    type: d.type,
    fields,
    options: isQuiz(d.type) ? (d.options ?? []).filter((o) => o.text.trim()).map((o) => ({ text: o.text.trim(), correct: o.correct })) : undefined,
    lockOrder: isQuiz(d.type) ? !!d.lockOrder : undefined,
    truth: d.type === 'true-false' ? d.truth : undefined,
    tags: normalizeTags(d.tags),
    personal: d.personal.trim(),
    source: d.source.trim(),
  };
}

/** Tag: senza spazi (diventano _), senza "#", senza duplicati; "storia::roma" è gerarchico. */
export function normalizeTags(tags: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tags) {
    const clean = t
      .trim()
      .replace(/^#/, '')
      .replace(/\s*::\s*/g, '::')
      .replace(/\s+/g, '_')
      .replace(/:{3,}/g, '::')
      .replace(/^:+|:+$/g, '');
    if (!clean) continue;
    const k = clean.toLocaleLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(clean);
  }
  return out;
}

/**
 * Crea una nota con le sue carte nel mazzo indicato.
 * `extra` permette all'import di impostare extId e date.
 */
export async function createNote(draft: NoteDraft, deckId: string, extra: Partial<Note> = {}): Promise<Note> {
  const err = validateDraft(draft);
  if (err) throw new Error(err);
  const c = cleanDraft(draft);
  const now = Date.now();
  const note: Note = {
    id: newId(),
    updatedAt: hlcNow(),
    deletedAt: null,
    trashBatch: null,
    ...c,
    extId: null,
    createdAt: now,
    modifiedAt: now,
    ...extra,
  };
  await db.transaction('rw', db.notes, db.cards, async () => {
    await db.notes.add(note);
    await db.cards.bulkAdd(cardOrds(note).map((ord) => newCard(note.id, deckId, ord, now)));
  });
  return note;
}

/**
 * Aggiorna il contenuto di una nota e riallinea le carte:
 * crea quelle nuove (nel mazzo indicato o in quello delle carte esistenti),
 * mette nel cestino quelle che non servono più e ripristina quelle tornate (con i loro progressi).
 * Se `deckId` è indicato, sposta tutte le carte della nota in quel mazzo.
 */
export async function updateNote(noteId: string, draft: NoteDraft, deckId?: string, extra: Partial<Note> = {}): Promise<Note> {
  const err = validateDraft(draft);
  if (err) throw new Error(err);
  const c = cleanDraft(draft);
  return db.transaction('rw', db.notes, db.cards, async () => {
    const old = await db.notes.get(noteId);
    if (!old) throw new Error('Carta non trovata');
    const note: Note = { ...old, ...c, ...extra, deletedAt: null, trashBatch: null, updatedAt: hlcNow(), modifiedAt: Date.now() };
    await db.notes.put(note);
    const cards = await db.cards.where('noteId').equals(noteId).toArray();
    const live = cards.filter((x) => !x.deletedAt);
    const targetDeck = deckId ?? live[0]?.deckId ?? cards[0]?.deckId;
    if (!targetDeck) throw new Error('Mazzo mancante');
    const wanted = new Set(cardOrds(note));
    const now = Date.now();
    for (const card of cards) {
      const keep = wanted.has(card.ord);
      if (keep) {
        wanted.delete(card.ord);
        const patch: Partial<Card> = {};
        if (card.deletedAt) Object.assign(patch, { deletedAt: null, trashBatch: null });
        if (deckId && card.deckId !== deckId && !card.originalDeckId) patch.deckId = deckId;
        if (Object.keys(patch).length) await db.cards.update(card.id, { ...patch, updatedAt: hlcNow() });
      } else if (!card.deletedAt) {
        await db.cards.update(card.id, { deletedAt: now, updatedAt: hlcNow() });
      }
    }
    for (const ord of wanted) await db.cards.add(newCard(noteId, targetDeck, ord, now));
    return note;
  });
}

/** Sposta nel cestino una nota con tutte le sue carte; restituisce il lotto per "Annulla". */
export async function trashNote(noteId: string): Promise<string> {
  const batch = newId();
  const now = Date.now();
  await db.transaction('rw', db.notes, db.cards, async () => {
    await db.notes.update(noteId, { deletedAt: now, trashBatch: batch, updatedAt: hlcNow() });
    const cards = await db.cards.where('noteId').equals(noteId).toArray();
    for (const c of cards) if (!c.deletedAt) await db.cards.update(c.id, { deletedAt: now, trashBatch: batch, updatedAt: hlcNow() });
  });
  return batch;
}

/** Bozza modificabile a partire da una nota salvata. */
export function draftFromNote(n: Note): NoteDraft {
  return {
    type: n.type,
    fields: { ...n.fields },
    options: n.options ? n.options.map((o) => ({ ...o })) : isQuiz(n.type) ? defaultOptions() : undefined,
    lockOrder: n.lockOrder,
    truth: n.truth,
    tags: [...n.tags],
    personal: n.personal,
    source: n.source,
  };
}

/**
 * Cambia il tipo di una bozza conservando il più possibile il contenuto
 * (es. fronte → domanda, retro → spiegazione).
 */
export function convertDraft(d: NoteDraft, type: NoteType): NoteDraft {
  if (d.type === type) return d;
  const f = d.fields;
  const main = f.front ?? f.question ?? f.statement ?? f.text ?? '';
  const second = f.back ?? f.explanation ?? f.extra ?? '';
  const fields: Record<string, string> = {};
  switch (type) {
    case 'basic':
    case 'basic-reverse':
      fields.front = main;
      fields.back = second;
      break;
    case 'typed':
      fields.front = main;
      fields.back = f.back ?? '';
      fields.extra = f.extra ?? f.explanation ?? '';
      break;
    case 'quiz-single':
    case 'quiz-multi':
      fields.question = main;
      fields.explanation = f.explanation ?? f.extra ?? '';
      break;
    case 'true-false':
      fields.statement = main;
      fields.explanation = f.explanation ?? f.extra ?? '';
      break;
    case 'cloze':
      fields.text = main;
      fields.extra = second;
      break;
  }
  let options = d.options;
  if (isQuiz(type)) {
    options = options && options.length ? options.map((o) => ({ ...o })) : defaultOptions();
    if (type === 'quiz-single') {
      // al massimo una corretta
      let seen = false;
      options = options.map((o) => {
        const ok = o.correct && !seen;
        if (ok) seen = true;
        return { ...o, correct: ok };
      });
    }
  }
  return { ...d, type, fields, options, truth: type === 'true-false' ? (d.truth ?? true) : d.truth };
}
