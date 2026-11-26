export type Limb = 'lh' | 'rh' | 'lf' | 'rf';
export type Contacts = Record<Limb, string>;
export type HoldKind = 'jug' | 'edge' | 'slope' | 'step';

export interface Point {
  x: number;
  y: number;
}

export interface Hold extends Point {
  id: string;
  kind: HoldKind;
  angle: number;
}

export interface Route {
  id: string;
  name: string;
  grade: string;
  color: string;
  tilt: number;
  energy: number;
  start: Contacts;
  finish: string;
  holds: Hold[];
}

export interface Move {
  limb: Limb;
  target: string;
}

export interface Balance {
  margin: number;
  span: number;
}

export type Failure = 'reach' | 'support' | 'energy';

export interface Preview {
  move: Move;
  next: Contacts;
  cost: number;
  distance: number;
  reach: number;
  support: Balance;
  landing: Balance;
  failure: Failure | null;
}

export interface SoundCode {
  tone: number;
  rhythm: number;
  channel: number;
}

export interface AudioOption {
  index: number;
  holdId: string;
  code: SoundCode;
  /** 在本次候选中是否属于风险动作 */
  risk: boolean;
}

export interface MoveAudio {
  mode: 'blind';
  /** true = 系统出题考核；false = 自己试听挑选 */
  quiz: boolean;
  paletteId: string;
  limb: Limb;
  contacts: Contacts;
  /** 实际播放的题目音码；自选模式下即 chosen */
  prompt: AudioOption;
  /** 当时给出的全部候选，逐项可回听 */
  options: AudioOption[];
  chosen: AudioOption;
  correct: boolean;
  /** 是否经过二次确认才锁定 */
  viaConfirm: boolean;
  at: number;
}

export interface MoveRecord extends Preview {
  before: Contacts;
  energyBefore: number;
  energyAfter: number;
  audio?: MoveAudio;
}

export interface Attempt {
  id: string;
  routeId: string;
  result: 'success' | 'fall';
  moves: MoveRecord[];
  at: number;
}
