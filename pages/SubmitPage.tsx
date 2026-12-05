import React, { lazy, Suspense, useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { collection, doc, query, where, getDocs, addDoc, serverTimestamp, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db, ensureAnonymousIdentity } from '../firebase';
import { KaraokeEvent, RequestStatus, KaraokeRace, SongRequest } from '../types';
import { submitRaceVote, defaultRace } from '../race';
import { BookOpen, Music, User, CheckCircle, ChevronLeft, Lock, Share2, Clock } from 'lucide-react';
import { bookingSongLabel, type CatalogSong } from '../catalog/model';

const SongCatalog = lazy(() => import('../catalog/SongCatalog').catch(() => ({
  default: ({ onClose }: { onClose: () => void; onSelect: (song: CatalogSong) => void }) =>
    <p role="alert" className="mt-3 rounded-xl border border-pink-400/40 p-3 text-sm text-pink-100">
      Catalogo temporaneamente non disponibile.{' '}
      <button type="button" className="min-h-11 underline" onClick={onClose}>Continua con la prenotazione manuale</button>
    </p>,
})));

const SubmitPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const eventCode = searchParams.get('eventCode');
  const catalogOpen = searchParams.get('catalogo') === '1';
  const catalogWasOpen = useRef(false);
  const catalogSelection = useRef(false);
  const catalogButton = useRef<HTMLButtonElement>(null);
  const bookingSongInput = useRef<HTMLInputElement>(null);

  const [eventData, setEventData] = useState<KaraokeEvent | null>(null);
  const [loading, setLoading] = useState(true);

  const [nickname, setNickname] = useState('');
  const [songTitle, setSongTitle] = useState('');
  const [keyShift, setKeyShift] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const [inviteBusy, setInviteBusy] = useState(false);
  const [race, setRace] = useState<KaraokeRace>(defaultRace);
  const [raceRequests, setRaceRequests] = useState<SongRequest[]>([]);
  const [selectedVote, setSelectedVote] = useState<number | null>(null);
  const [voteBusy, setVoteBusy] = useState(false);
  const [voteMessage, setVoteMessage] = useState('');
  const [votedRequestId, setVotedRequestId] = useState<string | null>(null);
  const [myVotes, setMyVotes] = useState<Record<string, number>>({});

  // ✅ Rate limiting
  const [deviceId, setDeviceId] = useState<string>('');
  const [lastSubmitTime, setLastSubmitTime] = useState<number | null>(null);
  const [rateLimitError, setRateLimitError] = useState<string>('');
  const [tick, setTick] = useState(0); // ✅ Force re-render ogni secondo

  useEffect(() => {
    setEventData(null);
    setRace(defaultRace);
    setRaceRequests([]);
    setLastSubmitTime(null);
    if (!eventCode) {
      setLoading(false);
      return;
    }
    setLoading(true);

    let cancelled = false;
    let unsubscribeEvent: (() => void) | undefined;
    let unsubscribeRequests: (() => void) | undefined;

    const fetchEvent = async () => {
      try {
        const q = query(
          collection(db, 'events'),
          where('eventCode', '==', eventCode),
          where('isActive', '==', true)
        );

        const querySnapshot = await getDocs(q);

        if (!cancelled && !querySnapshot.empty) {
          const ev = { id: querySnapshot.docs[0].id, ...querySnapshot.docs[0].data() } as KaraokeEvent;
          setEventData(ev);
          void ensureAnonymousIdentity().catch(() => undefined);
          unsubscribeEvent = onSnapshot(doc(db, 'events', ev.id), snapshot => {
            const data = snapshot.data();
            if (!data?.isActive || data.deletedAt) {
              setEventData(null);
              setRace(defaultRace);
              return;
            }
            setEventData(current => current?.acceptingRequests === data.acceptingRequests && current?.name === data.name
              ? current
              : { id: snapshot.id, ...data } as KaraokeEvent);
            setRace((data.race as KaraokeRace | undefined) ?? defaultRace);
          }, error => {
            if (error.code === 'permission-denied') {
              setEventData(null);
              setRace(defaultRace);
            }
          });
          // Non usare orderBy su performanceOrder: Firestore esclude dalla query
          // i documenti storici che non hanno quel campo. Ordiniamo localmente
          // usando prima la scaletta nuova e poi il campo legacy `order`.
          const requestQuery = query(collection(db, `events/${ev.id}/requests`));
          unsubscribeRequests = onSnapshot(requestQuery, snapshot => {
            const requests = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as SongRequest & { order?: number }));
            requests.sort((a, b) => {
              const aOrder = a.performanceOrder ?? a.order ?? a.arrivalOrder ?? 0;
              const bOrder = b.performanceOrder ?? b.order ?? b.arrivalOrder ?? 0;
              return aOrder - bOrder || a.id.localeCompare(b.id);
            });
            setRaceRequests(requests);
          }, () => setRaceRequests([]));

          // ✅ Controlla rate limiting
          checkRateLimit(ev.id);
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    // ✅ Genera/recupera deviceId
    let dId = localStorage.getItem('karaokeDeviceId');
    if (!dId) {
      dId = `device_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      localStorage.setItem('karaokeDeviceId', dId);
    }
    setDeviceId(dId);

    fetchEvent();

    return () => {
      cancelled = true;
      unsubscribeEvent?.();
      unsubscribeRequests?.();
    };
  }, [eventCode]);

  const activeRaceRequest = raceRequests.find(request => request.id === race.activeRequestId) ?? null;
  const voting = race.phase === 'VOTING' && activeRaceRequest !== null;

  useEffect(() => {
    if (!eventData || !activeRaceRequest) {
      setVotedRequestId(null);
      return;
    }
    const voteKey = `karaokeVote_${eventData.id}_${activeRaceRequest.id}_${activeRaceRequest.voteRound ?? 0}`;
    setVotedRequestId(localStorage.getItem(voteKey) === '1' ? activeRaceRequest.id : null);
    setSelectedVote(null);
    setVoteMessage('');
  }, [eventData, activeRaceRequest]);

  useEffect(() => {
    if (!eventData) return;
    const votes: Record<string, number> = {};
    raceRequests.forEach(request => {
      const value = localStorage.getItem(`karaokeVoteScore_${eventData.id}_${request.id}_${request.voteRound ?? 0}`);
      if (value) votes[request.id] = Number(value);
    });
    setMyVotes(votes);
  }, [eventData, raceRequests]);

  const confirmVote = async () => {
    if (!eventData || !activeRaceRequest || selectedVote === null || voteBusy) return;
    const voteKey = `karaokeVote_${eventData.id}_${activeRaceRequest.id}_${activeRaceRequest.voteRound ?? 0}`;
    if (localStorage.getItem(voteKey) === '1') {
      setVotedRequestId(activeRaceRequest.id);
      setVoteMessage('Hai già votato per questo concorrente.');
      return;
    }
    setVoteBusy(true);
    setVoteMessage('Invio voto…');
    try {
      await submitRaceVote(eventData.id, activeRaceRequest.id, selectedVote);
      localStorage.setItem(voteKey, '1');
      localStorage.setItem(`karaokeVoteScore_${eventData.id}_${activeRaceRequest.id}_${activeRaceRequest.voteRound ?? 0}`, String(selectedVote));
      setMyVotes(previous => ({ ...previous, [activeRaceRequest.id]: selectedVote }));
      setVotedRequestId(activeRaceRequest.id);
      setVoteMessage('Voto acquisito. Grazie!');
      setSelectedVote(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setVoteMessage(message.includes('permission-denied') || message.includes('PERMISSION_DENIED')
        ? 'Hai già votato per questo concorrente, oppure la votazione è cambiata.'
        : message || 'Voto rifiutato');
    } finally {
      setVoteBusy(false);
    }
  };

  // ✅ Countdown timer: aggiorna ogni secondo
  useEffect(() => {
    if (!lastSubmitTime) return;

    const interval = setInterval(() => {
      setTick(prev => prev + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [lastSubmitTime]);

  // ✅ Controlla se il dispositivo ha fatto una richiesta di recente
  const checkRateLimit = async (eventId: string) => {
    const dId = localStorage.getItem('karaokeDeviceId');
    if (!dId) return;

    // ✅ Controlla prima nel localStorage (immediato e offline)
    const localLastSubmit = localStorage.getItem(`karaokeLastSubmit_${eventId}`);
    if (localLastSubmit) {
      setLastSubmitTime(parseInt(localLastSubmit, 10));
      return;
    }

    // ✅ Fallback: controlla su Firestore
    try {
      const q = query(
        collection(db, `events/${eventId}/requests`),
        where('deviceId', '==', dId),
        orderBy('createdAt', 'desc'),
        limit(1)
      );

      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        const lastRequest = snapshot.docs[0].data();
        const lastTime = lastRequest.createdAt?.toMillis?.() || 0;
        setLastSubmitTime(lastTime);
        // Salva nel localStorage per il prossimo controllo veloce
        localStorage.setItem(`karaokeLastSubmit_${eventId}`, lastTime.toString());
      }
    } catch (e) {
      console.error('Errore verifica rate limit:', e);
    }
  };

  // ✅ default: se il campo non esiste, consideriamo prenotazioni APERTE
  const acceptingRequests = useMemo(() => {
    const raw = (eventData as any)?.acceptingRequests;
    return raw === false ? false : true;
  }, [eventData]);

  const changeCatalog = (open: boolean) => {
    const params = new URLSearchParams(location.search);
    if (open) params.set('catalogo', '1');
    else params.delete('catalogo');
    if (!open && location.state?.fromBookingCatalog) navigate(-1);
    else navigate({ search: params.toString() }, { replace: !open, state: open ? { fromBookingCatalog: true } : null });
  };

  useEffect(() => {
    if (!catalogOpen || loading || (eventData && acceptingRequests && !voting)) return;
    const params = new URLSearchParams(location.search);
    params.delete('catalogo');
    navigate({ search: params.toString() }, { replace: true });
  }, [catalogOpen, loading, eventData, acceptingRequests, voting, location.search, navigate]);

  useEffect(() => {
    if (!catalogOpen && catalogWasOpen.current) {
      const target = catalogSelection.current ? bookingSongInput.current : catalogButton.current;
      target?.focus({ preventScroll: true });
      catalogSelection.current = false;
    }
    catalogWasOpen.current = catalogOpen;
  }, [catalogOpen]);

  // ✅ Controlla rate limit
  const { canSubmit, minutesRemaining, errorMessage } = useMemo(() => {
    const minWaitMinutes = (eventData as any)?.minTimeBetweenRequests ?? 1;
    const minWaitMs = minWaitMinutes * 60 * 1000;

    if (!lastSubmitTime) {
      return { canSubmit: true, minutesRemaining: 0, errorMessage: '' };
    }

    const now = Date.now();
    const elapsed = now - lastSubmitTime;

    if (elapsed < minWaitMs) {
      const remainingMs = minWaitMs - elapsed;
      const minutes = Math.floor(remainingMs / 60000);
      const seconds = Math.floor((remainingMs % 60000) / 1000);
      
      return {
        canSubmit: false,
        minutesRemaining: minutes,
        errorMessage: `Non è possibile prenotarsi prima di ${minutes}:${String(seconds).padStart(2, '0')} minuti`
      };
    }

    return { canSubmit: true, minutesRemaining: 0, errorMessage: '' };
  }, [eventData, lastSubmitTime, tick]); // ✅ Aggiungi tick per aggiornare ogni secondo

  // ✅ URL invito: funziona sia in locale che su GitHub Pages
  const inviteUrl = useMemo(() => {
    const base = import.meta.env.BASE_URL.replace(/\/$/, ''); // es: "/KaraokeBS"
    const code = encodeURIComponent(eventCode || '');
    return `${window.location.origin}${base}/submit?eventCode=${code}`;
  }, [eventCode]);

  const handleInvite = async () => {
    if (!eventCode) return;
    setInviteBusy(true);

    const text = `Vieni a prenotare la tua canzone 🎤\n${eventData?.name || ''}\n\n${inviteUrl}`;

    try {
      // Web Share API: top su mobile (WhatsApp spesso compare)
      if (navigator.share) {
        await navigator.share({
          title: 'KaraokeBS',
          text,
          url: inviteUrl,
        });
        return;
      }

      // Fallback: copia negli appunti (se disponibile)
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
      }

      // Fallback: apri WhatsApp con testo pronto
      const wa = `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(wa, '_blank', 'noopener,noreferrer');

      alert('Link copiato! Si apre WhatsApp per condividerlo.');
    } catch (e) {
      console.error(e);
      // ultimo fallback: prompt manuale
      window.prompt('Copia e invia questo link:', inviteUrl);
    } finally {
      setInviteBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventData || submitting || catalogOpen) return;

    // ✅ blocco hard anche lato submit
    if (!acceptingRequests) {
      alert('Prenotazioni chiuse: chiedi alla regia di riaprirle.');
      return;
    }

    // ✅ Controlla rate limit
    if (!canSubmit) {
      setRateLimitError(errorMessage);
      return;
    }

    const nick = nickname.trim();
    const title = songTitle.trim();
    if (!nick || !title) return;
    if (nick.length > 40 || title.length > 80) return;

    setSubmitting(true);
    setRateLimitError('');
    try {
      const now = Date.now();
      const docRef = await addDoc(collection(db, `events/${eventData.id}/requests`), {
        nickname: nick,
        songTitle: title,
        keyShift,
        status: RequestStatus.IN_ATTESA,
        createdAt: serverTimestamp(),
        deviceId, // ✅ Salva deviceId
        arrivalOrder: Date.now(),
        performanceOrder: Date.now(),
        voteCount: 0,
        voteTotal: 0,
      });

      // ✅ Salva timestamp nel localStorage e nello state per rate limit immediato
      localStorage.setItem(`karaokeLastSubmit_${eventData.id}`, now.toString());
      setLastSubmitTime(now); // ✅ Update state per bloccare il form

      navigate(
        `/sent?eventCode=${eventCode}&nickname=${encodeURIComponent(nick)}&songTitle=${encodeURIComponent(
          title
        )}&requestId=${docRef.id}`
      );
    } catch (err) {
      console.error(err);
      alert("Errore nell'invio della prenotazione. Riprova.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading)
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-neon-pink font-black italic animate-pulse">
        CARICAMENTO PALCO...
      </div>
    );

  if (!eventCode || !eventData)
    return (
      <div className="p-8 text-center mt-20">
        <h2 className="text-3xl font-black text-pink-500 uppercase italic">Codice Invalido</h2>
        <p className="text-gray-400 mt-2 uppercase tracking-widest text-xs">
          Richiedi all'admin il codice corretto dell'evento.
        </p>
      </div>
    );

  const formDisabled = submitting || !acceptingRequests || !canSubmit;

  if (race.phase === 'VOTING' && activeRaceRequest) {
    return (
      <div className="max-w-md mx-auto p-4 sm:p-6 pb-20">
        <div className="bg-neon-gradient border border-cyan-500/30 rounded-[2.5rem] p-8 shadow-2xl">
          <p className="text-cyan-300 font-bold text-xs uppercase tracking-widest mb-3">Votazione in corso</p>
          <p className="mb-4 text-cyan-200 font-bold text-xs uppercase tracking-widest">{eventData.name}</p>
          <h2 className="text-3xl font-black italic uppercase leading-tight">Vota {activeRaceRequest.nickname}</h2>
          <p className="text-white/70 mt-2">{activeRaceRequest.songTitle}</p>
          {votedRequestId === activeRaceRequest.id ? (
            <p className="mt-8 rounded-2xl border border-cyan-400/30 bg-black/30 p-5 text-center font-bold text-cyan-200">
              Hai già votato per questo concorrente. Grazie!
            </p>
          ) : (
            <>
              <div className="grid grid-cols-5 gap-2 mt-8">
                {[1, 2, 3, 4, 5].map(score => (
                  <button key={score} type="button" onClick={() => setSelectedVote(score)} className={`py-4 rounded-xl font-black text-xl ${selectedVote === score ? 'bg-pink-500 text-white' : 'bg-black/50 text-cyan-300 border border-cyan-500/30'}`}>{score}</button>
                ))}
              </div>
              {selectedVote !== null && (
                <div className="mt-6 rounded-2xl border border-white/15 bg-black/30 p-4">
                  <p className="font-bold">Sei sicuro?</p>
                  <div className="flex gap-3 mt-3">
                    <button type="button" onClick={() => setSelectedVote(null)} className="flex-1 py-3 rounded-xl border border-white/20">No</button>
                    <button type="button" onClick={() => void confirmVote()} disabled={voteBusy} className="flex-1 py-3 rounded-xl bg-cyan-400 text-black font-black">Sì</button>
                  </div>
                </div>
              )}
            </>
          )}
          {voteMessage && <p className="mt-5 text-center text-sm text-cyan-200">{voteMessage}</p>}
          <div className="mt-8 overflow-hidden rounded-2xl border border-fuchsia-400/25 bg-slate-950/45 pt-0 shadow-lg shadow-fuchsia-950/20">
            <div className="border-b border-fuchsia-300/20 bg-gradient-to-r from-fuchsia-500/25 via-cyan-400/15 to-transparent px-4 py-3">
              <p className="text-sm font-black uppercase tracking-[0.25em] text-fuchsia-100">Scaletta</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-cyan-200/70">In attesa di esibirsi</p>
            </div>
            <ul className="divide-y divide-white/10 text-sm">{raceRequests.map((request, index) => { const isActive = request.id === activeRaceRequest.id; return <li key={request.id} className={`flex items-center gap-3 px-4 py-3 ${isActive ? 'animate-pulse bg-pink-500/25 ring-1 ring-inset ring-pink-300/60' : index % 2 === 0 ? 'bg-white/[0.04]' : 'bg-cyan-400/[0.08]'}`}><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${isActive ? 'bg-pink-400 text-white' : 'bg-fuchsia-400/20 text-fuchsia-100'}`}>{index + 1}</span><span className="min-w-0"><b className={`block truncate ${isActive ? 'text-pink-100' : 'text-white'}`}>{request.nickname}{isActive && <span className="ml-2 text-[10px] uppercase tracking-widest text-cyan-200">Voto in corso</span>}</b><span className="block truncate text-xs text-cyan-100/70">{request.songTitle}</span>{myVotes[request.id] && <span className="mt-1 inline-block rounded-full bg-cyan-300/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-cyan-200">Il tuo voto: {myVotes[request.id]}</span>}</span></li>; })}</ul>
          </div>
        </div>
      </div>
    );
  }

  if (!acceptingRequests) {
    return (
      <div className="max-w-md mx-auto p-4 sm:p-6 pb-20">
        <div className="bg-neon-gradient border border-red-500/30 rounded-[2.5rem] p-8 text-center shadow-2xl">
          <Lock className="mx-auto h-10 w-10 text-red-300" />
          <p className="mt-5 text-cyan-200 font-bold text-xs uppercase tracking-widest">{eventData.name}</p>
          <h2 className="mt-5 text-3xl font-black italic uppercase leading-tight text-red-100">
            Prenotazione/votazione chiuse
          </h2>
          <p className="mt-3 text-sm text-red-100/70">
            Le prenotazioni sono chiuse e al momento non è possibile votare.
          </p>
          <Link
            to={`/queue?eventCode=${encodeURIComponent(eventCode ?? '')}`}
            className="mt-8 flex w-full items-center justify-center rounded-2xl border border-fuchsia-400/30 bg-fuchsia-500/10 py-3 text-fuchsia-200 font-black uppercase tracking-widest transition-all hover:bg-fuchsia-500/20"
          >
            Vedi coda
          </Link>
          <button
            type="button"
            onClick={handleInvite}
            disabled={inviteBusy}
            className="mt-3 w-full border border-cyan-500/30 bg-cyan-500/10 py-3 rounded-2xl text-cyan-200 font-black uppercase tracking-widest transition-all hover:bg-cyan-500/20 disabled:opacity-60"
          >
            <Share2 className="mr-2 inline h-5 w-5" />
            {inviteBusy ? 'Preparazione...' : 'Condividi'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto p-4 sm:p-6 pb-20">
      <div className="mb-8">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1 text-gray-500 hover:text-white transition-colors uppercase text-[10px] font-bold tracking-widest mb-6"
        >
          <ChevronLeft className="w-4 h-4" /> Indietro
        </button>

        <h2 className="text-4xl font-black italic uppercase text-white tracking-tighter leading-none mb-2">
          Prenota la tua canzone
        </h2>
        <p className="text-cyan-400 font-bold text-xs tracking-widest">{eventData.name}</p>
        {/* ✅ banner prenotazioni chiuse */}
        {!acceptingRequests && (
          <div className="mt-5 p-4 rounded-2xl border border-red-500/30 bg-red-500/10 text-red-200">
            <div className="flex items-center gap-2 font-black uppercase tracking-widest text-xs">
              <Lock className="w-4 h-4" />
              Prenotazioni chiuse
            </div>
            <div className="text-[11px] text-red-200/80 mt-2">
              La regia ha bloccato l'invio di nuove richieste.
            </div>
          </div>
        )}

        {/* ✅ banner rate limit */}
        {!canSubmit && canSubmit !== undefined && (
          <div className="mt-5 p-4 rounded-2xl border border-orange-500/30 bg-orange-500/10 text-orange-200">
            <div className="flex items-center gap-2 font-black uppercase tracking-widest text-xs">
              <Clock className="w-4 h-4" />
              Attendi prima di prenotare di nuovo
            </div>
            <div className="text-[11px] text-orange-200/80 mt-2">
              {errorMessage}
            </div>
          </div>
        )}
        

      <div className="bg-neon-gradient border border-gray-800 rounded-[2.5rem] p-8 shadow-2xl neon-border-blue">
        <form onSubmit={handleSubmit} className="space-y-8">
          <div>
            <label htmlFor="booking-nickname" className="block text-xs font-bold text-gray-500 uppercase mb-3 tracking-[0.2em] ml-1">
              Il tuo Nome d'arte
            </label>
            <div className="relative group">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600 group-focus-within:text-cyan-400 transition-colors" />
              <input
                required
                id="booking-nickname"
                type="text"
                disabled={formDisabled}
                value={nickname}
                maxLength={40}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Es: Star Lord"
                className="w-full bg-black border border-gray-800 rounded-2xl py-4 pl-12 pr-4 text-white focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all placeholder:text-gray-800 font-bold disabled:opacity-40 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label htmlFor="booking-song" className="block text-xs font-bold text-gray-500 uppercase mb-3 tracking-[0.2em] ml-1">
              Titolo Canzone
            </label>
            <div className="relative group">
              <Music className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600 group-focus-within:text-pink-400 transition-colors" />
              <input
                required
                id="booking-song"
                ref={bookingSongInput}
                type="text"
                disabled={formDisabled}
                value={songTitle}
                maxLength={80}
                onChange={(e) => setSongTitle(e.target.value)}
                placeholder="Es: Bohemian Rhapsody"
                className="w-full bg-black border border-gray-800 rounded-2xl py-4 pl-12 pr-4 text-white focus:outline-none focus:border-pink-500 focus:ring-1 focus:ring-pink-500 transition-all placeholder:text-gray-800 font-bold disabled:opacity-40 disabled:cursor-not-allowed"
              />
            </div>
            <button type="button" ref={catalogButton} onClick={() => changeCatalog(true)}
              className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-3 py-2 text-sm font-bold text-cyan-100 hover:bg-cyan-400/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
              <BookOpen size={18} aria-hidden="true" className="shrink-0" /> Sfoglia il catalogo delle canzoni
            </button>
          </div>

          <div>
            <div className="flex justify-between items-center mb-3 ml-1">
              <label htmlFor="booking-key" className="text-xs font-bold text-gray-500 uppercase tracking-[0.2em]">Tonalità (Key Shift)</label>
              <span className="text-pink-400 font-mono font-bold px-2 py-0.5 bg-pink-500/10 rounded border border-pink-500/20">
                {keyShift > 0 ? `+${keyShift}` : keyShift}
              </span>
            </div>
            <div className="px-2">
              <input
                id="booking-key"
                type="range"
                min="-3"
                max="3"
                disabled={formDisabled}
                value={keyShift}
                onChange={(e) => setKeyShift(parseInt(e.target.value))}
                className="w-full h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-pink-500 disabled:opacity-40 disabled:cursor-not-allowed"
              />
              <div className="flex justify-between mt-2 text-[10px] text-gray-600 font-mono uppercase font-black">
                <span>-3 semitoni</span>
                <span>Originale</span>
                <span>+3 semitoni</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={formDisabled}
            className={`w-full bg-pink-600 hover:bg-pink-500 text-white font-black uppercase italic tracking-[0.15em] py-5 rounded-3xl transition-all shadow-xl shadow-pink-900/40 transform active:scale-95 flex items-center justify-center gap-2 ${
              formDisabled ? 'opacity-50 cursor-not-allowed hover:bg-pink-600' : ''
            }`}
          >
            {submitting ? (
              'Invio in corso...'
            ) : !acceptingRequests ? (
              'Prenotazioni chiuse'
            ) : !canSubmit ? (
              `Attendi ${minutesRemaining}m`
            ) : (
              <>
                Invia la canzone <CheckCircle className="w-5 h-5" />
              </>
            )}
          </button>
        </form>
        {catalogOpen && <Suspense fallback={<p role="status" className="mt-2 text-sm text-cyan-100">Apertura del catalogo…</p>}>
          <SongCatalog onClose={() => changeCatalog(false)} onSelect={song => {
            if (!submitting && acceptingRequests && !voting) {
              catalogSelection.current = true;
              setSongTitle(bookingSongLabel(song));
            }
            changeCatalog(false);
          }} />
        </Suspense>}
      </div>
        <Link
          to={`/queue?eventCode=${encodeURIComponent(eventCode ?? '')}`}
          className="mt-5 flex w-full items-center justify-center rounded-2xl border border-fuchsia-400/30 bg-fuchsia-500/10 py-3 text-fuchsia-200 font-black uppercase tracking-widest transition-all hover:bg-fuchsia-500/20"
        >
          Vedi coda
        </Link>
        {/* ✅ Invita amici */}
        <button
          type="button"
          onClick={handleInvite}
          disabled={inviteBusy}
          className={`mt-5 w-full border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 font-black uppercase tracking-widest py-3 rounded-2xl transition-all flex items-center justify-center gap-2 ${
            inviteBusy ? 'opacity-60 cursor-not-allowed' : ''
          }`}
          title="Condividi il link dell'evento"
        >
          <Share2 className="w-5 h-5" />
          {inviteBusy ? 'Preparazione...' : 'Invita gli amici'}
        </button>


      </div>

      <div className="mt-8 text-center">
        <p className="text-gray-600 text-[10px] uppercase font-bold tracking-widest leading-relaxed">
          Assicurati che il titolo sia corretto per permettere a Mauro di trovare la base velocemente!
        </p>
      </div>
    </div>
  );
};

export default SubmitPage;
