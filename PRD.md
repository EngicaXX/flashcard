# PRD – App di flashcard (Anki migliorato)

21 dic 2026 · @Engica

## Visione e obiettivi

L'app è un sostituto personale di AnkiDroid/AnkiWeb: stesse funzioni di studio con ripetizione spaziata, ma carte molto più belle e facili da scrivere, e un flusso in cui le carte generate dal computer (anche da Claude Code) arrivano sul telefono con un tocco su "Sincronizza".

### Obiettivi principali
- Scrivere carte ricche in modo semplice: Markdown, LaTeX, immagini ridimensionabili a piacere.
- Più tipi di carta: fronte/retro, quiz a scelta multipla e altri (vedi Tipi di carta).
- Mazzi e sottomazzi illimitati, come in Anki.
- Stessa app sul web (computer) e sul telefono, con gli stessi dati.
- Importare carte da file o da una cartella sul computer, con un formato pensato per essere generato da Claude Code.
- Un'interfaccia moderna, curata e piacevole da usare ogni giorno.
- Costo di esercizio zero.

### Utente
Un solo utente (il proprietario), che studia soprattutto dal telefono e crea o importa carte soprattutto dal computer.

### Come usare questo documento
Questo PRD descrive cosa deve fare l'app, non come costruirla. Claude Code sceglie in autonomia tecnologie, architettura e servizi, rispettando i vincoli della sezione successiva. Dove il documento non specifica, Claude Code decide con buon senso e annota la scelta in un file DECISIONI.md. Lo sviluppo deve procedere senza richiedere interventi manuali, salvo i passi elencati in Vincoli.

## Vincoli

**Costo zero.** Nessun servizio a pagamento, nessuna carta di credito richiesta, nessun account sviluppatore a pagamento (ad esempio niente Google Play Console da 25 $ o Apple Developer da 99 $/anno). Sono ammessi solo piani gratuiti permanenti, senza scadenza di prova. Se un servizio gratuito ha limiti (spazio, richieste), l'app deve restare ben dentro quei limiti per un uso personale con decine di migliaia di carte e qualche centinaio di MB di immagini.

**Sviluppo autonomo.** Claude Code costruisce tutto: app, sito, sincronizzazione, test. L'utente non scrive codice. Gli unici interventi manuali ammessi sono quelli impossibili da automatizzare (creare un account gratuito, incollare una chiave, installare l'app sul telefono). Per questi Claude Code scrive una guida passo passo in italiano, SETUP.md, breve e numerata.

### Piattaforme
- Web: si apre da browser su computer (Windows/macOS/Linux) e funziona anche da browser del telefono.
- Telefono: Android come priorità (l'utente viene da AnkiDroid). Si installa sulla schermata Home e si apre come un'app vera, a schermo intero.
- iPhone: deve funzionare almeno da browser/installazione su Home, senza costi.
- Un'unica base di funzioni su tutte le piattaforme: nessuna funzione esclusiva del web o del telefono, salvo la cartella di import (solo computer).

**Lingua.** Interfaccia in italiano. Il contenuto delle carte può essere in qualsiasi lingua.

## Modalità di lavoro di Claude Code
Claude Code costruisce l'intera app da solo, dall'inizio alla fine: l'utente non scrive codice, non copia e incolla istruzioni e non spiega di nuovo le fasi.
- **Piano iniziale.** All'avvio Claude Code legge questo PRD e scrive PIANO.md, con il lavoro diviso in fasi (es. 1. base e mazzi, 2. editor e tipi di carta, 3. studio, 4. import, 5. sincronizzazione, 6. rifinitura). Ogni fase ha una checklist e un risultato verificabile.
- **Unica interazione tra le fasi.** Finita una fase, Claude Code scrive un riepilogo di poche righe e chiede soltanto: "Fase N completata. Procedo con la fase N+1?". All'utente basta rispondere "sì". Se l'utente ha già detto di procedere senza fermarsi, Claude Code va avanti fino alla fine.
- **Nessun copia-incolla.** Il PRD e PIANO.md restano nella cartella del progetto: Claude Code li rilegge da solo a ogni fase e non chiede mai all'utente di incollare istruzioni, codice o fasi.
- **Ripresa automatica.** PIANO.md tiene traccia di ciò che è fatto e di ciò che manca. Se la sessione si interrompe, in una nuova sessione basta scrivere "continua": Claude Code legge PIANO.md e riparte dal punto giusto.
- **Decide da solo.** Davanti a scelte tecniche o dettagli non specificati, Claude Code non fa domande: sceglie l'opzione più ragionevole e la annota in DECISIONI.md.
- **Verifica da solo.** Prima di chiudere una fase, Claude Code installa ciò che serve, avvia l'app, esegue i test e corregge gli errori. Una fase è completata solo quando funziona.
- **Passi manuali al minimo.** Le uniche cose chieste all'utente sono quelle impossibili da automatizzare (creare un account gratuito, installare l'app sul telefono). Claude Code le raccoglie tutte in SETUP.md, le chiede il più tardi possibile e una volta sola, con istruzioni passo passo in italiano.
- **Rilascio.** Alla fine Claude Code pubblica sito e app sui servizi gratuiti scelti e fornisce all'utente solo il link e i passi di installazione sul telefono.

