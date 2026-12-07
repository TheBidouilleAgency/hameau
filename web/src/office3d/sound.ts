// Small sounds for the office, synthesised with Web Audio (no files): the portal's chime, a ping
// when someone waits for you, applause for a finished mission, and a faint murmur of the office.
// Off by default; the toggle is remembered.

const KEY = "hameau:sound";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let murmur: { src: AudioBufferSourceNode; lfo: OscillatorNode } | null = null;

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export const soundOn = () => stored() === "on";

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!soundOn()) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, out: master! };
}

/** Turns the sounds on or off (call from a click: browsers only start audio on a gesture). */
export function setSound(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* not remembered, still applied */
  }
  if (on) {
    audio();
    startMurmur();
  } else stopMurmur();
}

function tone(freq: number, at: number, dur: number, vol = 0.18, type: OscillatorType = "sine") {
  const a = audio();
  if (!a) return;
  const t = a.ctx.currentTime + at;
  const o = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(seconds: number): AudioBuffer | null {
  const a = audio();
  if (!a) return null;
  const buf = a.ctx.createBuffer(1, Math.floor(a.ctx.sampleRate * seconds), a.ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    // brown noise: soft, like a room
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  return buf;
}

export const sounds = {
  /** The Traverse: a rising sparkle. */
  traverse() {
    [880, 1175, 1568, 2093].forEach((f, k) => tone(f, k * 0.07, 0.5, 0.09, "triangle"));
  },
  /** Leaving through the Traverse: the sparkle, falling. */
  traverseOut() {
    [2093, 1568, 1175, 880].forEach((f, k) => tone(f, k * 0.07, 0.45, 0.07, "triangle"));
  },
  /** Someone waits for you: two soft notes. */
  ping() {
    tone(988, 0, 0.35, 0.16);
    tone(1319, 0.16, 0.5, 0.16);
  },
  /** A mission done: a little fanfare, then applause. */
  party() {
    [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.09, 0.6, 0.12, "triangle"));
    const a = audio();
    if (!a) return;
    for (let k = 0; k < 26; k++) {
      // claps: short bursts of filtered noise
      const buf = a.ctx.createBuffer(1, Math.floor(a.ctx.sampleRate * 0.05), a.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = a.ctx.createBufferSource();
      src.buffer = buf;
      const f = a.ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 1200 + Math.random() * 1400;
      const g = a.ctx.createGain();
      g.gain.value = 0.25 * (1 - k / 30);
      src.connect(f).connect(g).connect(a.out);
      src.start(a.ctx.currentTime + 0.45 + k * 0.07 + Math.random() * 0.05);
    }
  },
  /** A page turned (the register, a report handed over). */
  paper() {
    const a = audio();
    const buf = noise(0.18);
    if (!a || !buf) return;
    const src = a.ctx.createBufferSource();
    src.buffer = buf;
    const f = a.ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 2500;
    const g = a.ctx.createGain();
    g.gain.value = 0.35;
    src.connect(f).connect(g).connect(a.out);
    src.start();
  },
};

/** The murmur of the office, very low, looping. */
export function startMurmur() {
  const a = audio();
  if (!a || murmur) return;
  const buf = noise(4);
  if (!buf) return;
  const src = a.ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const f = a.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 420;
  f.Q.value = 0.7;
  const gain = a.ctx.createGain();
  gain.gain.value = 0.05;
  // voices come and go: a slow wobble on the volume
  const lfo = a.ctx.createOscillator();
  const depth = a.ctx.createGain();
  lfo.frequency.value = 0.13;
  depth.gain.value = 0.02;
  lfo.connect(depth).connect(gain.gain);
  lfo.start();
  src.connect(f).connect(gain).connect(a.out);
  src.start();
  murmur = { src, lfo };
}

export function stopMurmur() {
  murmur?.src.stop();
  murmur?.lfo.stop(); // the volume wobble kept running after each "off"
  murmur = null;
}
