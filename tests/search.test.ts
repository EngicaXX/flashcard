import { describe, expect, it } from 'vitest';
import { parseQuery, searchCards, sortCards, noteTitle, type SearchData } from '../src/browse/search';
import { CardState, type Card, type Deck, type Note, type ReviewLog } from '../src/db/types';
import { deckPaths } from '../src/lib/deckTree';

const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime();
const DAY = 86_400_000;

const deck = (id: string, name: string, parentId: string | null = null): Deck => ({
  id,
  name,
  parentId,
  updatedAt: 'x',
  description: '',
  color: '',
  icon: '',
  presetId: null,
  collapsed: false,
  createdAt: 0,
});

const note = (id: string, fields: Record<string, string>, extra: Partial<Note> = {}): Note => ({
  id,
  updatedAt: id + '1',
  type: 'basic',
  fields,
  tags: [],
  personal: '',
  source: '',
  createdAt: NOW - 30 * DAY,
  modifiedAt: NOW - 30 * DAY,
  ...extra,
});

const card = (id: string, noteId: string, deckId: string, extra: Partial<Card> = {}): Card => ({
  id,
  noteId,
  ord: 0,
  deckId,
  updatedAt: 'x',
  state: CardState.New,
  due: 0,
  newPosition: 0,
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
  ...extra,
});

function data(): SearchData {
  const decks = [deck('st', 'Storia'), deck('ro', 'Roma antica', 'st'), deck('me', 'Medicina'), deck('an', 'Anatomia', 'me')];
  const notes = [
    note('n1', { front: 'Chi fu il **primo re** di Roma?', back: 'Romolo' }, { tags: ['roma', 'esame'] }),
    note('n2', { front: 'Città più popolosa', back: 'Tokyo' }, { tags: ['geografia'] }),
    note('n3', { front: 'Derivata', back: '$\\frac{d}{dx} x^2 = 2x$' }, { tags: ['roma::impero'], personal: 'ricordare la regola', createdAt: NOW - 2 * DAY }),
    note('n4', { question: 'Quante camere ha il cuore?', explanation: '' }, { type: 'quiz-single', options: [{ text: 'Quattro', correct: true }, { text: 'Due', correct: false }] }),
    note('n5', { text: 'Roma fu fondata nel {{c1::753 a.C.}}', extra: '' }, { type: 'cloze', modifiedAt: NOW - DAY }),
  ];
  const cards = [
    card('c1', 'n1', 'ro', { state: CardState.Review, due: NOW - DAY, interval: 30, lapses: 4, flag: 1 }),
    card('c2', 'n2', 'st', { state: CardState.Review, due: NOW + 5 * DAY, interval: 10 }),
    card('c3', 'n3', 'an', { suspended: true }),
    card('c4', 'n4', 'an', { state: CardState.Learning, due: NOW + 60_000 }),
    card('c5', 'n5', 'ro', { leech: true }),
    card('c6', 'n2', 'st', { ord: 1, deletedAt: NOW }),
  ];
  const logs: ReviewLog[] = [
    { id: 'l1', updatedAt: 'x', cardId: 'c1', ts: NOW - 3 * DAY, rating: 1, stateBefore: CardState.Review, interval: 1, duration: 1000 },
    { id: 'l2', updatedAt: 'x', cardId: 'c2', ts: NOW - 10 * DAY, rating: 1, stateBefore: CardState.Review, interval: 1, duration: 1000 },
    { id: 'l3', updatedAt: 'x', cardId: 'c4', ts: NOW - 1000, rating: 3, stateBefore: CardState.New, interval: 0, duration: 1000 },
  ];
  return { decks, notes: new Map(notes.map((n) => [n.id, n])), cards, logs, now: NOW, dayStartHour: 4 };
}

const ids = (q: string) =>
  searchCards(q, data())
    .map((c) => c.id)
    .sort();

