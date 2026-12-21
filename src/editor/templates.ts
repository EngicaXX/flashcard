/** Modelli di carta riutilizzabili: alcuni predefiniti, più quelli salvati dall'utente. */
import { db, getKV, hlcNow, setKV } from '../db/db';
import { newId } from '../db/hlc';
import type { Template } from '../db/types';
import { type NoteDraft, emptyDraft, isQuiz } from '../cards/model';

const BUILT_IN: Omit<Template, 'updatedAt' | 'deletedAt' | 'trashBatch' | 'createdAt'>[] = [
  {
    id: 'tpl-definizione',
    name: 'Definizione',
    type: 'basic',
    fields: {
      front: 'Che cos\'è **…**?',
      back: '::: definizione\n…\n:::\n\n**Esempio:** …',
    },
    tags: [],
  },
  {
    id: 'tpl-formula',
    name: 'Formula + esempio',
    type: 'basic',
    fields: {
      front: 'Formula di **…**',
      back: '$$\n…\n$$\n\ndove:\n- $a$ = …\n\n::: esempio\n…\n:::',
    },
    tags: [],
  },
  {
    id: 'tpl-vocabolo',
    name: 'Vocabolo (due versi)',
    type: 'basic-reverse',
    fields: { front: '**…**', back: '…\n\n*Esempio:* …' },
    tags: [],
  },
  {
    id: 'tpl-quiz',
    name: 'Quiz a 4 opzioni con spiegazione',
    type: 'quiz-single',
    fields: { question: '…?', explanation: '…' },
    options: [
      { text: '…', correct: true },
      { text: '…', correct: false },
      { text: '…', correct: false },
      { text: '…', correct: false },
    ],
    tags: [],
  },
];

/** Crea i modelli predefiniti la prima volta (se l'utente li elimina non tornano). */
export async function ensureTemplates(): Promise<void> {
  if (await getKV('templatesSeeded', false)) return;
  // id e data fissi: su più dispositivi i modelli predefiniti sono gli stessi record (la sync non li duplica
  // e non fa ricomparire quelli eliminati altrove)
  await db.templates.bulkAdd(
    BUILT_IN.map((t, i) => ({ ...t, updatedAt: '000000000000000:0000:init', deletedAt: null, trashBatch: null, createdAt: i })),
  ).catch(() => {});
  await setKV('templatesSeeded', true);
}

export async function saveTemplate(name: string, d: NoteDraft): Promise<Template> {
  const t: Template = {
    id: newId(),
    updatedAt: hlcNow(),
    deletedAt: null,
    trashBatch: null,
    name: name.trim(),
    type: d.type,
    fields: { ...d.fields },
    options: d.options?.map((o) => ({ ...o })),
    tags: [...d.tags],
    createdAt: Date.now(),
  };
  await db.templates.put(t);
  return t;
}

export async function deleteTemplate(id: string): Promise<void> {
  await db.templates.update(id, { deletedAt: Date.now(), updatedAt: hlcNow() });
}

/** Bozza a partire da un modello (i tag del modello si aggiungono a quelli già scelti). */
export function draftFromTemplate(t: Template, current: NoteDraft): NoteDraft {
  const base = emptyDraft(t.type);
  return {
    ...base,
    fields: { ...t.fields },
    options: isQuiz(t.type) ? (t.options?.length ? t.options.map((o) => ({ ...o })) : base.options) : undefined,
    tags: [...new Set([...current.tags, ...t.tags])],
  };
}
