import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const clean = (value = '') => value.normalize('NFC').trim().replace(/\s+/gu, ' ');
const headerKey = (value) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
const files = { IT: 'italiane', STR: 'straniere' };

function delimiterOf(csv) {
  const counts = new Map([[';', 0], [',', 0], ['\t', 0]]);
  let quoted = false;
  for (const char of csv.trimStart()) {
    if (char === '"') quoted = !quoted;
    else if (!quoted) {
      if (char === '\n' || char === '\r') break;
      if (counts.has(char)) counts.set(char, counts.get(char) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

export function parseCsv(value) {
  const csv = value.replace(/^\uFEFF/, '');
  const delimiter = delimiterOf(csv);
  const rows = [];
  let row = [], field = '', quoted = false, closedQuote = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (csv[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closedQuote = true; }
    } else if (char === delimiter || char === '\r' || char === '\n') {
      row.push(field);
      field = '';
      closedQuote = false;
      if (char !== delimiter) {
        if (row.some(cell => cell.trim())) rows.push(row);
        row = [];
        if (char === '\r' && csv[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !field.trim() && !closedQuote) {
      field = '';
      quoted = true;
    } else if (char === '"' || (closedQuote && char.trim())) {
      throw new Error(`Virgolette non valide nel record ${rows.length + 1}.`);
    } else if (!closedQuote) field += char;
  }
  if (quoted) throw new Error('Campo CSV con virgolette non chiuse.');
  row.push(field);
  if (row.some(cell => cell.trim())) rows.push(row);
  return rows;
}

const columns = {
  id: ['id', 'idsorgente', 'sourceid'], artist: ['artista', 'artist'], title: ['titolo', 'title'], category: ['categoria', 'category'],
  version: ['versione', 'version'], language: ['lingua', 'language'], year: ['anno', 'year'], genre: ['genere', 'genre'],
  decade: ['decennio', 'decade'], sanremo: ['sanremo'], sanremoYear: ['annosanremo', 'sanremoyear'], tags: ['tag', 'tags'],
  artistAliases: ['aliasartista', 'artistaliases'], alternativeTitles: ['titoli alternativi', 'alternativetitles'],
  duet: ['duetto', 'duet'], backingTrackId: ['idbase', 'backingtrackid'],
};

function parseBoolean(value, name) {
  if (/^(s[iì]|yes|true|1)$/i.test(value)) return true;
  if (/^(no|false|0)$/i.test(value)) return false;
  throw new Error(`${name} deve contenere SÌ o NO.`);
}

export function convertCsv(csv) {
  const [header = [], ...rows] = parseCsv(csv);
  const normalizedHeader = header.map(headerKey);
  const positions = Object.fromEntries(Object.entries(columns).map(([field, aliases]) => {
    const matches = normalizedHeader.flatMap((name, i) => aliases.some(alias => headerKey(alias) === name) ? [i] : []);
    if (matches.length > 1) throw new Error(`Colonna ripetuta: ${field}.`);
    return [field, matches[0] ?? -1];
  }));
  for (const field of ['artist', 'title', 'category']) {
    if (positions[field] === -1) throw new Error('Sono obbligatorie le colonne Artista, Titolo e Categoria.');
  }
  const songs = { IT: [], STR: [] };
  const seen = new Map();
  const anomalies = [];
  let invalid = 0, duplicates = 0;
  for (const [index, row] of rows.entries()) {
    const get = (field) => clean(row[positions[field]]);
    try {
      if (row.length !== header.length) throw new Error('Numero di colonne diverso dall’intestazione.');
      const artist = get('artist'), title = get('title'), raw = get('category').toUpperCase();
      const category = /^(IT|ITALIANA|ITALIANE)$/.test(raw) ? 'IT' : /^(STR|STRANIERA|STRANIERE)$/.test(raw) ? 'STR' : null;
      if (!artist || !title || !category) throw new Error('Artista, titolo o categoria mancante o non valida.');
      const version = get('version');
      const sourceId = get('id');
      const id = sourceId || `${category}-${hash(JSON.stringify([category, artist.toLowerCase(), title.toLowerCase(), version.toLowerCase()])).slice(0, 24)}`;
      if (!/^[\p{L}\p{N}_.:-]{1,120}$/u.test(id)) throw new Error('ID sorgente non valido.');
      const song = { id, artist, title, category };
      for (const field of ['version', 'language', 'genre', 'decade', 'backingTrackId']) {
        if (get(field)) song[field] = get(field);
      }
      for (const field of ['year', 'sanremoYear']) {
        if (!get(field)) continue;
        if (!/^\d{4}$/.test(get(field)) || Number(get(field)) < 1000) throw new Error(`Anno non valido: ${field}.`);
        song[field] = Number(get(field));
      }
      for (const field of ['sanremo', 'duet']) {
        if (get(field)) song[field] = parseBoolean(get(field), field);
      }
      for (const field of ['tags', 'artistAliases', 'alternativeTitles']) {
        if (get(field)) song[field] = [...new Set(get(field).split('|').map(clean).filter(Boolean))].sort();
      }
      const signature = JSON.stringify({ ...song, artist: artist.toLowerCase(), title: title.toLowerCase(), version: version.toLowerCase() });
      if (seen.has(id)) {
        if (seen.get(id) !== signature) throw new Error('ID o identità ripetuta con dati diversi. Usa ID distinti per versioni diverse.');
        duplicates++;
        continue;
      }
      seen.set(id, signature);
      songs[category].push(song);
    } catch (error) {
      invalid++;
      anomalies.push({ record: index + 2, message: error.message });
    }
  }
  return { songs, processed: rows.length, invalid, duplicates, anomalies };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    validate: { type: 'boolean' }, demo: { type: 'boolean' }, 'allow-invalid': { type: 'boolean' },
    out: { type: 'string' },
  } });
  if (positionals.length !== 1) throw new Error('Uso: npm run catalog:import -- sorgente.csv [--validate] [--demo]');
  const output = values.out ? resolve(values.out) : fileURLToPath(new URL('../public/catalog/', import.meta.url));
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(positionals[0]));
  const { songs, ...report } = convertCsv(csv);
  const categories = {}, contents = {};
  for (const category of ['IT', 'STR']) {
    songs[category].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const contentsForCategory = JSON.stringify(songs[category]) + '\n';
    const file = `${files[category]}.${hash(contentsForCategory).slice(0, 16)}.json`;
    categories[category] = { file, count: songs[category].length };
    contents[file] = contentsForCategory;
  }
  const totalSongs = categories.IT.count + categories.STR.count;
  const demo = values.demo === true;
  const manifest = { version: hash(JSON.stringify({ categories, demo })).slice(0, 16),
    updatedAt: new Date().toISOString(), schemaVersion: 1, totalSongs, demo, categories };
  console.log(JSON.stringify({ ...report, italiane: categories.IT.count, straniere: categories.STR.count,
    discarded: report.invalid + report.duplicates,
    bytes: Object.fromEntries(Object.entries({ ...contents, 'manifest.json': JSON.stringify(manifest) }).map(([name, data]) => [name, Buffer.byteLength(data)])) }, null, 2));
  if (report.invalid && !values['allow-invalid']) process.exitCode = 1;
  if (values.validate || process.exitCode) return;
  const manifestPath = join(output, 'manifest.json');
  if (demo) {
    const existing = await readFile(manifestPath, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (existing && JSON.parse(existing).demo !== true) throw new Error('Un catalogo reale è già presente.');
  }
  await mkdir(dirname(manifestPath), { recursive: true });
  for (const [file, data] of Object.entries(contents)) await writeFile(join(output, file), data);
  const temporary = join(output, `.manifest-${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify(manifest) + '\n');
  await rename(temporary, manifestPath);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
