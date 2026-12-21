# PIANO di lavoro

Questo file tiene traccia di cosa è fatto e cosa manca. In una nuova sessione basta scrivere **"continua"**: Claude Code rilegge questo file, `PRD.md` e `DECISIONI.md` e riparte dalla prima casella non spuntata.

Legenda: `[x]` fatto e verificato · `[ ]` da fare

Stato attuale: **Fase 6 completata — prossima: Fase 7 (browser carte, statistiche, impostazioni)**

---

## Fase 1 — Base, design e mazzi
Risultato verificabile: l'app si apre nel browser (anche come app installabile), ha tema chiaro/scuro, barra laterale su computer e navigazione in basso su telefono; si possono creare, rinominare, spostare trascinando, duplicare, eliminare (con annulla) mazzi e sottomazzi a profondità illimitata, e lo stato dei rami resta memorizzato.

- [x] Progetto Vite + React + TypeScript, struttura cartelle, script `dev`/`build`/`test`
- [x] PWA: manifest, icone, service worker con aggiornamento automatico, funzionamento offline
- [x] Database locale (IndexedDB/Dexie) con schema completo: mazzi, note, carte, cronologia, media, preset opzioni, impostazioni (campi per sync e cestino già presenti)
- [x] Sistema di design: variabili colore, tema chiaro/scuro/automatico, tipografia, componenti base (pulsanti, dialoghi, toast con "Annulla", menu)
- [x] Layout adattivo: barra laterale con albero mazzi (computer), barra in basso (telefono), pulsante "+" sempre raggiungibile
- [x] Albero mazzi: crea, rinomina, sposta (trascinamento + "Sposta in…"), duplica, elimina con conferma e annulla
- [x] Nomi gerarchici `A::B::C` (creazione automatica dei padri)
- [x] Compressione/espansione rami memorizzata
- [x] Descrizione, colore, icona per mazzo
- [x] Contatori nuove / apprendimento / da ripassare (logica pronta, si popolano con le carte)
- [x] Test automatici sulla logica dell'albero dei mazzi
- [x] Verifica nel browser (desktop + mobile, chiaro + scuro)

## Fase 2 — Resa dei contenuti (Markdown, LaTeX, grafici, media)
Risultato verificabile: la pagina "Guida alla formattazione" (Impostazioni → Guida, `#/guida`) mostra correttamente ogni elemento di FORMATO_CARTE.md, in tema chiaro e scuro, offline.

- [x] Markdown completo (grassetto, corsivo, barrato, sottolineato, evidenziato, titoli, elenchi annidati, checklist, tabelle, citazioni, link, separatori)
- [x] Codice con colorazione sintassi
- [x] Testo colorato e riquadri (Nota, Attenzione, Suggerimento…)
- [x] LaTeX con KaTeX (in linea e a blocco, align, matrici, `\ce{}`), errori mostrati in modo chiaro
- [x] Immagini con `{width=…}`, allineamento, immagini affiancate, zoom a schermo intero
- [x] Media locali (immagini, GIF, SVG, audio) salvati nel DB e risolti per nome
- [x] Blocco `svg` sanificato (nessuno script)
- [x] Blocco `plot` (grafici di funzioni: più funzioni, punti, aree, intervallo, griglia)
- [x] Blocco `chart` (linee, barre, torte, dispersione da tabella)
- [x] Blocco `mermaid` (flusso, alberi, sequenze, timeline, mappe mentali) caricato su richiesta
- [x] Blocco `geo` (figure geometriche: punti, segmenti, triangoli, cerchi, vettori, angoli)
- [x] Etichette LaTeX nei grafici; leggibilità in tema scuro
- [x] Test automatici di resa Markdown/LaTeX/grafici

## Fase 3 — Editor e tipi di carta
Risultato verificabile: da computer si crea una carta per ogni tipo con anteprima live; la carta di prova del criterio di accettazione 1 si crea in pochi secondi.

- [x] Modello note/carte: fronte-retro, fronte-retro+inversa, quiz singola, quiz multipla, vero/falso, cloze, risposta scritta
- [x] Editor con barra strumenti, anteprima affiancata (computer) / sotto i campi (telefono)
- [x] Incolla/trascina/scegli immagine, fotocamera, registrazione audio, compressione automatica
- [x] Ridimensionamento immagini con trascinamento
- [x] Anteprima "come in studio" fronte e retro
- [x] Bozze automatiche, annulla/ripristina, aggiunta rapida
- [x] Modelli di carta riutilizzabili
- [x] Tag (anche gerarchici), note personali, fonte
- [x] Guida sintassi integrata
- [x] Test per generazione carte (cloze, inversa)

## Fase 4 — Studio e ripetizione spaziata
Risultato verificabile: si studia un mazzo (con sottomazzi) con FSRS, pulsanti con intervalli, gesti e scorciatoie, annulla, riepilogo finale.

- [x] FSRS (predefinito) e SM-2 (alternativa), opzioni per mazzo con ereditarietà
- [x] Coda giornaliera: limiti nuove/ripassi, passi di apprendimento, ordine, ora di inizio giornata
- [x] Schermata di studio con animazione di giro, contatori
- [x] Quiz singola/multipla, vero/falso, cloze, risposta scritta con differenze evidenziate
- [x] Valutazione suggerita dal quiz, modificabile
- [x] Gesti (tocco, scorrimenti configurabili) e scorciatoie da tastiera
- [x] Annulla ultima valutazione, modifica carta in sessione
- [x] Sospendi, seppellisci, bandierine, riprogramma, reimposta, sanguisughe
- [x] Riepilogo di fine sessione
- [x] Ripasso veloce (senza programmazione) e modalità esame
- [x] Promemoria giornaliero (meglio possibile senza costi)
- [x] Test dell'algoritmo e della coda

