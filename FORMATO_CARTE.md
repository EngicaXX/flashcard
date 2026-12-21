# FORMATO DELLE CARTE

Questo file descrive come si scrive il contenuto delle carte. È pensato sia per chi scrive a mano sia per Claude Code quando genera carte: dagli questo file e chiedigli di generare carte in questo formato.

> **Parte 1 — Contenuto** (questo documento): Markdown, formule, immagini, grafici, diagrammi. Vale per ogni campo di ogni carta (domanda, risposta, opzioni dei quiz, spiegazioni, note).
> **Parte 2 — File di import** (in fondo a questo documento): struttura del file `.md` con più carte, mazzi, tag, id e tipi di carta.

Tutti gli esempi si possono vedere dal vivo nell'app: **Impostazioni → Guida alla formattazione**.

---

## 1. Testo

| Scrivi | Ottieni |
|---|---|
| `**grassetto**` | **grassetto** |
| `*corsivo*` | *corsivo* |
| `~~barrato~~` | barrato |
| `++sottolineato++` | sottolineato |
| `==evidenziato==` | evidenziato (sfondo giallo) |
| `` `codice` `` | codice in linea |
| `[testo](https://…)` | link |
| `[testo]{.rosso}` | testo colorato |

Colori disponibili: `rosso`, `verde`, `blu`, `arancione`, `viola`, `rosa`, `giallo`, `grigio`, `ciano`. Altre classi: `.grande`, `.piccolo`, `.centro`.

Un a-capo nel testo diventa un a-capo nella carta. Una riga vuota separa i paragrafi.

## 2. Titoli, elenchi, tabelle

```
# Titolo
## Sottotitolo
### Paragrafo

- punto
  - sotto-punto (due spazi di rientro)
1. primo
2. secondo

- [x] fatto
- [ ] da fare

| Colonna A | Colonna B |
|---|---|
| 1 | 2 |

> citazione

---            (linea di separazione)
```

## 3. Riquadri

```
::: nota Titolo facoltativo
Testo del riquadro, con **Markdown** e $formule$.
:::
```

Tipi: `nota`, `info`, `attenzione`, `pericolo`, `errore`, `suggerimento`, `importante`, `definizione`, `teorema`, `esempio`, `ricorda`.

## 4. Formule (LaTeX)

- In linea: `$E = mc^2$`
- A blocco: `$$ ... $$` (anche su più righe)
- Dollaro letterale: `\$`. Un prezzo come `5$` non diventa formula.
- Supportati: frazioni, radici, integrali, matrici (`pmatrix`, `bmatrix`), sistemi (`cases`), `align`/`aligned`, simboli, lettere greche, chimica con `\ce{2H2 + O2 -> 2H2O}`.
- Abbreviazioni: `\R \N \Z \Q \C` (insiemi), `\sen \tg \arcsen \arctg`.
- Se una formula ha un errore, al suo posto compare un riquadro rosso con il messaggio: il resto della carta resta visibile.

```
$$
\begin{align}
(a+b)^2 &= a^2 + 2ab + b^2 \\
(a-b)^2 &= a^2 - 2ab + b^2
\end{align}
$$
```

## 5. Codice

````
```python
def somma(a, b):
    return a + b
```
````

Linguaggi colorati: python, javascript, typescript, java, c, cpp, csharp, go, rust, kotlin, swift, php, r, matlab, sql, bash, json, yaml, xml/html, css, latex, markdown.

## 6. Immagini, audio, video

```
![descrizione](cuore.png)
![](cuore.png){width=50%}              larghezza in percentuale
![](cuore.png){width=300}              larghezza in pixel
![](cuore.png){width=60% .center}      centrata (.left / .right, oppure .sinistra / .centro / .destra)
![](a.png) ![](b.png)                  sulla stessa riga → affiancate
![](pronuncia.mp3)                     audio (mp3, ogg, wav, m4a…)
![](esperimento.mp4)                   video (mp4, webm)
![](https://sito.it/immagine.png)      immagine da internet (serve la rete)
```

