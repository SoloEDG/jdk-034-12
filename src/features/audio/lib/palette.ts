import type { SoundCode } from '../../../shared/types';

export interface ToneDef {
  id: string;
  name: string;
  semitone: number;
  freq: number;
}

export interface RhythmDef {
  id: string;
  name: string;
  /** 单个音码内各拍的相对毫秒位置与时长 */
  pattern: Array<{ at: number; dur: number }>;
}

export interface ChannelDef {
  id: string;
  name: string;
  pan: number;
}

export const TONES: ToneDef[] = [
  { id: 'C4', name: 'C4', semitone: 0, freq: 261.63 },
  { id: 'D4', name: 'D4', semitone: 2, freq: 293.66 },
  { id: 'E4', name: 'E4', semitone: 4, freq: 329.63 },
  { id: 'G4', name: 'G4', semitone: 7, freq: 392.0 },
  { id: 'A4', name: 'A4', semitone: 9, freq: 440.0 },
];

export const RHYTHMS: RhythmDef[] = [
  { id: 'single', name: '单音', pattern: [{ at: 0, dur: 190 }] },
  { id: 'double', name: '双音', pattern: [{ at: 0, dur: 85 }, { at: 150, dur: 85 }] },
  { id: 'long-short', name: '长短', pattern: [{ at: 0, dur: 250 }, { at: 330, dur: 85 }] },
  { id: 'triplet', name: '三连', pattern: [{ at: 0, dur: 65 }, { at: 90, dur: 65 }, { at: 180, dur: 65 }] },
];

export const CHANNELS: ChannelDef[] = [
  { id: 'center', name: '居中', pan: 0 },
  { id: 'left', name: '左声道', pan: -0.82 },
  { id: 'right', name: '右声道', pan: 0.82 },
];

export type PaletteId = 'mini' | 'small' | 'standard' | 'rich';

export interface PaletteDef {
  id: PaletteId;
  name: string;
  note: string;
  tones: number[];
  rhythms: number[];
  channels: number[];
}

export const PALETTES: PaletteDef[] = [
  {
    id: 'mini', name: '极简', note: '2 音高 · 2 节奏 · 2 声道 = 8 音码，最省听觉负担',
    tones: [0, 4], rhythms: [0, 2], channels: [0, 1],
  },
  {
    id: 'small', name: '精简', note: '3 音高 · 2 节奏 · 2 声道 = 12 音码',
    tones: [0, 2, 4], rhythms: [0, 1], channels: [0, 1],
  },
  {
    id: 'standard', name: '标准', note: '4 音高 · 3 节奏 · 2 声道 = 24 音码，推荐',
    tones: [0, 2, 3, 4], rhythms: [0, 1, 2], channels: [0, 1],
  },
  {
    id: 'rich', name: '丰富', note: '5 音高 · 4 节奏 · 3 声道 = 60 音码，占用更多听力',
    tones: [0, 1, 2, 3, 4], rhythms: [0, 1, 2, 3], channels: [0, 1, 2],
  },
];

export const DEFAULT_PALETTE: PaletteId = 'standard';

/** 两个音码的听感分离度；低于阈值视为可能混淆。 */
export const SEPARATION_THRESHOLD = 0.55;

export function paletteOf(id: PaletteId): PaletteDef {
  return PALETTES.find(item => item.id === id) ?? PALETTES[2];
}

export function paletteCodes(palette: PaletteDef): SoundCode[] {
  const codes: SoundCode[] = [];
  for (const tone of palette.tones) {
    for (const rhythm of palette.rhythms) {
      for (const channel of palette.channels) codes.push({ tone, rhythm, channel });
    }
  }
  return codes;
}

export function codeKey(code: SoundCode): string {
  return code.tone + ':' + code.rhythm + ':' + code.channel;
}

export function sameCode(a: SoundCode, b: SoundCode): boolean {
  return a.tone === b.tone && a.rhythm === b.rhythm && a.channel === b.channel;
}

