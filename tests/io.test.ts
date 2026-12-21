import { beforeEach, describe, expect, it } from 'vitest';
import { _resetDbForTests, db, ensureSeed } from '../src/db/db';
import { parseCardFile, serializeCardFile } from '../src/io/mdFormat';
import { applyImport, planImport } from '../src/io/importer';
import { bundleFromMap, bundleResolver, parseBundle } from '../src/io/files';
import { CardState } from '../src/db/types';

let n = 0;
beforeEach(async () => {
  _resetDbForTests(`io-${n++}`);
  await ensureSeed();
});

const SAMPLE = `---
mazzo: Storia::Roma antica
tag: [roma, esame]
---

# Appunti su Roma (titolo ignorato)

### Q
@id: roma-001
Chi fu il **primo re** di Roma?
### A
Romolo, secondo la tradizione.

---

### QUIZ
@id: roma-002
In che anno fu fondata Roma secondo la tradizione?
- [ ] 1900 a.C.
- [ ] 1400 a.C.
- [x] 753 a.C.
- [ ] 509 a.C.
### SPIEGAZIONE
La data tradizionale è il 21 aprile $753$ a.C.

---

### QUIZ
@id: roma-003
@ordine: fisso
Quali erano re di Roma?
- [x] Numa Pompilio
- [x] Tullo Ostilio
- [ ] Giulio Cesare
- [ ] Tutte le precedenti

### VERO
@mazzo: Storia::Roma antica::Re
Romolo uccise Remo secondo il mito.

### VF
Cesare fu un re.
### RISPOSTA
falso

### CLOZE
@tag: date
Roma fu fondata nel {{c1::753 a.C.}} da {{c2::Romolo}}.

### QR
Capitale d'Italia
### A
Roma
### NOTE
Facile.

### SCRITTA
Fondatore di Roma?
### A
Romolo

### Q
Codice con titoli finti:
\`\`\`
### A
non è una sezione
\`\`\`
### A
![cuore](img/cuore.png){width=50%}
`;

describe('formato .md', () => {
  it('legge tutti i tipi di carta', () => {
    const r = parseCardFile(SAMPLE);
    expect(r.errors).toEqual([]);
    expect(r.cards.map((c) => c.type)).toEqual(['basic', 'quiz-single', 'quiz-multi', 'true-false', 'true-false', 'cloze', 'basic-reverse', 'typed', 'basic']);
    const [q, quiz, multi, vero, vf, cloze, qr, typed, code] = r.cards;
    expect(q.deck).toBe('Storia::Roma antica');
    expect(q.extId).toBe('roma-001');
    expect(q.tags).toEqual(['roma', 'esame']);
    expect(q.fields.front).toBe('Chi fu il **primo re** di Roma?');
    expect(q.fields.back).toBe('Romolo, secondo la tradizione.');
    expect(quiz.options!.map((o) => o.correct)).toEqual([false, false, true, false]);
    expect(quiz.fields.question).toBe('In che anno fu fondata Roma secondo la tradizione?');
    expect(quiz.fields.explanation).toContain('$753$');
    expect(multi.lockOrder).toBe(true);
    expect(vero.truth).toBe(true);
    expect(vero.deck).toBe('Storia::Roma antica::Re');
    expect(vf.truth).toBe(false);
    expect(cloze.tags).toEqual(['roma', 'esame', 'date']);
    expect(qr.personal).toBe('Facile.');
    expect(typed.fields.back).toBe('Romolo');
    expect(code.fields.front).toContain('### A\nnon è una sezione');
    expect(code.fields.back).toBe('![cuore](img/cuore.png){width=50%}');
  });

  it('segnala gli errori con la riga', () => {
    const r = parseCardFile('### Q\nsenza risposta\n\n### QUIZ\ndomanda\n- [ ] a\n- [ ] b\n\n### CLOZE\nniente lacune', { defaultDeck: 'X' });
    expect(r.cards).toHaveLength(0);
    expect(r.errors.map((e) => e.line)).toEqual([1, 4, 9]);
    expect(r.errors[1].message).toMatch(/corretta/);
    const noDeck = parseCardFile('### Q\na\n### A\nb');
    expect(noDeck.errors[0].message).toMatch(/Mazzo/);
  });

  it('scrive e rilegge senza perdite', () => {
    const r = parseCardFile(SAMPLE);
    const text = serializeCardFile(
      'Storia::Roma antica',
      r.cards.map((c, i) => ({ ...c, id: c.extId ?? `id${i}` })),
    );
    const back = parseCardFile(text);
    expect(back.errors).toEqual([]);
    for (let i = 0; i < r.cards.length; i++) {
      const a = r.cards[i];
      const b = back.cards[i];
      expect(b.type).toBe(a.type);
      expect(b.fields).toEqual(a.fields);
      expect(b.options).toEqual(a.options);
      expect(b.truth).toBe(a.truth);
      expect(b.deck).toBe(a.deck);
      expect(b.tags).toEqual(a.tags);
      expect(b.srcHash).toBe(a.srcHash);
    }
  });
});

