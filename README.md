# Flashcard — Anki migliorato

App di flashcard con ripetizione spaziata, carte in Markdown/LaTeX, grafici da codice e sincronizzazione gratuita. È un'app web installabile (PWA): funziona da browser su computer e si installa sulla Home del telefono, anche offline.

Documenti del progetto:
- `PRD.md` — cosa deve fare l'app (requisiti)
- `PIANO.md` — fasi di lavoro e avanzamento (scrivi "continua" a Claude Code per riprendere)
- `DECISIONI.md` — scelte tecniche e motivazioni
- `FORMATO_CARTE.md` — come si scrivono le carte (Markdown, LaTeX, immagini, grafici)
- `SETUP.md` — installazione su computer e telefono, sincronizzazione (passi a mano)

**App online:** <https://engicaxx.github.io/flashcard/> — pubblicata da GitHub Actions (`.github/workflows/deploy.yml`) a ogni push sul ramo `main`, solo se i test passano.

## Comandi

```
npm install        # installa le dipendenze (una volta)
npm run dev        # app in sviluppo su http://localhost:5173
npm run build      # versione pubblicabile in dist/
npm run preview    # prova la versione pubblicabile (con offline) su http://localhost:4173
npm test           # test automatici
```

## Struttura del codice

```
src/
  main.tsx              avvio: tema, database, montaggio React
  App.tsx               provider e rotte (HashRouter: #/mazzo/:id, #/impostazioni…)
  db/
    types.ts            tipi dei record (mazzi, note, carte, cronologia, media, preset)
    db.ts               database IndexedDB (Dexie), preset predefinito, impostazioni chiave/valore
    hlc.ts              id casuali e orologio ibrido per la sincronizzazione
  lib/                  logica senza interfaccia (testabile)
    deckTree.ts         albero dei mazzi: costruzione, percorsi "A::B", spostamenti validi
    decks.ts            operazioni sui mazzi nel database (crea, sposta, duplica, cestino, annulla)
    counts.ts           contatori nuove/apprendimento/ripasso e giorno di studio
    theme.ts            tema chiaro/scuro/automatico e dimensione testo
    deckStyle.tsx       colori e icone dei mazzi
    media.ts            file multimediali: URL locali, compressione, nomi univoci
    settings.ts         impostazioni di studio del dispositivo (inizio giornata, gesti, promemoria)
    reminder.ts         promemoria giornaliero (notifiche in background dove possibile)
    trash.ts            cestino: elenco, ripristino, eliminazione definitiva dopo 30 giorni
  ui/
    layout/             struttura pagina: barra laterale, barra in basso, pulsante +
    components/         toast con Annulla, dialoghi, menu
    DeckTree.tsx        albero dei mazzi con trascinamento
    deckActions.tsx     azioni condivise sui mazzi (dialoghi crea/rinomina/sposta/modifica/elimina)
    pages/              schermate
  cards/                tipi di carta
    model.ts            tipi, campi, validazione, generazione e riallineamento delle carte di una nota
    cloze.ts            lacune {{c1::…}}
    diff.ts             confronto della risposta scritta
    CardView.tsx        la carta come appare in studio (quiz, vero/falso, cloze, risposta scritta…)
  editor/               editor delle carte
    NoteEditor.tsx      editor completo (bozze, annulla, anteprima, modelli, aggiunta rapida)
    MarkdownField.tsx   campo Markdown con barra strumenti, incolla/trascina immagini, fotocamera, audio
    textEdit.ts         operazioni dei pulsanti (grassetto, elenchi, lacune…)
    parts.tsx           scelta mazzo/tipo, tag, opzioni dei quiz, cronologia annulla/ripristina
    templates.ts        modelli di carta
  study/                studio con ripetizione spaziata
    scheduler.ts        algoritmi FSRS-5 e SM-2 (intervalli, passi, sanguisughe)
    queue.ts            coda del giorno, limiti gerarchici, opzioni ereditate, contatori
    session.ts          sessione: carta successiva, risposta, annulla, carte sorelle
    cardActions.ts      sospendi, seppellisci, bandierine, riprogramma, reimposta
    StudyPage.tsx       schermata di studio (#/studia/:id, ?modo=veloce|esame)
    CardStage.tsx       carta al centro: giro, gesti di scorrimento
    ExtraModes.tsx      ripasso veloce e modalità esame
    Summary.tsx         riepilogo di fine sessione
    DeckOptions.tsx     dialogo delle opzioni di studio dei mazzi
  io/                   importazione ed esportazione
    mdFormat.ts         formato nativo dei file .md (lettura e scrittura)
    importer.ts         piano di import (crea/aggiorna/salta) e applicazione con immagini
    files.ts            pacchetti di file (.md, .zip, cartelle), cartella di import, download
    folderImport.ts     import dalla cartella scelta (usato anche da «Sincronizza»)
    anki.ts             lettura .apkg/.colpkg (schema 11 e 18) e scrittura .apkg
    csv.ts              CSV/TSV con mappatura delle colonne
    exporter.ts         export .zip (md + immagini), .apkg, collezione completa
    ImportPage.tsx      pagina Importa ed esporta (#/importa): anteprima, riepilogo, export
  sync/                 sincronizzazione e backup
    engine.ts           motore: pacchetti di modifiche, unione per record, conflitti, compattazione
    remote.ts           interfaccia del magazzino remoto (+ versione in memoria per i test)
    github.ts           magazzino su repository GitHub privato (API Git Data)
    service.ts          configurazione, stato del pulsante Sincronizza, sync automatica
    backup.ts           backup giornalieri locali e ripristino
    SyncSettings.tsx    impostazioni: collegamento, versioni scartate, backup
  render/               resa del contenuto delle carte
    markdown.ts         Markdown → HTML sicuro (DOMPurify, slot fidati per formule e grafici)
    math.ts             formule LaTeX (KaTeX)
    expr.ts             parser sicuro di espressioni matematiche
    plot.ts chart.ts geo.ts  grafici di funzioni, di dati, figure geometriche (SVG)
    mermaid.ts          diagrammi (caricati su richiesta)
    RichContent.tsx     componente che mostra una carta (media dal DB, diagrammi, zoom)
    Lightbox.tsx        zoom a schermo intero
    examples.ts         esempi della guida integrata
  browse/               pagina Cerca e mazzi filtrati
    search.ts           linguaggio di ricerca, filtri e ordinamento delle carte
    bulk.ts             azioni in blocco: tag, cestino, trova e sostituisci, duplicati
    filtered.ts         mazzi filtrati: crea, ricostruisci, svuota
    BrowsePage.tsx      pagina Cerca (#/cerca): tabella, selezione multipla, dialoghi
    Duplicates.tsx      carte duplicate
    FilteredDialog.tsx  dialogo del mazzo filtrato
  stats/                statistiche
    stats.ts            calcoli (previsione, ripassi, ritenzione, serie, attività, carte difficili)
    charts.tsx          grafici SVG con suggerimenti e vista tabella
    StatsPage.tsx       pagina Statistiche (#/statistiche)
  styles/global.css     variabili di design e componenti base
tests/                  test Vitest (IndexedDB simulato con fake-indexeddb)
esempi/import/          file .md di esempio (con immagine) da importare per provare
public/                 icone e logo dell'app; reminder-sw.js (promemoria nel service worker)
```

Principio: **local-first**. Tutti i dati stanno nel database del dispositivo; ogni record ha `updatedAt` (HLC) e `deletedAt` (cestino) così la sincronizzazione può unire le modifiche fatte su più dispositivi.
