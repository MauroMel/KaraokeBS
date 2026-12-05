import type { CatalogQuery, CatalogResult, CatalogRow, CatalogSong } from './model.ts';

const collator = new Intl.Collator('it', { sensitivity: 'base', numeric: true });
export const PAGE_SIZE = 40;
export const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];

export const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const letterFor = (value: string) => /^[a-z]/.test(value) ? value[0].toUpperCase() : '#';
const normalizedField = (value: string) => {
  const spaced = normalize(value);
  if (!/['’ʼʻ＇]/u.test(value)) return [spaced];
  const joined = normalize(value.replace(/['’ʼʻ＇]/gu, ''));
  return spaced === joined ? [spaced] : [spaced, joined];
};
type IndexedSong = { song: CatalogSong; artist: string[]; title: string[] };
const locationScore = (field: string, token: string) =>
  field === token ? 4 : field.startsWith(token) ? 3 : field.includes(' ' + token) ? 2 : field.includes(token) ? 1 : 0;
const fieldScore = (fields: string[], token: string) => {
  let score = 0;
  for (const field of fields) score = Math.max(score, locationScore(field, token));
  return score;
};
const NO_FIELDS: string[] = [];

function pageOf<T>(entries: T[], page: number, asRow: (entry: T) => CatalogRow, letters: string[], unit: CatalogResult['unit']): CatalogResult {
  const start = page * PAGE_SIZE;
  return { rows: entries.slice(start, start + PAGE_SIZE).map(asRow), count: entries.length,
    pages: Math.ceil(entries.length / PAGE_SIZE), letters, unit };
}

export function indexCatalog(songs: CatalogSong[]) {
  const titles = songs.map(song => ({ song, artist: normalizedField(song.artist), title: normalizedField(song.title) }));
  titles.sort((a, b) => collator.compare(a.song.title, b.song.title) || collator.compare(a.song.artist, b.song.artist)
    || a.song.id.localeCompare(b.song.id));
  const byArtist = new Map<string, IndexedSong[]>();
  const titleLetters = new Map<string, IndexedSong[]>();
  for (const entry of titles) {
    const artist = byArtist.get(entry.song.artist) ?? [];
    if (!artist.length) byArtist.set(entry.song.artist, artist);
    artist.push(entry);
    const letter = letterFor(entry.title[0]);
    const group = titleLetters.get(letter) ?? [];
    if (!group.length) titleLetters.set(letter, group);
    group.push(entry);
  }
  const artists = [...byArtist.keys()].sort(collator.compare);
  const artistLetters = new Map<string, string[]>();
  for (const artist of artists) {
    const letter = letterFor(normalize(artist));
    const group = artistLetters.get(letter) ?? [];
    if (!group.length) artistLetters.set(letter, group);
    group.push(artist);
  }
  const asSong = ({ song }: IndexedSong): CatalogRow => ({ kind: 'song', song });
  const asArtist = (artist: string): CatalogRow => ({ kind: 'artist', artist, count: byArtist.get(artist)!.length });
  let lastSearch = { key: '', entries: [] as IndexedSong[] };

  return ({ text, mode, browse, artist, letter, page }: CatalogQuery): CatalogResult => {
    const needle = normalize(text);
    if (needle) {
      const key = mode + ':' + needle;
      if (key !== lastSearch.key) {
        const terms = [...new Set(needle.split(' '))];
        const exact: IndexedSong[] = [];
        const buckets: IndexedSong[][] = Array.from({ length: 5 }, () => []);
        for (const entry of titles) {
          const title = mode !== 'artist' ? entry.title : NO_FIELDS;
          const name = mode !== 'title' ? entry.artist : NO_FIELDS;
          if (title.includes(needle) || name.includes(needle)) { exact.push(entry); continue; }
          let score = 4;
          for (const token of terms) {
            score = Math.min(score, Math.max(fieldScore(title, token), fieldScore(name, token)));
            if (!score) break;
          }
          if (score) buckets[score].push(entry);
        }
        lastSearch = { key, entries: exact.concat(...buckets.slice(1).reverse()) };
      }
      return pageOf(lastSearch.entries, page, asSong, [], 'brani');
    }
    if (browse === 'artist') {
      if (artist !== null) return pageOf(byArtist.get(artist) ?? [], page, asSong, [], 'brani');
      return pageOf(letter ? artistLetters.get(letter) ?? [] : artists, page, asArtist, [...artistLetters.keys()], 'artisti');
    }
    return pageOf(letter ? titleLetters.get(letter) ?? [] : titles, page, asSong, [...titleLetters.keys()], 'brani');
  };
}
