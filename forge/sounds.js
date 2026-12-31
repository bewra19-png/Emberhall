/* Every sound is made here from tones and noise, so there are no audio files to load. */
let ctx = null, noise = null, out = null;
let on = true;
try { on = localStorage.getItem("emberhall.sound") !== "off"; } catch { /* on */ }

export const soundOn = () => on;
export function setSound(value) {
  on = value;
  try { localStorage.setItem("emberhall.sound", value ? "on" : "off"); } catch { /* not remembered */ }
}

/* browsers only allow sound after a click or a key press */
export function unlockSound() {
  if (!ctx) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    ctx = new Audio();
    out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
}

function envelope(at, volume, attack, length) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  g.connect(out);
  return g;
}
function tone(type, from, to, length, volume, delay = 0, attack = 0.008) {
  const at = ctx.currentTime + delay, o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + length);
  o.connect(envelope(at, volume, attack, length));
  o.start(at);
  o.stop(at + length + 0.02);
}
function rush(filter, from, to, length, volume, delay = 0, attack = 0.008) {
  const at = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise;
  f.type = filter;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + length);
  s.connect(f);
  f.connect(envelope(at, volume, attack, length));
  s.start(at, Math.random() * 0.4);
  s.stop(at + length + 0.02);
}

const SOUNDS = {
  draw: () => rush("bandpass", 1200, 4200, 0.14, 0.35, 0, 0.04),
  play: () => { rush("lowpass", 1400, 200, 0.13, 0.6); tone("sine", 150, 60, 0.16, 0.5); },
  tap: () => rush("highpass", 2600, 3200, 0.05, 0.22),
  cast: () => { rush("bandpass", 400, 3000, 0.45, 0.22, 0, 0.2); tone("triangle", 330, 660, 0.4, 0.14, 0, 0.1); tone("sine", 495, 990, 0.45, 0.1, 0.06, 0.1); },
  attack: () => { rush("bandpass", 300, 1800, 0.22, 0.55, 0, 0.1); tone("sawtooth", 110, 55, 0.3, 0.18, 0.12); },
  hit: () => { tone("sine", 120, 38, 0.32, 0.9); rush("lowpass", 900, 100, 0.22, 0.6); },
  heal: () => { tone("sine", 660, 660, 0.25, 0.2); tone("sine", 990, 990, 0.4, 0.16, 0.09); },
  die: () => { rush("lowpass", 1800, 90, 0.5, 0.4, 0, 0.03); tone("triangle", 220, 70, 0.45, 0.2); },
  turn: () => { tone("sine", 587, 587, 0.5, 0.18); tone("sine", 880, 880, 0.7, 0.13, 0.1); },
  win: () => [392, 494, 587, 784].forEach((f, i) => tone("triangle", f, f, i === 3 ? 0.9 : 0.3, 0.3, i * 0.14)),
  lose: () => [294, 247, 196, 147].forEach((f, i) => tone("triangle", f, f * 0.97, i === 3 ? 1 : 0.35, 0.3, i * 0.2)),
};

const last = {};
export function play(name, delay = 0) {
  if (!on || !ctx || ctx.state !== "running" || document.hidden) return;
  setTimeout(() => {
    const now = performance.now();
    if (now - (last[name] ?? -1e9) < 90) return; // several of the same thing at once sound as one
    last[name] = now;
    SOUNDS[name]();
  }, delay);
}