## Fase 5 — Import ed export
Risultato verificabile: un file .md di esempio (con immagini) si importa con anteprima e riepilogo; reimportandolo modificato le carte si aggiornano senza perdere progressi; un .apkg si importa con immagini e tag.

- [x] Parser formato nativo .md (tutti i tipi, id, mazzo per file e per carta, tag)
- [x] FORMATO_CARTE.md parte 2: formato dei file di import con esempio per ogni tipo di carta (parte 1 sui contenuti già scritta in fase 2)
- [x] Cartella di import (File System Access API), file nuovi/modificati, nessun duplicato
- [x] Trascina/seleziona .md e .zip
- [x] Import .apkg / .colpkg (mazzi, tag, media, cronologia)
- [x] Import CSV/TSV con mappatura colonne
- [x] Anteprima e riepilogo (create, aggiornate, saltate, errori per riga)
- [x] Export mazzo .zip (md + media), .apkg, collezione completa
- [x] Test import/export

## Fase 6 — Sincronizzazione e backup
Risultato verificabile: due browser diversi (simulano PC e telefono) modificano offline, sincronizzano e convergono senza perdite; conflitto risolto con versione recuperabile.

- [x] Backend gratuito (repository GitHub privato via API) con token personale
- [x] Registro modifiche locale, invio/ricezione solo differenze, media per hash
- [x] Unione con HLC, ultimo-che-scrive-vince per record, versioni scartate conservate
- [x] Pulsante sempre visibile + sync automatica all'apertura/chiusura (facoltativa)
- [x] Stato sync (ultima, in corso, errore comprensibile)
- [x] Import cartella + sync con un solo tocco su computer
- [x] Backup automatici periodici con ripristino per data
- [x] Test di sincronizzazione (convergenza, conflitti, interruzioni)

## Fase 7 — Browser carte, statistiche, impostazioni
- [x] Browser: ricerca (anche formule/note), filtri, ordinamento, selezione multipla, azioni in blocco
- [x] Trova e sostituisci, duplicati
- [x] Mazzi filtrati da ricerca
- [x] Statistiche: previsioni, ripassi/giorno, tempo, % corrette, serie, heatmap, distribuzione, carte difficili
- [x] Impostazioni: tema, dimensione testo, carattere, inizio giornata, opzioni predefinite, gesti, scorciatoie
- [x] Cestino (30 giorni) per carte e mazzi
- [x] Test prestazioni con 50.000 carte

Risultato: pagina Cerca (#/cerca) con linguaggio di ricerca, azioni in blocco, trova e sostituisci, duplicati; mazzi filtrati; Statistiche (#/statistiche); Cestino (#/cestino); scelta del carattere. Con 50.000 carte nel browser: ricerca ~0,15 s (poi ~25 ms), contatori ~30 ms, avvio dello studio ~1 s su un mazzo da 50.000 (0,1 s su un mazzo normale). 140 test.

## Fase 8 — Rifinitura e rilascio
- [x] Rifinitura grafica, stati vuoti, accessibilità (contrasto ≥ 4,5:1 nei due temi, collezione vuota, prossimo ripasso)
- [x] Ridurre il pacchetto JS iniziale: da ~480 KB a ~170 KB gzip (pagine e motore di resa caricati su richiesta)
- [x] README.md, SETUP.md, FORMATO_CARTE.md, DECISIONI.md completi
- [x] Pubblicazione su GitHub Pages con aggiornamenti automatici: <https://engicaxx.github.io/flashcard/>
- [x] Verifica dei criteri di accettazione del PRD (sotto)

Risultato: app online, installabile, offline verificato sul sito pubblicato (pagine, formule, grafici, diagrammi); import del file di esempio e studio provati sul sito pubblicato.

## Criteri di accettazione

| Criterio | Stato |
|---|---|
| Mazzo con sottomazzi; carta con grassetto, titolo, LaTeX, immagine al 50%, grafico di funzione e diagramma | ✅ verificato (fase 3) |
| Quiz a 4 opzioni studiato sul telefono, con opzione giusta e spiegazione | ✅ verificato in vista telefono e sul sito pubblicato; da provare sul tuo telefono |
| File .md nella cartella di import → Sincronizza su computer e telefono → carte nel mazzo giusto | ✅ import da cartella verificato; sincronizzazione verificata con test e GitHub simulato. Da provare dopo SETUP parte B |
| Reimport del file modificato: aggiorna senza duplicati né perdita di progressi | ✅ verificato (fase 5, test) |
| Studio offline sul telefono, progressi sul computer dopo la sincronizzazione | ✅ offline verificato sul sito; unione dei progressi verificata con i test. Da provare sui tuoi dispositivi |
| Mazzo .apkg di AnkiDroid con immagini e tag | ✅ verificato con pacchetti di prova (schema 11 e 18); da provare con un tuo mazzo AnkiDroid |
| Stesse carte identiche su web e telefono, tema chiaro e scuro | ✅ stesso codice e stessi caratteri inclusi; verificato nelle due viste e nei due temi |
| Nessun servizio a pagamento | ✅ solo GitHub gratuito (Pages pubblico + repository privato dei dati) |
| SETUP.md, FORMATO_CARTE.md, DECISIONI.md, README.md presenti e chiari | ✅ |
