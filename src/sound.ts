import { store } from "./store";

// Tiny synthesised sounds. Nothing plays until the player has tapped once.
let ac: AudioContext | null = null;
let muted = store.get("muted") === "1";

export function unlockAudio() {
  if (ac) { if (ac.state === "suspended") void ac.resume(); return; }
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ac = new Ctor();
  } catch { ac = null; }
}

export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; store.set("muted", m ? "1" : "0"); }

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.15, delay = 0, slideTo?: number) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  draw() { tone(500 + Math.random() * 200, 0.03, "sine", 0.02); },
  go() { tone(440, 0.12, "triangle", 0.1, 0, 660); },
  bounce(v: number) { tone(300 + Math.random() * 80, 0.05, "sine", Math.min(0.1, v * 0.012)); },
  fail() { tone(260, 0.4, "sawtooth", 0.07, 0, 90); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, "triangle", 0.12, i * 0.09)); },
  undo() { tone(380, 0.06, "square", 0.04); },
  tick() { tone(660, 0.08, "square", 0.06); },
};
