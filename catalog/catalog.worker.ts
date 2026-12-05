import { readManifest, readSongs } from './catalogFiles';
import { indexCatalog } from './search';
import type { CatalogManifest, CatalogQuery, Category, CategoryFile } from './model';

export type CatalogRequest = { type: 'manifest' } |
  { type: 'search'; category: Category; source: CategoryFile; query: CatalogQuery };

const root = new URL(`${import.meta.env.BASE_URL}catalog/`, self.location.origin);
const indexes = new Map<string, Promise<ReturnType<typeof indexCatalog>>>();
const failedFiles = new Set<string>();
let manifestTask: Promise<CatalogManifest> | undefined;

async function getJson(file: string, cache: RequestCache) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), file === 'manifest.json' ? 12_000 : 45_000);
  try {
    const response = await fetch(new URL(file, root), { cache, signal: controller.signal });
    if (!response.ok) throw new Error('Catalogo temporaneamente non disponibile.');
    try { return await response.json(); } catch { throw new Error('File del catalogo non valido.'); }
  } finally { clearTimeout(timeout); }
}

function getIndex(category: Category, source: CategoryFile) {
  let task = indexes.get(source.file);
  if (!task) {
    task = getJson(source.file, failedFiles.has(source.file) ? 'reload' : 'force-cache')
      .then(data => indexCatalog(readSongs(data, category, source.count)))
      .then(index => { failedFiles.delete(source.file); return index; })
      .catch(error => { failedFiles.add(source.file); indexes.delete(source.file); throw error; });
    indexes.set(source.file, task);
  }
  return task;
}

function getManifest() {
  manifestTask ??= getJson('manifest.json', 'no-cache').then(readManifest).finally(() => { manifestTask = undefined; });
  return manifestTask;
}

self.addEventListener('message', async ({ data }: MessageEvent<{ id: number; request: CatalogRequest }>) => {
  const { id, request } = data;
  try {
    if (request.type === 'manifest') {
      const manifest = await getManifest();
      for (const file of indexes.keys()) {
        if (file !== manifest.categories.IT.file && file !== manifest.categories.STR.file) indexes.delete(file);
      }
      for (const file of failedFiles) {
        if (file !== manifest.categories.IT.file && file !== manifest.categories.STR.file) failedFiles.delete(file);
      }
      self.postMessage({ id, result: manifest });
    } else {
      const index = await getIndex(request.category, request.source);
      self.postMessage({ id, result: index(request.query) });
    }
  } catch (error) {
    const message = error instanceof Error && error.name !== 'AbortError' && error.name !== 'TypeError'
      ? error.message : 'Caricamento non riuscito. Controlla la connessione e riprova.';
    self.postMessage({ id, error: message });
  }
});
