import type { Category, CatalogManifest, CatalogSong } from './model.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

export function readManifest(value: unknown): CatalogManifest {
  if (!isRecord(value) || value.schemaVersion !== 1) throw new Error('Versione del catalogo incompatibile.');
  if (!isText(value.version) || !isText(value.updatedAt) || !Number.isFinite(Date.parse(value.updatedAt)) ||
      typeof value.demo !== 'boolean' || !isCount(value.totalSongs) || !isRecord(value.categories)) {
    throw new Error('Dati del catalogo non validi.');
  }
  const { IT, STR } = value.categories;
  for (const [category, prefix] of [[IT, 'italiane'], [STR, 'straniere']] as const) {
    if (!isRecord(category) || !isCount(category.count) || typeof category.file !== 'string' ||
        !new RegExp(`^${prefix}\\.[a-f0-9]{16}\\.json$`).test(category.file)) {
      throw new Error('Categoria del catalogo non valida.');
    }
  }
  const manifest = value as unknown as CatalogManifest;
  if (manifest.categories.IT.count + manifest.categories.STR.count !== manifest.totalSongs) {
    throw new Error('Conteggi del catalogo incoerenti.');
  }
  return manifest;
}

export function readSongs(value: unknown, category: Category, count: number): CatalogSong[] {
  if (!Array.isArray(value) || value.length !== count) throw new Error('Elenco delle canzoni non valido.');
  const ids = new Set<string>();
  for (const song of value) {
    if (!isRecord(song) || !isText(song.id) || !isText(song.title) || !isText(song.artist) ||
        song.category !== category || ids.has(song.id) || (song.version !== undefined && !isText(song.version))) {
      throw new Error('Una canzone del catalogo non è valida.');
    }
    ids.add(song.id);
  }
  return value as CatalogSong[];
}
