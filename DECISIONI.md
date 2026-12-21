# DECISIONI

Scelte tecniche prese da Claude Code dove il PRD non specificava. Ogni voce: cosa, perché.

## Architettura generale

1. **Un'unica app web installabile (PWA)** per computer, Android e iPhone.
   Perché: costo zero (niente store), stessa base di codice e stesse funzioni ovunque, si installa sulla Home e si apre a schermo intero, funziona offline, gli aggiornamenti arrivano da soli. Un'app nativa Android avrebbe richiesto firma/distribuzione manuale dell'APK senza vantaggi reali.

2. **Local-first**: tutti i dati vivono nel database del dispositivo (IndexedDB) e l'app funziona sempre offline. La rete serve solo a sincronizzare.
   Perché: studio offline completo, apertura istantanea, nessuna perdita di dati se la rete manca.

3. **Stack**: Vite + React + TypeScript; Dexie (IndexedDB); `vite-plugin-pwa` (service worker Workbox); Vitest per i test; icone `lucide-react`; CSS scritto a mano con variabili (niente framework CSS) per avere un design curato e leggero.

## Dati

4. **Modello simile ad Anki: nota → carte.** La *nota* contiene il contenuto (campi, tag, note personali, fonte); le *carte* contengono lo stato di studio e il mazzo. Una nota "fronte/retro + inversa" o una cloze genera più carte.
   Perché: separare contenuto e progressi evita conflitti di sincronizzazione (modifico il testo sul PC mentre studio sul telefono: entrambe le modifiche sopravvivono) e permette di reimportare un file aggiornando il testo senza toccare i progressi.

5. **Mazzi come albero con `parentId`**, profondità illimitata; il nome completo `A::B::C` si calcola dal percorso. Ogni record ha `id` casuale (stabile tra dispositivi), `updatedAt` (orologio ibrido logico per la sync) e `deletedAt` (eliminazione morbida = cestino).

6. **Eliminazione = spostamento nel cestino** (`deletedAt`), recuperabile; la pulizia definitiva avviene dopo 30 giorni.

7. **Opzioni di studio in "preset"** (come Anki): un mazzo può avere il proprio preset o ereditare quello del padre; la radice usa il preset predefinito.

## Sincronizzazione (anticipata qui, realizzata in fase 6)

8. **Backend di sync = un repository privato GitHub, usato tramite le API di GitHub con un token personale.**
   Perché: gratuito per sempre, nessuna carta di credito, nessuna "pausa per inattività" (a differenza di Supabase free), spazio abbondante per centinaia di MB di immagini, accesso protetto (repo privato + token), i dati restano in file aperti (JSON + immagini) sempre recuperabili. Ogni dispositivo scrive solo i propri file di modifiche: niente conflitti a livello di file, unione record per record con "vince la più recente" e versione scartata conservata.
   Alternative scartate: Firebase (lo spazio file ora richiede piano a pagamento), Cloudflare R2 (richiede carta), Supabase (progetto gratuito sospeso dopo 7 giorni di inattività).

9. **Hosting dell'app = GitHub Pages** (gratuito, HTTPS, stesso account). Il codice dell'app è pubblico, i dati restano nel repository privato separato.

## Interfaccia

10. **Navigazione**: su computer barra laterale con albero dei mazzi; su telefono barra in basso (Mazzi, Cerca, Statistiche, Impostazioni) e pulsante "+" fluttuante.
11. **Spostamento mazzi**: trascinamento (mouse e touch, libreria dnd-kit) più voce di menu "Sposta in…" per chi preferisce un elenco.
12. **Annulla**: le azioni distruttive mostrano un avviso in basso con "Annulla" per alcuni secondi, oltre alla conferma iniziale per l'eliminazione dei mazzi.
13. **Font**: Inter (testo interfaccia) e caratteri di sistema come riserva, inclusi nell'app per funzionare offline.

## Resa dei contenuti (fase 2)

