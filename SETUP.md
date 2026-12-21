# SETUP — passi da fare a mano

Sono le uniche operazioni che l'app non può fare da sola. Tutto è gratuito: nessuna carta di credito, nessun abbonamento.

## A. Sincronizzazione tra computer e telefono (una volta sola)

Le carte e i progressi passano da un tuo repository **privato** su GitHub. Solo tu puoi leggerlo.

1. **Crea un account GitHub** gratuito su <https://github.com/signup> (salta questo passo se ne hai già uno).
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
   - *Repository*: `tuo-nome-utente/flashcard-dati`;
   - *Token*: incolla il token;
   - premi **Collega**. L'app invia subito le tue carte.
5. **Sul telefono**: sul computer premi **Copia codice** (in *Impostazioni → Sincronizzazione*), fai arrivare il codice al telefono (ad esempio in una nota o in un messaggio a te stesso, poi cancellalo) e incollalo nel campo *Repository* dell'app sul telefono. Premi **Collega**.

Da qui in poi basta il pulsante **Sincronizza** (in alto). Con la sincronizzazione automatica attiva l'app si sincronizza anche da sola all'apertura e quando la chiudi.

> Il codice di collegamento e il token danno accesso alle tue carte: non condividerli.

## B. Installazione sul telefono

Questi passi verranno completati quando l'app sarà pubblicata online (fase 8), con il link da aprire.
