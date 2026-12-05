import type { CatalogRequest } from './catalog.worker';
import type { CatalogManifest, CatalogResult } from './model';

let worker: Worker | undefined;
let sequence = 0;
type Payload = CatalogManifest | CatalogResult;
const pending = new Map<number, { resolve: (value: Payload) => void; reject: (error: Error) => void }>();

function send(request: CatalogRequest): Promise<Payload> {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL('./catalog.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        const job = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) job?.reject(new Error(data.error));
        else job?.resolve(data.result);
      };
      worker.onerror = () => {
        worker?.terminate();
        worker = undefined;
        for (const job of pending.values()) job.reject(new Error('Impossibile inizializzare il catalogo.'));
        pending.clear();
      };
    }
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, request });
  });
}

export const loadCatalogManifest = () => send({ type: 'manifest' }) as Promise<CatalogManifest>;
export const searchCatalog = (request: Omit<Extract<CatalogRequest, { type: 'search' }>, 'type'>) =>
  send({ type: 'search', ...request }) as Promise<CatalogResult>;
