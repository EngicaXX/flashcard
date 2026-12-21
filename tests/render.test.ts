import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/render/markdown';
import { compile } from '../src/render/expr';
import { renderPlot } from '../src/render/plot';
import { renderChart } from '../src/render/chart';
import { renderGeo } from '../src/render/geo';

const r = (s: string) => renderMarkdown(s);

describe('Markdown', () => {
  it('formattazione di base', () => {
    const h = r('**grassetto** *corsivo* ~~barrato~~ ++sottolineato++ ==evidenziato==');
    expect(h).toContain('<strong>grassetto</strong>');
    expect(h).toContain('<em>corsivo</em>');
    expect(h).toContain('<s>barrato</s>');
    expect(h).toContain('<ins>sottolineato</ins>');
    expect(h).toContain('<mark>evidenziato</mark>');
  });

  it('titoli, elenchi annidati, tabelle, citazioni, separatori, link', () => {
    const h = r('# T1\n## T2\n### T3\n\n- a\n  - b\n1. uno\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n> citazione\n\n---\n\n[link](https://example.com)');
    for (const tag of ['<h1>', '<h2>', '<h3>', '<ul>', '<ol>', '<table>', '<blockquote>', '<hr>']) expect(h).toContain(tag);
    expect(h).toMatch(/<a href="https:\/\/example.com" target="_blank" rel="noopener noreferrer">/);
  });

  it('checklist', () => {
    const h = r('- [ ] da fare\n- [x] fatto');
    expect(h).toContain('task-list');
    expect(h).toMatch(/<input[^>]*type="checkbox"[^>]*>/);
    expect(h).toMatch(/checked/);
    expect(h).not.toContain('[x]');
  });

  it('testo colorato e riquadri', () => {
    const h = r('[attenzione]{.rosso}\n\n::: attenzione Occhio\nTesto **importante**\n:::');
    expect(h).toContain('<span class="rosso">attenzione</span>');
    expect(h).toContain('callout callout-warning');
    expect(h).toContain('Occhio');
    expect(h).toContain('<strong>importante</strong>');
  });

  it('codice con colorazione', () => {
    const h = r('```python\ndef f(x):\n    return x\n```\n\n`inline`');
    expect(h).toContain('hljs-keyword');
    expect(h).toContain('<code>inline</code>');
  });

  it('blocca script e HTML pericoloso', () => {
    const h = r('<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1))');
    expect(h).not.toContain('<script');
    expect(h).not.toMatch(/<img[^>]*onerror/);
    expect(h).not.toMatch(/href="javascript/);
  });

  it('svg scritto a mano viene ripulito', () => {
    const h = r('```svg\n<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" onclick="alert(1)"/><script>alert(1)</script></svg>\n```');
    expect(h).toContain('<circle');
    expect(h).not.toContain('onclick');
    expect(h).not.toContain('<script');
  });
});

describe('LaTeX', () => {
  it('formule in linea e a blocco', () => {
    const h = r('Area $\\pi r^2$ e\n\n$$\n\\frac{a}{b}\n$$');
    expect(h).toContain('class="katex"');
    expect(h).toContain('katex-display');
    expect(h).toContain('<math');
  });

  it('chimica, matrici, align, macro italiane', () => {
    const h = r('$\\ce{H2O}$ $\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}$ $\\sen x \\in \\R$\n\n$$\\begin{align}a&=b\\\\c&=d\\end{align}$$');
    expect(h).not.toContain('math-error');
  });

  it('i prezzi non diventano formule', () => {
    const h = r('Costa 5$ e poi 10$.');
    expect(h).not.toContain('katex');
  });

  it('dollaro con barra resta un dollaro', () => {
    expect(r('\\$x\\$')).not.toContain('katex');
  });

  it('un errore mostra un messaggio senza rompere la carta', () => {
    const h = r('Prima $\\frac{1}{$ dopo **ok**');
    expect(h).toContain('math-error');
    expect(h).toContain('Errore nella formula');
    expect(h).toContain('<strong>ok</strong>');
  });
});

describe('Immagini e media', () => {
  it('dimensione, allineamento e file locali', () => {
    const h = r('![cuore](cuore.png){width=60% .center}');
    expect(h).toContain('data-media="cuore.png"');
    expect(h).toContain('width:60%');
    expect(h).toContain('align-center');
  });
  it('immagini affiancate', () => {
    expect(r('![](a.png) ![](b.png)')).toContain('img-row');
  });
  it('audio', () => {
    expect(r('![](pronuncia.mp3)')).toContain('<audio');
  });
  it('immagini remote', () => {
    expect(r('![](https://example.com/a.png)')).toContain('src="https://example.com/a.png"');
  });
});

describe('espressioni', () => {
  const ev = (s: string, x = 0) => compile(s)({ x });
  it('aritmetica e precedenze', () => {
    expect(ev('2+3*4')).toBe(14);
    expect(ev('-x^2', 3)).toBe(-9);
    expect(ev('2^3^2')).toBe(512);
    expect(ev('x² − 3', 2)).toBe(1);
  });
  it('moltiplicazione implicita e funzioni', () => {
    expect(ev('2x', 3)).toBe(6);
    expect(ev('3(x+1)', 1)).toBe(6);
    expect(ev('2sin(x)', Math.PI / 2)).toBeCloseTo(2);
    expect(ev('sin x', Math.PI / 2)).toBeCloseTo(1);
    expect(ev('|x - 3|', 1)).toBe(2);
    expect(ev('2|x|', -2)).toBe(4);
    expect(ev('ln(e)')).toBeCloseTo(1);
    expect(ev('log(100)')).toBeCloseTo(2);
    expect(ev('sqrt(16) + pi - π')).toBeCloseTo(4);
    expect(ev('xsin(x)', Math.PI / 2)).toBeCloseTo(Math.PI / 2);
  });
  it('rifiuta nomi sconosciuti e codice', () => {
    expect(() => compile('alert(1)')).toThrow();
    expect(() => compile('constructor')).toThrow();
    expect(() => compile('x;y')).toThrow();
  });
});

describe('grafici', () => {
  it('plot con più funzioni, punti, aree', () => {
    const s = renderPlot('x: -4, 4\ny = x^2 - 3 | etichetta=$x^2-3$\ny = sin(x) | colore=rosso\npunto (1, -2) "A"\narea x^2-3 tra -1 e 1\nx = 2 | tratteggio');
    expect(s.startsWith('<svg')).toBe(true);
    expect((s.match(/<path clip-path/g) ?? []).length).toBe(2);
    expect(s).toContain('<polygon');
    expect(s).toContain('katex');
  });
  it('plot: errore chiaro con numero di riga', () => {
    expect(() => renderPlot('x: -4, 4\ny = x^^2')).toThrow(/Riga 2/);
    expect(() => renderPlot('boh')).toThrow(/non capisco/);
  });
  it('plot: tangente non disegna linee verticali spurie', () => {
    const s = renderPlot('x: -3, 3\ny: -5, 5\ny = tan(x)');
    expect((s.match(/M/g) ?? []).length).toBeGreaterThan(2);
  });
  it('chart in tutti i tipi', () => {
    const table = '| Anno | A | B |\n|---|---|---|\n| 2000 | 1 | 2 |\n| 2010 | 3 | 1 |';
    for (const t of ['barre', 'linee', 'torta', 'dispersione']) {
      const s = renderChart(`tipo: ${t}\n${table}`);
      expect(s.startsWith('<svg')).toBe(true);
    }
    expect(renderChart('Frutta, Quantità\nMele, 3\nPere, 5')).toContain('<rect');
    expect(() => renderChart('tipo: boh\na,b\n1,2')).toThrow();
  });
  it('geo', () => {
    const s = renderGeo('A = (0,0)\nB = (4,0)\nC = (1,3)\npoligono A B C | riempi=blu\nsegmento A C | etichetta=$b$\ncerchio A 2\nvettore B C\nangolo B A C | etichetta=$\\alpha$\nangolo retto A B C\nM = medio A B');
    expect(s).toContain('<polygon');
    expect(s).toContain('<circle');
    expect(s).toContain('marker-end');
    expect(() => renderGeo('segmento A B')).toThrow(/non definito/);
  });
  it('i grafici dentro il Markdown e gli errori senza rompere la carta', () => {
    const h = r('Prima\n\n```plot 60% right\ny = x\n```\n\n```plot\nboh\n```\n\nDopo');
    expect(h).toContain('fig-plot');
    expect(h).toContain('width:60%');
    expect(h).toContain('align-right');
    expect(h).toContain('draw-error');
    expect(h).toContain('Dopo');
  });
  it('mermaid lascia un segnaposto da disegnare nel browser', () => {
    expect(r('```mermaid\ngraph TD\nA-->B\n```')).toContain('mermaid-src');
  });
});

describe('FORMATO_CARTE.md', () => {
  it('ogni esempio di grafico della documentazione si disegna senza errori', async () => {
    const fs = await import('node:fs');
    const doc = fs.readFileSync('FORMATO_CARTE.md', 'utf8');
    const blocks = [...doc.matchAll(/```(plot|chart|geo|svg)([^\n]*)\n([\s\S]*?)\n```/g)];
    expect(blocks.length).toBeGreaterThanOrEqual(5);
    for (const b of blocks.filter((x) => x[3].trim() !== '...')) {
      const html = renderMarkdown('```' + b[1] + b[2] + '\n' + b[3] + '\n```');
      expect(html, b[0]).not.toContain('draw-error');
    }
  });
});
