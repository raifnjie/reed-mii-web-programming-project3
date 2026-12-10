/**
 * audio.js - generated holiday soundscape (Web Audio API, no audio files).
 *
 * Rules (rubric A4):
 *  - nothing plays until the player presses "Start music" (a user action)
 *  - "Stop music" silences everything
 *  - nothing auto-plays after a reload (the page always starts stopped)
 *
 * The soundscape responds to puzzle complexity and algorithm performance:
 *  setMood({ intensity: 0..1, tense: bool })
 *   intensity -> tempo and number of notes per bar
 *   tense     -> minor key (used when a solver hits its cutoff)
 */

const MAJOR = [0, 2, 4, 7, 9, 12];   // bright pentatonic
const MINOR = [0, 3, 5, 7, 10, 12];  // tense / cutoff
const ROOT = 392;                    // G4

let ctx = null;
let master = null;
let timer = null;
let playing = false;
let mood = { intensity: 0.3, tense: false };
let step = 0;

function ensureContext() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.18;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

/** A soft bell: sine + quiet octave, quick attack, slow decay. */
function bell(freq, when, length = 0.6, volume = 0.5) {
  [1, 2].forEach((mult, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(volume / (i + 1), when + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    osc.connect(gain).connect(master);
    osc.start(when);
    osc.stop(when + length + 0.05);
  });
}

function scheduleBar() {
  if (!playing) return;
  const scale = mood.tense ? MINOR : MAJOR;
  const notesPerBar = 3 + Math.round(mood.intensity * 5);   // 3..8 notes
  const beat = 0.42 - mood.intensity * 0.22;                 // faster when intense
  const now = ctx.currentTime + 0.05;
  for (let i = 0; i < notesPerBar; i++) {
    const degree = scale[(step * 3 + i * 2) % scale.length];
    bell(ROOT * Math.pow(2, degree / 12), now + i * beat, 0.9, 0.35);
  }
  bell(ROOT / 2, now, beat * notesPerBar, 0.2);  // low drone note
  step++;
  timer = setTimeout(scheduleBar, notesPerBar * beat * 1000);
}

export function startMusic() {
  ensureContext();
  if (playing) return;
  playing = true;
  scheduleBar();
}

export function stopMusic() {
  playing = false;
  clearTimeout(timer);
}

export function isPlaying() {
  return playing;
}

export function setMood(next) {
  mood = { ...mood, ...next };
  mood.intensity = Math.max(0, Math.min(1, mood.intensity));
}

/* -------- short effects (only when music/sound is switched on) -------- */

export function playMove() {
  if (!playing) return;
  bell(ROOT * 2, ctx.currentTime, 0.15, 0.25);
}

export function playInvalid() {
  if (!playing) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 140;
  gain.gain.setValueAtTime(0.3, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2);
  osc.connect(gain).connect(master);
  osc.start();
  osc.stop(ctx.currentTime + 0.25);
}

export function playVictory() {
  if (!playing) return;
  const now = ctx.currentTime;
  [0, 4, 7, 12, 16].forEach((semi, i) => {
    bell(ROOT * Math.pow(2, semi / 12), now + i * 0.12, 1.2, 0.5);
  });
}
