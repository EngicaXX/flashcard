import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { _resetDbForTests, db, ensureSeed } from '../src/db/db';
import { ankiHtmlToMarkdown, buildApkg, importAnki, loadSql, readAnkiPackage } from '../src/io/anki';
import { createNote, emptyDraft } from '../src/cards/model';
import { createDeck } from '../src/lib/decks';
import { CardState } from '../src/db/types';

let n = 0;
beforeEach(async () => {
  _resetDbForTests(`anki-${n++}`);
  await ensureSeed();
});

describe('HTML di Anki → Markdown', () => {
  it('converte formattazione, formule, immagini e audio', async () => {
    const md = await ankiHtmlToMarkdown(
      '<b>Gittata</b> <i>cardiaca</i>: \\(Q = FC \\cdot GS\\)<br>\\[\\frac{a&lt;b}{2}\\]<div><img src="cuore 1.png" width="200"></div>[sound:battito.mp3]<ul><li>uno</li><li>due</li></ul>',
      new Map([['battito.mp3', 'battito-2.mp3']]),
    );
    expect(md).toContain('**Gittata** *cardiaca*: $Q = FC \\cdot GS$');
    expect(md).toContain('$$\\frac{a<b}{2}$$');
    expect(md).toContain('![](cuore%201.png){width=200px}');
    expect(md).toContain('![](battito-2.mp3)');
    expect(md).toMatch(/- uno\n- due/);
  });
  it('lascia intatte le lacune', async () => {
    expect(await ankiHtmlToMarkdown('Roma fu fondata nel {{c1::<b>753</b> a.C.::anno}}')).toBe('Roma fu fondata nel {{c1::**753** a.C.::anno}}');
  });
});

