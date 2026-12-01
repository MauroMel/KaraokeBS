
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? 'emulator-api-key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? 'localhost',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID ?? 'karaoke-test',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ?? 'karaoke-test.appspot.com',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '000000000000',
  appId: import.meta.env.VITE_FIREBASE_APP_ID ?? '1:000000000000:web:test',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const useFirebaseEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === 'true';
if (useFirebaseEmulators) {
  connectAuthEmulator(auth, import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL ?? 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, import.meta.env.VITE_FIREBASE_FIRESTORE_HOST ?? '127.0.0.1', Number(import.meta.env.VITE_FIREBASE_FIRESTORE_PORT ?? 8080));
}

export async function ensureAnonymousIdentity() {
  if (auth.currentUser) return auth.currentUser;
  const credential = await signInAnonymously(auth);
  return credential.user;
}

export async function assertFirebaseReady() {
  try {
    await fetch(useFirebaseEmulators ? (import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL ?? 'http://127.0.0.1:9099') : 'https://firebase.google.com/generate_204', { mode: 'no-cors' });
  } catch {
    throw new Error(useFirebaseEmulators ? 'Firebase Emulator non raggiungibile. Avvia npm run emulators:test.' : 'Firebase non raggiungibile.');
  }
}
