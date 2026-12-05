export type Category = 'IT' | 'STR';
export type SearchMode = 'all' | 'artist' | 'title';
export type CatalogSong = {
  id: string;
  artist: string;
  title: string;
  category: Category;
  version?: string;
  language?: string;
  year?: number;
  genre?: string;
  decade?: string;
  sanremo?: boolean;
  sanremoYear?: number;
  tags?: string[];
  artistAliases?: string[];
  alternativeTitles?: string[];
  duet?: boolean;
  backingTrackId?: string;
};

export type CategoryFile = { file: string; count: number };
export type CatalogManifest = {
  version: string;
  updatedAt: string;
  schemaVersion: 1;
  demo: boolean;
  totalSongs: number;
  categories: Record<Category, CategoryFile>;
};

export type CatalogQuery = {
  text: string;
  mode: SearchMode;
  browse: 'artist' | 'title';
  artist: string | null;
  letter: string;
  page: number;
};

export type CatalogRow = { kind: 'song'; song: CatalogSong } | { kind: 'artist'; artist: string; count: number };
export type CatalogResult = { rows: CatalogRow[]; count: number; pages: number; letters: string[]; unit: 'artisti' | 'brani' };

export const bookingSongLabel = (song: CatalogSong) => {
  const full = `${song.title} – ${song.artist}`;
  // Match the existing form and its server-side length limit.
  if (full.length <= 80) return full;
  if (song.title.length <= 80) return song.title;
  return song.title.slice(0, 79).replace(/[\uD800-\uDBFF]$/u, '') + '…';
};
