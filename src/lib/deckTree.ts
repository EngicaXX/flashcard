/**
 * Logica pura dell'albero dei mazzi (nessun accesso al database).
 * Testata in tests/deckTree.test.ts.
 */
import type { Deck } from '../db/types';

export const SEP = '::';

export interface DeckNode {
  deck: Deck;
  children: DeckNode[];
  depth: number;
  /** nome completo "A::B::C" */
  fullName: string;
}

const collator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });

export function compareDeckNames(a: string, b: string): number {
  return collator.compare(a, b);
}

/** Mazzi non nel cestino. */
export function liveDecks(decks: Deck[]): Deck[] {
  return decks.filter((d) => !d.deletedAt);
}

/**
 * Costruisce l'albero ordinato alfabeticamente.
 * Un mazzo il cui padre non esiste (o è nel cestino) viene mostrato in radice.
 */
export function buildTree(decks: Deck[]): DeckNode[] {
  const live = liveDecks(decks);
  const byParent = new Map<string | null, Deck[]>();
  const ids = new Set(live.map((d) => d.id));
  for (const d of live) {
    const p = d.parentId && ids.has(d.parentId) ? d.parentId : null;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(d);
  }
  const visit = (parent: string | null, depth: number, prefix: string, seen: Set<string>): DeckNode[] => {
    const list = (byParent.get(parent) ?? []).slice().sort((a, b) => compareDeckNames(a.name, b.name));
    return list
      .filter((d) => !seen.has(d.id))
      .map((d) => {
        const fullName = prefix ? prefix + SEP + d.name : d.name;
        const nextSeen = new Set(seen).add(d.id); // protezione da cicli
        return { deck: d, depth, fullName, children: visit(d.id, depth + 1, fullName, nextSeen) };
      });
  };
  return visit(null, 0, '', new Set());
}

/** Appiattisce l'albero in ordine di visualizzazione; se `respectCollapsed` salta i figli dei rami chiusi. */
export function flattenTree(nodes: DeckNode[], respectCollapsed = false): DeckNode[] {
  const out: DeckNode[] = [];
  const walk = (list: DeckNode[]) => {
    for (const n of list) {
      out.push(n);
      if (!(respectCollapsed && n.deck.collapsed)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** Id del mazzo e di tutti i suoi discendenti (vivi). */
export function descendantIds(decks: Deck[], rootId: string): string[] {
  const live = liveDecks(decks);
  const children = new Map<string, string[]>();
  for (const d of live) {
    if (!d.parentId) continue;
    if (!children.has(d.parentId)) children.set(d.parentId, []);
    children.get(d.parentId)!.push(d.id);
  }
  const out: string[] = [];
  const stack = [rootId];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

/** Catena di antenati dal mazzo fino alla radice (incluso il mazzo stesso, per primo). */
export function ancestorChain(decks: Deck[], id: string): Deck[] {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const out: Deck[] = [];
  const seen = new Set<string>();
  let cur = byId.get(id);
  while (cur && !seen.has(cur.id)) {
    out.push(cur);
    seen.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

export function fullNameOf(decks: Deck[], id: string): string {
  return ancestorChain(decks, id)
    .reverse()
    .map((d) => d.name)
    .join(SEP);
}

/** Divide "A::B::C" in livelli puliti, scartando quelli vuoti. */
export function splitPath(path: string): string[] {
  return path
    .split(SEP)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Pulisce un nome di livello singolo (niente "::", spazi in eccesso). */
export function cleanName(name: string): string {
  return name.replaceAll(SEP, ':').replace(/\s+/g, ' ').trim();
}

/** Si può spostare `deckId` sotto `newParentId`? (non dentro se stesso o un suo discendente) */
export function canMove(decks: Deck[], deckId: string, newParentId: string | null): boolean {
  if (newParentId === null) return true;
  if (newParentId === deckId) return false;
  // un mazzo filtrato non può avere sottomazzi
  if (decks.find((d) => d.id === newParentId)?.filter) return false;
  return !descendantIds(decks, deckId).includes(newParentId);
}

/** Restituisce un nome libero tra i fratelli: "Nome", "Nome (2)", "Nome (3)"… */
export function uniqueSiblingName(decks: Deck[], parentId: string | null, wanted: string, excludeId?: string): string {
  const taken = new Set(
    liveDecks(decks)
      .filter((d) => (d.parentId ?? null) === parentId && d.id !== excludeId)
      .map((d) => d.name.toLocaleLowerCase('it')),
  );
  if (!taken.has(wanted.toLocaleLowerCase('it'))) return wanted;
  for (let i = 2; ; i++) {
    const candidate = `${wanted} (${i})`;
    if (!taken.has(candidate.toLocaleLowerCase('it'))) return candidate;
  }
}

/** Cerca tra i figli di `parentId` un mazzo vivo con quel nome (senza distinguere maiuscole). */
export function findChild(decks: Deck[], parentId: string | null, name: string): Deck | undefined {
  const lower = name.toLocaleLowerCase('it');
  return liveDecks(decks).find((d) => (d.parentId ?? null) === parentId && d.name.toLocaleLowerCase('it') === lower);
}

/** Copia di un sotto-albero con profondità che riparte da 0 (per mostrarlo come lista a sé). */
export function rebaseDepth(nodes: DeckNode[], offset = nodes[0]?.depth ?? 0): DeckNode[] {
  return nodes.map((n) => ({ ...n, depth: n.depth - offset, children: rebaseDepth(n.children, offset) }));
}

/** Percorso completo ("A::B::C") di ogni mazzo vivo, calcolato in una passata. */
export function deckPaths(decks: Deck[]): Map<string, string> {
  const live = liveDecks(decks);
  const byId = new Map(live.map((d) => [d.id, d]));
  const out = new Map<string, string>();
  const pathOf = (d: Deck, depth = 0): string => {
    const hit = out.get(d.id);
    if (hit) return hit;
    const parent = d.parentId ? byId.get(d.parentId) : undefined;
    const p = parent && depth < 100 ? `${pathOf(parent, depth + 1)}${SEP}${d.name}` : d.name;
    out.set(d.id, p);
    return p;
  };
  for (const d of live) pathOf(d);
  return out;
}
