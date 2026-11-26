import { watch } from 'vue';
import { createSoundEngine } from '../lib/play';
import type { AudioPrefsStore } from './useAudioPrefs';

/** AudioContext 只需一个；所有组件共享同一播放引擎。 */
export const sound = createSoundEngine();

export function bindSound(prefs: AudioPrefsStore) {
  sound.setMuted(prefs.muted.value);
  sound.setVolume(prefs.volume.value);
  watch(prefs.muted, value => sound.setMuted(value));
  watch(prefs.volume, value => sound.setVolume(value));
  return sound;
}
