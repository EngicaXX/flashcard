import { beforeEach, describe, expect, it } from 'vitest';
import { _resetDbForTests, db } from '../src/db/db';
import { createDeck } from '../src/lib/decks';
import { cardOrds, convertDraft, createNote, emptyDraft, normalizeTags, trashNote, updateNote, validateDraft, type NoteDraft } from '../src/cards/model';
import { clozeNumbers, findClozes, nextClozeNumber, renderClozeSide } from '../src/cards/cloze';
import { diffAnswer, isTypedCorrect, plainAnswer } from '../src/cards/diff';
import { shuffledIndexes } from '../src/cards/CardView';
import { setImageWidth } from '../src/render/markdown';
import { cloze, insertBlock, prefixLines, wrap } from '../src/editor/textEdit';
import { CardState } from '../src/db/types';

let n = 0;
beforeEach(() => {
  _resetDbForTests(`cards-${n++}`);
});

const basic = (front: string, back: string): NoteDraft => ({ ...emptyDraft('basic'), fields: { front, back } });

describe('cloze', () => {
  it('trova lacune, indizi e graffe annidate', () => {
    const t = 'Roma {{c1::753 a.C.}} e {{c2::Romolo::fondatore}}; $x = {{c3::\\frac{1}{2}}}$';
    const cs = findClozes(t);
    expect(cs.map((c) => c.n)).toEqual([1, 2, 3]);
    expect(cs[1]).toMatchObject({ answer: 'Romolo', hint: 'fondatore' });
    expect(cs[2].answer).toBe('\\frac{1}{2}');
    expect(clozeNumbers('{{c2::a}} {{c1::b}} {{c2::c}}')).toEqual([1, 2]);
    expect(nextClozeNumber('{{c4::a}}')).toBe(5);
  });
  it('fronte nasconde la lacuna attiva e mostra le altre; retro la evidenzia', () => {
    const t = 'A {{c1::uno}} B {{c2::due::numero}}';
    expect(renderClozeSide(t, 1, 'front')).toBe('A […]{.cloze} B due');
    expect(renderClozeSide(t, 2, 'front')).toBe('A uno B [numero]{.cloze .cloze-hint}');
    expect(renderClozeSide(t, 1, 'back')).toBe('A [uno]{.cloze-reveal} B due');
  });
  it('lacune dentro le formule usano \\color', () => {
    const out = renderClozeSide('$E = {{c1::mc^2}}$', 1, 'back');
    expect(out).toContain('\\color');
    expect(out).toContain('mc^2');
  });
});

describe('risposta scritta', () => {
  it('ignora maiuscole e spazi', () => {
    expect(isTypedCorrect('  canberra ', 'Canberra')).toBe(true);
    expect(isTypedCorrect('Sydney', 'Canberra')).toBe(false);
  });
  it('evidenzia caratteri sbagliati e mancanti', () => {
    const d = diffAnswer('Canbera', 'Canberra');
    expect(d.typed.every((p) => p.kind === 'same')).toBe(true);
    expect(d.expected.some((p) => p.kind === 'missing' && p.text === 'r')).toBe(true);
    const w = diffAnswer('Canbxrra', 'Canberra');
    expect(w.typed.find((p) => p.kind === 'wrong')?.text).toBe('x');
  });
  it('toglie il Markdown dalla risposta attesa', () => {
    expect(plainAnswer('**Canberra**')).toBe('Canberra');
  });
});

describe('modello delle note', () => {
  it('numero di carte per tipo', () => {
    expect(cardOrds(basic('a', 'b'))).toEqual([0]);
    expect(cardOrds({ type: 'basic-reverse', fields: {} })).toEqual([0, 1]);
    expect(cardOrds({ type: 'cloze', fields: { text: '{{c1::a}} {{c3::b}}' } })).toEqual([1, 3]);
  });
  it('validazione quiz', () => {
    const q = { ...emptyDraft('quiz-single'), fields: { question: 'Q' } };
    expect(validateDraft(q)).toMatch(/2 opzioni/);
    q.options = [
      { text: 'a', correct: true },
      { text: 'b', correct: true },
    ];
    expect(validateDraft(q)).toMatch(/solo un/);
    q.options[1].correct = false;
    expect(validateDraft(q)).toBeNull();
    expect(validateDraft({ ...emptyDraft('cloze'), fields: { text: 'senza lacune' } })).toMatch(/lacuna/);
  });
  it('tag puliti e senza duplicati', () => {
    expect(normalizeTags(['#Esame', 'esame', 'storia :: roma', 'a b'])).toEqual(['Esame', 'storia::roma', 'a_b']);
  });
  it('conversione di tipo conserva il contenuto', () => {
    const q = convertDraft(basic('Domanda', 'Risposta'), 'quiz-single');
    expect(q.fields.question).toBe('Domanda');
    expect(q.options?.length).toBe(4);
    const c = convertDraft(q, 'cloze');
    expect(c.fields.text).toBe('Domanda');
  });
});

