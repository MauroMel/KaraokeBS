import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInAnonymously, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, orderBy, query, serverTimestamp, setDoc, updateDoc, runTransaction, where } from 'firebase/firestore';

const config = { apiKey: 'emulator-api-key', authDomain: 'localhost', projectId: process.env.GCLOUD_PROJECT ?? 'karaoke-test', appId: `test-${Date.now()}` };
const productionRulesTest = process.env.KARAOKE_PRODUCTION_RULES_TEST === '1';
if (productionRulesTest) {
  assert.equal(config.projectId, 'demo-karaoke-production-rules');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:19099');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
}
const apps = [];
const makeClient = async (label, organizer = false) => {
  const app = initializeApp({ ...config, appId: `${config.appId}-${label}` }, label);
  apps.push(app);
  const auth = getAuth(app); const db = getFirestore(app);
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
  const [firestoreHost, firestorePort] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  connectFirestoreEmulator(db, firestoreHost, Number(firestorePort));
  const isProductionAdmin = productionRulesTest && label === 'organizer';
  const email = `organizer-${label}-${Date.now()}@test.invalid`;
  const password = 'Password1!';
  if (isProductionAdmin) {
    const localId = 'hEJ1ALn85XRRG5JVsjodHD6kCyY2';
    const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/projects/${config.projectId}/accounts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId, email, password }),
    });
    assert.ok(response.ok, `Creazione fixture amministratore: HTTP ${response.status}`);
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    assert.equal(user.uid, localId);
    assert.equal(user.emailVerified, false);
    return { auth, db, uid: user.uid };
  }
  const credential = organizer ? await createUserWithEmailAndPassword(auth, email, password) : await signInAnonymously(auth);
  return { auth, db, uid: credential.user.uid };
};
const expectPermissionDenied = async (operation, label) => { try { await operation(); assert.fail(`${label} doveva essere rifiutata`); } catch (error) { assert.equal(error?.code, 'permission-denied', `${label}: errore inatteso ${error?.code ?? error}`); } };

const organizer = await makeClient('organizer', true);
const organizerTwo = await makeClient('organizer-two', true);
const eventRef = doc(organizer.db, 'events', `event-${Date.now()}`);
const requestPath = `events/${eventRef.id}/requests/competitor-1`;
const requestRef = doc(organizer.db, requestPath);
await setDoc(eventRef, { name: 'Test gara', eventCode: 'TEST01', isActive: true, acceptingRequests: true, organizerUids: [organizer.uid, organizerTwo.uid], race: { phase: 'VOTING', activeRequestId: 'competitor-1', revision: 1 } });
await setDoc(requestRef, { nickname: 'Mauro', songTitle: 'Brano test', status: 'IN_ATTESA', voteCount: 0, voteTotal: 0, order: 0 });
await setDoc(doc(organizer.db, `events/${eventRef.id}/requests/competitor-2`), { nickname: 'Anna', songTitle: 'Secondo', status: 'IN_ATTESA', performanceOrder: 1, arrivalOrder: 1, voteCount: 0, voteTotal: 0 });
await setDoc(doc(organizer.db, `events/${eventRef.id}/requests/competitor-3`), { nickname: 'Luca', songTitle: 'Terzo', status: 'IN_ATTESA', performanceOrder: 2, arrivalOrder: 2, voteCount: 0, voteTotal: 0 });
await updateDoc(requestRef, { performanceOrder: 2 });
await updateDoc(doc(organizer.db, `events/${eventRef.id}/requests/competitor-3`), { performanceOrder: 0 });
const publicOrder = (await getDocs(query(collection(organizer.db, `events/${eventRef.id}/requests`), orderBy('performanceOrder', 'asc')))).docs.map(snapshot => snapshot.data().nickname);
assert.deepEqual(publicOrder, ['Luca', 'Anna', 'Mauro']);

const anonymous = await makeClient('anonymous');
const validRequest = { nickname: 'Ospite', songTitle: 'Brano fittizio', status: 'IN_ATTESA', keyShift: 0, voteCount: 0, voteTotal: 0 };
if (productionRulesTest) {
  const legacy = doc(organizer.db, 'events', 'legacy');
  await setDoc(legacy, { name: 'Evento storico', eventCode: 'LEGACY', isActive: false });
  assert.ok((await getDoc(legacy)).exists());
  await expectPermissionDenied(() => getDoc(doc(organizerTwo.db, legacy.path)), 'evento storico senza UID amministratore');
  await expectPermissionDenied(() => setDoc(doc(organizerTwo.db, 'events', 'unauthorized'), { isActive: true }), 'creazione senza UID amministratore');
  await expectPermissionDenied(() => getDoc(doc(anonymous.db, legacy.path)), 'evento storico privato');
  await expectPermissionDenied(() => getDocs(collection(anonymous.db, 'events')), 'elenco pubblico senza filtro attivo');
  const delegated = await getDocs(query(collection(organizerTwo.db, 'events'), where('organizerUids', 'array-contains', organizerTwo.uid)));
  assert.ok(delegated.docs.some(event => event.id === eventRef.id));
  await expectPermissionDenied(() => updateDoc(doc(organizerTwo.db, eventRef.path), { organizerUids: [organizerTwo.uid] }), 'riassegnazione permessi delegata');
  const publicRequest = doc(anonymous.db, eventRef.path, 'requests', 'public');
  await expectPermissionDenied(() => setDoc(publicRequest, { ...validRequest, nickname: 'x'.repeat(41) }), 'nome fuori limite');
  await expectPermissionDenied(() => setDoc(publicRequest, { ...validRequest, keyShift: 4 }), 'tonalità fuori limite');
  await setDoc(publicRequest, validRequest);
  await deleteDoc(doc(organizer.db, publicRequest.path));
}
await expectPermissionDenied(() => updateDoc(doc(anonymous.db, eventRef.path), { acceptingRequests: false }), 'regia anonima');
await expectPermissionDenied(() => setDoc(doc(anonymous.db, `${requestPath}/votes/${anonymous.uid}`), { score: 6 }), 'punteggio fuori intervallo');
await expectPermissionDenied(() => getDoc(doc(anonymous.db, `${requestPath}/votes/${anonymous.uid}`)), 'lettura voto individuale');