describe('ricerca delle carte', () => {
  it('interpreta AND, OR, negazione, parentesi e virgolette', () => {
    expect(parseQuery('a b')).toMatchObject({ k: 'and' });
    expect(parseQuery('a OR b')).toMatchObject({ k: 'or' });
    expect(parseQuery('-a')).toMatchObject({ k: 'not' });
    expect(parseQuery('mazzo:"Storia::Roma antica"')).toMatchObject({ k: 'term', key: 'mazzo', value: 'Storia::Roma antica' });
    expect(parseQuery('(a OR b) c')).toMatchObject({ k: 'and', a: [{ k: 'or' }, { k: 'term', value: 'c' }] });
    // input incompleto non rompe la ricerca
    expect(() => parseQuery('(a OR')).not.toThrow();
    expect(() => parseQuery('-')).not.toThrow();
    expect(() => parseQuery('a)) b')).not.toThrow();
  });

  it('cerca il testo in tutti i campi, formule, note, opzioni; ignora maiuscole e accenti', () => {
    expect(ids('roma')).toEqual(['c1', 'c3', 'c5']); // c3 per il tag roma::impero
    expect(ids('ROMOLO')).toEqual(['c1']);
    expect(ids('citta')).toEqual(['c2']);
    expect(ids('\\frac')).toEqual(['c3']);
    expect(ids('regola')).toEqual(['c3']);
    expect(ids('quattro')).toEqual(['c4']);
    expect(ids('"primo re"')).toEqual(['c1']);
    expect(ids('"re primo"')).toEqual([]);
    expect(ids('rom*')).toEqual(['c1', 'c3', 'c5']);
    expect(ids('roma -romolo')).toEqual(['c3', 'c5']);
    expect(ids('tokyo OR romolo')).toEqual(['c1', 'c2']);
    expect(ids('')).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']); // la carta eliminata non compare
  });

  it('filtra per mazzo (con sottomazzi), tag, tipo', () => {
    expect(ids('mazzo:storia')).toEqual(['c1', 'c2', 'c5']);
    expect(ids('mazzo:"Storia::Roma antica"')).toEqual(['c1', 'c5']);
    expect(ids('mazzo:rom*')).toEqual([]);
    expect(ids('mazzo:*roma*')).toEqual(['c1', 'c5']);
    expect(ids('-mazzo:medicina')).toEqual(['c1', 'c2', 'c5']);
    expect(ids('tag:roma')).toEqual(['c1', 'c3']);
    expect(ids('tag:roma::impero')).toEqual(['c3']);
    expect(ids('tag:nessuno')).toEqual(['c4', 'c5']);
    expect(ids('tipo:quiz')).toEqual(['c4']);
    expect(ids('tipo:cloze')).toEqual(['c5']);
    expect(ids('tipo:base')).toEqual(['c1', 'c2', 'c3']);
  });

  it('filtra per stato, bandierina, errori, intervallo, date e cronologia', () => {
    expect(ids('stato:nuova')).toEqual(['c3', 'c5']);
    expect(ids('stato:apprendimento')).toEqual(['c4']);
    expect(ids('stato:ripasso')).toEqual(['c1', 'c2']);
    expect(ids('stato:matura')).toEqual(['c1']);
    expect(ids('stato:giovane')).toEqual(['c2']);
    expect(ids('stato:sospesa')).toEqual(['c3']);
    expect(ids('stato:sanguisuga')).toEqual(['c5']);
    expect(ids('stato:scaduta')).toEqual(['c1', 'c4']);
    expect(ids('bandiera:1')).toEqual(['c1']);
    expect(ids('bandiera:rossa')).toEqual(['c1']);
    expect(ids('bandiera:0')).toEqual(['c2', 'c3', 'c4', 'c5']);
    expect(ids('errori:>3')).toEqual(['c1']);
    expect(ids('intervallo:>=10')).toEqual(['c1', 'c2']);
    expect(ids('aggiunte:7')).toEqual(['c3']);
    expect(ids('modificate:3')).toEqual(['c5']);
    expect(ids('scadenza:7')).toEqual(['c1', 'c2', 'c4']);
    expect(ids('sbagliate:7')).toEqual(['c1']);
    expect(ids('sbagliate:30')).toEqual(['c1', 'c2']);
    expect(ids('ripassate:1')).toEqual(['c4']);
    // l'esempio del PRD: sbagliate negli ultimi 7 giorni con tag esame
    expect(ids('sbagliate:7 tag:esame')).toEqual(['c1']);
    expect(ids('nota:n2')).toEqual(['c2']);
  });

  it('una chiave sconosciuta si cerca come testo', () => {
    expect(ids('fonte:wiki')).toEqual([]);
  });

  it('ordina per colonna', () => {
    const d = data();
    const res = searchCards('', d);
    const paths = deckPaths(d.decks);
    const by = (k: Parameters<typeof sortCards>[1], desc = false) => sortCards(res, k, desc, d.notes, paths).map((c) => c.id);
    expect(by('lapses', true)[0]).toBe('c1');
    expect(by('deck').slice(0, 2).sort()).toEqual(['c3', 'c4']);
    expect(by('due')[0]).toBe('c1');
    expect(by('question')[0]).toBe('c1'); // "Chi fu…"
  });

  it('titolo leggibile senza Markdown', () => {
    expect(noteTitle(note('x', { front: 'Chi fu il **primo re**?' }))).toBe('Chi fu il primo re?');
    expect(noteTitle(note('x', { text: 'Roma nel {{c1::753}}' }))).toBe('Roma nel [753]');
    expect(noteTitle(note('x', { front: '' }))).toBe('(senza testo)');
  });
});
