# Stato di KaraokeBS

## Testo definitivo vista chiusa · 5 dicembre 2026

La vista `submit` con prenotazioni chiuse mostra `AZIONE SOSPESA` in grande e, sotto, `Le prenotazioni sono chiuse e al momento non è possibile votare.` in dimensione ridotta. Build da eseguire prima di un eventuale deploy.

## Gerarchia testo vista sospesa · 5 dicembre 2026

Nella vista `submit` con funzioni sospese, `PRENOTAZIONE E VOTI` è ora più piccolo e `SOSPESI` più grande e centrato. Build da eseguire prima di un eventuale deploy.

## Testo vista temporaneamente sospesa · 5 dicembre 2026

La vista `submit` con funzioni temporaneamente chiuse mostra il titolo compatto `PRENOTAZIONE E VOTI` e il testo centrale `SOSPESI`; i pulsanti `VEDI CODA` e `CONDIVIDI` restano invariati. Build da eseguire prima di un eventuale deploy.

## Copyright footer · 5 dicembre 2026

Il footer condiviso dell’applicazione mostra ora `© 2027 Produzione dei BodyAndSoul` in tutte le pagine che usano il layout principale. Build e deploy da eseguire se richiesti.

## Pulsante coda durante timeout prenotazione · 5 dicembre 2026

La pagina `submit` mostra ora `VEDI CODA` anche nella vista normale, quindi resta attivo quando il dispositivo è temporaneamente bloccato dal limite tra prenotazioni (`canSubmit === false`). Il timeout e l’invio restano invariati. Verifica build da eseguire prima di un eventuale deploy.

## Pagina submit con serata chiusa · 5 dicembre 2026

Quando le prenotazioni/votazioni sono chiuse, `SubmitPage` mostra `PRENOTAZIONE/VOTAZIONE CHIUSE`. La vista include sempre `VEDI CODA` prima di `CONDIVIDI`, con la stessa larghezza e dimensione visiva dei pulsanti. Verificati `npx tsc --noEmit` e `npm run build:pages`; resta solo il warning non bloccante di Browserslist. Modifica pronta per il deploy autorizzato dall’utente.

## Pagina coda: prenotazione diretta · 5 dicembre 2026

La pagina pubblica `/queue` non mostra più il QR code. Il riquadro superiore della serata contiene `PRENOTA QUI`, che apre `/submit?eventCode=…` per la stessa serata. Verificati `npx tsc --noEmit` e `npm run build:pages`; il warning Browserslist resta non bloccante. Pubblicato su `origin/KaraokeBS-2.0` con commit `805a771`; il workflow GitHub Pages `47535525947` è terminato con esito positivo e il sito pubblico risponde HTTP 200.

## Importazione da BackingFLOW · 5 dicembre 2026

L'operatore può generare i file statici da Impostazioni → Gara Karaoke, usando un CSV UTF-8 e scegliendo la cartella `public` o `public/catalog` di KaraokeBS. Verificato con il CSV di prova nel selettore Windows e con il lettore web sulle categorie esportate. La pubblicazione resta separata dall'importazione. Procedura nella [guida al catalogo](docs/CATALOG.md).

## Catalogo musicale · 5 dicembre 2026

Prima versione del catalogo sul branch `KaraokeBS-2.0`. Il catalogo dimostrativo contiene 63 brani italiani e 61 stranieri. La fonte del catalogo reale è ancora attesa.

Il QR continua ad aprire `/KaraokeBS/submit?eventCode=…`. Da lì il catalogo usa lo stesso modulo e carica dati statici solo su richiesta. Il contratto `songTitle` e la gestione dell'evento restano compatibili con la console web e BackingFLOW. La compatibilità desktop è stata verificata leggendo i consumer nel codice e confrontando il payload scritto nel test browser. La prenotazione non è stata collaudata nella console desktop con un evento reale.

### File e verifiche

- `pages/SubmitPage.tsx` integra il catalogo, il ritorno al modulo e le regole del flusso. `tailwind.config.js` include il nuovo componente nello scan.
- `catalog/` contiene modello, validazione, worker, ricerca, schermata e CSV dimostrativo. `public/catalog/` contiene il manifest e i due file statici generati. `scripts/importCatalog.mjs` prepara i dati e produce il report. `package.json` espone i comandi.
- `tests/catalog.test.mjs` e `tests/catalog-browser.mjs` coprono ricerca, importatore, navigazione, aggiornamento cache, caricamenti falliti e prestazioni. In Edge sono stati verificati invio manuale e da catalogo, modifica del titolo, focus, ritorno da browser e console amministrativa con Auth e Firestore isolati.
- Superati `npx tsc --noEmit`, `npm run build:pages`, i 7 test catalogo, il test browser e la regressione dell'emulatore con le regole candidate e 100 votanti. La build segnala il warning Browserslist sui dati locali già noto.

La pubblicazione del catalogo passa dal workflow GitHub Pages. Regole e configurazione Firebase di produzione restano invariate. Restano da verificare Safari iOS e Android su dispositivi fisici, la velocità di download su rete mobile e la memoria con il catalogo reale. I dati sintetici sono generati in test e non fanno parte del pacchetto.

Guida all'importazione, misure e roadmap in [docs/CATALOG.md](docs/CATALOG.md).
