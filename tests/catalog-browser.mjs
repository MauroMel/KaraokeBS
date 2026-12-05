import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build, preview } from 'vite';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDocs, getFirestore, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

const projectId = process.env.GCLOUD_PROJECT;
assert.equal(projectId, 'demo-karaoke-catalog');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
Object.assign(process.env, {
  VITE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_PROJECT_ID: projectId,
  VITE_FIREBASE_API_KEY: 'emulator-api-key', VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
  VITE_FIREBASE_STORAGE_BUCKET: 'demo-karaoke-catalog.appspot.com',
  VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000', VITE_FIREBASE_APP_ID: 'catalog-test',
  VITE_FIREBASE_AUTH_EMULATOR_URL: 'http://127.0.0.1:19099',
  VITE_FIREBASE_FIRESTORE_HOST: '127.0.0.1', VITE_FIREBASE_FIRESTORE_PORT: '18080',
});

// Reuse an existing Playwright installation, for example the one in BackingFlow.
const require = createRequire(join(resolve(process.env.KARAOKE_PLAYWRIGHT_ROOT ?? '.'), 'package.json'));
const { chromium, devices, expect } = require('@playwright/test');
const app = initializeApp({ projectId, apiKey: 'emulator-api-key' });
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, 'http://127.0.0.1:19099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 18080);
const email = `catalogo-${Date.now()}@test.invalid`, password = 'Test-only-123!';
const organizer = await createUserWithEmailAndPassword(auth, email, password);
const event = doc(db, 'events', 'catalog-test');
await setDoc(event, {
  name: 'Serata catalogo', eventCode: 'CATALOGO', isActive: true, acceptingRequests: true,
  organizerUids: [organizer.user.uid], createdAt: serverTimestamp(), minTimeBetweenRequests: 0,
});