describe('pacchetti .apkg', () => {
  it('esporta e reimporta mazzi, carte, progressi, cronologia e immagini', async () => {
    const deck = await createDeck('Medicina::Cuore');
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 9, 9, 9])], { type: 'image/png' });
    await db.media.put({ id: 'cuore.png', updatedAt: '0', mime: 'image/png', size: 7, hash: 'h', blob: png, deletedAt: null });
    const basic = await createNote({ ...emptyDraft('basic'), fields: { front: 'Formula della **gittata**?', back: '$Q = FC \\cdot GS$\n\n![](cuore.png){width=50%}' }, tags: ['cardio'] }, deck.id);
    await createNote({ ...emptyDraft('cloze'), fields: { text: 'Il cuore ha {{c1::4}} camere e {{c2::2}} atri', extra: '' } }, deck.id);
    await createNote({ ...emptyDraft('basic-reverse'), fields: { front: 'heart', back: 'cuore' } }, deck.id);
    await createNote({ ...emptyDraft('quiz-single'), fields: { question: 'Camere?', explanation: '2+2' }, options: [{ text: '3', correct: false }, { text: '4', correct: true }] }, deck.id);
    const card = (await db.cards.where('noteId').equals(basic.id).first())!;
    const due = Date.now() + 5 * 86_400_000;
    await db.cards.update(card.id, { state: CardState.Review, due, interval: 7, stability: 7.5, difficulty: 4.2, reps: 3, lapses: 1, flag: 2 });
    await db.revlog.add({ id: 'r1', updatedAt: '0', cardId: card.id, ts: Date.now() - 86_400_000, rating: 3, stateBefore: CardState.Review, interval: 7, duration: 4000, deckId: deck.id });

    const decks = await db.decks.toArray();
    const apkg = await buildApkg({
      decks: decks.map((d) => ({ id: d.id, path: d.id === deck.id ? 'Medicina::Cuore' : 'Medicina' })),
      notes: await db.notes.toArray(),
      cards: await db.cards.toArray(),
      revlog: await db.revlog.toArray(),
      media: [{ name: 'cuore.png', blob: png }],
    });

    // il pacchetto è un database Anki valido
    const pkg = await readAnkiPackage(apkg);
    expect(pkg.notes).toHaveLength(4);
    expect(pkg.cards).toHaveLength(1 + 2 + 2 + 1);
    expect(pkg.media.get('cuore.png')).toBeTruthy();
    const ankiBasic = pkg.notes.find((x) => x.flds[0].includes('gittata'))!;
    expect(ankiBasic.flds[1]).toContain('\\(Q = FC \\cdot GS\\)');
    expect(ankiBasic.flds[1]).toContain('<img src="cuore.png"');

    // nuovo database: import
    _resetDbForTests(`anki-import-${n++}`);
    await ensureSeed();
    const res = await importAnki(pkg);
    expect(res.errors).toEqual([]);
    expect(res.created).toBe(4);
    expect(res.cards).toBe(6);
    expect(res.reviews).toBe(1);
    expect(res.media).toBe(1);
    const notes = await db.notes.toArray();
    const b = notes.find((x) => x.fields.front?.includes('gittata'))!;
    expect(b.fields.front).toBe('Formula della **gittata**?');
    expect(b.fields.back).toContain('$Q = FC \\cdot GS$');
    expect(b.fields.back).toContain('![](cuore.png){width=50%}');
    expect(b.tags).toEqual(['cardio']);
    const c = (await db.cards.where('noteId').equals(b.id).first())!;
    expect(c.state).toBe(CardState.Review);
    expect(c.interval).toBe(7);
    expect(c.stability).toBeCloseTo(7.5);
    expect(c.flag).toBe(2);
    expect(Math.abs(c.due - due)).toBeLessThan(86_400_000 * 1.01);
    const cl = notes.find((x) => x.type === 'cloze')!;
    expect(cl.fields.text).toBe('Il cuore ha {{c1::4}} camere e {{c2::2}} atri');
    expect(notes.find((x) => x.fields.front === 'heart')!.type).toBe('basic-reverse');
    const deckNames = (await db.decks.toArray()).map((d) => d.name).sort();
    expect(deckNames).toEqual(['Cuore', 'Medicina']);

    // reimportare lo stesso pacchetto non duplica
    const again = await importAnki(pkg);
    expect(again.created).toBe(0);
    expect(again.skipped).toBe(4);
  });

  it('legge il formato recente (schema 18, tabelle notetypes/templates, media protobuf)', async () => {
    const SQL = await loadSql();
    const d = new SQL.Database();
    d.run(`CREATE TABLE col (id integer primary key, crt integer, models text, decks text);
      CREATE TABLE notetypes (id integer, name text, config blob);
      CREATE TABLE fields (ntid integer, ord integer, name text);
      CREATE TABLE templates (ntid integer, ord integer, name text, config blob);
      CREATE TABLE decks (id integer, name text);
      CREATE TABLE notes (id integer, guid text, mid integer, mod integer, tags text, flds text);
      CREATE TABLE cards (id integer, nid integer, did integer, odid integer, ord integer, type integer, queue integer, due integer, ivl integer, factor integer, reps integer, lapses integer, flags integer, data text);
      CREATE TABLE revlog (id integer, cid integer, ease integer, ivl integer, type integer, time integer);`);
    const pb = (...parts: [number, string][]) => {
      const out: number[] = [];
      for (const [f, s] of parts) {
        const b = new TextEncoder().encode(s);
        out.push((f << 3) | 2, b.length, ...b);
      }
      return new Uint8Array(out);
    };
    d.run("INSERT INTO col VALUES (1, 1600000000, '', '')");
    d.run('INSERT INTO notetypes VALUES (10, ?, ?)', ['Basic', new Uint8Array([8, 0])]);
    d.run("INSERT INTO fields VALUES (10, 0, 'Front'), (10, 1, 'Back')");
    d.run('INSERT INTO templates VALUES (10, 0, ?, ?)', ['Card 1', pb([1, '{{Front}}'], [2, '{{FrontSide}}<hr id=answer>{{Back}}'])]);
    d.run('INSERT INTO decks VALUES (5, ?)', ['Lingue\x1fInglese']);
    d.run('INSERT INTO notes VALUES (100, ?, 10, 0, ?, ?)', ['abc', ' vocab ', 'dog<img src="dog.jpg">\x1fcane']);
    d.run("INSERT INTO cards VALUES (200, 100, 5, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, '')");
    const media = pb([1, String.fromCharCode(10, 7) + 'dog.jpg']);
    const zip = zipSync({ 'collection.anki21b': d.export(), media, '0': strToU8('JPEGDATA'), 'collection.anki2': strToU8('vecchio') });
    d.close();
    const pkg = await readAnkiPackage(new Blob([zip as BlobPart]));
    expect(pkg.decks.get('5')).toBe('Lingue::Inglese');
    expect(pkg.models.get('10')!.templates[0].qfmt).toBe('{{Front}}');
    expect([...pkg.media.keys()]).toEqual(['dog.jpg']);
    const res = await importAnki(pkg);
    expect(res.created).toBe(1);
    const note = (await db.notes.toArray())[0];
    expect(note.fields).toEqual({ front: 'dog![](dog.jpg)', back: 'cane' });
    expect(note.tags).toEqual(['vocab']);
  });
});
