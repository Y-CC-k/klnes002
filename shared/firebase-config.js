// Shared Firebase config for all games (single source of truth).
// NOTE: the web apiKey is a public project identifier, not a secret —
// data protection must come from Realtime Database rules (firebase.rules.json),
// which are currently permissive for classroom use. Tighten rules before
// using this project for anything sensitive.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCUXXNAWOPs1t0Oxl5H4uHBljnY4gomshU',
  authDomain: 'klnes-a22f1.firebaseapp.com',
  databaseURL: 'https://klnes-a22f1-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'klnes-a22f1',
  storageBucket: 'klnes-a22f1.firebasestorage.app',
  messagingSenderId: '763557290875',
  appId: '1:763557290875:web:b3481058bb30c25d22d3de',
  measurementId: 'G-7342ZGXZN2',
};

// Allow hex-ocean-sandbox to override via ?fbconfig={...} URL param.
export function firebaseConfigWithOverride(search = '') {
  try {
    const raw = new URLSearchParams(search).get('fbconfig');
    if (raw) return { ...FIREBASE_CONFIG, ...JSON.parse(decodeURIComponent(raw)) };
  } catch (e) { /* ignore malformed param */ }
  return FIREBASE_CONFIG;
}