## Mazzi, sottomazzi e tag
I mazzi formano un albero senza limiti di profondità, come in Anki (es. Medicina::Anatomia::Cuore).
- Creare, rinominare, spostare (trascinando), duplicare ed eliminare mazzi e sottomazzi.
- Studiare un mazzo include tutti i suoi sottomazzi.
- Ogni mazzo mostra a colpo d'occhio: carte nuove, da ripassare oggi, in apprendimento.
- Comprimere ed espandere i rami dell'albero; lo stato resta memorizzato.
- Ogni mazzo può avere descrizione, colore o icona, e un proprio set di opzioni di studio (o ereditare quelle del mazzo padre).
- Spostare carte tra mazzi, singolarmente o in blocco.
- Tag liberi sulle carte, anche gerarchici (storia::roma), usabili in ricerca e in studio filtrato.
- Mazzi filtrati (come in Anki): un mazzo temporaneo creato da una ricerca, es. "tutte le carte sbagliate negli ultimi 7 giorni con tag esame".
- Eliminare un mazzo chiede conferma e permette di annullare per qualche secondo.

## Tipi di carta
Tutti i tipi condividono lo stesso editor ricco (Markdown, LaTeX, immagini) in ogni campo, compresi opzioni dei quiz e spiegazioni.

| Tipo | Come appare in studio | Priorità |
|---|---|---|
| Fronte/retro | Mostra il fronte; tocco per girare e vedere il retro | Obbligatorio |
| Fronte/retro + inversa | Genera due carte: A→B e B→A | Obbligatorio |
| Quiz a scelta multipla (una risposta) | Domanda + opzioni A, B, C, D…; si tocca un'opzione, l'app la segna giusta/sbagliata e mostra la spiegazione | Obbligatorio |
| Quiz a risposta multipla | Come sopra, ma più opzioni corrette da selezionare, poi "Conferma" | Obbligatorio |
| Vero/Falso | Affermazione + due pulsanti | Obbligatorio |
| Cloze (completamento) | Testo con parti nascoste, es. Roma fu fondata nel {{c1::753 a.C.}}; ogni lacuna diventa una carta | Obbligatorio |
| Risposta scritta | Si digita la risposta; l'app la confronta e evidenzia le differenze | Desiderato |

### Regole per i quiz
- Numero di opzioni libero (da 2 a 8).
- Ordine delle opzioni rimescolato a ogni ripasso, con possibilità di bloccarlo per singola carta (utile per "Tutte le precedenti").
- Spiegazione facoltativa mostrata dopo la risposta.
- L'esito del quiz suggerisce automaticamente la valutazione (sbagliata → "Di nuovo"), ma l'utente può cambiarla.

Campi comuni a ogni carta: mazzo, tag, note personali (visibili solo nel retro), fonte/riferimento facoltativo, data di creazione e modifica.

## Editor e formattazione
Le carte si scrivono in Markdown e si vedono già formattate: chi scrive **parola** legge parola in grassetto. Questo è il cuore del miglioramento rispetto ad AnkiDroid/AnkiWeb.

### Markdown supportato (minimo)
- Grassetto, corsivo, barrato, sottolineato, evidenziato.
- Intestazioni #, ##, ###.
- Elenchi puntati, numerati e a più livelli; checklist.
- Tabelle, citazioni, linee di separazione, link.
- Codice in linea e blocchi di codice con colorazione della sintassi.
- Testo colorato e riquadri evidenziati (es. "Attenzione", "Nota") con una sintassi semplice, documentata nella guida.

### LaTeX
- Formule in linea con $...$ e a blocco con $$...$$.
- Supporto ampio: frazioni, matrici, sistemi, simboli, ambienti align, chimica (\ce{H2O}).
- Le formule si vedono identiche su web e telefono, anche offline.
- Un errore di sintassi mostra un messaggio chiaro al posto della formula, senza rompere la carta.

