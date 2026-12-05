import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseCsv, convertCsv } from '../scripts/importCatalog.mjs';
import { readManifest, readSongs } from '../catalog/catalogFiles.ts';
import { bookingSongLabel } from '../catalog/model.ts';
import { indexCatalog, PAGE_SIZE } from '../catalog/search.ts';

const demoManifest = readManifest(JSON.parse(readFileSync(new URL('../public/catalog/manifest.json', import.meta.url), 'utf8')));
const category = id => readSongs(JSON.parse(readFileSync(new URL(`../public/catalog/${demoManifest.categories[id].file}`, import.meta.url), 'utf8')),
  id, demoManifest.categories[id].count);
const browse = { text: '', mode: 'all', browse: 'title', artist: null, letter: '', page: 0 };
const look = (index, text, mode = 'all') => index({ ...browse, text, mode }).rows.map(row => row.song.title);

test('substring, multi-field search, accents, punctuation and field restriction', () => {
  const it = indexCatalog(category('IT'));
  const international = indexCatalog(category('STR'));
  for (const [query, title] of [
    ['tudine', 'La solitudine'], ['PAUSINI', 'La solitudine'], ['azzurr', "Di sole e d'azzurro"],
    ['giorgia sole', "Di sole e d'azzurro"], ['battisti giardini', 'I giardini di marzo'],
    ['giardini battis', 'I giardini di marzo'], ['non ce', "Laura non c'è"], ['d azzurro', "Di sole e d'azzurro"],
  ]) assert.ok(look(it, query).includes(title), query);
  assert.ok(look(international, 'whitney love').includes('I Will Always Love You'));
  assert.ok(look(international, 'celine').includes('My Heart Will Go On'));
  assert.ok(look(international, 'queen somebody').includes('Somebody to Love'));
  assert.deepEqual(look(it, 'tudine', 'artist'), []);
  assert.deepEqual(look(it, 'pausini', 'title'), []);
  assert.deepEqual(look(it, 'whitney'), []);
});

test('ranking, title and artist navigation preserve homonyms and page counts', () => {
  const mini = ['Preluna', 'Bella luna', 'Lunatica', 'Luna'].map((title, i) => ({ id: String(i), title, artist: 'Z', category: 'IT' }));
  assert.deepEqual(look(indexCatalog(mini), 'luna'), ['Luna', 'Lunatica', 'Bella luna', 'Preluna']);
  const it = indexCatalog(category('IT'));
  const artists = it({ ...browse, browse: 'artist', letter: 'L' });
  const pausini = artists.rows.find(row => row.artist === 'Laura Pausini');
  assert.equal(pausini.count, 4);
  assert.equal(it({ ...browse, browse: 'artist', artist: pausini.artist }).count, 4);
  assert.deepEqual(it({ ...browse, letter: '#' }).rows.map(row => row.song.title), ['50 Special']);
  assert.equal(look(indexCatalog(category('STR')), 'hello', 'title').filter(title => title === 'Hello').length, 2);
  assert.equal(it(browse).rows.length, PAGE_SIZE);
  assert.equal(it({ ...browse, page: 1 }).rows.length, category('IT').length - PAGE_SIZE);
  assert.equal(bookingSongLabel({ title: "L'anno che verrà", artist: 'Lucio Dalla' }), "L'anno che verrà – Lucio Dalla");
  assert.equal(bookingSongLabel({ title: '🎤'.repeat(50), artist: 'A' }).length, 79);
});

test('CSV supports separators, BOM, quoted fields and stable IDs, with explicit version distinctions', () => {
  assert.deepEqual(parseCsv('\uFEFFArtista,Titolo,Categoria\r\n"Uno, Due","Una ""frase""\nnuova",IT\r\n'),
    [['Artista', 'Titolo', 'Categoria'], ['Uno, Due', 'Una "frase"\nnuova', 'IT']]);
  assert.deepEqual(parseCsv('Artista\tTitolo\tCategoria\nA\tB\tSTR')[1], ['A', 'B', 'STR']);
  assert.throws(() => parseCsv('Artista;Titolo;Categoria\n"non chiusa'), /non chiuse/);
  assert.throws(() => convertCsv('Artista;Categoria\nA;IT'), /obbligatorie/);
  const header = 'Artista;Titolo;Categoria;Versione;Anno;Sanremo\n';
  const first = 'Laura Pausini;La solitudine;italiane;;1993;SÌ';
  const alternate = 'Laura Pausini;La solitudine;IT;Dal vivo;;';
  const converted = convertCsv(header + [first, first, alternate, 'A;B;errata;;;'].join('\n'));
  assert.equal(converted.duplicates, 1);
  assert.equal(converted.invalid, 1);
  assert.equal(converted.songs.IT.length, 2);
  assert.equal(converted.songs.IT[0].year, 1993);
  assert.equal(converted.songs.IT[0].sanremo, true);
  assert.notEqual(converted.songs.IT[0].id, converted.songs.IT[1].id);
  assert.equal(convertCsv(header + [alternate, first].join('\n')).songs.IT[1].id, converted.songs.IT[0].id);
});

test('manifest validation and cache-busting file names when data changes', () => {
  assert.throws(() => readManifest({ ...demoManifest, schemaVersion: 2 }), /incompatibile/);
  assert.throws(() => readSongs(category('IT'), 'STR', demoManifest.categories.IT.count), /non è valida/);
  const root = mkdtempSync(join(tmpdir(), 'karaokebs-catalog-test-'));
  const csv = join(root, 'test.csv'), out = join(root, 'catalog');
  const importer = fileURLToPath(new URL('../scripts/importCatalog.mjs', import.meta.url));
  const run = (...args) => execFileSync(process.execPath, [
    importer,
    csv, '--out', out, ...args,
  ], { stdio: 'pipe' });
  writeFileSync(csv, 'Artista;Titolo;Categoria\nQueen;Somebody to Love;STR\n');
  run('--validate');
  assert.throws(() => readFileSync(join(out, 'manifest.json')), { code: 'ENOENT' });
  run();
  const first = readManifest(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')));
  assert.throws(() => run('--demo'));
  writeFileSync(csv, 'Artista;Titolo;Categoria\nQueen;Under Pressure;STR\n');
  run();
  const second = readManifest(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')));
  assert.notEqual(first.version, second.version);
  assert.notEqual(first.categories.STR.file, second.categories.STR.file);
  assert.equal(first.categories.IT.file, second.categories.IT.file);
});

for (const size of [10_000, 50_000, 100_000]) {
  test(`synthetic catalog with ${size} tracks returns bounded and ranked results`, () => {
    const songs = Array.from({ length: size }, (_, i) => ({
      id: String(i), artist: `Artista ${i % 173}`, title: `Titolo ${String(i).padStart(6, '0')} ${i % 3 ? 'Sera' : 'Sole'}`, category: 'IT',
    }));
    const start = performance.now();
    const index = indexCatalog(songs);
    const indexed = performance.now();
    assert.equal(index(browse).count, size);
    const samples = [];
    for (const text of ['tito', 'artista sera', 'sole', '9999', 'nonpresente']) {
      const before = performance.now();
      const result = index({ ...browse, text });
      samples.push(performance.now() - before);
      assert.ok(result.rows.length <= PAGE_SIZE);
      if (text === 'nonpresente') assert.equal(result.count, 0);
    }
    console.log(JSON.stringify({ records: size, indexMs: Math.round(indexed - start),
      queriesMs: samples.map(Math.round), maxQueryMs: Math.round(Math.max(...samples)) }));
  });
}
