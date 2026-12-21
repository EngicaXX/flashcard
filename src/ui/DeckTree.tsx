/**
 * Albero dei mazzi con contatori, rami comprimibili e trascinamento.
 * - Mouse: si trascina dopo 6 px di movimento.
 * - Touch: pressione prolungata (~0,35 s) per iniziare a trascinare, così lo scorrimento resta libero.
 * Rilasciare su un mazzo = diventa suo sottomazzo; rilasciare sulla zona "Livello principale" = radice.
 */
import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { ChevronRight, Copy, Download, Filter, FolderInput, FolderPlus, MoreHorizontal, Palette, Pencil, RefreshCw, Search, SlidersHorizontal, Trash2, Undo2 } from 'lucide-react';
import type { Deck } from '../db/types';
import { canMove, type DeckNode } from '../lib/deckTree';
import { DeckIcon } from '../lib/deckStyle';
import { setCollapsed } from '../lib/decks';
import { ZERO, type DeckCounts } from '../lib/counts';
import { Menu } from './components/overlays';
import { useDeckActions } from './deckActions';
import './deckTree.css';

export function Counts({ c, compact }: { c: DeckCounts; compact?: boolean }) {
  return (
    <span className={`counts ${compact ? 'compact' : ''}`} aria-label={`${c.new} nuove, ${c.learn} in apprendimento, ${c.review} da ripassare`}>
      <span className={`count new ${c.new ? '' : 'zero'}`}>{c.new}</span>
      <span className={`count learn ${c.learn ? '' : 'zero'}`}>{c.learn}</span>
      <span className={`count review ${c.review ? '' : 'zero'}`}>{c.review}</span>
    </span>
  );
}

