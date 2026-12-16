// Small shared helpers (previously copy-pasted across games).

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function shuffleArr(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// --- Web Speech: English pronunciation ---
// Voice list loads async in some browsers; track readiness instead of
// speaking before any voice exists (which gets silently dropped).
let voicesReady = false;
function refreshVoices() {
  try {
    voicesReady = 'speechSynthesis' in window && speechSynthesis.getVoices().length > 0;
  } catch (e) {
    voicesReady = false;
  }
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoices();
  try { speechSynthesis.addEventListener('voiceschanged', refreshVoices); } catch (e) { /* noop */ }
}

// Returns true when the utterance was accepted by the browser.
export function speakEnglish(text, { rate = 0.9, interrupt = false, enabled = true } = {}) {
  if (!enabled || !text || !('speechSynthesis' in window) || !voicesReady) return false;
  try {
    if (interrupt) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate;
    u.pitch = 1;
    // Prefer an English voice; fall back to the default voice (e.g. zh-only
    // systems) so English text is still attempted instead of dropped.
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => /^en[-_]/i.test(x.lang) || /english/i.test(x.name)) || voices[0];
    if (v) { u.voice = v; u.lang = v.lang; }
    speechSynthesis.speak(u);
    return !!(speechSynthesis.speaking || speechSynthesis.pending);
  } catch (e) {
    return false;
  }
}
