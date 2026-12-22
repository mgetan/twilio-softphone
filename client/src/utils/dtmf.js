// Real DTMF (Dual-Tone Multi-Frequency) generator using Web Audio API
// High and Low frequency pairs per standard ITU-T Q.23:
//        1209 Hz  1336 Hz  1477 Hz  1633 Hz
// 697 Hz    1        2        3        A
// 770 Hz    4        5        6        B
// 852 Hz    7        8        9        C
// 941 Hz    *        0        #        D

const DTMF_FREQUENCIES = {
  '1': [697, 1209],
  '2': [697, 1336],
  '3': [697, 1477],
  'A': [697, 1633],
  '4': [770, 1209],
  '5': [770, 1336],
  '6': [770, 1477],
  'B': [770, 1633],
  '7': [852, 1209],
  '8': [852, 1336],
  '9': [852, 1477],
  'C': [852, 1633],
  '*': [941, 1209],
  '0': [941, 1336],
  '#': [941, 1477],
  'D': [941, 1633],
};

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

/**
 * Play a standard DTMF tone for a digit
 * @param {string} digit - '0'-'9', '*', '#', 'A'-'D'
 * @param {number} durationMs - duration in milliseconds (default 140ms)
 */
export function playDtmfTone(digit, durationMs = 140) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const freqs = DTMF_FREQUENCIES[String(digit).toUpperCase()];
  if (!freqs) return;

  const now = ctx.currentTime;
  const durationSec = durationMs / 1000;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc1.frequency.setValueAtTime(freqs[0], now);
  osc2.frequency.setValueAtTime(freqs[1], now);

  // Smooth attack and decay to prevent clicks
  gainNode.gain.setValueAtTime(0.001, now);
  gainNode.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
  gainNode.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

  osc1.connect(gainNode);
  osc2.connect(gainNode);
  gainNode.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + durationSec + 0.05);
  osc2.stop(now + durationSec + 0.05);
}

/**
 * Ringing sound synthesizer for outgoing/incoming call ringing preview
 */
let ringingInterval = null;

export function startRinging(type = 'us') {
  stopRinging();
  const ctx = getAudioContext();
  if (!ctx) return;

  const playRingBurst = () => {
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    // Standard US ring: 440 Hz + 480 Hz
    osc1.frequency.setValueAtTime(440, now);
    osc2.frequency.setValueAtTime(480, now);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.05);
    gain.gain.setValueAtTime(0.12, now + 1.8);
    gain.gain.linearRampToValueAtTime(0, now + 2.0);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 2.05);
    osc2.stop(now + 2.05);
  };

  playRingBurst();
  ringingInterval = setInterval(playRingBurst, 4000); // 2s ring, 2s silence
}

export function stopRinging() {
  if (ringingInterval) {
    clearInterval(ringingInterval);
    ringingInterval = null;
  }
}