14. **Markdown con markdown-it** + plugin (evidenziato `==`, sottolineato `++`, attributi `{width=60%}`, testo colorato `[testo]{.rosso}`, riquadri `::: nota`). Sintassi scelte perché diffuse (Pandoc/Obsidian/Markdown esteso) e quindi note anche a Claude Code.
15. **Sicurezza**: il Markdown non può contenere HTML grezzo; l'output passa da DOMPurify. Formule e grafici sono generati dall'app e inseriti dopo la pulizia ("slot" fidati). Gli SVG scritti a mano sono ripuliti (niente script, eventi, link, immagini esterne).
16. **LaTeX con KaTeX** (+ mhchem per la chimica): veloce, funziona offline, identico su ogni dispositivo. Un errore mostra un riquadro con il messaggio invece della formula. Regola "alla Pandoc" per non confondere i prezzi (`5$`) con formule.
17. **Grafici di funzioni, di dati e geometria disegnati dall'app** con tre mini-linguaggi in italiano (`plot`, `chart`, `geo`) che producono SVG. Le espressioni matematiche sono lette da un parser scritto apposta (nessun `eval`, nessuna libreria che esegue codice). Scelta preferita a librerie esterne (function-plot, Chart.js, JSXGraph) per avere sintassi semplice da generare, resa identica ovunque, tema chiaro/scuro e etichette LaTeX.
18. **Diagrammi con Mermaid**, caricato solo quando una carta lo usa (è grande) e messo in cache dal service worker per l'offline; modalità `strict` (niente script). Palette di colori propria per i due temi.
19. **Immagini nel database locale**, citate per nome nel testo (`![](cuore.png)`), così il testo delle carte resta portabile e i file di import con immagini relative funzionano senza modifiche.
20. **Colorazione del codice con highlight.js** limitata a ~22 linguaggi comuni per contenere il peso dell'app.
21. **Guida integrata = pagina di esempi** (`#/guida`): codice a sinistra, risultato a destra, pulsante Copia. La stessa fonte (`src/render/examples.ts`) servirà all'editor.

## Editor e tipi di carta (fase 3)

22. **Una nota, più carte**: fronte/retro+inversa genera 2 carte, il cloze una carta per numero di lacuna. Modificando la nota le carte si riallineano: quelle che restano conservano i progressi, quelle tolte vanno nel cestino e tornano (con i progressi) se la lacuna viene rimessa.
23. **Cloze con la sintassi di Anki** `{{c1::risposta::indizio}}`, nota a chi viene da Anki e a Claude Code; funziona anche dentro le formule LaTeX. Scorciatoia Ctrl+Maiusc+C come in Anki.
24. **Quiz**: opzioni in Markdown completo (anche formule e immagini), 2–8 opzioni, rimescolate con un seme diverso a ogni ripasso; "Ordine fisso" per singola carta.
25. **Risposta scritta**: confronto carattere per carattere (sottosequenza comune più lunga), ignorando maiuscole e spazi in più, come in Anki.
26. **Editor a testo Markdown con barra strumenti e anteprima dal vivo** invece di un editor visuale (WYSIWYG): il testo resta identico a quello dei file di import e di Claude Code, senza conversioni che possano perdere formattazione. La barra e le scorciatoie evitano di ricordare la sintassi.
27. **Immagini**: compressione automatica in WebP (lato lungo max 1920 px, qualità 0,86) se più pesanti di 350 KB o più grandi di 1920 px; GIF e SVG intatti; file identici salvati una volta sola (impronta SHA-256). Ridimensionamento trascinando il bordo dell'immagine nell'anteprima: aggiorna `{width=…%}` nel testo.
28. **Audio**: registrazione dal microfono con MediaRecorder (WebM/Opus, o M4A su iPhone); fotocamera tramite il selettore di file del telefono.
29. **Bozze in localStorage** (salvate 0,4 s dopo ogni modifica), una per la nuova carta e una per ogni carta in modifica; annulla/ripristina gestito dall'app per tutti i campi insieme (le digitazioni ravvicinate contano come un passo solo).
30. **Modelli di carta** nel database (si sincronizzeranno): quattro predefiniti (Definizione, Formula + esempio, Vocabolo, Quiz a 4 opzioni) più quelli salvati dall'utente.