- Il nome del file si riferisce a un file salvato nell'app (aggiunto dall'editor o importato insieme al file `.md`, con percorso relativo alla cartella).
- GIF e SVG funzionano come le altre immagini.
- In studio, un tocco sull'immagine la apre a schermo intero con zoom.

## 6 bis. Lacune (solo carte di tipo cloze)

```
Roma fu fondata nel {{c1::753 a.C.}} da {{c2::Romolo}}.
La capitale è {{c1::Roma::città}}        con indizio mostrato al posto dei puntini
$E = {{c1::mc^2}}$                        anche dentro una formula
```

Ogni numero (`c1`, `c2`…) diventa una carta: nella carta 1 è nascosto solo `c1`, le altre lacune si vedono. Lo stesso numero ripetuto nasconde più parti insieme.

## 7. Grafici e disegni da codice

Tutti i blocchi seguenti accettano, dopo il nome, **larghezza** e **allineamento**:

````
```plot 70% center
...
```
````

(larghezza: `60%`, `width=60%`, `width=400`; allineamento: `left`, `center`, `right` o `sinistra`, `centro`, `destra`).
Un errore nel codice mostra un riquadro con il messaggio e il numero di riga, senza rompere la carta. Il codice serve solo a disegnare: non viene eseguito nulla.
Le etichette possono contenere LaTeX tra `$…$`.
Le righe che iniziano con `#` o `//` sono commenti; anche `//` a fine riga introduce un commento.

### 7.1 Grafici di funzioni — blocco `plot`

````
```plot
x: -4, 4
y: -5, 10   // (facoltativo: altrimenti automatico)
y = x^2 - 3 | etichetta=$x^2-3$
f(x) = 2sin(x) | colore=rosso
y = 1/x | tratteggio
x = 2 | tratteggio   // retta verticale (asintoto)
punto (1, -2) "A"
punto (0, 1) | vuoto   // pallino vuoto
area x^2 - 3 tra -1 e 1 | colore=blu   // area tra la curva e l'asse x
area tra f e x^2 - 3 da -1 a 1   // area tra due curve (f è il nome definito sopra)
testo (2, 5) "$\lim_{x\to\infty}$"
titolo: Parabola
```
````

Impostazioni (una per riga):

| Riga | Significato |
|---|---|
| `x: a, b` | intervallo orizzontale (predefinito -5, 5) |
| `y: a, b` | intervallo verticale (predefinito: automatico) |
| `titolo: …` | titolo sopra il grafico |
| `griglia: no` | nasconde la griglia |
| `assi: no` | nasconde gli assi |
| `etichette: t, v(t)` | nomi degli assi |
| `proporzioni: uguali` | stessa scala su x e y (cerchi rotondi) |
| `altezza: 400` | altezza del disegno (larghezza fissa 480) |
| `legenda: no` / `sì` | forza la legenda |

Opzioni di una funzione dopo `|`: `colore=…`, `etichetta=…`, `tratteggio`, `spessore=3`, `dominio=0, 5`.

Espressioni: `+ - * / ^`, parentesi, `|x|` (valore assoluto), moltiplicazione implicita (`2x`, `3(x+1)`, `2sin(x)`), `pi`/`π`, `e`, e le funzioni `sin cos tan asin acos atan sinh cosh tanh exp ln log sqrt cbrt abs floor ceil round sign min max sec csc cot`, anche alla italiana `sen tg arcsen…`. `log(x)` è in base 10, `ln(x)` naturale, `log(2, x)` in base 2. Gli estremi accettano espressioni (`x: -2pi, 2pi`). Per i decimali nelle liste usa il punto: `x: -1.5, 2.5`.

Colori: `blu rosso verde arancione viola rosa ciano azzurro giallo marrone grigio nero` oppure `#rrggbb`.

### 7.2 Grafici di dati — blocco `chart`

