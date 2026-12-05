import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Plus, Search } from 'lucide-react';
import { loadCatalogManifest, searchCatalog } from './catalogClient';
import { ALPHABET, normalize } from './search';
import type { CatalogManifest, CatalogResult, CatalogSong, Category, SearchMode } from './model';

const button = 'min-h-11 rounded-xl border border-white/20 px-3 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300';
const selected = 'bg-cyan-300 text-black';
const muted = 'bg-black/30 text-cyan-100 hover:border-cyan-300/70';
const field = 'min-h-11 min-w-0 rounded-xl border border-white/20 bg-black/70 px-3 text-base text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300';
const categories = [['IT', 'Italiane'], ['STR', 'Straniere']] as const;
const modes = [['all', 'Tutto'], ['artist', 'Artista'], ['title', 'Titolo']] as const;

export default function SongCatalog({ onClose, onSelect }: { onClose: () => void; onSelect: (song: CatalogSong) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const artistButtons = useRef(new Map<string, HTMLButtonElement>());
  const artistReturn = useRef<{ name: string; page: number; top: number } | null>(null);
  const restoreArtist = useRef(false);
  const focusResults = useRef(false);
  const [category, setCategory] = useState<Category>('IT');
  const [mode, setMode] = useState<SearchMode>('all');
  const [text, setText] = useState('');
  const [browse, setBrowse] = useState<'artist' | 'title'>('artist');
  const [artist, setArtist] = useState<string | null>(null);
  const [letter, setLetter] = useState('');
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [manifest, setManifest] = useState<CatalogManifest | null>(null);
  const [manifestError, setManifestError] = useState('');
  const [view, setView] = useState<{ key: string; data?: CatalogResult; error?: string } | null>(null);
  const searching = normalize(text).length > 0;
  const key = JSON.stringify([manifest?.version, category, text, mode, browse, artist, letter, page, retry]);
  const result = view?.key === key ? view.data : undefined;
  const error = manifestError || (view?.key === key ? view.error : '');
  const busy = !result && !error;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    heading.current?.focus();
    return () => { if (element.open) element.close(); };
  }, []);

  useEffect(() => {
    let active = true;
    loadCatalogManifest().then(data => {
      if (active) setManifest(data);
    }).catch(error => {
      if (active) setManifestError(error.message);
    });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!manifest || manifestError) return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchCatalog({ category, source: manifest.categories[category], query: { text, mode, browse, artist, letter, page } })
        .then(data => { if (active) setView({ key, data }); })
        .catch(error => { if (active) setView({ key, error: error.message }); });
    }, searching ? 75 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [manifest, manifestError, key, category, text, mode, browse, artist, letter, page, searching]);

  useEffect(() => {
    if (!result || !list.current) return;
    const entry = artistReturn.current;
    if (restoreArtist.current && entry) {
      list.current.scrollTop = entry.top;
      artistButtons.current.get(entry.name)?.focus({ preventScroll: true });
      restoreArtist.current = false;
    } else {
      list.current.scrollTop = 0;
      if (focusResults.current) list.current.focus({ preventScroll: true });
    }
    focusResults.current = false;
  }, [result]);

  const resetBrowse = () => {
    setPage(0);
    setLetter('');
    setArtist(null);
    artistReturn.current = null;
    restoreArtist.current = false;
  };
  const returnToArtists = () => {
    restoreArtist.current = true;
    setArtist(null);
    setPage(artistReturn.current?.page ?? 0);
  };
  const goToPage = (next: number) => {
    focusResults.current = true;
    setPage(next);
  };

  return (
    <dialog ref={dialog} aria-labelledby="catalog-heading"
      onCancel={event => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-[var(--bg2)] p-0 text-white backdrop:bg-black">
      <div className="bg-neon-gradient mx-auto flex h-full w-full max-w-3xl flex-col overscroll-contain px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 [@media(max-height:500px)]:overflow-y-auto">
        <div className="shrink-0 space-y-2 pb-2">
          <button type="button" onClick={onClose} className={`${button} ${muted} inline-flex items-center gap-2`}>
            <ArrowLeft size={17} aria-hidden="true" /> Torna alla prenotazione
          </button>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id="catalog-heading" ref={heading} tabIndex={-1} className="text-xl font-black italic text-white sm:text-3xl">Catalogo delle canzoni</h2>
            {manifest?.demo && <span className="text-xs font-bold uppercase text-pink-300">Dimostrativo</span>}
          </div>
          <p className="text-xs text-white/75">La disponibilità della base sarà verificata dall’organizzatore.</p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Categoria">
            {categories.map(([id, label]) => <button key={id} type="button" aria-pressed={category === id}
              onClick={() => { setCategory(id); resetBrowse(); }}
              className={`${button} uppercase ${category === id ? selected : muted}`}>{label}</button>)}
          </div>
          <label className="relative block">
            <span className="sr-only">Cerca artista o canzone</span>
            <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-cyan-200" />
            <input type="search" maxLength={160} value={text}
              onChange={event => { setText(event.target.value); setPage(0); }}
              placeholder="Cerca artista o canzone…" className={`${field} w-full pl-10`} />
          </label>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Modalità di ricerca">
            {modes.map(([id, label]) => <button key={id} type="button" aria-pressed={mode === id}
              onClick={() => { setMode(id); setPage(0); }}
              className={`${button} uppercase ${mode === id ? selected : muted}`}>{label}</button>)}
          </div>
          {!searching && (artist ? (
            <button type="button" onClick={returnToArtists} className={`${button} ${muted} inline-flex max-w-full items-center gap-2 text-left`}>
              <ArrowLeft size={17} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 break-words">Tutti gli artisti · {artist}</span>
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Sfoglia per" value={browse} onChange={event => {
                setBrowse(event.target.value === 'title' ? 'title' : 'artist'); resetBrowse();
              }} className={field}>
                <option value="artist">Per artista</option><option value="title">Per titolo</option>
              </select>
              <select aria-label="Lettera iniziale" value={letter} onChange={event => { setLetter(event.target.value); setPage(0); }}
                className={field}>
                <option value="">Tutte le iniziali</option>
                {ALPHABET.map(initial => <option key={initial} value={initial}
                  disabled={!!result && letter !== initial && !result.letters.includes(initial)}>{initial === '#' ? '# · Numeri e simboli' : initial}</option>)}
              </select>
            </div>
          ))}
          <p role="status" className="min-h-5 text-sm text-cyan-100">
            {busy ? 'Caricamento del catalogo…' : result
              ? `${result.count.toLocaleString('it-IT')} ${result.count === 1 ? (result.unit === 'artisti' ? 'artista' : 'brano') : result.unit}` : ''}
          </p>
        </div>

        <div ref={list} tabIndex={-1} role="region" aria-label="Risultati del catalogo"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 [@media(max-height:500px)]:min-h-28" aria-busy={busy}>
          {error && <div role="alert" className="rounded-xl border border-pink-400/40 bg-black/50 p-4 text-pink-100">
            <p>{error}</p>
            <button type="button" className={`${button} ${muted} mt-2`} onClick={() => {
              setManifest(null); setManifestError(''); setRetry(value => value + 1);
            }}>Riprova</button>
          </div>}
          {result?.count === 0 && <p className="p-3 text-white/80">
            {searching ? 'Nessun risultato. Prova con un altro titolo o artista.'
              : manifest?.totalSongs === 0 ? 'Il catalogo è vuoto.' : 'Nessuna canzone da mostrare con questa selezione.'}
          </p>}
          {result && <ul className="divide-y divide-white/10 rounded-xl border border-white/15 bg-black/40">
            {result.rows.map(row => row.kind === 'artist' ? (
              <li key={row.artist}>
                <button type="button" ref={node => {
                  if (node) artistButtons.current.set(row.artist, node); else artistButtons.current.delete(row.artist);
                }} onClick={() => {
                  artistReturn.current = { name: row.artist, page, top: list.current?.scrollTop ?? 0 };
                  setArtist(row.artist); goToPage(0);
                }} className={`flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left ${muted}`}>
                  <span className="min-w-0 flex-1 break-words font-bold">{row.artist}</span>
                  <span className="shrink-0 text-sm text-white/75">{row.count} {row.count === 1 ? 'brano' : 'brani'}</span>
                  <ChevronRight size={17} aria-hidden="true" className="shrink-0" />
                </button>
              </li>
            ) : (
              <li key={row.song.id}>
                <button type="button" onClick={() => onSelect(row.song)}
                  className={`flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left ${muted}`}>
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block font-bold text-white">{row.song.title}</span>
                    <span className="block text-sm text-cyan-100/80">{row.song.artist}{row.song.version && ` · ${row.song.version}`}</span>
                  </span>
                  <Plus size={19} aria-hidden="true" className="shrink-0 text-pink-300" />
                </button>
              </li>
            ))}
          </ul>}
        </div>
        {result && result.pages > 1 && <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" className={`${button} ${muted} disabled:opacity-40`} disabled={page === 0} onClick={() => goToPage(page - 1)}>Indietro</button>
          <span className="text-center text-xs text-cyan-100">{page + 1} / {result.pages}</span>
          <button type="button" className={`${button} ${muted} disabled:opacity-40`} disabled={page + 1 >= result.pages} onClick={() => goToPage(page + 1)}>Avanti</button>
        </div>}
      </div>
    </dialog>
  );
}