## Studio e ripetizione spaziata (fase 4)

31. **FSRS-5 scritto nell'app** (formule e 19 pesi predefiniti pubblicati da open-spaced-repetition), senza dipendenze; **SM-2** come alternativa per mazzo. Passi di apprendimento e riapprendimento come in Anki; piccola variazione casuale ("fuzz") degli intervalli lunghi, deterministica per carta, così due dispositivi calcolano lo stesso risultato. L'ottimizzazione dei pesi sulla cronologia personale è rimandata (servono molte risposte; si potrà aggiungere più avanti).
32. **Limiti giornalieri come in Anki (v3)**: ogni carta deve rientrare nel limite del suo mazzo e di tutti quelli sopra fino al mazzo studiato; le risposte già date oggi riducono i limiti; le carte in apprendimento non hanno limiti. Il pulsante "Studia" della schermata principale studia tutti i mazzi insieme.
33. **Opzioni in "set" condivisibili** (come i preset di Anki): un mazzo usa un set proprio o eredita quello del padre (in cima: il set predefinito, modificabile da Impostazioni).
34. **Carte sorelle** (inversa, altre lacune della stessa nota) rimandate a domani dopo averne studiata una, disattivabile.
35. **Annulla**: ripristina la carta com'era, segna la risposta come annullata nella cronologia (non la cancella, così la sincronizzazione la propaga) e rimette le carte sorelle.
36. **Coda in memoria**: la sessione costruisce la coda una volta e la aggiorna dopo ogni risposta, così il passaggio alla carta successiva è istantaneo; ogni risposta è salvata subito nel database (nessuna perdita se l'app si chiude).
37. **Quiz e valutazione**: rispondere al quiz evidenzia il pulsante suggerito (giusta → Buono, sbagliata → Di nuovo); Spazio/Invio conferma il suggerimento, ma ogni pulsante resta disponibile.
38. **Promemoria senza costi**: una notifica a orario esatto richiederebbe un server di push. Si usa la "sincronizzazione periodica in background" (Chrome/Edge su Android con l'app installata): il telefono sveglia l'app qualche volta al giorno e, dopo l'ora scelta, se oggi non hai studiato mostra la notifica. Su iPhone e browser senza questa funzione resta un avviso nella schermata principale.
39. **Ripasso veloce ed esame non toccano la programmazione** né la cronologia.
40. **Impostazioni di studio sul dispositivo** (ora di inizio giornata, gesti, promemoria) in localStorage; le opzioni dei mazzi stanno nel database e si sincronizzeranno.

## Import ed export (fase 5)

41. **Formato nativo `.md` a sezioni `###`**: ogni carta inizia con un titolo di tipo (`### Q`, `### QUIZ`, `### CLOZE`…), seguito da metadati `@chiave: valore` e da sezioni (`### A`, `### SPIEGAZIONE`…). Le opzioni dei quiz sono una checklist `- [ ]`/`- [x]`. È vicino all'esempio del PRD, si legge bene anche senza l'app ed è facile da generare per Claude Code. I titoli `###` sono riservati alla struttura (dentro le carte si usano `#` e `##`).
42. **Aggiornare invece di duplicare**: una carta con `@id` aggiorna la nota con lo stesso id (testo, tag, mazzo) mantenendo carte e progressi; ogni nota importata ricorda un'impronta del testo sorgente, così un file reimportato invariato non cambia nulla e le carte senza id già presenti vengono saltate.
43. **Cartella di import con File System Access API** (Chrome/Edge su computer): l'app ricorda la cartella e la firma (data di modifica + dimensione) di ogni file letto, e legge solo i file nuovi o modificati. «Sincronizza» la controlla per prima cosa. Su browser senza questa funzione si può importare una cartella intera dal selettore di file.
44. **Anki letto direttamente nel browser** con sql.js (SQLite in WebAssembly, caricato solo quando serve) e fzstd per i pacchetti compressi delle versioni recenti: schema 11 (`collection.anki2/anki21`) e schema 18 (`collection.anki21b`). L'HTML diventa Markdown con turndown; formule MathJax → `$…$`; `[sound:…]` → audio. Si importano programmazione (anche FSRS), bandierine, sospensioni e cronologia. Le note Anki hanno id `anki:<guid>` per reimportare senza duplicati.
45. **Export Anki in schema 11** (il formato che ogni versione di Anki/AnkiDroid legge), con quattro tipi di nota (Base, Base+inversa, Cloze, Risposta scritta). Quiz e vero/falso diventano carte Base con le opzioni elencate, perché Anki non ha questi tipi. Contenuto esportato come HTML già convertito dal Markdown, formule come `\(…\)`.
46. **Collezione completa = zip con `.md` + immagini + `collezione.json`**: i `.md` restano leggibili e reimportabili ovunque; il JSON è la copia esatta di ogni record (servirà al ripristino dei backup nella fase 6).
47. **CSV/TSV** con riconoscimento automatico del separatore e delle intestazioni di Anki (`#separator:`), mappatura delle colonne scelta dall'utente (proposta automaticamente dai nomi delle colonne).
48. **Nome del file come mazzo** se il file non lo indica: `Storia - Roma.md` → `Storia::Roma`, simmetrico ai nomi dei file esportati.

## Sincronizzazione e backup (fase 6)

49. **Pacchetti di modifiche in un repository git**: ogni sincronizzazione aggiunge un file compresso (`log/…json.gz`) con i soli record modificati su quel dispositivo, più le immagini nuove (`media/<sha256>`, una volta per contenuto). Così la storia del repository cresce solo delle differenze. Quando i pacchetti superano 60 vengono riassunti in una copia completa (`snapshot/`), che è anche quella che scarica un dispositivo nuovo.
50. **Commit atomici con le API Git Data di GitHub** (blob → tree → commit → aggiornamento del ramo senza «force»): se due dispositivi sincronizzano insieme, il secondo viene rifiutato, rilegge e riprova. Un'interruzione non lascia mai dati a metà; riapplicare un pacchetto già visto non cambia nulla.
51. **Unione per record, vince la modifica più recente** (marca HLC). Se una nota, un mazzo, un set di opzioni o un modello modificati su questo dispositivo perdono contro una modifica più recente (o vincono contro una più vecchia), la versione scartata va in «Versioni scartate» (Impostazioni), da cui si può ripristinare. Le risposte di studio (cronologia) hanno id unici e non entrano mai in conflitto; per lo stato di una carta vince l'ultimo ripasso.
52. **Modifiche locali riconosciute dalla marca temporale**: sono «da inviare» i record con marca di questo dispositivo più recente dell'ultima inviata. Non serve un registro a parte e nessuna modifica può sfuggire (la lettura avviene in un'unica transazione).
53. **Token personale fine-grained** limitato al solo repository dei dati, con permesso «Contents: read and write», salvato solo nel database del dispositivo (mai sincronizzato). Per il secondo dispositivo un «codice di collegamento» (repository + token in una riga) evita di ricopiare due campi.
54. **Sincronizzazione automatica** (disattivabile): all'apertura, quando l'app va in secondo piano se ci sono modifiche, e al ritorno dopo 10 minuti. Il pulsante «Sincronizza» su computer importa prima la cartella di import, poi sincronizza: un tocco solo.
55. **Backup locali giornalieri** nel database del dispositivo (JSON compresso, senza le immagini, che non vengono mai cancellate): ultimi 14 più uno al mese per 6 mesi, più quelli manuali. Il ripristino è una nuova modifica (marche nuove, gli elementi in più vanno nel cestino), quindi si propaga agli altri dispositivi; prima viene salvato un backup dello stato attuale. Si può ripristinare anche da un file «Collezione completa» o da un backup scaricato. La storia del repository GitHub è un'ulteriore copia di sicurezza.
56. **Modelli di carta predefiniti con id e data fissi**, così due dispositivi non li duplicano e un modello eliminato non ricompare.

## Browser delle carte, statistiche, cestino (fase 7)

57. **Linguaggio di ricerca in stile Anki, con parole italiane**: parole in AND, `OR`, `-` per escludere, parentesi, virgolette per le frasi, `*` jolly; maiuscole, accenti e segni di formattazione Markdown non contano. Chiavi: `mazzo:`, `tag:`, `tipo:`, `stato:`, `bandiera:`, `sbagliate:N`, `ripassate:N`, `aggiunte:N`, `modificate:N`, `scadenza:N`, `errori:>N`, `intervallo:>=N` (accettati anche i nomi inglesi di Anki). Una chiave sconosciuta si cerca come testo. Lo stato della ricerca sta nell'indirizzo della pagina, così si può tornare indietro e salvare un segnalibro.
58. **Ricerca in memoria**: l'app legge carte e note una volta e filtra in JavaScript (con 50.000 carte una ricerca richiede decine di millisecondi); il testo normalizzato di ogni nota resta in cache finché la nota non cambia.
59. **Mazzi filtrati come in Anki: le carte sono "prestate"**. La carta passa nel mazzo filtrato e ricorda il suo mazzo d'origine (`originalDeckId`); le opzioni di studio restano quelle del mazzo d'origine. Se «Le risposte aggiornano la programmazione» è attivo, la carta torna a casa appena esce dall'apprendimento; altrimenti si studia in ripasso veloce. «Svuota», l'eliminazione del mazzo filtrato e lo spostamento manuale riportano le carte nel loro mazzo. Un mazzo filtrato non può avere sottomazzi né essere scelto come mazzo di una carta nuova.
60. **Cestino a lotti**: ogni eliminazione ha un identificativo di lotto, così «Ripristina» rimette insieme mazzo, sottomazzi e carte. Dopo 30 giorni (o con «Elimina per sempre») il contenuto viene cancellato ma resta una «lapide» vuota, così l'eliminazione definitiva arriva anche sugli altri dispositivi.
61. **Grafici disegnati in SVG dall'app** (nessuna libreria esterna): ogni grafico ha suggerimento al passaggio/tocco e una vista «Tabella» con i numeri. Palette di colori controllata per il daltonismo, con valori propri per il tema scuro; le settimane del calendario di attività si adattano alla larghezza (sul telefono gli ultimi mesi).
62. **Carattere a scelta** fra quattro opzioni che funzionano offline (Inter incluso nell'app, carattere di sistema, con grazie, arrotondato), salvato sul dispositivo.
63. **Prestazioni con 50.000 carte**: le liste si costruiscono senza ricopiarle; per la coda di studio l'app conta le carte per mazzo con l'indice e, se sono gran parte della collezione, legge la tabella intera (più veloce dell'indice in IndexedDB); le note eliminate si trovano dall'indice del cestino. Un test automatico controlla i tempi di ricerca, contatori, statistiche e duplicati.

## Rifinitura e rilascio (fase 8)

64. **Pagine caricate su richiesta**: all'apertura si scarica solo la schermata principale (~170 KB compressi); le altre pagine e il motore di Markdown/formule arrivano quando servono. Offline non cambia nulla, perché la cache dell'app contiene già tutto.
65. **Cache offline solo con caratteri woff2** (KaTeX include anche copie woff/ttf per browser vecchi): la cache scende da 6,1 a 5,3 MB.
66. **Pubblicazione su GitHub Pages da un repository pubblico** (`EngicaXX/flashcard`): Pages è gratuito solo per i repository pubblici. Il codice non contiene dati né chiavi; le carte stanno nel repository privato separato. GitHub Actions esegue i test e pubblica a ogni push su `main`; l'app installata si aggiorna da sola alla riapertura (service worker con aggiornamento automatico).
67. **Contrasto del testo**: testo secondario e contatori portati ad almeno 4,5:1 in entrambi i temi (controllo automatico su tutte le pagine).
