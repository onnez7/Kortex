import type { PomodoroChimeKind } from '@kortex/shared';
import { resolveMediaUrl } from './apiClient.js';

/**
 * Pure Web Audio API Soundscape & Chime Synthesizer (`pomodoro_tones.py` port)
 * Works 100% offline on PC, Web, and Mobile without external audio dependencies.
 */

let audioCtx: AudioContext | null = null;
let activeNoiseNode: AudioNode | null = null;
let activeGainNode: GainNode | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

export function playPomodoroChime(
  kind: PomodoroChimeKind,
  customAudioUrl?: string
): void {
  if (kind === 'off') return;
  if (kind === 'custom' && customAudioUrl) {
    try {
      const audio = new Audio(resolveMediaUrl(customAudioUrl));
      audio.volume = 0.85;
      void audio.play().catch(() => {});
    } catch {
      // ignore
    }
    return;
  }
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const freqs =
    kind === 'zen_bowl'
      ? [293.66, 587.33, 880]
      : kind === 'woodblock'
        ? [740, 1108.73]
        : [523.25, 659.25, 783.99];
  const duration = kind === 'zen_bowl' ? 3.2 : kind === 'woodblock' ? 0.35 : 1.6;

  freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'woodblock' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(f, now + idx * 0.08);
    gain.gain.setValueAtTime(0.001, now + idx * 0.08);
    gain.gain.exponentialRampToValueAtTime(0.14 / (idx + 1), now + idx * 0.08 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + idx * 0.08);
    osc.stop(now + idx * 0.08 + duration + 0.05);
  });
}

export function setAmbientSoundscape(
  mode: 'off' | 'rain' | 'brown_noise' | 'forest'
): void {
  if (activeNoiseNode) {
    try {
      activeNoiseNode.disconnect();
      activeGainNode?.disconnect();
    } catch {
      // ignore
    }
    activeNoiseNode = null;
    activeGainNode = null;
  }

  if (mode === 'off') return;
  const ctx = getCtx();
  if (!ctx) return;

  const bufferSize = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let lastOut = 0.0;
  for (let i = 0; i < bufferSize; i++) {
    const white = Math.random() * 2 - 1;
    if (mode === 'brown_noise') {
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 3.2;
    } else {
      data[i] = white * 0.5;
    }
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;

  const filter = ctx.createBiquadFilter();
  if (mode === 'rain') {
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.7;
  } else if (mode === 'forest') {
    filter.type = 'lowpass';
    filter.frequency.value = 550;
  } else {
    filter.type = 'lowpass';
    filter.frequency.value = 320;
  }

  const gain = ctx.createGain();
  gain.gain.value = 0.045;

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start();

  activeNoiseNode = noise;
  activeGainNode = gain;
}