````
```chart
tipo: barre   // barre | linee | torta | dispersione
titolo: Ore di studio
assi: Giorno, Ore   // (facoltativo)
colori: blu, rosso   // (facoltativo)
| Giorno | Teoria | Esercizi |
|---|---|---|
| Lun | 2 | 1 |
| Mar | 1.5 | 2 |
```
````

I dati si possono scrivere anche in CSV (virgole, punti e virgola o tabulazioni):

````
```chart
tipo: torta
Materia, Carte
Anatomia, 120
Fisiologia, 80
```
````

Prima riga = intestazioni; prima colonna = categorie (per `linee` e `dispersione` può essere numerica: diventa l'asse x); le altre colonne = serie di valori. La torta usa la prima colonna di valori.

### 7.3 Figure geometriche — blocco `geo`

````
```geo
A = (0, 0)
B = (5, 0)
C = (1.5, 3)
M = medio A B   // punto medio
H = (1.5, 0) | nascosto   // punto senza pallino né nome
poligono A B C | riempi=blu
segmento A B | etichetta=$c$
segmento C H | tratteggio | colore=rosso
retta A C   // retta infinita
semiretta B C
vettore A C
cerchio A 2   // centro e raggio
cerchio A B   // centro e un punto della circonferenza
angolo B A C | etichetta=$\alpha$   // vertice al centro
angolo retto C H B
testo (2, 1) "$h$"
```
````

Impostazioni: `finestra: xmin, ymin, xmax, ymax`, `griglia: sì`, `assi: sì`, `altezza: 400`, `titolo: …`. La scala è sempre uguale su x e y. Opzioni comuni: `colore=…`, `riempi=…`, `tratteggio`, `spessore=…`, `etichetta=…`; per i punti `posizione=sopra|sotto|destra|sinistra` (anche combinate, es. `sopra destra`).

### 7.4 Diagrammi — blocco `mermaid`

Sintassi Mermaid standard (https://mermaid.js.org): `flowchart`, `graph`, `sequenceDiagram`, `classDiagram`, `stateDiagram`, `erDiagram`, `timeline`, `mindmap`, `gantt`, `pie`, `journey`…

````
```mermaid
flowchart LR
  A[Sangue venoso] --> B(Atrio destro)
  B --> C{Polmoni}
  C --> D[Sangue ossigenato]
```
````

````
```mermaid
mindmap
  root((Cuore))
    Atri
      Destro
      Sinistro
    Ventricoli
```
````

### 7.5 SVG scritto a mano — blocco `svg`

````
```svg 40%
<svg viewBox="0 0 120 120">
  <circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" stroke-width="3"/>
</svg>
```
````

Usa `currentColor` per un colore che segue il tema (scuro in tema chiaro, chiaro in tema scuro). Script, eventi, link e immagini esterne vengono rimossi.

---
---

# PARTE 2 — FILE DI IMPORT

Un file di import è un normale file di testo `.md` (UTF-8) che contiene **una o più carte**. Si importa:

- mettendolo nella **cartella di import** del computer e premendo «Sincronizza» o «Importa ora» (pagina *Importa ed esporta*);
- trascinandolo nell'app o scegliendolo dalla pagina *Importa ed esporta*, da solo, insieme alle sue immagini o dentro un `.zip`.

Prima di confermare l'app mostra un'anteprima (carte nuove, aggiornate, saltate, errori con il numero di riga).

## Promemoria rapido per Claude Code

Se generi carte per questa app:

1. Scrivi un file `.md` per argomento, con `mazzo:` nell'intestazione (sottomazzi con `::`).
2. Inizia ogni carta con un titolo `###` di tipo: `Q`, `QR`, `QUIZ`, `QUIZ MULTIPLA`, `VERO`, `FALSO`, `CLOZE`, `SCRITTA`.
3. Dai a ogni carta un `@id:` unico e stabile (es. `bio-cellula-001`), così rigenerare il file aggiorna le carte invece di duplicarle.
4. Separa le carte con una riga `---` (facoltativo ma più leggibile).
5. Nel testo usa tutto quello che descrive la parte 1: Markdown, `$formule$`, `plot`, `chart`, `geo`, `mermaid`.
6. Le immagini vanno nella stessa cartella (o in una sottocartella) e si citano con un percorso relativo: `![](img/cellula.png){width=60%}`.
7. Non usare mai `###` per titoli dentro il testo delle carte: usa `#` o `##` (vedi «Titoli dentro le carte»).

## Struttura del file

```md
---
mazzo: Biologia::Cellula
tag: [biologia, esame]
fonte: Campbell, cap. 6
id-prefisso: bio-
---

### Q
@id: 001
Che cos'è il **mitocondrio**?
### A
L'organello che produce ATP con la respirazione cellulare.

---

### QUIZ
@id: 002
Quale organello contiene il DNA?
- [ ] Ribosoma
- [x] Nucleo
- [ ] Lisosoma
### SPIEGAZIONE
Il nucleo custodisce quasi tutto il DNA della cellula eucariote.
```

### Intestazione del file (facoltativa)

Tra due righe `---` all'inizio del file:

| Chiave | Significato |
|---|---|
| `mazzo:` | Mazzo di tutte le carte del file. I mazzi mancanti si creano da soli: `Medicina::Anatomia::Cuore` crea tre livelli. |
| `tag:` | Tag aggiunti a ogni carta: `[a, b]` oppure `a, b` oppure `a b`. Tag gerarchici con `::` (`storia::roma`). |
| `fonte:` | Fonte/riferimento predefinito delle carte. |
| `id-prefisso:` | Testo messo davanti a ogni `@id` del file (comodo per non ripetere `bio-` ogni volta). |

Se il file non indica il mazzo e le carte nemmeno, il mazzo è il **nome del file** (`Storia - Roma.md` → `Storia::Roma`; ` - ` diventa `::`).

### Metadati della carta

Righe `@chiave: valore` **subito dopo** il titolo della carta:

| Riga | Significato |
|---|---|
| `@id: roma-001` | Identificativo stabile. Reimportando una carta con lo stesso id l'app la **aggiorna** mantenendo i progressi di studio. Se un id è ripetuto nello stesso import viene segnalato come errore. |
| `@mazzo: Storia::Grecia` | Mazzo di questa sola carta (sostituisce quello del file). |
| `@tag: difficile, date` | Tag in più per questa carta (si sommano a quelli del file). |
| `@fonte: Wikipedia` | Fonte di questa carta. |
| `@ordine: fisso` | Solo quiz: le opzioni restano nell'ordine scritto invece di essere rimescolate (utile con «Tutte le precedenti»). |

### Sezioni della carta

Dopo il testo principale, altre righe `###` aggiungono parti alla carta:

| Sezione | Uso |
|---|---|
| `### A` (o `R`, `RISPOSTA`, `RETRO`) | Retro / risposta. |
| `### SPIEGAZIONE` | Spiegazione mostrata dopo la risposta (quiz e vero/falso). |
| `### EXTRA` | Testo in più sul retro (cloze, risposta scritta). |
| `### NOTE` | Note personali, visibili solo sul retro. |
| `### FONTE` | Fonte su più righe (alternativa a `@fonte:`). |
| `### OPZIONI` | Solo quiz: elenco delle opzioni in una sezione a parte (di solito non serve). |

Una riga `---` da sola tra due carte è un separatore e viene ignorata.

## Un esempio per ogni tipo di carta

### Fronte/retro — `### Q`

```md
### Q
@id: geo-001
Qual è la capitale dell'**Australia**?
### A
Canberra.
```

### Fronte/retro + inversa — `### QR`

Genera due carte: domanda → risposta e risposta → domanda.

```md
### QR
@id: en-001
casa
### A
house
```

### Quiz a una risposta — `### QUIZ`

Le opzioni sono l'elenco `- [ ]` / `- [x]` alla fine del testo (da 2 a 8). Se più di un'opzione ha `[x]` la carta diventa automaticamente un quiz a risposta multipla. Le opzioni possono contenere formule e immagini; un'opzione può continuare su più righe se le righe seguenti sono rientrate.

```md
### QUIZ
@id: mat-001
Quanto vale $\int_0^1 x\,dx$?
- [ ] $1$
- [x] $\frac{1}{2}$
- [ ] $2$
- [ ] $0$
### SPIEGAZIONE
$\int_0^1 x\,dx = \left[\frac{x^2}{2}\right]_0^1 = \frac12$.
```

### Quiz a risposta multipla — `### QUIZ MULTIPLA`

```md
### QUIZ MULTIPLA
@id: chim-001
Quali sono gas nobili?
- [x] Elio
- [ ] Azoto
- [x] Neon
- [x] Argon
### SPIEGAZIONE
Azoto ($\ce{N2}$) non è un gas nobile.
```

### Quiz con ordine fisso

```md
### QUIZ
@id: bio-010
@ordine: fisso
Quali organelli hanno una doppia membrana?
- [ ] Nucleo
- [ ] Mitocondrio
- [ ] Cloroplasto
- [x] Tutte le precedenti
```

### Vero/Falso — `### VERO` oppure `### FALSO`

Il titolo dice se l'affermazione è vera o falsa.

```md
### VERO
@id: fis-001
La velocità della luce nel vuoto è circa $3 \times 10^8$ m/s.

---

### FALSO
@id: fis-002
Il suono si propaga nel vuoto.
### SPIEGAZIONE
Il suono ha bisogno di un mezzo materiale.
```

In alternativa: `### VF` con una sezione `### RISPOSTA` che contiene `vero` o `falso`.

### Cloze (completamento) — `### CLOZE`

Ogni numero di lacuna diventa una carta. Sintassi completa nella parte 1, §6 bis.

```md
### CLOZE
@id: roma-010
Roma fu fondata nel {{c1::753 a.C.}} da {{c2::Romolo::un gemello}}.
### EXTRA
Data tradizionale: 21 aprile.
```

### Risposta scritta — `### SCRITTA`

Chi studia digita la risposta; l'app mostra le differenze.

```md
### SCRITTA
@id: de-001
Come si dice «grazie» in tedesco?
### A
Danke
### EXTRA
Più formale: *Danke schön*.
```

### Carta con immagine, grafico e note

````md
### Q
@id: an-cuore-001
@mazzo: Medicina::Anatomia::Cuore
@tag: immagini
Indica le **camere del cuore**.

![](img/cuore.png){width=50%}
### A
Atri destro e sinistro, ventricoli destro e sinistro.

```plot
y = sin(x)
x: -2pi, 2pi
```
### NOTE
Ripassare anche le valvole.
### FONTE
Netter, tavola 214
````

## Titoli dentro le carte

Le righe che iniziano con `###` (tre cancelletti) **separano le carte**: dentro il testo di una carta usa `#` o `##` per i titoli. I `###` dentro i blocchi di codice (```` ``` ````) sono ignorati.

## Immagini e audio nei file

- Percorsi relativi al file `.md`: `![](cuore.png)`, `![](img/cuore.png)`, `![](../comuni/logo.svg)`. Se il percorso non torna, l'app cerca un file con lo stesso nome altrove nella cartella o nello zip.
- Formati: PNG, JPG, WebP, GIF, SVG; audio MP3, M4A, OGG, WAV; video MP4, WebM.
- Le immagini pesanti vengono compresse automaticamente. Un file citato ma non trovato è segnalato nel riepilogo (la carta viene importata lo stesso).
- Importando dal browser, seleziona o trascina il `.md` **insieme** alle immagini, oppure metti tutto in un `.zip`.

## Reimportare: aggiornamenti e duplicati

| Situazione | Cosa succede |
|---|---|
| Carta con `@id` nuovo | Creata. |
| Carta con `@id` già importato e testo cambiato | **Aggiornata**: testo, tag, mazzo, opzioni. I progressi di studio restano. |
| Carta con `@id` già importato e testo identico | Saltata («invariata»). |
| Carta senza `@id`, identica a una già importata | Saltata («già presente»). |
| Carta senza `@id` modificata | Creata come nuova carta (senza id l'app non può sapere quale aggiornare). |

Per questo è importante dare un `@id` a ogni carta generata. Gli id valgono per tutta la collezione: due file diversi non devono usare lo stesso id.

La cartella di import ricorda quali file ha già letto (nome, data di modifica e dimensione): «Sincronizza» legge solo i file nuovi o modificati. Togliere un file dalla cartella **non** elimina le carte.

## Altri formati

- **Mazzi Anki** (`.apkg`, `.colpkg`, anche dalle versioni recenti di Anki): mazzi, sottomazzi, tag, immagini, audio, bandierine, sospensioni, programmazione e cronologia delle risposte. L'HTML delle carte diventa Markdown; formule `\(...\)` e `\[...\]` diventano `$...$` e `$$...$$`. Reimportare lo stesso mazzo aggiorna le note senza duplicarle.
- **CSV/TSV**: una carta per riga. Dopo aver scelto il file indichi cosa contiene ogni colonna: Fronte, Retro, Extra, Tag, Mazzo, Id o Ignora. Le righe con `{{c1::…}}` diventano carte cloze. Sono riconosciute le intestazioni `#separator:` / `#html:` delle esportazioni di Anki.

## Esportazione

Dalla pagina *Importa ed esporta* (o dal menu «…» di un mazzo → Esporta):

- **Formato dell'app (.zip)**: un `.md` per mazzo in questo formato (con `@id` su ogni carta) più le immagini. Reimportandolo si ritrova tutto; si può modificare con qualunque editor.
- **Anki (.apkg)**: per AnkiDroid/Anki, con progressi, cronologia e immagini. I quiz e i vero/falso diventano carte fronte/retro (Anki non ha questi tipi); le formule diventano `\(...\)`.
- **Collezione completa (.zip)**: tutti i mazzi in `.md`, tutte le immagini e `collezione.json`, una copia esatta di ogni dato (carte, progressi, cronologia, opzioni, modelli).

---

# PARTE 3 — RICERCA DELLE CARTE

La stessa sintassi vale nella pagina **Cerca** e nei **mazzi filtrati**.

| Scrivi | Trova |
|---|---|
| `roma impero` | carte che contengono entrambe le parole (testo, formule, note, fonte) |
| `"primo re"` | la frase esatta |
| `roma OR atene` | l'una o l'altra |
| `-tag:esame` | esclude (il `-` va davanti a qualsiasi termine) |
| `(roma OR atene) tag:esame` | le parentesi raggruppano |
| `capital*` | `*` sostituisce qualsiasi testo |
| `mazzo:Storia` | il mazzo e i suoi sottomazzi (`mazzo:"Storia::Roma antica"` con gli spazi) |
| `tag:storia` | il tag e i suoi sotto-tag (`storia::roma`); `tag:nessuno` = senza tag |
| `tipo:quiz` | base, inversa, quiz, scelta, multipla, vf, cloze, scritta |
| `stato:nuova` | nuova, apprendimento, ripasso, giovane, matura, scaduta, sospesa, sepolta, sanguisuga, filtrata |
| `bandiera:rossa` | 1–7 o colore (rossa, arancione, verde, blu, rosa, turchese, viola); `bandiera:0` = nessuna |
| `sbagliate:7` | sbagliate almeno una volta negli ultimi 7 giorni |
| `ripassate:3` | ripassate negli ultimi 3 giorni |
| `aggiunte:7` / `modificate:7` | create / modificate negli ultimi 7 giorni |
| `scadenza:0` | da ripassare entro oggi (`scadenza:3` entro 3 giorni) |
| `errori:>3` | sbagliate più di 3 volte in tutto (`>`, `>=`, `<`, `<=`, `=`) |
| `intervallo:>=21` | intervallo di almeno 21 giorni |

Maiuscole, accenti e segni di formattazione (`**`, `==`…) non contano. Esempio di mazzo filtrato: `sbagliate:7 tag:esame` → tutte le carte sbagliate negli ultimi 7 giorni con il tag esame.
