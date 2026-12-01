import { loadEnv } from 'vite';

const env = loadEnv('production', process.cwd());
const required = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];

const missing = required.filter(name => !env[name]?.trim());
const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim();
const invalidTarget = env.VITE_FIREBASE_EMULATORS?.trim().toLowerCase() !== 'false'
  || projectId === 'karaoke-test'
  || projectId?.startsWith('demo-')
  || env.VITE_FIREBASE_API_KEY?.trim() === 'emulator-api-key'
  || /^localhost(?::|$)|^127\./i.test(env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '');

if (missing.length || invalidTarget) {
  if (missing.length) console.error(`Configurazione Pages mancante: ${missing.join(', ')}`);
  if (invalidTarget) console.error('Per pubblicare, configura Firebase di produzione e imposta VITE_FIREBASE_EMULATORS=false.');
  process.exitCode = 1;
}

