/**
 * La carta al centro dello schermo di studio:
 *  - tocco per girare (carte fronte/retro e cloze), animazione di giro
 *  - scorrimenti sul telefono (configurabili) per valutare, con indicazione colorata durante il trascinamento
 *  - bandierina della carta
 */
import { useRef, useState } from 'react';
import type { Note } from '../db/types';
import { CardView } from '../cards/CardView';
import { FLAGS } from './cardActions';
import type { Rating } from './scheduler';
import type { SwipeAction } from '../lib/settings';

export const RATING_LABEL: Record<Rating, string> = { 1: 'Di nuovo', 2: 'Difficile', 3: 'Buono', 4: 'Facile' };

const FLIP_TYPES = new Set(['basic', 'basic-reverse', 'cloze']);

interface Props {
  note: Note;
  ord: number;
  flag: number;
  revealed: boolean;
  onReveal: () => void;
  onAnswer?: (correct: boolean) => void;
  seed: number;
  /** gesti di scorrimento attivi (solo dopo aver girato la carta) */
  swipe?: { left: SwipeAction; right: SwipeAction; up: SwipeAction; down: SwipeAction };
  onSwipe?: (r: Rating) => void;
}

type Dir = 'left' | 'right' | 'up' | 'down';
const THRESHOLD = 90;

export function CardStage({ note, ord, flag, revealed, onReveal, onAnswer, seed, swipe, onSwipe }: Props) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const flips = FLIP_TYPES.has(note.type);

  const dirOf = (x: number, y: number): Dir | null => {
    if (Math.max(Math.abs(x), Math.abs(y)) < THRESHOLD) return null;
    return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
  };
  const actionOf = (d: Dir | null): Rating | 0 => (d && swipe ? swipe[d] : 0);
  const canSwipe = revealed && !!swipe && !!onSwipe;

  const onPointerDown = (e: React.PointerEvent) => {
    if (!canSwipe || e.pointerType === 'mouse') return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!moved.current && Math.hypot(dx, dy) < 12) return;
    moved.current = true;
    setDrag({ x: dx, y: dy });
  };
  const onPointerUp = () => {
    const d = drag;
    start.current = null;
    setDrag(null);
    if (!d) return;
    const a = actionOf(dirOf(d.x, d.y));
    if (a) onSwipe?.(a as Rating);
  };

  const pending = drag ? actionOf(dirOf(drag.x, drag.y)) : 0;
  const flagInfo = FLAGS.find((f) => f.n === flag);

  return (
    <div
      className={`stage ${drag ? 'dragging' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={drag ? { transform: `translate(${drag.x}px, ${drag.y * 0.6}px) rotate(${drag.x / 30}deg)` } : undefined}
    >
      <div
        key={`${revealed && flips ? 'b' : 'f'}`}
        className={`study-card surface ${revealed && flips ? 'flip-in' : ''} ${!revealed && flips ? 'tappable' : ''}`}
        onClick={(e) => {
          if (moved.current) {
            moved.current = false;
            return;
          }
          // tocco sulla carta = gira (non su link, pulsanti, immagini, campi)
          if (revealed || !flips) return;
          if ((e.target as HTMLElement).closest('a, button, input, textarea, audio, video, [data-zoom], .mermaid-block')) return;
          onReveal();
        }}
      >
        {flagInfo && <span className="card-flag" style={{ background: flagInfo.color }} title={`Bandierina ${flagInfo.name.toLowerCase()}`} />}
        <CardView note={note} ord={ord} revealed={revealed} onReveal={onReveal} onAnswer={onAnswer} seed={seed} keyboard />
        {!revealed && flips && <div className="tap-hint">Tocca la carta per girarla</div>}
      </div>
      {drag && pending !== 0 && <div className={`swipe-hint r${pending}`}>{RATING_LABEL[pending as Rating]}</div>}
    </div>
  );
}
