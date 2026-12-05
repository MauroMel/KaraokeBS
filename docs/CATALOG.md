# Catalogo musicale di KaraokeBS

Dalla pagina di prenotazione, **Sfoglia il catalogo delle canzoni** apre una schermata a tutto schermo. Si può cercare per titolo, artista o entrambi, oppure sfogliare per iniziale. La categoria è quella assegnata dalla fonte. La ricerca accetta porzioni di parole, accenti e apostrofi equivalenti, e parole in ordine libero anche su campi diversi. Le corrispondenze esatte precedono le corrispondenze a inizio campo, a inizio parola e interne alla parola. I risultati a pari rilevanza sono ordinati per titolo e artista.

La selezione propone `Titolo – Artista` senza inviare la richiesta. Se la proposta supera il limite del campo, viene usato il titolo, abbreviato a 80 caratteri se necessario. Nome, tonalità ed evento restano nel modulo; il titolo proposto si può modificare. Il payload Firestore usa il campo `songTitle` già letto da console e BackingFLOW. La schermata del catalogo si chiude quando l'evento entra nella vista voto o chiude le prenotazioni.

## Importazione

Da **BackingFLOW → Impostazioni → Gara Karaoke → Catalogo musicale KaraokeBS**, scegli **Importa catalogo CSV**. Controlla il riepilogo, poi premi **Salva catalogo per KaraokeBS** e scegli la cartella `public` o `public/catalog` del progetto. BackingFLOW salva manifest e categorie nel formato letto dalla pagina pubblica. Prima di sostituire un manifest esistente ne conserva una copia nella cartella dati dell'app. Il sito pubblico usa i nuovi file dalla successiva pubblicazione di KaraokeBS.

### Formato CSV e importazione da terminale

Salvare il proprio catalogo come CSV UTF-8. Sono riconosciuti punto e virgola, virgola e tabulazione. I campi con separatori, virgolette o ritorni a capo si possono racchiudere tra virgolette doppie; all'interno, scrivere `""` per una virgoletta letterale.

```csv
Artista;Titolo;Categoria;ID;Versione;Anno;Sanremo;Tag
Laura Pausini;La solitudine;IT;IT000123;;1993;SÌ;
Queen;Somebody to Love;STR;STR000201;;1976;;
"Artista, Gruppo";"Titolo con ""virgolette""";IT;IT000789;Dal vivo;;;
```

Le colonne obbligatorie sono `Artista`, `Titolo` e `Categoria` (`IT` o `STR`, anche `Italiane` o `Straniere`). Le colonne facoltative includono `ID`, `Versione`, `Lingua`, `Anno`, `Genere`, `Decennio`, `Sanremo`, `Anno Sanremo`, `Tag`, `Alias artista`, `Titoli alternativi`, `Duetto` e `ID base`. Per più tag, alias o alternative nello stesso campo usare `|`. Compilare i campi facoltativi solo con dati della fonte. Per Excel è sufficiente esportare il foglio in CSV UTF-8.

```powershell
npm run catalog:import -- "C:\Percorso\Catalogo.csv" --validate
npm run catalog:import -- "C:\Percorso\Catalogo.csv"
npx tsc --noEmit
npm run build:pages
```

Il report indica record elaborati, conteggi per categoria, scarti, duplicati, numero di record con anomalie e dimensioni. Gli errori bloccano la scrittura di default. `--allow-invalid` consente di importare soltanto i record validi dopo aver letto il report. `--out <cartella>` permette di generare un catalogo di prova separato.

Fornire un ID esplicito dalla sorgente per mantenerlo anche quando si correggono titolo, artista o categoria. In sua assenza, l'importatore deriva l'ID da categoria, artista, titolo e versione, indipendentemente dall'ordine delle righe. Le righe duplicate vengono contate e deduplicate; un ID ripetuto con dati diversi viene segnalato. Dare ID o versioni distinti a registrazioni diverse dello stesso artista e titolo.

`npm run catalog:import -- catalog/demo.csv --demo` rigenera i 124 record di esempio. La modalità dimostrativa rifiuta la sovrascrittura di un manifest reale.

## Dati statici e aggiornamenti

Vite copia `public/catalog` nella build. Il manifest contiene versione, schema, data, flag demo e conteggi. L'app lo rivalida a ogni apertura e usa `import.meta.env.BASE_URL` per risolvere i file sotto `/KaraokeBS/catalog/`. I nomi delle categorie dipendono dall'hash del contenuto. L'importatore scrive le categorie prima di sostituire il manifest. Conservare i file precedenti durante la transizione tra versioni se sono ancora referenziati da una build distribuita.

Componente, worker e manifest vengono richiesti solo quando si apre il catalogo. Il worker carica una categoria per volta, conserva in memoria gli indici delle categorie già consultate e li ricostruisce se cambia il relativo file. La cache HTTP può riutilizzare i file immutabili. L'elenco mostra al massimo 40 righe per pagina; il totale rimane visibile. Su errore l'utente può riprovare o tornare alla prenotazione. Catalogo e ricerca non richiedono letture o scritture Firebase.

## Test

`npm run test:catalog` richiede Node.js 22.13 o successivo e copre ricerca, navigazione, validazione, CSV, versionamento e misure con dataset sintetici.

Il test browser usa Firebase Emulator, Java 21 e un'installazione di `@playwright/test`. Impostare `KARAOKE_PLAYWRIGHT_ROOT` sulla cartella che contiene quel `node_modules` e, per usare Edge già installato, `KARAOKE_BROWSER_CHANNEL=msedge`. Il test compila in una cartella temporanea e usa solo il progetto demo e le porte locali della configurazione isolata.

```powershell
firebase emulators:exec --config firebase.isolated-test.json --project demo-karaoke-catalog --only auth,firestore "npm run test:catalog:browser"
```

### Risultati del collaudo

Misure del 5 dicembre 2026 in Edge, con viewport mobile Pixel 7 ed emulazione CPU 4×. Per ogni dimensione è stata caricata una singola categoria sintetica. I tempi dopo la digitazione includono il debounce da 75 ms e l'aggiornamento dell'interfaccia. Il caricamento iniziale usa un server locale e dati intercettati nel test, perciò non misura il download su rete mobile.

| Record | JSON non compresso | Apertura a freddo | Tre ricerche, minimo–massimo |
|---:|---:|---:|---:|
| 10.000 | 0,81 MB | 1.035 ms | 123–150 ms |
| 50.000 | 4,11 MB | 1.041 ms | 142–176 ms |
| 100.000 | 8,23 MB | 1.045 ms | 139–179 ms |

Nel test Node l'indicizzazione di 100.000 record ha richiesto circa 175 ms e le cinque ricerche hanno impiegato al massimo 18 ms. Il test Edge ha confermato il limite di 40 righe renderizzate. I controlli funzionali sono stati eseguiti anche con il profilo iPhone 13 su Chromium; Safari e smartphone fisici da verificare.

## Roadmap

- Raccolte tematiche basate su tag e metadati forniti dalla fonte, eventualmente curate per evento.
- Valutare «Abilita catalogo musicale» per evento quando servirà alla regia. La prima versione offre la consultazione facoltativa negli eventi con prenotazioni aperte.
- Esportazione da BackingFLOW dei soli metadati approvati e associazione a ID stabili. Solo dopo tale associazione sarà possibile mostrare disponibilità, versioni e tonalità delle basi.
- Valutare fuzzy search come complemento alla sottostringa e file di categoria suddivisi se le misure con il catalogo reale su rete mobile lo richiederanno.
