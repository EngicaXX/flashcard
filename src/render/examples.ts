/**
 * Esempi di formattazione: usati dalla guida integrata (pagina "Guida") e come
 * prova visiva del motore di resa. Tenerli allineati a FORMATO_CARTE.md.
 */
export interface Example {
  id: string;
  title: string;
  note?: string;
  code: string;
}

export const EXAMPLE_IMAGE_NAME = 'esempio-cuore.svg';

/** Piccola immagine di esempio, salvata nel database alla prima apertura della guida. */
export const EXAMPLE_IMAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fde2e4"/><stop offset="1" stop-color="#e0e7ff"/></linearGradient></defs><rect width="400" height="260" rx="18" fill="url(#b)"/><path d="M200 214 C120 160 70 120 90 78 C106 46 156 44 200 92 C244 44 294 46 310 78 C330 120 280 160 200 214 Z" fill="#ef4444"/><text x="200" y="246" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#334155">immagine di esempio</text></svg>`;

export const EXAMPLES: Example[] = [
  {
    id: 'testo',
    title: 'Testo',
    code: `**grassetto**, *corsivo*, ~~barrato~~, ++sottolineato++, ==evidenziato==

[testo rosso]{.rosso}, [verde]{.verde}, [blu]{.blu}, [arancione]{.arancione}, [viola]{.viola}

Codice in linea: \`print("ciao")\` · Link: [Wikipedia](https://it.wikipedia.org)`,
  },
  {
    id: 'titoli',
    title: 'Titoli, elenchi e checklist',
    code: `# Titolo
## Sottotitolo
### Paragrafo

- punto
  - sotto-punto
    - ancora più dentro
1. primo
2. secondo

- [x] fatto
- [ ] da fare`,
  },
  {
    id: 'tabelle',
    title: 'Tabelle, citazioni, separatori',
    code: `| Organo | Funzione |
|---|---|
| Cuore | pompa il sangue |
| Polmoni | scambio gassoso |

> «Il cuore ha le sue ragioni che la ragione non conosce.»

---`,
  },
  {
    id: 'riquadri',
    title: 'Riquadri',
    note: 'Tipi: nota, attenzione, pericolo, errore, suggerimento, importante, definizione, teorema, esempio, ricorda. Il titolo dopo il tipo è facoltativo.',
    code: `::: definizione Derivata
Il limite del rapporto incrementale.
:::

::: attenzione
Non confondere **media** e **mediana**.
:::

::: suggerimento
Ripassa ogni giorno, anche poco.
:::`,
  },
  {
    id: 'latex',
    title: 'Formule LaTeX',
    note: 'In linea con $…$, a blocco con $$…$$. Chimica con \\ce{…}. Un errore mostra un messaggio senza rompere la carta.',
    code: `Formula in linea: $E = mc^2$ e $\\sqrt{x^2+1}$

$$
\\int_0^1 x^2\\,dx = \\frac{1}{3}
$$

$$
\\begin{align}
(a+b)^2 &= a^2 + 2ab + b^2 \\\\
(a-b)^2 &= a^2 - 2ab + b^2
\\end{align}
$$

Matrice $\\begin{pmatrix}1 & 2\\\\ 3 & 4\\end{pmatrix}$ · Sistema $\\begin{cases} x + y = 3 \\\\ x - y = 1 \\end{cases}$

Chimica: $\\ce{2H2 + O2 -> 2H2O}$

Errore: $\\frac{1}{$`,
  },
  {
    id: 'codice',
    title: 'Blocchi di codice',
    code: '```python\ndef fattoriale(n):\n    # versione ricorsiva\n    return 1 if n <= 1 else n * fattoriale(n - 1)\n```',
  },
  {
    id: 'immagini',
    title: 'Immagini',
    note: 'Larghezza in % o px, allineamento con .left/.center/.right (o .sinistra/.centro/.destra). Più immagini sulla stessa riga vengono affiancate. Tocca un\'immagine per lo zoom.',
    code: `![cuore](${EXAMPLE_IMAGE_NAME}){width=50% .center}

![](${EXAMPLE_IMAGE_NAME}) ![](${EXAMPLE_IMAGE_NAME})`,
  },
  {
    id: 'plot',
    title: 'Grafici di funzioni',
    note: 'Blocco plot. Dopo il nome del blocco puoi indicare larghezza e allineamento: ```plot 70% center',
    code: '```plot\nx: -4, 4\ny = x^2 - 3 | etichetta=$x^2-3$\ny = 2sin(x) | colore=rosso | etichetta=$2\\sin x$\npunto (1, -2) "A"\narea x^2 - 3 tra -1 e 1 | colore=blu\nx = 2 | tratteggio\n```',
  },
  {
    id: 'chart',
    title: 'Grafici di dati',
    note: 'Blocco chart: tipo barre, linee, torta o dispersione; i dati come tabella Markdown o CSV.',
    code: '```chart\ntipo: barre\ntitolo: Ore di studio\n| Giorno | Teoria | Esercizi |\n|---|---|---|\n| Lun | 2 | 1 |\n| Mar | 1.5 | 2 |\n| Mer | 3 | 1 |\n```\n\n```chart 70%\ntipo: torta\nMateria, Carte\nAnatomia, 120\nFisiologia, 80\nBiochimica, 45\n```',
  },
  {
    id: 'geo',
    title: 'Figure geometriche',
    note: 'Blocco geo: punti con nome, segmenti, rette, poligoni, cerchi, vettori, angoli; etichette con LaTeX.',
    code: '```geo\nA = (0, 0)\nB = (5, 0)\nC = (1.5, 3)\npoligono A B C | riempi=blu\nsegmento A B | etichetta=$c$\nangolo B A C | etichetta=$\\alpha$\nH = (1.5, 0) | nascosto\nsegmento C H | tratteggio | colore=rosso\nangolo retto C H B\n```',
  },
  {
    id: 'mermaid',
    title: 'Diagrammi',
    note: 'Blocco mermaid: flowchart, alberi, sequenze, timeline, mindmap…',
    code: '```mermaid\nflowchart LR\n  A[Sangue venoso] --> B(Atrio destro)\n  B --> C(Ventricolo destro)\n  C --> D{Polmoni}\n  D --> E[Sangue ossigenato]\n```\n\n```mermaid\ntimeline\n  title Roma antica\n  753 a.C. : Fondazione\n  509 a.C. : Repubblica\n  27 a.C. : Impero\n```',
  },
  {
    id: 'svg',
    title: 'SVG scritto a mano',
    note: 'Blocco svg. Usa currentColor per avere un colore che si adatta al tema chiaro/scuro.',
    code: '```svg 40%\n<svg viewBox="0 0 120 120">\n  <circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" stroke-width="3"/>\n  <line x1="60" y1="60" x2="105" y2="40" stroke="#ef4444" stroke-width="3"/>\n  <text x="70" y="80" fill="currentColor" font-size="14">r</text>\n</svg>\n```',
  },
];
