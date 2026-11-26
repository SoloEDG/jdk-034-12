import type { SoundCode } from '../../../shared/types';
import { CHANNELS, RHYTHMS, TONES } from './palette';

export interface PlayOptions {
  /** 覆盖声像，例如“只听左耳”训练 */
  forcePan?: number;
  gain?: number;
  /** 播放前的静音间隔（毫秒），避免连播时粘连 */
  gap?: number;
}

/**
 * 一个很薄的 WebAudio 播放层：音高、节奏、声像各自对应听感中的一个维度。
 * 所有节点用完即弃，不保留长连接。
 */
export function createSoundEngine() {
  let context: AudioContext | null = null;
  let muted = false;
  let volume = 0.72;
  let pending = 0;
  let generation = 0;

  function ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!context || context.state === 'closed') {
      try {
        context = new Ctor();
      } catch {
        return null;
      }
    }
    if (context.state === 'suspended') void context.resume();
    return context;
  }

  function voice(audio: AudioContext, frequency: number, pan: number, at: number, duration: number, gainScale: number) {
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    const panner = audio.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    const start = at;
    const end = at + duration / 1000;
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.02, 0.3 * gainScale), start + 0.014);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(envelope);
    envelope.connect(panner);
    panner.connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
    return { oscillator, envelope, panner };
  }

  /** 播放一个音码：音高、节奏与声像三者共同构成它的“声音身份”。 */
  function playCode(code: SoundCode, options: PlayOptions = {}): Promise<void> {
    const audio = ensure();
    if (!audio || muted) return Promise.resolve();
    const tone = TONES[code.tone] ?? TONES[0];
    const rhythm = RHYTHMS[code.rhythm] ?? RHYTHMS[0];
    const channel = CHANNELS[code.channel] ?? CHANNELS[0];
    const pan = options.forcePan ?? channel.pan;
    const gainScale = (options.gain ?? 1) * volume;
    const generationAt = generation;
    const base = audio.currentTime + 0.035 + (options.gap ?? 0) / 1000;
    const nodes: Array<ReturnType<typeof voice>> = [];

    for (const beat of rhythm.pattern) {
      nodes.push(voice(audio, tone.freq, pan, base + beat.at / 1000, beat.dur, gainScale));
    }

    const span = Math.max(...rhythm.pattern.map(beat => beat.at + beat.dur));
    const duration = span + 120;
    pending++;
    return new Promise(resolve => {
      window.setTimeout(() => {
        pending = Math.max(0, pending - 1);
        if (generation !== generationAt) return;
        for (const node of nodes) {
          try {
            node.oscillator.disconnect();
            node.envelope.disconnect();
            node.panner.disconnect();
          } catch {
            /* 已释放 */
          }
        }
        resolve();
      }, duration + 80);
    });
  }

  function playSequence(codes: SoundCode[], options: PlayOptions = {}) {
    let chain = Promise.resolve();
    codes.forEach((code, index) => {
      chain = chain.then(() => playCode(code, { ...options, gap: index === 0 ? options.gap : 160 }));
    });
    return chain;
  }

  function stop() {
    generation++;
    pending = 0;
    if (!context) return;
    try {
      void context.close();
    } catch {
      /* 忽略关闭失败 */
    }
    context = null;
  }

  return {
    playCode,
    playSequence,
    stop,
    get muted() {
      return muted;
    },
    setMuted(next: boolean) {
      muted = next;
      if (next) stop();
    },
    get volume() {
      return volume;
    },
    setVolume(next: number) {
      volume = Math.max(0, Math.min(1, next));
    },
    get busy() {
      return pending > 0;
    },
    get ready() {
      return Boolean(context);
    },
  };
}

export type SoundEngine = ReturnType<typeof createSoundEngine>;
