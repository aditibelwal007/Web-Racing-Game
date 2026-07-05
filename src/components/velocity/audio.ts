let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function ensure() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
  }
  return ctx;
}

export function setSfxVolume(v: number) {
  ensure();
  if (master) master.gain.value = v;
}

export function resume() {
  const c = ensure();
  if (c && c.state === "suspended") c.resume();
}

function beep(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.3) {
  const c = ensure(); if (!c || !master) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.value = 0;
  g.gain.linearRampToValueAtTime(gain, c.currentTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  o.connect(g); g.connect(master);
  o.start();
  o.stop(c.currentTime + dur + 0.02);
}

export const sfx = {
  coin: () => { beep(880, 0.08, "square", 0.15); setTimeout(() => beep(1320, 0.1, "square", 0.15), 60); },
  crash: () => {
    const c = ensure(); if (!c || !master) return;
    const bufferSize = c.sampleRate * 0.35;
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const src = c.createBufferSource();
    const g = c.createGain();
    g.gain.value = 0.5;
    src.buffer = buffer;
    src.connect(g); g.connect(master);
    src.start();
  },
  nitro: () => { beep(220, 0.4, "sawtooth", 0.25); beep(440, 0.4, "sawtooth", 0.15); },
  shield: () => { beep(660, 0.15, "triangle", 0.2); setTimeout(() => beep(990, 0.15, "triangle", 0.2), 80); },
  click: () => beep(600, 0.05, "square", 0.1),
  lane: () => beep(400, 0.04, "sine", 0.08),
  unlock: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.12, "triangle", 0.2), i * 90)); },
};

let engineOsc: OscillatorNode | null = null;
let engineGain: GainNode | null = null;
export function engineStart() {
  const c = ensure(); if (!c || !master || engineOsc) return;
  engineOsc = c.createOscillator();
  engineGain = c.createGain();
  engineOsc.type = "sawtooth";
  engineOsc.frequency.value = 80;
  engineGain.gain.value = 0.05;
  engineOsc.connect(engineGain); engineGain.connect(master);
  engineOsc.start();
}
export function engineUpdate(speed: number) {
  if (!engineOsc || !ctx) return;
  engineOsc.frequency.setTargetAtTime(60 + speed * 20, ctx.currentTime, 0.08);
}
export function engineStop() {
  if (engineOsc) { try { engineOsc.stop(); } catch { /* ignore */ } engineOsc = null; engineGain = null; }
}

// ---------- Music loop ----------
let musicGain: GainNode | null = null;
let musicTimer: ReturnType<typeof setInterval> | null = null;
let musicVol = 0.3;

const MUSIC_PATTERN = [
  [220, 330, 440], [246, 370, 493], [196, 293, 392], [174, 261, 349],
];

export function setMusicVolume(v: number) {
  musicVol = v;
  if (musicGain) musicGain.gain.value = v * 0.15;
}

export function musicStart() {
  const c = ensure(); if (!c || !master || musicTimer) return;
  musicGain = c.createGain();
  musicGain.gain.value = musicVol * 0.15;
  musicGain.connect(master);
  let step = 0;
  const tick = () => {
    if (!c || !musicGain) return;
    const chord = MUSIC_PATTERN[step % MUSIC_PATTERN.length];
    chord.forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = f;
      g.gain.value = 0;
      g.gain.linearRampToValueAtTime(0.25, c.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.5);
      o.connect(g); g.connect(musicGain!);
      o.start();
      o.stop(c.currentTime + 0.55);
    });
    step++;
  };
  tick();
  musicTimer = setInterval(tick, 500);
}

export function musicStop() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
  if (musicGain) { try { musicGain.disconnect(); } catch { /* ignore */ } musicGain = null; }
}