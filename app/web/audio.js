// Optional restrained sonification for Aeviternity 5.
// Starts strictly silent until user interaction. Emits one soft dry pair of tones
// separated spatially by the two tips when a player previews or an agent forecasts.

let ctx = null;
let enabled = false;

function unlock() {
  if (typeof window === 'undefined') return false;
  if (!ctx && (window.AudioContext || window.webkitAudioContext)) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  return Boolean(ctx);
}

function setEnabled(flag) {
  enabled = Boolean(flag);
  if (enabled) unlock();
  return enabled;
}

function isEnabled() {
  return enabled;
}

function playDryTone(freq, pan, gainPeak, delaySec = 0) {
  if (!ctx || !enabled) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-0.8, Math.min(0.8, pan)), now);
    osc.connect(amp).connect(panner).connect(ctx.destination);
  } else {
    osc.connect(amp).connect(ctx.destination);
  }
  osc.start(now);
  osc.stop(now + 0.26);
}

// Player forecast preview: crisp soft ivory interval (two dry tones).
function chimePreview() {
  if (!enabled) return;
  unlock();
  playDryTone(392, -0.35, 0.04, 0);
  playDryTone(494, 0.35, 0.035, 0.09);
}

// Endogenous forecast motif: same interval localized to the simulated subject.
function chimeAgent(pan = 0, register = 1.0, volume = 0.025) {
  if (!enabled) return;
  unlock();
  playDryTone(392 * register, pan - 0.12, volume, 0);
  playDryTone(494 * register, pan + 0.12, volume * 0.85, 0.11);
}

module.exports = { unlock, setEnabled, isEnabled, chimePreview, chimeAgent };
