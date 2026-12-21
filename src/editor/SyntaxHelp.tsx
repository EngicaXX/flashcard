/** Promemoria breve della sintassi, apribile dall'editor; rimanda alla guida completa con esempi. */
import { Link } from 'react-router-dom';
import { Dialog } from '../ui/components/overlays';

const ROWS: [string, string][] = [
  ['**grassetto**  *corsivo*  ++sottolineato++', 'stili del testo'],
  ['~~barrato~~  ==evidenziato==', ''],
  ['[testo]{.rosso}', 'testo colorato (rosso, verde, blu, arancione, viola…)'],
  ['## Titolo', 'titolo'],
  ['- punto   1. numerato   - [ ] da fare', 'elenchi (due spazi = sotto-livello)'],
  ['$x^2$   $$\\frac{a}{b}$$', 'formula in linea e a blocco'],
  ['\\ce{H2O}', 'chimica (dentro $…$)'],
  ['![](foto.png){width=50%}', 'immagine larga metà; .center .left .right'],
  ['::: nota Titolo … :::', 'riquadro (nota, attenzione, definizione, esempio…)'],
  ['{{c1::risposta}}', 'lacuna (solo carte cloze); {{c1::risposta::indizio}}'],
  ['```plot … ```', 'grafico di funzione (y = x^2)'],
  ['```chart … ```', 'grafico di dati da tabella'],
  ['```mermaid … ```', 'diagramma'],
  ['```geo … ```', 'figura geometrica'],
];

export function SyntaxHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Sintassi in breve" width={560}>
      <div className="syntax-help">
        {ROWS.map(([code, desc], i) => (
          <div key={i} className="syntax-row">
            <code>{code}</code>
            <span>{desc}</span>
          </div>
        ))}
        <p className="hint">
          Ogni esempio con il risultato è nella{' '}
          <Link to="/guida" onClick={onClose}>
            guida alla formattazione
          </Link>
          . La bozza della carta viene salvata: puoi tornare all'editor senza perdere nulla.
        </p>
      </div>
    </Dialog>
  );
}