### Immagini
- Inserimento con incolla dagli appunti, trascinamento, scelta da file, fotocamera (telefono).
- Ridimensionamento libero: trascinando gli angoli nell'editor oppure indicando larghezza in pixel o percentuale (es. `![](cuore.png){width=60%}`).
- Allineamento a sinistra, centro, destra; più immagini affiancate.
- Tocco sull'immagine in studio → si apre a schermo intero con zoom.
- Compressione automatica di immagini pesanti, mantenendo una buona qualità.
- Supporto anche a GIF, SVG e audio (registrazione o file) come allegati delle carte.

### Grafici e disegni da codice
Oltre alle immagini, una carta può contenere grafici e disegni scritti come codice nel testo della carta e disegnati dall'app. È una funzione chiave: così Claude Code può generare carte con grafici senza creare file immagine.
- SVG scritto direttamente nella carta, in un blocco svg.
- Grafici di funzioni a partire dall'equazione (es. y = x² − 3 tra −4 e 4): assi, griglia, più funzioni insieme, punti e aree evidenziati.
- Grafici di dati da una piccola tabella di valori: linee, barre, torte, dispersione.
- Diagrammi: diagrammi di flusso, alberi, mappe concettuali, sequenze, linee del tempo (sintassi in stile Mermaid).
- Figure geometriche e scientifiche: triangoli, circonferenze, vettori, piani cartesiani; schemi tipo TikZ dove fattibile.
- Testi ed etichette dentro i grafici possono contenere LaTeX.
- Stesse regole delle immagini: ridimensionabili, allineabili, zoom a schermo intero, leggibili in tema chiaro e scuro.
- Anteprima immediata nell'editor; un errore nel codice mostra un messaggio chiaro senza rompere la carta.
- Funzionano offline e appaiono identici su web e telefono.
- Il codice serve solo a disegnare: nessuno script arbitrario viene eseguito.
- La sintassi di ogni tipo è documentata in FORMATO_CARTE.md, con esempi pronti da copiare.

### Esperienza dell'editor
- Due modalità: scrittura con anteprima affiancata (computer) e anteprima a scorrimento (telefono).
- Barra degli strumenti con pulsanti per grassetto, titolo, formula, immagine, elenco: chi non ricorda la sintassi tocca un pulsante.
- Anteprima "come apparirà in studio" della carta intera, fronte e retro.
- Salvataggio automatico delle bozze; annulla/ripristina.
- Modelli di carta riutilizzabili (es. "Definizione", "Formula + esempio").
- Aggiunta rapida: dopo aver salvato, l'editor resta aperto sullo stesso mazzo per la carta successiva.

## Studio e ripetizione spaziata
Lo studio funziona come in Anki: l'app decide quali carte mostrare oggi in base a quanto bene le ricordi.

### Algoritmo
- Algoritmo moderno di ripetizione spaziata, almeno equivalente a FSRS (quello attuale di Anki), con l'algoritmo classico SM-2 come alternativa nelle opzioni.
- Quattro valutazioni dopo ogni carta: Di nuovo, Difficile, Buono, Facile, con l'intervallo previsto scritto sopra ogni pulsante.
- Opzioni per mazzo: nuove carte al giorno, ripassi massimi al giorno, passi di apprendimento, ritenzione desiderata, ordine di presentazione.
- Funzioni di Anki da mantenere: sospendere, seppellire fino a domani, segnare (bandierine colorate), riprogrammare, reimpostare una carta, "carte sanguisuga" (sbagliate troppe volte) segnalate.

### Sessione di studio
- Schermata pulita, carta al centro, contatore di nuove/apprendimento/ripasso.
- Gesti sul telefono: tocco per girare, scorrimenti configurabili per le valutazioni.
- Scorciatoie da tastiera sul computer (spazio per girare, 1–4 per valutare).
- Annulla l'ultima valutazione.
- Modifica della carta direttamente dalla sessione, senza perderne il punto.
- Studio offline completo sul telefono; i progressi si sincronizzano dopo.
- Fine sessione: riepilogo con carte studiate, tempo, percentuale di risposte corrette.

### Modalità extra
- Studio libero di un mazzo senza influire sulla programmazione ("ripasso veloce").
- Modalità esame: solo quiz, con punteggio finale, su un mazzo o una ricerca.
- Promemoria giornaliero facoltativo sul telefono, se possibile senza costi.