export function codeLabel(code: SoundCode): string {
  return (TONES[code.tone]?.name ?? '?') + ' · ' + (RHYTHMS[code.rhythm]?.name ?? '?') + ' · ' + (CHANNELS[code.channel]?.name ?? '?');
}

export function codeShort(code: SoundCode): string {
  return (TONES[code.tone]?.name ?? '?') + '/' + (RHYTHMS[code.rhythm]?.name ?? '?') + '/' + (CHANNELS[code.channel]?.name ?? '?');
}

export function pairKey(a: SoundCode, b: SoundCode): string {
  const ka = codeKey(a);
  const kb = codeKey(b);
  return ka < kb ? ka + '|' + kb : kb + '|' + ka;
}

export function parseCodeKey(key: string): SoundCode | null {
  const [tone, rhythm, channel] = key.split(':').map(Number);
  if (![tone, rhythm, channel].every(Number.isInteger)) return null;
  const code = normalizeCode({ tone, rhythm, channel });
  return code;
}

/** 音高差、节奏差、声道差三者取并集；用户自报的混淆对直接判 0。 */
export function separation(a: SoundCode, b: SoundCode, confusions?: ReadonlySet<string>): number {
  if (sameCode(a, b)) return 0;
  if (confusions && confusions.has(pairKey(a, b))) return 0;
  const toneA = TONES[a.tone]?.semitone ?? 0;
  const toneB = TONES[b.tone]?.semitone ?? 0;
  const tone = Math.min(1, Math.abs(toneA - toneB) / 5);
  const rhythm = a.rhythm === b.rhythm ? 0 : 0.7;
  // 居中 vs 单侧 0.75；左右反而最容易分开。任一项足够就能听出。
  const channel = a.channel === b.channel ? 0 : (a.channel === 0 || b.channel === 0 ? 0.75 : 1);
  return 1 - (1 - tone) * (1 - rhythm) * (1 - channel);
}

export function isDistinct(a: SoundCode, b: SoundCode, confusions?: ReadonlySet<string>): boolean {
  return separation(a, b, confusions) >= SEPARATION_THRESHOLD;
}

/**
 * 与整张音码表（以及已锁定的信号）都尽量拉开的“地标”音码，
 * 用于终点这类最优先的岩点。锁定信号永远不被挤占。
 */
export function landmarkCode(
  codes: SoundCode[],
  confusions?: ReadonlySet<string>,
  reserved: SoundCode[] = [],
): SoundCode {
  let best = codes[0];
  let bestScore = -1;
  for (const code of codes) {
    let min = 1;
    for (const other of codes) {
      if (sameCode(other, code)) continue;
      min = Math.min(min, separation(code, other, confusions));
    }
    for (const other of reserved) min = Math.min(min, separation(code, other, confusions));
    // 与锁定信号完全同码的直接排除，除非别无选择。
    if (reserved.some(other => sameCode(other, code))) min = -1;
    if (min > bestScore) {
      bestScore = min;
      best = code;
    }
  }
  return best;
}

export function normalizeCode(value: unknown): SoundCode | null {
  if (!value || typeof value !== 'object') return null;
  const code = value as Partial<SoundCode>;
  if (!Number.isInteger(code.tone) || !Number.isInteger(code.rhythm) || !Number.isInteger(code.channel)) return null;
  if (code.tone! < 0 || code.tone! >= TONES.length || code.rhythm! < 0 || code.rhythm! >= RHYTHMS.length
    || code.channel! < 0 || code.channel! >= CHANNELS.length) return null;
  return { tone: code.tone!, rhythm: code.rhythm!, channel: code.channel! };
}

export function normalizePair(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parts = value.split('|');
  if (parts.length !== 2 || parts[0] === parts[1]) return null;
  const a = parseCodeKey(parts[0]);
  const b = parseCodeKey(parts[1]);
  if (!a || !b) return null;
  return pairKey(a, b);
}
