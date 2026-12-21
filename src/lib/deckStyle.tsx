/**
 * Palette di colori e icone disponibili per i mazzi.
 * I colori sono scelti per essere leggibili sia in tema chiaro sia scuro.
 */
import {
  Atom,
  BookOpen,
  Brain,
  Calculator,
  Code,
  Filter,
  FlaskConical,
  Folder,
  Globe,
  GraduationCap,
  Heart,
  Landmark,
  Languages,
  Leaf,
  Music,
  Palette,
  Scale,
  Stethoscope,
  Star,
  type LucideIcon,
} from 'lucide-react';

export const DECK_COLORS: Record<string, { label: string; value: string }> = {
  indigo: { label: 'Indaco', value: '#6366f1' },
  blue: { label: 'Blu', value: '#3b82f6' },
  teal: { label: 'Verde acqua', value: '#14b8a6' },
  green: { label: 'Verde', value: '#22c55e' },
  lime: { label: 'Lime', value: '#84cc16' },
  amber: { label: 'Ambra', value: '#f59e0b' },
  orange: { label: 'Arancio', value: '#f97316' },
  red: { label: 'Rosso', value: '#ef4444' },
  pink: { label: 'Rosa', value: '#ec4899' },
  violet: { label: 'Viola', value: '#a855f7' },
  slate: { label: 'Ardesia', value: '#64748b' },
};

export const DECK_ICONS: Record<string, { label: string; Icon: LucideIcon }> = {
  book: { label: 'Libro', Icon: BookOpen },
  grad: { label: 'Studio', Icon: GraduationCap },
  brain: { label: 'Mente', Icon: Brain },
  heart: { label: 'Cuore', Icon: Heart },
  med: { label: 'Medicina', Icon: Stethoscope },
  flask: { label: 'Chimica', Icon: FlaskConical },
  atom: { label: 'Fisica', Icon: Atom },
  calc: { label: 'Matematica', Icon: Calculator },
  code: { label: 'Codice', Icon: Code },
  globe: { label: 'Geografia', Icon: Globe },
  lang: { label: 'Lingue', Icon: Languages },
  landmark: { label: 'Storia', Icon: Landmark },
  scale: { label: 'Diritto', Icon: Scale },
  leaf: { label: 'Natura', Icon: Leaf },
  music: { label: 'Musica', Icon: Music },
  art: { label: 'Arte', Icon: Palette },
  star: { label: 'Stella', Icon: Star },
  filter: { label: 'Filtro', Icon: Filter },
};

export function deckColor(key: string | undefined): string | undefined {
  return key ? DECK_COLORS[key]?.value : undefined;
}

/** Icona del mazzo (o cartella di default), colorata col colore del mazzo. */
export function DeckIcon({ icon, color, size = 18 }: { icon?: string; color?: string; size?: number }) {
  const Icon = (icon && DECK_ICONS[icon]?.Icon) || Folder;
  const c = deckColor(color);
  return <Icon size={size} strokeWidth={2} style={{ color: c ?? 'var(--text-3)', flexShrink: 0 }} aria-hidden />;
}