## Importazione e formato per Claude Code
Le carte devono poter nascere fuori dall'app, come semplici file di testo che Claude Code (o l'utente) scrive in una cartella del computer.

### Formato di import nativo
- File .md leggibili e scrivibili a mano, un file può contenere molte carte.
- Il mazzo si indica nell'intestazione del file o per singola carta; i sottomazzi si creano da soli se non esistono.
- Ogni tipo di carta ha una sintassi chiara; le immagini si referenziano con percorsi relativi a file nella stessa cartella.
- Ogni carta può avere un identificativo facoltativo: reimportare un file con lo stesso id aggiorna la carta invece di duplicarla, senza perdere i progressi di studio.
- Claude Code deve documentare il formato in FORMATO_CARTE.md, con un esempio per ogni tipo di carta. Questo file sarà poi dato a Claude Code nelle sessioni future per generare carte.

Esempio indicativo (la sintassi esatta la decide Claude Code):

```
---
mazzo: Storia::Roma antica
tag: [roma, esame]
---

### Q
Chi fu il **primo re** di Roma?
### A
Romolo, secondo la tradizione.

---

### QUIZ
In che anno fu fondata Roma secondo la tradizione?
- [ ] 1900 a.C.
- [ ] 1400 a.C.
- [x] 753 a.C.
- [ ] 509 a.C.
### SPIEGAZIONE
La data tradizionale è il 21 aprile $753$ a.C.
```

### Modi di importare
1. Cartella di import (computer): l'utente sceglie una cartella; l'app importa i file nuovi o modificati quando si preme "Importa" o "Sincronizza". I file già importati vengono riconosciuti e non duplicati.
2. Trascinamento o selezione di file .md, .zip (file + immagini) nell'app web.
3. Mazzi Anki esistenti (.apkg / .colpkg), mantenendo mazzi, tag, immagini e, se possibile, la cronologia di studio.
4. File CSV/TSV con mappatura delle colonne.

Dopo ogni import: riepilogo con carte create, aggiornate, saltate ed errori riga per riga, con anteprima prima di confermare.

Esportazione: ogni mazzo esportabile nel formato nativo (.md + immagini in .zip) e in .apkg per tornare ad Anki. Nessun dato resta "prigioniero" dell'app.

## Sincronizzazione
Un tocco su "Sincronizza" porta su ogni dispositivo le stesse carte, immagini e progressi di studio, senza costi.

### Flusso tipico
1. Claude Code genera un file .md nella cartella di import del computer.
2. L'utente apre l'app web e preme "Sincronizza" (o "Importa"): le carte entrano nei mazzi giusti.
3. Sul telefono l'utente preme "Sincronizza": trova le nuove carte, pronte da studiare.
4. Studia offline; alla sincronizzazione successiva i progressi tornano sul computer.

### Requisiti
- Sincronizzazione manuale con un pulsante sempre visibile, più sincronizzazione automatica facoltativa all'apertura e alla chiusura dell'app.
- Sincronizza tutto: mazzi, carte, immagini/audio, tag, opzioni, cronologia delle risposte.
- Funziona dopo modifiche fatte offline su più dispositivi: le modifiche si uniscono senza perdere dati. In caso di conflitto sulla stessa carta vince la modifica più recente, e la versione scartata resta recuperabile.
- Indicatore chiaro dello stato: ultima sincronizzazione, in corso, errore (con messaggio comprensibile).
- Accesso protetto: solo l'utente può leggere e modificare i propri dati.
- Sincronizzazione veloce: solo le differenze, non l'intera collezione ogni volta.
- Nessuna dipendenza dai server di AnkiWeb.

## Statistiche, ricerca, impostazioni e backup

### Statistiche
- Carte previste nei prossimi giorni, ripassi fatti per giorno, tempo di studio.
- Percentuale di risposte corrette per mazzo e nel tempo; serie di giorni consecutivi.
- Calendario annuale di attività (stile "heatmap").
- Distribuzione delle carte: nuove, in apprendimento, mature, sospese.
- Carte più difficili, con collegamento diretto per modificarle.

### Browser delle carte
- Elenco di tutte le carte con ricerca testuale (anche dentro formule e note) e filtri per mazzo, tag, tipo, stato, data, bandierina.
- Ordinamento per colonne; selezione multipla per spostare, taggare, sospendere, eliminare, reimpostare.
- Ricerca e sostituzione del testo su più carte.
- Rilevamento di carte duplicate.