export function DeckMenuButton({ deck, className = 'icon-btn sm' }: { deck: Deck; className?: string }) {
  const actions = useDeckActions();
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        className={`${className} deck-more`}
        aria-label={`Azioni per ${deck.name}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setAnchor(e.currentTarget);
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <MoreHorizontal size={18} />
      </button>
      {anchor && (
        <Menu
          anchor={anchor}
          onClose={() => setAnchor(null)}
          items={
            deck.filter
              ? [
                  { label: 'Modifica filtro', icon: <Filter size={17} />, onSelect: () => actions.filter(deck) },
                  { label: 'Ricostruisci', icon: <RefreshCw size={17} />, onSelect: () => void actions.rebuild(deck) },
                  { label: 'Svuota', icon: <Undo2 size={17} />, onSelect: () => void actions.empty(deck) },
                  { label: 'Colore, icona e descrizione', icon: <Palette size={17} />, onSelect: () => actions.edit(deck) },
                  'sep',
                  { label: 'Elimina', icon: <Trash2 size={17} />, danger: true, onSelect: () => void actions.remove(deck) },
                ]
              : [
                  { label: 'Nuovo sottomazzo', icon: <FolderPlus size={17} />, onSelect: () => void actions.create(deck.id) },
                  { label: 'Rinomina', icon: <Pencil size={17} />, onSelect: () => void actions.rename(deck) },
                  { label: 'Colore, icona e descrizione', icon: <Palette size={17} />, onSelect: () => actions.edit(deck) },
                  { label: 'Opzioni di studio', icon: <SlidersHorizontal size={17} />, onSelect: () => actions.options(deck) },
                  { label: 'Cerca le carte', icon: <Search size={17} />, onSelect: () => navigate(`/cerca?mazzo=${deck.id}`) },
                  { label: 'Esporta…', icon: <Download size={17} />, onSelect: () => navigate(`/importa?esporta=${deck.id}`) },
                  { label: 'Sposta in…', icon: <FolderInput size={17} />, onSelect: () => actions.move(deck) },
                  { label: 'Duplica', icon: <Copy size={17} />, onSelect: () => void actions.duplicate(deck) },
                  'sep',
                  { label: 'Elimina', icon: <Trash2 size={17} />, danger: true, onSelect: () => void actions.remove(deck) },
                ]
          }
        />
      )}
    </>
  );
}

interface TreeProps {
  tree: DeckNode[];
  decks: Deck[];
  counts?: Map<string, DeckCounts>;
  variant: 'sidebar' | 'main';
  onNavigate?: () => void;
}

export function DeckTree({ tree, decks, counts, variant, onNavigate }: TreeProps) {
  const actions = useDeckActions();
  const [dragging, setDragging] = useState<DeckNode | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }),
  );

  const byId = new Map<string, DeckNode>();
  const index = (list: DeckNode[]) => list.forEach((n) => (byId.set(n.deck.id, n), index(n.children)));
  index(tree);

  const onStart = (e: DragStartEvent) => {
    setDragging(byId.get(String(e.active.id)) ?? null);
    navigator.vibrate?.(15);
  };
  const onEnd = (e: DragEndEvent) => {
    setDragging(null);
    if (!e.over) return;
    const target = String(e.over.id);
    const id = String(e.active.id);
    const parent = target === '__root__' ? null : target;
    if (canMove(decks, id, parent)) void actions.moveTo(id, parent);
  };

  return (
    <DndContext sensors={sensors} onDragStart={onStart} onDragEnd={onEnd} onDragCancel={() => setDragging(null)}>
      <div className={`deck-tree tree-${variant}`} role="tree">
        {tree.map((n) => (
          <TreeRow key={n.deck.id} node={n} counts={counts} variant={variant} decks={decks} dragging={dragging} onNavigate={onNavigate} />
        ))}
        {dragging && <RootDrop disabled={!dragging.deck.parentId} />}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && (
          <div className="drag-ghost">
            <DeckIcon icon={dragging.deck.icon} color={dragging.deck.color} />
            {dragging.deck.name}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

function RootDrop({ disabled }: { disabled: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: '__root__', disabled });
  return (
    <div ref={setNodeRef} className={`root-drop ${isOver ? 'over' : ''} ${disabled ? 'disabled' : ''}`}>
      Rilascia qui per portarlo al livello principale
    </div>
  );
}

function TreeRow({
  node,
  counts,
  variant,
  decks,
  dragging,
  onNavigate,
}: {
  node: DeckNode;
  counts?: Map<string, DeckCounts>;
  variant: 'sidebar' | 'main';
  decks: Deck[];
  dragging: DeckNode | null;
  onNavigate?: () => void;
}) {
  const { deck, children, depth } = node;
  const drag = useDraggable({ id: deck.id });
  const validTarget = !!dragging && dragging.deck.id !== deck.id && canMove(decks, dragging.deck.id, deck.id);
  const drop = useDroppable({ id: deck.id, disabled: !validTarget });
  const hasChildren = children.length > 0;
  const c = counts?.get(deck.id) ?? ZERO;
  const indent = variant === 'sidebar' ? 14 : window.innerWidth < 600 ? 16 : 22;

  return (
    <div role="treeitem" aria-expanded={hasChildren ? !deck.collapsed : undefined}>
      <div
        ref={(el) => {
          drag.setNodeRef(el);
          drop.setNodeRef(el);
        }}
        className={`deck-row ${drag.isDragging ? 'is-dragging' : ''} ${drop.isOver && validTarget ? 'drop-over' : ''}`}
        style={{ paddingLeft: 6 + depth * indent }}
        {...drag.attributes}
        {...drag.listeners}
        tabIndex={-1}
      >
        <button
          className={`chev ${hasChildren ? '' : 'invisible'} ${deck.collapsed ? '' : 'open'}`}
          onClick={() => void setCollapsed(deck.id, !deck.collapsed)}
          aria-label={deck.collapsed ? 'Espandi' : 'Comprimi'}
          tabIndex={hasChildren ? 0 : -1}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <ChevronRight size={16} />
        </button>
        <NavLink to={`/mazzo/${deck.id}`} className="deck-link" onClick={onNavigate} draggable={false}>
          <DeckIcon icon={deck.icon} color={deck.color} size={variant === 'main' ? 20 : 17} />
          <span className="deck-name">{deck.name}</span>
        </NavLink>
        <Counts c={c} compact={variant === 'sidebar'} />
        <DeckMenuButton deck={deck} />
      </div>
      {hasChildren && !deck.collapsed && (
        <div role="group" className="deck-children">
          {children.map((ch) => (
            <TreeRow key={ch.deck.id} node={ch} counts={counts} variant={variant} decks={decks} dragging={dragging} onNavigate={onNavigate} />
          ))}
        </div>
      )}
    </div>
  );
}