describe('salvataggio note e carte', () => {
  it('crea le carte e le riallinea alle modifiche senza perdere i progressi', async () => {
    const deck = await createDeck('Storia');
    const note = await createNote({ ...emptyDraft('cloze'), fields: { text: '{{c1::a}} {{c2::b}}' } }, deck.id);
    let cards = await db.cards.where('noteId').equals(note.id).toArray();
    expect(cards.map((c) => c.ord).sort()).toEqual([1, 2]);
    // progressi sulla c1
    const c1 = cards.find((c) => c.ord === 1)!;
    await db.cards.update(c1.id, { state: CardState.Review, reps: 5 });
    // tolgo c2, aggiungo c3
    await updateNote(note.id, { ...emptyDraft('cloze'), fields: { text: '{{c1::a}} {{c3::c}}' } });
    cards = await db.cards.where('noteId').equals(note.id).toArray();
    const live = cards.filter((c) => !c.deletedAt);
    expect(live.map((c) => c.ord).sort()).toEqual([1, 3]);
    expect(live.find((c) => c.ord === 1)!.reps).toBe(5);
    // rimetto c2: torna la stessa carta
    await updateNote(note.id, { ...emptyDraft('cloze'), fields: { text: '{{c1::a}} {{c2::b}} {{c3::c}}' } });
    const again = (await db.cards.where('noteId').equals(note.id).toArray()).filter((c) => !c.deletedAt);
    expect(again.length).toBe(3);
    expect(again.find((c) => c.ord === 2)!.id).toBe(cards.find((c) => c.ord === 2)!.id);
  });
  it('sposta le carte in un altro mazzo e le elimina nel cestino', async () => {
    const a = await createDeck('A');
    const b = await createDeck('B');
    const note = await createNote({ ...emptyDraft('basic-reverse'), fields: { front: 'x', back: 'y' } }, a.id);
    await updateNote(note.id, { ...emptyDraft('basic-reverse'), fields: { front: 'x', back: 'y2' } }, b.id);
    const cards = await db.cards.where('noteId').equals(note.id).toArray();
    expect(cards.every((c) => c.deckId === b.id)).toBe(true);
    expect((await db.notes.get(note.id))!.fields.back).toBe('y2');
    await trashNote(note.id);
    expect((await db.cards.where('noteId').equals(note.id).toArray()).every((c) => c.deletedAt)).toBe(true);
  });
  it('rifiuta note non valide', async () => {
    const deck = await createDeck('X');
    await expect(createNote(basic('', 'b'), deck.id)).rejects.toThrow(/fronte/);
  });
});

describe('quiz', () => {
  it('rimescolamento deterministico con lo stesso seme', () => {
    expect(shuffledIndexes(6, 42)).toEqual(shuffledIndexes(6, 42));
    expect([...shuffledIndexes(6, 7)].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const seen = new Set(Array.from({ length: 20 }, (_, i) => shuffledIndexes(4, i + 1).join('')));
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('editor: operazioni di testo', () => {
  it('grassetto avvolge e toglie', () => {
    const s = wrap({ value: 'ciao mondo', start: 5, end: 10 }, '**');
    expect(s.value).toBe('ciao **mondo**');
    expect(wrap(s, '**').value).toBe('ciao mondo');
  });
  it('elenchi e titoli sulle righe selezionate', () => {
    const s = prefixLines({ value: 'a\nb', start: 0, end: 3 }, (i) => `${i + 1}. `, /^\d+[.)]\s+/);
    expect(s.value).toBe('1. a\n2. b');
    expect(prefixLines({ value: '## T', start: 0, end: 0 }, () => '## ', /^#{1,6}\s+/).value).toBe('T');
  });
  it('lacune numerate in sequenza', () => {
    const s1 = cloze({ value: 'Roma 753', start: 5, end: 8 });
    expect(s1.value).toBe('Roma {{c1::753}}');
    const s2 = cloze({ value: s1.value + ' Romolo', start: 17, end: 23 });
    expect(s2.value).toBe('Roma {{c1::753}} {{c2::Romolo}}');
    expect(cloze({ value: s2.value + ' x', start: 32, end: 33 }, true).value).toContain('{{c2::x}}');
  });
  it('blocchi su righe proprie', () => {
    expect(insertBlock({ value: 'testo', start: 5, end: 5 }, '$$\nx\n$$').value).toBe('testo\n\n$$\nx\n$$');
  });
  it('ridimensiona la n-esima immagine', () => {
    const md = '![](a.png) e `![](no.png)` e ![b](b.png){.center}';
    expect(setImageWidth(md, 0, 40)).toBe('![](a.png){width=40%} e `![](no.png)` e ![b](b.png){.center}');
    expect(setImageWidth(md, 1, 55)).toBe('![](a.png) e `![](no.png)` e ![b](b.png){width=55% .center}');
    expect(setImageWidth('![](a.png){width=10% .left}', 0, 70)).toBe('![](a.png){width=70% .left}');
  });
});