### Impostazioni
- Tema chiaro, scuro, automatico; dimensione del testo; carattere.
- Ora di inizio del nuovo giorno di studio.
- Opzioni predefinite dei mazzi, gesti, scorciatoie.

### Backup e sicurezza dei dati
- Backup automatici periodici, con ripristino da una data scelta.
- Cestino: carte e mazzi eliminati recuperabili per almeno 30 giorni.
- Esportazione completa della collezione in un unico file.

## Design e UX
L'app deve sembrare un prodotto moderno e curato, non uno strumento tecnico: è la differenza più visibile rispetto ad AnkiDroid.
- Stile pulito e minimale, spazi ariosi, tipografia molto leggibile, angoli arrotondati, animazioni leggere (es. carta che si gira).
- Tema chiaro e scuro curati entrambi; le carte restano leggibili in tutti e due (formule e immagini comprese).
- Schermata principale: elenco dei mazzi con i contatori del giorno e un grande pulsante "Studia".
- Pulsante "+" sempre raggiungibile per aggiungere una carta.
- Layout adattivo: barra laterale con l'albero dei mazzi su computer, navigazione in basso su telefono.
- Azioni principali raggiungibili col pollice sul telefono.
- Ogni azione distruttiva chiede conferma o permette di annullare.
- Stati vuoti utili (es. "Nessuna carta oggi: ottimo lavoro!" con la prossima scadenza).
- Accessibilità di base: contrasto sufficiente, testo ingrandibile, pulsanti abbastanza grandi.
- Breve guida integrata alla sintassi Markdown/LaTeX, apribile dall'editor.

## Requisiti non funzionali

| Area | Requisito |
|---|---|
| Prestazioni | Apertura dell'app in meno di 2 s; passaggio alla carta successiva istantaneo; fluida con 50.000 carte |
| Offline | Studio, creazione e modifica di carte funzionano senza rete sul telefono |
| Affidabilità | Nessuna perdita di dati per chiusure improvvise, batteria scarica o sincronizzazioni interrotte |
| Privacy | Dati accessibili solo all'utente; nessun tracciamento o pubblicità |
| Manutenibilità | Codice ordinato e commentato, facile da modificare in futuro con Claude Code; README.md che spiega la struttura |
| Test | Test automatici per algoritmo di ripasso, import/export, sincronizzazione e resa di Markdown/LaTeX |
| Aggiornamenti | Le nuove versioni arrivano su web e telefono senza reinstallare a mano, se possibile gratis |
| Portabilità | Dati sempre esportabili in formati aperti |

## Ambito, criteri di accettazione e assunzioni

### Fuori ambito (prima versione)
- Più utenti, condivisione di mazzi con altri, mazzi pubblici.
- Pubblicazione su Google Play o App Store.
- Generazione di carte con l'AI dentro l'app (le carte le genera Claude Code dall'esterno, tramite file).
- Componenti aggiuntivi in stile Anki.

### Criteri di accettazione — la prima versione è pronta quando:
- [ ] Da computer creo un mazzo con sottomazzi e una carta fronte/retro con grassetto, titolo, una formula LaTeX e un'immagine ridimensionata al 50%, più un grafico di funzione e un diagramma scritti come codice.
- [ ] Creo un quiz a 4 opzioni e lo studio sul telefono, con l'opzione giusta segnata e la spiegazione.
- [ ] Metto un file .md generato da Claude Code nella cartella di import, premo "Sincronizza" su computer e poi sul telefono, e trovo le carte nel mazzo giusto.
- [ ] Reimporto lo stesso file modificato: le carte si aggiornano senza duplicati e senza perdere i progressi.
- [ ] Studio offline sul telefono; dopo la sincronizzazione i progressi compaiono sul computer.
- [ ] Importo un mazzo .apkg di AnkiDroid con immagini e tag intatti.
- [ ] Le stesse carte appaiono identiche su web e telefono, in tema chiaro e scuro.
- [ ] Nessun servizio richiede pagamenti o carta di credito.
- [ ] SETUP.md, FORMATO_CARTE.md, DECISIONI.md e README.md sono presenti e chiari.

### Assunzioni — scelte fatte in mancanza di indicazioni; da correggere se non vanno bene:
- Un solo utente; Android come telefono principale; interfaccia in italiano.
- Va bene un'app installata dalla schermata Home (non dallo store), purché si comporti come un'app vera e funzioni offline.
- Va bene creare uno o più account gratuiti (es. per l'hosting o la sincronizzazione) seguendo SETUP.md.
- Il formato di import è basato su Markdown; la sintassi definitiva la sceglie Claude Code e la documenta.
