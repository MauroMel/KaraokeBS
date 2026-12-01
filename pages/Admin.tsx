import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  addDoc,
  query,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  orderBy,
  where,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { KaraokeEvent, SongRequest, RequestStatus } from '../types';
import {
  Plus,
  Calendar,
  Trash2,
  Play,
  ArrowRight,
  Users,
  LogOut,
  X,
  Settings,
  Lock,
  Unlock,
} from 'lucide-react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { QRCodeSVG } from 'qrcode.react';

type NewAdminRequest = {
  nickname: string;
  songTitle: string;
  keyShift: number;
};

const AdminPage: React.FC = () => {
  const [events, setEvents] = useState<KaraokeEvent[]>([]);
  const [organizerId, setOrganizerId] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [requests, setRequests] = useState<SongRequest[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newEvent, setNewEvent] = useState({ name: '', songMinutes: 4.5, minTimeBetweenRequests: 30 });
  const [selectedRequests, setSelectedRequests] = useState<Set<string>>(new Set());

  const [showAddSongModal, setShowAddSongModal] = useState(false);
  const [adminReq, setAdminReq] = useState<NewAdminRequest>({
    nickname: 'REGIA',
    songTitle: '',
    keyShift: 0,
  });

  const [showEditWaitTimeModal, setShowEditWaitTimeModal] = useState(false);
  const [editWaitTimeValue, setEditWaitTimeValue] = useState(30);

  // ✅ Drag and Drop
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  useEffect(() => onAuthStateChanged(auth, user => {
    setOrganizerId(user && !user.isAnonymous && user.email ? user.uid : null);
  }), []);

  useEffect(() => {
    setEvents([]);
    setSelectedEventId(null);
    if (!organizerId) return;
    const q = query(collection(db, 'events'), where('organizerUids', 'array-contains', organizerId));
    return onSnapshot(q, snapshot => {
      const evs = snapshot.docs
        .filter(event => !event.data().deletedAt)
        .map(event => ({ ...event.data(), id: event.id } as KaraokeEvent))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      setEvents(evs);
      setSelectedEventId(current => evs.some(event => event.id === current) ? current : evs[0]?.id ?? null);
    });
  }, [organizerId]);

  // Fetch Requests for selected event
  useEffect(() => {
    setRequests([]);
    setSelectedRequests(new Set());
    if (!selectedEventId) return;
    const q = query(collection(db, `events/${selectedEventId}/requests`), orderBy('createdAt', 'asc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as SongRequest));
      // ✅ Ordina per il campo 'order' se esiste, altrimenti mantieni l'ordine di creazione
      items.sort((a, b) => {
        const orderA = (a as any)?.order ?? Infinity;
        const orderB = (b as any)?.order ?? Infinity;
        if (orderA === Infinity && orderB === Infinity) return 0; // Entrambi non hanno order, mantieni ordine
        return orderA - orderB;
      });
      setRequests(items);
    }, () => setRequests([]));
    return unsubscribe;
  }, [selectedEventId]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const eventCode = Math.random().toString(36).substring(2, 8).toUpperCase();

      const docRef = await addDoc(collection(db, 'events'), {
        ...newEvent,
        eventCode,
        organizerUids: auth.currentUser ? [auth.currentUser.uid] : [],
        race: { phase: 'SETUP', activeRequestId: null, revision: 0 },
        isActive: true,
        acceptingRequests: true, // ✅ nuovo flag
        createdAt: serverTimestamp(),
      });

      setShowCreateModal(false);
      setNewEvent({ name: '', songMinutes: 4.5, minTimeBetweenRequests: 30 });
      setSelectedEventId(docRef.id);
    } catch (err: any) {
      console.error('ERROR creating event:', err);
      alert(`Errore creazione serata: ${err?.message || err}`);
    }
  };

  const updateRequestStatus = async (requestId: string, newStatus: RequestStatus) => {
    if (!selectedEventId) return;

    const batch = writeBatch(db);

    if (newStatus === RequestStatus.SUL_PALCO) {
      const current = requests.find((r) => r.status === RequestStatus.SUL_PALCO);
      if (current && current.id !== requestId) {
        batch.update(doc(db, `events/${selectedEventId}/requests`, current.id), {
          status: RequestStatus.IN_ATTESA,
        });
      }
    }

    if (newStatus === RequestStatus.PROSSIMO) {
      const current = requests.find((r) => r.status === RequestStatus.PROSSIMO);
      if (current && current.id !== requestId) {
        batch.update(doc(db, `events/${selectedEventId}/requests`, current.id), {
          status: RequestStatus.IN_ATTESA,
        });
      }
    }

    batch.update(doc(db, `events/${selectedEventId}/requests`, requestId), { status: newStatus });
    await batch.commit();
  };

  const deleteRequest = async (requestId: string) => {
    if (!selectedEventId) return;
    if (confirm('Sei sicuro di voler eliminare questa richiesta?')) {
      await deleteDoc(doc(db, `events/${selectedEventId}/requests`, requestId));
    }
  };

  const bulkDelete = async () => {
    if (!selectedEventId || selectedRequests.size === 0) return;
    if (confirm(`Vuoi eliminare ${selectedRequests.size} richieste selezionate?`)) {
      const batch = writeBatch(db);
      selectedRequests.forEach((id) => batch.delete(doc(db, `events/${selectedEventId}/requests`, id)));
      await batch.commit();
      setSelectedRequests(new Set());
    }
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedRequests);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedRequests(next);
  };

  const handleLogout = () => signOut(auth);

  const selectedEvent = events.find((e) => e.id === selectedEventId);
  const baseUrl = import.meta.env.BASE_URL.replace(/\/$/, '');

  const openQueueForEvent = (eventCode: string) => {
    const queueUrl = `${window.location.origin}${baseUrl}/queue?eventCode=${encodeURIComponent(eventCode)}`;
    window.open(queueUrl, '_blank', 'noopener,noreferrer');
  };

  // ✅ Prenotazioni attive: nel tuo modello non c’è uno status “chiusa”, quindi le consideriamo tutte
  const activeRequestsCount = useMemo(() => requests.length, [requests]);

  // ✅ Flag accettazione prenotazioni (default true se campo mancante)
  const isAcceptingRequests = useMemo(() => {
    const raw = (selectedEvent as any)?.acceptingRequests;
    return raw === false ? false : true;
  }, [selectedEvent]);

  const toggleAccepting = async () => {
    if (!selectedEventId) return;
    try {
      await updateDoc(doc(db, 'events', selectedEventId), { acceptingRequests: !isAcceptingRequests });
    } catch (e: any) {
      console.error(e);
      alert(`Errore aggiornamento flag prenotazioni: ${e?.message || e}`);
    }
  };

  const archiveEvent = async (eventId: string, eventName: string) => {
    const ok = confirm(
      `Vuoi archiviare l’evento “${eventName}”? Il link pubblico verrà disattivato.`
    );
    if (!ok) return;

    try {
      const ref = doc(db, 'events', eventId);
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ref);
        const event = snapshot.data();
        if (!event || event.deletedAt) return;
        transaction.update(ref, {
          deletedAt: serverTimestamp(),
          isActive: false,
          acceptingRequests: false,
          race: { phase: 'CLOSED', activeRequestId: null, revision: (event.race?.revision ?? 0) + 1 },
        });
      });
    } catch (e: any) {
      console.error(e);
      alert(`Errore eliminazione serata: ${e?.message || e}`);
    }
  };

  // ✅ Inserisci nuova canzone (request) come admin
  const addAdminSong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId) return;

    const songTitle = adminReq.songTitle.trim();
    const nickname = adminReq.nickname.trim() || 'REGIA';
    const keyShift = Number(adminReq.keyShift) || 0;

    if (!songTitle) {
      alert('Inserisci il titolo della canzone.');
      return;
    }

    try {
      // ✅ Assegna automaticamente il numero d'ordine (in fondo alla lista)
      const maxOrder = requests.length > 0 
        ? Math.max(...requests.map((r) => (r as any)?.order ?? -1)) 
        : -1;

      await addDoc(collection(db, `events/${selectedEventId}/requests`), {
        nickname,
        songTitle,
        keyShift,
        status: RequestStatus.IN_ATTESA,
        createdAt: serverTimestamp(),
        createdBy: 'admin',
        order: maxOrder + 1, // ✅ Assegna ordine
        arrivalOrder: maxOrder + 1,
        performanceOrder: maxOrder + 1,
        voteCount: 0,
        voteTotal: 0,
      });

      setShowAddSongModal(false);
      setAdminReq({ nickname: 'REGIA', songTitle: '', keyShift: 0 });
    } catch (e: any) {
      console.error(e);
      alert(`Errore inserimento canzone: ${e?.message || e}`);
    }
  };

  // ✅ Aggiorna tempo di attesa tra richieste
  const updateWaitTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId) return;

    try {
      await updateDoc(doc(db, 'events', selectedEventId), {
        minTimeBetweenRequests: editWaitTimeValue,
      });
      setShowEditWaitTimeModal(false);
    } catch (e: any) {
      console.error(e);
      alert(`Errore aggiornamento tempo di attesa: ${e?.message || e}`);
    }
  };

  // ✅ Drag and Drop: riordina le canzoni
  const handleDragStart = (id: string) => {
    setDraggedId(id);
  };

  const handleDragOver = (e: React.DragEvent, id: string) => {
    e.preventDefault(); // ✅ NECESSARIO per permettere il drop
    e.dataTransfer.dropEffect = 'move';
    setDragOverId(id);
  };

  const handleDragLeave = () => {
    setDragOverId(null);
  };

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault(); // ✅ NECESSARIO per bloccare il default behavior
    if (!draggedId || draggedId === targetId || !selectedEventId) return;

    const draggedIndex = requests.findIndex((r) => r.id === draggedId);
    const targetIndex = requests.findIndex((r) => r.id === targetId);

    if (draggedIndex === -1 || targetIndex === -1) return;

    // ✅ Crea nuovo array riordinato
    const newRequests = [...requests];
    const [movedItem] = newRequests.splice(draggedIndex, 1);
    newRequests.splice(targetIndex, 0, movedItem);

    // ✅ Batch update: salva il nuovo ordine su Firebase
    try {
      const batch = writeBatch(db);
      newRequests.forEach((req, idx) => {
        batch.update(doc(db, `events/${selectedEventId}/requests`, req.id), {
          order: idx, // Salva la posizione
        });
      });
      await batch.commit();
      // ✅ Aggiorna lo state DOPO il commit, così Firestore avrà già i nuovi dati
      setRequests(newRequests);
    } catch (e: any) {
      console.error('Errore riordino:', e);
      alert(`Errore nel riordino: ${e?.message || e}`);
    }

    setDraggedId(null);
    setDragOverId(null);
  };

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h2 className="text-4xl font-black italic text-neon-pink uppercase">Pannello Regia</h2>
          <p className="text-gray-500 text-sm mt-1 uppercase tracking-widest font-bold">Gestione Serata & Cantanti</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex-1 sm:flex-none bg-pink-600 hover:bg-pink-500 text-white font-bold px-6 py-3 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-pink-900/20 transition-all active:scale-95"
          >
            <Plus className="w-5 h-5" /> Nuova Serata
          </button>
          <button
            onClick={handleLogout}
            className="p-3 border border-gray-800 rounded-xl text-gray-400 hover:text-white hover:bg-gray-900 transition-colors"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Sidebar - Event History */}
        <div className="lg:col-span-1 space-y-4">
          <div className="flex items-center gap-2 text-gray-500 font-bold uppercase text-xs mb-2">
            <Calendar className="w-3 h-3" /> Storico Serate
          </div>
          <div className="space-y-2 overflow-y-auto max-h-[60vh] pr-2">
            {events.map((ev) => (
              <div key={ev.id} className="relative">
                <button
                  onClick={() => setSelectedEventId(ev.id)}
                  className={`w-full text-left p-4 pr-12 rounded-2xl border transition-all ${
                    selectedEventId === ev.id
                      ? 'bg-neon-gradient border-pink-500/50 neon-border-pink shadow-xl'
                      : 'bg-zinc-900/50 border-gray-800 hover:border-gray-700'
                  }`}
                >
                  <div className="font-bold truncate">{ev.name}</div>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-[10px] text-gray-500 uppercase tracking-tighter">
                      {ev.createdAt?.toDate?.().toLocaleDateString?.() ?? ''}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openQueueForEvent((ev as any).eventCode);
                        }}
                        className="px-2 py-0.5 bg-gray-800 rounded text-[10px] text-pink-400 font-mono hover:bg-gray-700 transition-colors underline decoration-pink-500/40 underline-offset-2"
                        title="Apri queue in una nuova scheda"
                      >
                        #{(ev as any).eventCode}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEventId(ev.id);
                          setShowAddSongModal(true);
                        }}
                        className="w-6 h-6 rounded-md border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 text-sm font-black leading-none flex items-center justify-center transition-colors"
                        title="Inserisci canzone"
                        aria-label="Inserisci canzone"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </button>

                {/* ✅ Cestino per cancellare serata */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    void archiveEvent(ev.id, ev.name);
                  }}
                  className="absolute top-3 right-3 p-2 rounded-xl text-red-400 hover:text-white hover:bg-red-600/20 border border-transparent hover:border-red-500/30 transition-colors"
                  title="Archivia evento"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Main - Request Management */}
        <div className="lg:col-span-3">
          {selectedEvent ? (
            <div className="bg-zinc-900/30 border border-gray-800 rounded-3xl overflow-hidden backdrop-blur-sm">
              <div className="p-6 border-b border-gray-800 flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
                  <div className="flex items-start gap-4">
                    <div className="p-3 bg-pink-500/10 rounded-2xl h-fit">
                      <Users className="text-pink-500 w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-xl font-bold">{selectedEvent.name}</h3>
                      <div className="flex items-center gap-2 text-xs text-gray-500 uppercase font-mono">
                        CODE: <span className="text-pink-400 font-bold">{(selectedEvent as any).eventCode}</span>
                      </div>
                    </div>
                  </div>

                  {/* QR Code Section */}
                  <div className="flex flex-col items-center gap-2">
                    <div className="p-3 bg-white rounded-xl">
                      <QRCodeSVG
                        value={`${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/submit?eventCode=${(selectedEvent as any).eventCode}`}
                        size={120}
                        level="H"
                        includeMargin={false}
                      />
                    </div>
                    <span className="text-[10px] text-gray-500 uppercase font-mono tracking-tighter">Serata QR</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 justify-end">
                    {/* ✅ Tot prenotazioni */}
                    <div className="px-4 py-2 rounded-xl border border-gray-800 bg-black/30 text-xs font-black uppercase tracking-widest text-gray-300">
                      Prenotazioni: <span className="text-pink-400">{activeRequestsCount}</span>
                    </div>

                    {/* ✅ Minuti tra richieste - CLICCABILE */}
                    <button
                      onClick={() => {
                        setEditWaitTimeValue((selectedEvent as any)?.minTimeBetweenRequests ?? 30);
                        setShowEditWaitTimeModal(true);
                      }}
                      className="px-4 py-2 rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20 text-xs font-black uppercase tracking-widest transition-colors cursor-pointer"
                      title="Modifica tempo di attesa tra prenotazioni"
                    >
                      Attesa: <span className="font-mono">{(selectedEvent as any)?.minTimeBetweenRequests ?? 30}m</span>
                    </button>

                    {/* ✅ Toggle accetta prenotazioni */}
                    <button
                      onClick={toggleAccepting}
                      className={`px-4 py-2 rounded-xl border text-xs font-black uppercase tracking-widest transition-colors flex items-center gap-2 ${
                        isAcceptingRequests
                          ? 'border-green-500/30 bg-green-500/10 text-green-300 hover:bg-green-500/20'
                          : 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                      }`}
                      title="Accetta / blocca nuove prenotazioni"
                    >
                      {isAcceptingRequests ? (
                        <>
                          <Unlock className="w-4 h-4" /> Prenotazioni ON
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" /> Prenotazioni OFF
                        </>
                      )}
                    </button>

                    {selectedRequests.size > 0 && (
                      <button
                        onClick={bulkDelete}
                        className="flex items-center gap-2 bg-red-600/20 hover:bg-red-600 text-red-500 hover:text-white px-4 py-2 rounded-xl transition-all border border-red-500/30 text-xs font-black uppercase tracking-widest"
                      >
                        <Trash2 className="w-4 h-4" /> Elimina ({selectedRequests.size})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-widest text-gray-500 border-b border-gray-800">
                      <th className="p-4 w-12 text-center">
                        <input
                          type="checkbox"
                          onChange={(e) => {
                            if (e.target.checked) setSelectedRequests(new Set(requests.map((r) => r.id)));
                            else setSelectedRequests(new Set());
                          }}
                          className="w-4 h-4 rounded border-gray-700 bg-black accent-pink-500"
                        />
                      </th>
                      <th className="p-4">Cantante</th>
                      <th className="p-4">Canzone</th>
                      <th className="p-4">Stato</th>
                      <th className="p-4 text-right">Azioni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/50">
                    {requests.map((req, idx) => (
                      <tr
                        key={req.id}
                        draggable
                        onDragStart={() => handleDragStart(req.id)}
                        onDragOver={(e) => handleDragOver(e, req.id)}
                        onDragLeave={handleDragLeave}
                        onDrop={(e) => handleDrop(e, req.id)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverId(null);
                        }}
                        className={`cursor-move transition-all ${
                          draggedId === req.id
                            ? 'opacity-50 bg-gray-900/50'
                            : dragOverId === req.id
                            ? 'bg-pink-500/20 border-l-2 border-pink-500'
                            : idx % 2 === 0
                            ? 'row-odd'
                            : 'row-even'
                        }`}
                        title="Trascinare per riordinare"
                      >
                        <td className="p-4 text-center">
                          <input
                            type="checkbox"
                            checked={selectedRequests.has(req.id)}
                            onChange={() => toggleSelect(req.id)}
                            className="w-4 h-4 rounded border-gray-700 bg-black accent-pink-500"
                          />
                        </td>
                        <td className="p-4">
                          <div className="font-bold text-gray-100">{req.nickname}</div>
                          <div className="text-[10px] text-pink-400 font-mono">
                            Tonalità: {req.keyShift > 0 ? `+${req.keyShift}` : req.keyShift}
                          </div>
                        </td>
                        <td className="p-4 text-gray-300 font-medium">{req.songTitle}</td>
                        <td className="p-4">
                          <span
                            className={`px-2 py-1 rounded-md text-[10px] font-black uppercase tracking-tighter ${
                              req.status === RequestStatus.SUL_PALCO
                                ? 'bg-green-500/20 text-green-400 border border-green-500/50'
                                : req.status === RequestStatus.PROSSIMO
                                ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/50'
                                : 'bg-gray-800 text-gray-400'
                            }`}
                          >
                            {req.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {req.status === RequestStatus.IN_ATTESA && (
                              <button
                                onClick={() => updateRequestStatus(req.id, RequestStatus.PROSSIMO)}
                                className="p-2 hover:bg-cyan-500/10 text-cyan-400 rounded-lg transition-colors"
                                title="Metti come PROSSIMO"
                              >
                                <ArrowRight className="w-4 h-4" />
                              </button>
                            )}
                            {req.status === RequestStatus.PROSSIMO && (
                              <button
                                onClick={() => updateRequestStatus(req.id, RequestStatus.SUL_PALCO)}
                                className="p-2 hover:bg-green-500/10 text-green-400 rounded-lg transition-colors"
                                title="Porta sul PALCO"
                              >
                                <Play className="w-4 h-4" />
                              </button>
                            )}
                            {req.status === RequestStatus.SUL_PALCO && (
                              <button
                                onClick={() => updateRequestStatus(req.id, RequestStatus.IN_ATTESA)}
                                className="p-2 hover:bg-yellow-500/10 text-yellow-400 rounded-lg transition-colors"
                                title="Torna in ATTESA"
                              >
                                <Settings className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              onClick={() => deleteRequest(req.id)}
                              className="p-2 hover:bg-red-500/10 text-red-500 rounded-lg transition-colors ml-2"
                              title="Elimina"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {requests.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="p-12 text-center text-gray-600 font-bold uppercase tracking-[0.2em] italic"
                        >
                          Nessuna richiesta ancora
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-64 border-2 border-dashed border-gray-800 rounded-3xl">
              <Calendar className="w-12 h-12 text-gray-700 mb-4" />
              <p className="text-gray-600 uppercase font-black italic tracking-wider">Seleziona o crea una serata</p>
            </div>
          )}
        </div>
      </div>

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md bg-zinc-900 rounded-3xl p-8 border border-pink-500/50 shadow-2xl shadow-pink-500/10 animate-in fade-in zoom-in duration-300">
            <h3 className="text-2xl font-black italic uppercase text-pink-500 mb-6 tracking-tight">Crea Nuova Serata</h3>
            <form onSubmit={handleCreateEvent} className="space-y-6">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-2 tracking-widest">
                  Nome Serata
                </label>
                <input
                  autoFocus
                  required
                  type="text"
                  placeholder="Es: Karaoke Night al Bar"
                  value={newEvent.name}
                  onChange={(e) => setNewEvent({ ...newEvent, name: e.target.value })}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-pink-500 outline-none transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-2 tracking-widest">
                  Minuti per canzone
                </label>
                <input
                  required
                  type="number"
                  step="0.1"
                  value={newEvent.songMinutes}
                  onChange={(e) => setNewEvent({ ...newEvent, songMinutes: parseFloat(e.target.value) })}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-pink-500 outline-none transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-2 tracking-widest">
                  Minuti tra prenotazioni (stesso dispositivo)
                </label>
                <input
                  required
                  type="number"
                  step="1"
                  min="0"
                  value={newEvent.minTimeBetweenRequests}
                  onChange={(e) => setNewEvent({ ...newEvent, minTimeBetweenRequests: parseInt(e.target.value) })}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-pink-500 outline-none transition-colors"
                />
                <p className="text-[10px] text-gray-600 mt-1">Se 30, gli utenti devono aspettare 30 minuti tra una prenotazione e l'altra</p>
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 px-4 py-3 text-gray-400 font-bold uppercase text-sm"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-pink-600 hover:bg-pink-500 text-white font-bold py-3 rounded-xl uppercase tracking-widest"
                >
                  Conferma
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Song Modal */}
      {showAddSongModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md bg-zinc-900 rounded-3xl p-8 border border-cyan-500/50 shadow-2xl shadow-cyan-500/10 animate-in fade-in zoom-in duration-300">
            <h3 className="text-2xl font-black italic uppercase text-cyan-300 mb-6 tracking-tight">
              Inserisci nuova canzone
            </h3>

            <form onSubmit={addAdminSong} className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-2 tracking-widest">
                  Nickname (facoltativo)
                </label>
                <input
                  type="text"
                  value={adminReq.nickname}
                  onChange={(e) => setAdminReq({ ...adminReq, nickname: e.target.value })}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-cyan-400 outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-2 tracking-widest">
                  Titolo canzone
                </label>
                <input
                  autoFocus
                  required
                  type="text"
                  placeholder="Es: Ti Sento"
                  value={adminReq.songTitle}
                  onChange={(e) => setAdminReq({ ...adminReq, songTitle: e.target.value })}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-cyan-400 outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-2 tracking-widest">
                  Tonalità (keyShift)
                </label>
                <input
                  required
                  type="number"
                  step="1"
                  value={adminReq.keyShift}
                  onChange={(e) => setAdminReq({ ...adminReq, keyShift: parseInt(e.target.value || '0', 10) })}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-cyan-400 outline-none transition-colors"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddSongModal(false)}
                  className="flex-1 px-4 py-3 text-gray-400 font-bold uppercase text-sm"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-cyan-600 hover:bg-cyan-500 text-white font-bold py-3 rounded-xl uppercase tracking-widest"
                >
                  Inserisci
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Wait Time Modal */}
      {showEditWaitTimeModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-md bg-zinc-900 rounded-3xl p-8 border border-violet-500/50 shadow-2xl shadow-violet-500/10 animate-in fade-in zoom-in duration-300">
            <h3 className="text-2xl font-black italic uppercase text-violet-300 mb-6 tracking-tight">
              Modifica tempo di attesa
            </h3>

            <form onSubmit={updateWaitTime} className="space-y-6">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-3 tracking-widest">
                  Minuti di attesa tra prenotazioni
                </label>
                <input
                  autoFocus
                  required
                  type="number"
                  step="1"
                  min="0"
                  value={editWaitTimeValue}
                  onChange={(e) => setEditWaitTimeValue(parseInt(e.target.value) || 0)}
                  className="w-full bg-black border border-gray-800 rounded-xl px-4 py-3 focus:border-violet-500 outline-none transition-colors text-lg font-bold"
                />
                <p className="text-[10px] text-gray-600 mt-3">
                  Imposta a 0 per nessun limite. Gli utenti dovranno aspettare questo tempo tra una prenotazione e l'altra da uno stesso dispositivo.
                </p>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowEditWaitTimeModal(false)}
                  className="flex-1 px-4 py-3 text-gray-400 font-bold uppercase text-sm hover:text-white transition-colors"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-violet-600 hover:bg-violet-500 text-white font-bold py-3 rounded-xl uppercase tracking-widest transition-colors"
                >
                  Salva
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPage;
