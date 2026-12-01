import {
  collection,
  doc,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, ensureAnonymousIdentity } from './firebase';
import { KaraokeRace, RacePhase } from './types';

export const defaultRace: KaraokeRace = { phase: 'SETUP', activeRequestId: null, revision: 0 };

export function watchRace(eventId: string, callback: (race: KaraokeRace) => void) {
  return onSnapshot(doc(db, 'events', eventId), snapshot => {
    callback((snapshot.data()?.race as KaraokeRace | undefined) ?? defaultRace);
  });
}

export async function setRacePhase(eventId: string, phase: RacePhase, activeRequestId: string | null) {
  await updateDoc(doc(db, 'events', eventId), {
    race: { phase, activeRequestId, revision: increment(1), updatedAt: serverTimestamp() },
  });
}

export async function submitRaceVote(eventId: string, requestId: string, score: number) {
  if (!Number.isInteger(score) || score < 1 || score > 5) throw new Error('Voto non valido');
  const identity = await ensureAnonymousIdentity();
  const eventRef = doc(db, 'events', eventId);
  const requestRef = doc(collection(eventRef, 'requests'), requestId);
  const voteRef = doc(db, `events/${eventId}/requests/${requestId}/votes`, identity.uid);

  await runTransaction(db, async transaction => {
    const eventSnap = await transaction.get(eventRef);
    const requestSnap = await transaction.get(requestRef);
    const race = (eventSnap.data()?.race as KaraokeRace | undefined) ?? defaultRace;
    if (race.phase !== 'VOTING' || race.activeRequestId !== requestId) throw new Error('La votazione è terminata');
    if (!requestSnap.exists()) throw new Error('Concorrente non trovato');
    transaction.set(voteRef, { score, createdAt: serverTimestamp() });
  });
}