const outDir = await mkdtemp(join(tmpdir(), 'karaokebs-catalog-build-'));
const origin = 'http://127.0.0.1:3197';
let site, browser;
try {
  await build({ mode: 'catalog-test', build: { outDir, emptyOutDir: false }, logLevel: 'error' });
  site = await preview({ mode: 'catalog-test', build: { outDir }, preview: { host: '127.0.0.1', port: 3197, strictPort: true }, logLevel: 'error' });
  browser = await chromium.launch({ channel: process.env.KARAOKE_BROWSER_CHANNEL || undefined });
  const { defaultBrowserType: _, ...phone } = devices['iPhone 13'];
  const context = await browser.newContext(phone);
  await context.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/))/, route => route.abort());
  const catalogDownloads = [], firestoreCalls = [];
  context.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.includes('/catalog/') || /SongCatalog-|catalog\.worker-/.test(url.pathname)) catalogDownloads.push(url.pathname);
    if (url.port === '18080' && (url.pathname.includes('/Write/') || url.pathname.includes(':runQuery'))) firestoreCalls.push(url.pathname);
  });
  const page = await context.newPage();
  const submitUrl = `${origin}/KaraokeBS/submit?eventCode=CATALOGO`;
  await page.goto(submitUrl);
  const dialog = page.getByRole('dialog', { name: 'Catalogo delle canzoni' });
  const open = page.getByRole('button', { name: 'Sfoglia il catalogo delle canzoni' });
  const title = page.getByLabel('Titolo Canzone'), nickname = page.getByLabel("Il tuo Nome d'arte");
  const keyShift = page.getByLabel('Tonalità (Key Shift)');
  await nickname.fill('Cantante di prova');
  await title.fill('Titolo manuale');
  await keyShift.fill('2');
  assert.deepEqual(catalogDownloads, []);

  await open.click();
  await expect(dialog.getByText('Dimostrativo')).toBeVisible();
  const artist = dialog.getByRole('button', { name: 'Laura Pausini 4 brani' });
  await dialog.getByLabel('Lettera iniziale').selectOption('L');
  await artist.click();
  await expect(dialog.getByText('La solitudine', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: /Tutti gli artisti/ }).click();
  await expect(artist).toBeFocused();
  await dialog.getByLabel('Sfoglia per').selectOption('title');
  await dialog.getByLabel('Lettera iniziale').selectOption('#');
  await expect(dialog.getByText('50 Special', { exact: true })).toBeVisible();
  assert.equal(catalogDownloads.filter(url => url.includes('/italiane.')).length, 1);
  assert.equal(catalogDownloads.filter(url => url.includes('/straniere.')).length, 0);

  const search = dialog.getByRole('searchbox');
  const callsBeforeSearch = firestoreCalls.length;
  await search.fill('tudine');
  await search.press('Enter');
  await expect(dialog.getByText('La solitudine', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Artista', exact: true }).click();
  await expect(dialog.getByText(/Nessun risultato/)).toBeVisible();
  await search.fill('PAUSINI');
  await expect(dialog.getByText('La solitudine', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Titolo', exact: true }).click();
  await expect(dialog.getByText(/Nessun risultato/)).toBeVisible();
  await search.fill('non ce');
  await expect(dialog.getByText("Laura non c'è", { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Tutto', exact: true }).click();
  await search.fill('battisti giardini');
  await expect(dialog.getByText('I giardini di marzo', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Straniere', exact: true }).click();
  await search.fill('celine');
  await expect(dialog.getByText('My Heart Will Go On', { exact: true })).toBeVisible();
  await search.fill('queen somebody');
  await expect(dialog.getByText('Somebody to Love', { exact: true })).toBeVisible();
  assert.equal(firestoreCalls.length, callsBeforeSearch);
  assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);

  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(title).toHaveValue('Titolo manuale');
  await expect(nickname).toHaveValue('Cantante di prova');
  await expect(keyShift).toHaveValue('2');
  await open.click();
  await search.fill('tudine');
  await dialog.getByRole('button', { name: 'La solitudine Laura Pausini' }).click();
  await expect(title).toHaveValue('La solitudine – Laura Pausini');
  await expect(title).toBeFocused();
  assert.equal(new URL(page.url()).searchParams.get('eventCode'), 'CATALOGO');
  assert.equal(catalogDownloads.filter(url => url.includes('/italiane.')).length, 1);
  const requests = collection(db, `events/${event.id}/requests`);
  assert.equal((await getDocs(requests)).size, 0);
  await title.fill('La solitudine – versione scelta');
  await page.getByRole('button', { name: 'Invia la canzone' }).click();
  await expect(page).toHaveURL(/\/sent\?/);
  const submitted = (await getDocs(requests)).docs[0].data();
  assert.equal(submitted.songTitle, 'La solitudine – versione scelta');
  assert.equal(submitted.keyShift, 2);
  assert.equal(submitted.nickname, 'Cantante di prova');
  assert.deepEqual(Object.keys(submitted).sort(), ['arrivalOrder', 'createdAt', 'deviceId', 'keyShift', 'nickname',
    'performanceOrder', 'songTitle', 'status', 'voteCount', 'voteTotal']);

  const manual = await context.newPage();
  await manual.goto(submitUrl);
  await manual.getByLabel("Il tuo Nome d'arte").fill('Richiesta manuale');
  await manual.getByLabel('Titolo Canzone').fill('Titolo fuori catalogo');
  await manual.getByRole('button', { name: 'Invia la canzone' }).click();
  await expect(manual).toHaveURL(/\/sent\?/);
  assert.ok((await getDocs(requests)).docs.some(entry => entry.data().songTitle === 'Titolo fuori catalogo'));
  await manual.close();

  const admin = await browser.newContext();
  await admin.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/))/, route => route.abort());
  const adminPage = await admin.newPage();
  await adminPage.goto(`${origin}/KaraokeBS/login`);
  await adminPage.locator('input[type=email]').fill(email);
  await adminPage.locator('input[type=password]').fill(password);
  await adminPage.locator('button[type=submit]').click();
  await adminPage.getByText('Serata catalogo', { exact: true }).first().click();
  await expect(adminPage.getByText('La solitudine – versione scelta', { exact: true })).toBeVisible();
  await admin.close();

  await page.goto(submitUrl);
  await context.route('**/catalog/manifest.json', route => route.fulfill({ contentType: 'application/json', body: '{invalido' }));
  await open.click();
  await expect(dialog.getByRole('alert')).toContainText('non valido');
  await context.unroute('**/catalog/manifest.json');
  await dialog.getByRole('button', { name: 'Riprova' }).click();
  await expect(dialog.getByText('Dimostrativo')).toBeVisible();
  await dialog.getByRole('button', { name: 'Torna alla prenotazione' }).click();

  const updatedFile = 'italiane.0123456789abcdef.json';
  const original = JSON.parse(await readFile(join(outDir, 'catalog', 'manifest.json'), 'utf8'));
  await context.route('**/catalog/manifest.json', route => route.fulfill({ json: {
    ...original, version: 'test-updated', totalSongs: 1 + original.categories.STR.count,
    categories: { ...original.categories, IT: { count: 1, file: updatedFile } },
  } }));
  await context.route(`**/catalog/${updatedFile}`, route => route.fulfill({ status: 404, body: '' }));
  await open.click();
  await expect(dialog.getByRole('alert')).toContainText('non disponibile');
  await context.unroute(`**/catalog/${updatedFile}`);
  await context.route(`**/catalog/${updatedFile}`, route => route.fulfill({ json: [
    { id: 'nuovo', title: 'Brano aggiornato', artist: 'Artista aggiornato', category: 'IT' },
  ] }));
  await dialog.getByRole('button', { name: 'Riprova' }).click();
  await dialog.getByRole('button', { name: 'Artista aggiornato 1 brano' }).click();
  await expect(dialog.getByText('Brano aggiornato', { exact: true })).toBeVisible();
  await updateDoc(event, { acceptingRequests: false });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Votazioni chiuse', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invia la canzone' })).toHaveCount(0);
  assert.equal((await getDocs(requests)).size, 2);
  await context.close();
  await updateDoc(event, { acceptingRequests: true });
  console.log('Flusso mobile verificato in Edge/Chromium con Auth e Firestore isolati.');

  const manifest = JSON.parse(await readFile(join(outDir, 'catalog', 'manifest.json'), 'utf8'));
  for (const size of [10_000, 50_000, 100_000]) {
    const { defaultBrowserType: _android, ...android } = devices['Pixel 7'];
    const stress = await browser.newContext(android);
    await stress.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/))/, route => route.abort());
    const versionedFile = `italiane.${size.toString(16).padStart(16, '0')}.json`;
    const data = JSON.stringify(Array.from({ length: size }, (_, i) => ({
      id: String(i), title: `Titolo ${String(i).padStart(6, '0')} ${i % 3 ? 'Sera' : 'Sole'}`,
      artist: `Artista ${i % 173}`, category: 'IT',
    })));
    await stress.route('**/catalog/manifest.json', route => route.fulfill({ json: {
      ...manifest, version: versionedFile, totalSongs: size + manifest.categories.STR.count,
      categories: { ...manifest.categories, IT: { count: size, file: versionedFile } },
    } }));
    await stress.route(`**/catalog/${versionedFile}`, route => route.fulfill({ contentType: 'application/json', body: data }));
    const mobile = await stress.newPage();
    await (await stress.newCDPSession(mobile)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await mobile.goto(submitUrl);
    const mobileOpen = mobile.getByRole('button', { name: 'Sfoglia il catalogo delle canzoni' });
    await mobileOpen.waitFor();
    const started = performance.now();
    await mobileOpen.click();
    await expect(mobile.getByRole('status')).toHaveText('173 artisti', { timeout: 15_000 });
    const coldOpenMs = Math.round(performance.now() - started);
    const queryMs = [];
    for (const query of ['tito', 'artista sera', 'sole']) {
      const count = query === 'tito' ? size : query === 'sole' ? Math.ceil(size / 3) : size - Math.ceil(size / 3);
      const before = performance.now();
      await mobile.getByRole('searchbox').fill(query);
      await mobile.waitForFunction(label => document.querySelector('dialog [role="status"]')?.textContent === label,
        `${count.toLocaleString('it-IT')} brani`);
      queryMs.push(Math.round(performance.now() - before));
      assert.equal(await mobile.getByRole('dialog').getByRole('listitem').count(), 40);
    }
    console.log(JSON.stringify({ records: size, cpuThrottling: 4, jsonBytes: Buffer.byteLength(data), coldOpenMs, queryMs }));
    await stress.close();
  }
} finally {
  await browser?.close();
  if (site) await new Promise(resolve => site.httpServer.close(resolve));
  await deleteApp(app);
}