describe('import', () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' });

  async function importText(text: string, files: Record<string, Blob> = {}) {
    const bundle = bundleFromMap(new Map<string, Blob>([['carte/roma.md', new Blob([text])], ...Object.entries(files)]));
    const parsed = await parseBundle(bundle);
    const plan = await planImport(parsed.cards, parsed.errors);
    const summary = await applyImport(plan, bundleResolver(bundle));
    return { plan, summary };
  }

  it('crea mazzi e carte, importa le immagini, poi riconosce il file reimportato', async () => {
    const { plan, summary } = await importText(SAMPLE, { 'carte/img/cuore.png': png });
    expect(plan.newDecks).toContain('Storia::Roma antica');
    expect(summary.created).toBe(9);
    expect(summary.errors).toEqual([]);
    const decks = await db.decks.toArray();
    expect(decks.map((d) => d.name).sort()).toEqual(['Re', 'Roma antica', 'Storia']);
    expect(await db.media.get('cuore.png')).toBeTruthy();
    const withImg = (await db.notes.toArray()).find((x) => x.fields.back?.includes('cuore'));
    expect(withImg!.fields.back).toBe('![cuore](cuore.png){width=50%}');
    // cloze 2 carte + inversa 2 carte + 7 singole
    expect(await db.cards.count()).toBe(11);

    const again = await importText(SAMPLE, { 'carte/img/cuore.png': png });
    expect(again.summary.created).toBe(0);
    expect(again.summary.skipped).toBe(9);
    expect(await db.cards.count()).toBe(11);
  });

  it('reimportare un file modificato aggiorna senza perdere i progressi', async () => {
    await importText(SAMPLE);
    const note = (await db.notes.toArray()).find((x) => x.extId === 'roma-001')!;
    const card = (await db.cards.where('noteId').equals(note.id).first())!;
    await db.cards.update(card.id, { state: CardState.Review, reps: 5, interval: 12 });

    const changed = SAMPLE.replace('Romolo, secondo la tradizione.', 'Romolo (753 a.C.).').replace('Cesare fu un re.', 'Cesare fu un re di Roma.');
    const { plan, summary } = await importText(changed);
    expect(plan.items.filter((i) => i.action === 'update').map((i) => i.card.extId)).toEqual(['roma-001']);
    // la carta VF senza id è cambiata: viene creata come nuova (per aggiornare serve @id)
    expect(summary.created).toBe(1);
    expect(summary.updated).toBe(1);
    const updated = await db.notes.get(note.id);
    expect(updated!.fields.back).toBe('Romolo (753 a.C.).');
    const c2 = await db.cards.get(card.id);
    expect(c2!.reps).toBe(5);
    expect(c2!.state).toBe(CardState.Review);
  });

  it('immagine mancante: carta importata con un avviso', async () => {
    const { summary } = await importText('---\nmazzo: A\n---\n### Q\nx\n### A\n![](manca.png)');
    expect(summary.created).toBe(1);
    expect(summary.errors[0].message).toMatch(/manca\.png/);
  });

  it('id ripetuto nello stesso import è un errore', async () => {
    const { summary } = await importText('---\nmazzo: A\n---\n### Q\n@id: x\na\n### A\nb\n### Q\n@id: x\nc\n### A\nd');
    expect(summary.created).toBe(1);
    expect(summary.errors[0].message).toMatch(/ripetuto/);
  });
});

import { parseCsvAuto, guessRoles, rowsToCards } from '../src/io/csv';
import { exportMarkdownZip, exportCollection, ALL } from '../src/io/exporter';
import { bundleFromZip } from '../src/io/files';
import { unzipSync, strFromU8 } from 'fflate';