const voters = await Promise.all(Array.from({ length: 100 }, (_, i) => makeClient(`voter-${i}`)));
const vote = async (client) => runTransaction(client.db, async tx => {
  const clientEventRef = doc(client.db, eventRef.path); const clientRequestRef = doc(client.db, requestPath); const voteRef = doc(client.db, `${requestPath}/votes/${client.uid}`);
  const event = await tx.get(clientEventRef); const request = await tx.get(clientRequestRef);
  assert.equal(event.data().race.activeRequestId, 'competitor-1');
  tx.set(voteRef, { score: 3 });
});
const results = await Promise.allSettled(voters.map(vote));
assert.equal(results.filter(r => r.status === 'fulfilled').length, 100);
const voteDocs = await getDocs(collection(organizer.db, `${requestPath}/votes`));
const voteTotal = voteDocs.docs.reduce((sum, snapshot) => sum + snapshot.data().score, 0);
assert.equal(voteDocs.size, 100);
assert.equal(voteTotal, 300);

const duplicate = await makeClient('duplicate');
const duplicateVote = () => vote(duplicate);
const duplicateResults = await Promise.allSettled([duplicateVote(), duplicateVote()]);
assert.equal(duplicateResults.filter(r => r.status === 'fulfilled').length, 1);

await updateDoc(eventRef, { race: { phase: 'VOTING', activeRequestId: 'competitor-2', revision: 2 } });
await expectPermissionDenied(() => updateDoc(doc(organizerTwo.db, eventRef.path), { race: { phase: 'VOTING', activeRequestId: 'competitor-1', revision: 2 } }), 'comando organizzatore obsoleto');
assert.equal((await getDoc(eventRef)).data().race.activeRequestId, 'competitor-2');
const staleVote = (client) => runTransaction(client.db, async tx => {
  const staleVoteRef = doc(client.db, `${requestPath}/votes/${client.uid}`);
  tx.set(staleVoteRef, { score: 3 });
});
await expectPermissionDenied(() => staleVote(voters[0]), 'voto concorrente precedente');
await updateDoc(eventRef, { acceptingRequests: false });
await expectPermissionDenied(async () => { const late = await makeClient('late'); await setDoc(doc(late.db, `events/${eventRef.id}/requests/late`), validRequest); }, 'iscrizione dopo chiusura');

const otherEvent = doc(organizer.db, 'events', 'serata-TEST02');
await setDoc(otherEvent, { name: 'Seconda serata', eventCode: 'TEST02', isActive: true, acceptingRequests: true,
  organizerUids: [organizer.uid], race: { phase: 'SETUP', activeRequestId: null, revision: 0 } });
assert.equal((await getDocs(collection(organizer.db, otherEvent.path, 'requests'))).size, 0);
const ownerEvents = await getDocs(query(collection(organizer.db, 'events'), where('organizerUids', 'array-contains', organizer.uid)));
assert.ok(ownerEvents.docs.some(event => event.id === eventRef.id));
assert.ok(ownerEvents.docs.some(event => event.id === otherEvent.id));
assert.equal((await getDocs(collection(organizer.db, eventRef.path, 'requests'))).size, 3);

const archive = { deletedAt: serverTimestamp(), isActive: false, acceptingRequests: false,
  race: { phase: 'CLOSED', activeRequestId: null, revision: 3 } };
await expectPermissionDenied(() => updateDoc(doc(anonymous.db, eventRef.path), archive), 'cancellazione anonima');
await updateDoc(eventRef, archive);
const publicEvents = await getDocs(query(collection(anonymous.db, 'events'), where('eventCode', '==', 'TEST01'), where('isActive', '==', true)));
assert.ok(publicEvents.empty);
await expectPermissionDenied(() => getDocs(collection(anonymous.db, eventRef.path, 'requests')), 'scaletta cancellata');
await expectPermissionDenied(() => updateDoc(eventRef, { isActive: true }), 'riattivazione involontaria');
assert.equal((await getDoc(otherEvent)).data().isActive, true);

console.log(JSON.stringify({ voters: 100, successfulVotes: voteDocs.size, voteTotal, average: voteTotal / voteDocs.size, duplicateAccepted: 1, staleVoteRejected: true, lateRequestRejected: true, anonymousAdminRejected: true, eventIsolationVerified: true, archiveVerified: true }));
await Promise.all(apps.map(deleteApp));
