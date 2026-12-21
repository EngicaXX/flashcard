# SETUP — passi da fare a mano

Sono le uniche operazioni che l'app non può fare da sola. Tutto è gratuito: nessuna carta di credito, nessun abbonamento.

**Indirizzo dell'app: <https://engicaxx.github.io/flashcard/>**

## A. Installare l'app

### Sul computer (Chrome o Edge)
1. Apri <https://engicaxx.github.io/flashcard/>.
2. Nella barra dell'indirizzo premi l'icona **Installa** (un monitor con una freccia) e conferma. L'app si apre in una finestra sua e compare tra i programmi.
3. Lasciala aperta un paio di minuti con la connessione attiva la prima volta: scarica ciò che serve per funzionare offline.

### Su Android (Chrome)
1. Apri <https://engicaxx.github.io/flashcard/> in **Chrome**.
2. Tocca il menu **⋮** in alto a destra → **Installa app** (o **Aggiungi a schermata Home** → **Installa**).
3. L'icona *Flashcard* compare sulla Home: da lì si apre a schermo intero, come un'app normale.
4. La prima volta tienila aperta un paio di minuti con la rete: poi funziona anche senza.
5. Facoltativo: in *Impostazioni → Promemoria* attiva il promemoria giornaliero e consenti le notifiche.

### Su iPhone (Safari)
1. Apri <https://engicaxx.github.io/flashcard/> in **Safari**.
2. Tocca **Condividi** (il quadrato con la freccia) → **Aggiungi alla schermata Home** → **Aggiungi**.
3. Apri l'app dall'icona sulla Home e tienila aperta un paio di minuti con la rete la prima volta.

> **I dati restano su ogni dispositivo** finché non colleghi la sincronizzazione (parte B). Non serve reinstallare per gli aggiornamenti: l'app si aggiorna da sola alla riapertura.

## B. Sincronizzazione tra computer e telefono (una volta sola)

Le carte e i progressi passano da un tuo repository **privato** su GitHub. Solo tu puoi leggerlo.

1. **Account GitHub**: hai già l'account `EngicaXX` (quello su cui è pubblicata l'app). Accedi su <https://github.com>.
2. **Crea il repository dei dati** su <https://github.com/new>:
   - *Repository name*: `flashcard-dati` (o un altro nome a tua scelta);
   - scegli **Private**;
   - lascia tutto il resto com'è e premi **Create repository**.
3. **Crea un token** (la "chiave" che permette all'app di scrivere solo in quel repository) su <https://github.com/settings/personal-access-tokens/new>:
   - *Token name*: `Flashcard`;
   - *Expiration*: la durata più lunga disponibile (o *No expiration* se c'è). Quando scade, l'app te lo dice: ne crei uno nuovo e lo incolli al posto del vecchio;
   - *Repository access*: **Only select repositories** → scegli `flashcard-dati`;
   - *Permissions* → *Repository permissions* → **Contents** → **Read and write** (le altre lasciale così);
   - premi **Generate token** e **copia** il testo che inizia con `github_pat_…` (GitHub lo mostra una volta sola).
4. **Sul computer**, nell'app: *Impostazioni → Sincronizzazione*:
   - *Repository*: `EngicaXX/flashcard-dati`;
   - *Token*: incolla il token;
   - premi **Collega**. L'app invia subito le tue carte.
5. **Sul telefono**: sul computer premi **Copia codice** (in *Impostazioni → Sincronizzazione*), fai arrivare il codice al telefono (ad esempio in una nota o in un messaggio a te stesso, poi cancellalo) e incollalo nel campo *Repository* dell'app sul telefono. Premi **Collega**.

Da qui in poi basta il pulsante **Sincronizza** (in alto). Con la sincronizzazione automatica attiva l'app si sincronizza anche da sola all'apertura e quando la chiudi.

> Il codice di collegamento e il token danno accesso alle tue carte: non condividerli.

## C. Usare la cartella di import (computer)

1. Nell'app sul computer: **Importa ed esporta → Scegli la cartella** e scegli la cartella in cui Claude Code scriverà i file `.md` (ad esempio `Documenti\Flashcard-import`). Funziona in Chrome ed Edge.
2. Da lì in poi premi **Sincronizza**: l'app importa i file nuovi o modificati e poi sincronizza con il telefono.
3. Per far generare carte a Claude Code, dagli il file `FORMATO_CARTE.md` (parte 2) e il percorso della cartella.

## Nota sul codice pubblicato

Il codice dell'app è nel repository pubblico <https://github.com/EngicaXX/flashcard> (GitHub Pages gratis richiede un repository pubblico). **Le tue carte non sono lì**: stanno sul dispositivo e nel repository privato `flashcard-dati`. Ogni modifica al codice inviata a quel repository viene provata con i test e pubblicata da sola.
