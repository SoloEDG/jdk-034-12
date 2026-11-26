import { computed, reactive, ref, watch } from 'vue';
import type { SoundCode } from '../../../shared/types';
import { normalizeCode, normalizePair, paletteOf, type PaletteId } from '../lib/palette';

export interface AudioPrefs {
  palette: PaletteId;
  muted: boolean;
  volume: number;
  /** 只听声音训练：关闭画面中的岩点标识 */
  blind: boolean;
  /** 点名模式：系统播放一个目标，玩家找出它 */
  quiz: boolean;
  /** 选中肢体后自动顺序播报候选 */
  autoPlay: boolean;
}

const prefsKey = 'crux-jdk034-audio-prefs-v2';
const locksKey = 'crux-jdk034-audio-locks-v2';
const confusionsKey = 'crux-jdk034-audio-confusions-v2';

function readJson(storage: Storage, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: Storage, key: string, value: unknown) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadPrefs(storage: Storage): AudioPrefs {
  const raw = readJson(storage, prefsKey) as Partial<AudioPrefs> | null;
  const palettes: PaletteId[] = ['mini', 'small', 'standard', 'rich'];
  return {
    palette: palettes.includes(raw?.palette as PaletteId) ? raw!.palette as PaletteId : 'standard',
    muted: raw?.muted === true,
    volume: typeof raw?.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : 0.72,
    blind: raw?.blind !== false,
    quiz: raw?.quiz === true,
    autoPlay: raw?.autoPlay !== false,
  };
}

/** 锁定键为 `路线/岩点`，同一岩点在三条路线上位置不同，必须分路线记忆。 */
export function lockKey(routeId: string, holdId: string) {
  return routeId + '/' + holdId;
}

export function parseLockKey(key: string) {
  const [routeId, holdId] = key.split('/');
  return routeId && holdId ? { routeId, holdId } : null;
}

export function loadLocks(storage: Storage): Record<string, SoundCode> {
  const raw = readJson(storage, locksKey);
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, SoundCode> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9_-]{1,12}\/[A-Za-z0-9_-]{1,12}$/.test(key)) continue;
    const code = normalizeCode(value);
    if (code) result[key] = code;
  }
  return result;
}

export function loadConfusions(storage: Storage): string[] {
  const raw = readJson(storage, confusionsKey);
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(normalizePair).filter((item): item is string => Boolean(item)))].slice(0, 200);
}

export function routeLocks(locks: Record<string, SoundCode>, routeId: string) {
  const prefix = routeId + '/';
  return Object.fromEntries(
    Object.entries(locks)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, code]) => [key.slice(prefix.length), code]),
  ) as Record<string, SoundCode>;
}

export function useAudioPrefs() {
  const storage = window.localStorage;
  const initial = loadPrefs(storage);
  const palette = ref<PaletteId>(initial.palette);
  const muted = ref(initial.muted);
  const volume = ref(initial.volume);
  const blind = ref(initial.blind);
  const quiz = ref(initial.quiz);
  const autoPlay = ref(initial.autoPlay);
  const remembered = ref(true);
  const locks = reactive<Record<string, SoundCode>>(loadLocks(storage));
  const confusions = ref<string[]>(loadConfusions(storage));
  const confusionSet = computed(() => new Set(confusions.value));
  const paletteDef = computed(() => paletteOf(palette.value));

  function persist() {
    const ok = writeJson(storage, prefsKey, {
      palette: palette.value, muted: muted.value, volume: volume.value,
      blind: blind.value, quiz: quiz.value, autoPlay: autoPlay.value,
    });
    if (!ok) remembered.value = false;
  }

  watch([palette, muted, volume, blind, quiz, autoPlay], persist, { flush: 'post' });

  function persistLocks() {
    const ok = writeJson(storage, locksKey, locks);
    if (!ok) remembered.value = false;
  }

  function persistConfusions() {
    const ok = writeJson(storage, confusionsKey, confusions.value);
    if (!ok) remembered.value = false;
  }

  function setPalette(id: PaletteId) {
    palette.value = id;
  }

  function lockCode(routeId: string, holdId: string, code: SoundCode) {
    locks[lockKey(routeId, holdId)] = { ...code };
    persistLocks();
  }

  function unlockCode(routeId: string, holdId: string) {
    delete locks[lockKey(routeId, holdId)];
    persistLocks();
  }

  function clearLocks() {
    for (const key of Object.keys(locks)) delete locks[key];
    persistLocks();
  }

  function addConfusion(a: SoundCode, b: SoundCode) {
    const key = normalizePair(
      [a.tone, a.rhythm, a.channel].join(':') + '|' + [b.tone, b.rhythm, b.channel].join(':'),
    );
    if (!key || confusions.value.includes(key)) return false;
    confusions.value = [...confusions.value, key].slice(0, 200);
    persistConfusions();
    return true;
  }

  function removeConfusion(key: string) {
    confusions.value = confusions.value.filter(item => item !== key);
    persistConfusions();
  }

  function clearConfusions() {
    confusions.value = [];
    persistConfusions();
  }

  return {
    palette, paletteDef, muted, volume, blind, quiz, autoPlay, remembered,
    locks, confusions, confusionSet,
    setPalette, lockCode, unlockCode, clearLocks, addConfusion, removeConfusion, clearConfusions,
  };
}

export type AudioPrefsStore = ReturnType<typeof useAudioPrefs>;