describe('CSV/TSV', () => {
  it('legge virgolette, righe su più linee e intestazioni di Anki', () => {
    const r = parseCsvAuto('#separator:tab\n#html:true\nFronte\tRetro\tTag\n"Capitale, Francia"\t"Parigi\nla ville lumière"\tgeo europa\nUno\t"Due ""2"""\t\n');
    expect(r.delimiter).toBe('\t');
    expect(r.meta.separator).toBe('tab');
    expect(r.rows).toEqual([
      ['Fronte', 'Retro', 'Tag'],
      ['Capitale, Francia', 'Parigi\nla ville lumière', 'geo europa'],
      ['Uno', 'Due "2"', ''],
    ]);
    expect(parseCsvAuto('a;b;c\nd;e;f').delimiter).toBe(';');
  });
  it('trasforma le righe in carte con la mappatura delle colonne', async () => {
    const { rows } = parseCsvAuto('Fronte,Retro,Tag,Mazzo\nCiao,<b>Hello</b>,lingue,Inglese\n{{c1::Roma}} è la capitale,,,\nsolo fronte,,,');
    const g = guessRoles(rows[0], 4);
    expect(g.hasHeader).toBe(true);
    expect(g.roles).toEqual(['front', 'back', 'tags', 'deck']);
    const out = await rowsToCards(rows, g.roles, { file: 'x.csv', deck: 'CSV', skipHeader: true, toMd: async (h) => h.replace(/<\/?b>/g, '**') });
    expect(out.cards.map((c) => [c.type, c.deck])).toEqual([
      ['basic', 'Inglese'],
      ['cloze', 'CSV'],
    ]);
    expect(out.cards[0].fields.back).toBe('**Hello**');
    expect(out.errors).toEqual([{ file: 'x.csv', line: 4, message: 'Scrivi il retro della carta.' }]);
  });
});

describe('export', () => {
  it('zip nativo: reimportato in una collezione vuota ricrea tutto', async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 5])], { type: 'image/png' });
    const bundle = bundleFromMap(new Map<string, Blob>([['r.md', new Blob([SAMPLE])], ['img/cuore.png', png]]));
    const parsed = await parseBundle(bundle);
    await applyImport(await planImport(parsed.cards), bundleResolver(bundle));
    const { blob, notes, media } = await exportMarkdownZip(ALL);
    expect(notes).toBe(9);
    expect(media).toBe(1);
    const names = Object.keys(unzipSync(new Uint8Array(await blob.arrayBuffer()))).sort();
    expect(names).toEqual(['Storia - Roma antica - Re.md', 'Storia - Roma antica.md', 'cuore.png']);

    _resetDbForTests(`io-export-${n++}`);
    await ensureSeed();
    const b2 = await bundleFromZip(blob);
    const p2 = await parseBundle(b2);
    expect(p2.errors).toEqual([]);
    const s2 = await applyImport(await planImport(p2.cards), bundleResolver(b2));
    expect(s2.created).toBe(9);
    expect(s2.errors).toEqual([]);
    expect(await db.cards.count()).toBe(11);
    expect(await db.media.get('cuore.png')).toBeTruthy();
  });
  it('collezione completa con copia dei dati', async () => {
    const bundle = bundleFromMap(new Map<string, Blob>([['r.md', new Blob([SAMPLE])]]));
    const parsed = await parseBundle(bundle);
    await applyImport(await planImport(parsed.cards), bundleResolver(bundle));
    const { blob } = await exportCollection();
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const data = JSON.parse(strFromU8(files['collezione.json']));
    expect(data.notes).toHaveLength(9);
    expect(data.cards).toHaveLength(11);
    expect(Object.keys(files).filter((k) => k.startsWith('carte/'))).toHaveLength(2);
  });
});

import { readFileSync } from 'node:fs';

describe('FORMATO_CARTE.md parte 2', () => {
  it('ogni esempio di file si legge senza errori', () => {
    const doc = readFileSync('FORMATO_CARTE.md', 'utf8');
    const part2 = doc.slice(doc.indexOf('# PARTE 2'));
    const blocks = [...part2.matchAll(/^(`{3,4})md\n([\s\S]*?)\n\1$/gm)].map((m) => m[2]);
    expect(blocks.length).toBe(10);
    let cards = 0;
    for (const b of blocks) {
      const r = parseCardFile(b, { defaultDeck: 'Esempi' });
      expect(r.errors, b).toEqual([]);
      cards += r.cards.length;
    }
    expect(cards).toBe(12);
  });
});
