import { computed, reactive, ref, watch, type Ref } from 'vue';
import type { Route, SoundCode } from '../../../shared/types';
import { analysisFor } from '../lib/analyze';
import { solve, type Assignment, type ConflictReport, type SolveResult } from '../lib/solve';
import { paletteOf } from '../lib/palette';
import { lockKey, routeLocks, type AudioPrefsStore } from './useAudioPrefs';

export interface SolveBundle {
  assignment: Assignment;
  result: SolveResult;
}

/**
 * “音码表 + 锁定音码 + 自报混淆对 → 全路线音码方案”的重算。
 * 求解是纯函数；锁定项原样传入，任何冲突只落在 conflicts 报告里，绝不回写锁定值。
 */
export function useAudioAssignments(route: Ref<Route>, prefs: AudioPrefsStore) {
  const version = ref(1);
  const lastDuration = ref(0);
  const bundle = ref<SolveBundle | null>(null);

  const locks = computed<Record<string, SoundCode>>(() => routeLocks(prefs.locks, route.value.id));
  const confusions = computed(() => prefs.confusionSet.value);
  const palette = computed(() => paletteOf(prefs.palette.value));
  const analysis = computed(() => analysisFor(route.value));

  function compute() {
    const started = performance.now();
    const result = solve({
      analysis: analysis.value,
      palette: palette.value,
      confusions: confusions.value,
      locks: locks.value,
      holdIds: route.value.holds.map(hold => hold.id),
      finishId: route.value.finish,
      version: version.value,
    });
    lastDuration.value = Math.round(performance.now() - started);
    bundle.value = { assignment: result.assignment, result };
    return result.assignment;
  }

  function recompute() {
    version.value++;
    return compute();
  }

  watch(
    () => [route.value.id, prefs.palette.value, JSON.stringify(locks.value), [...prefs.confusions.value].sort().join(',')].join('|'),
    () => recompute(),
    { immediate: true },
  );

  const assignment = computed(() => bundle.value?.assignment ?? null);
  const codes = computed<Record<string, SoundCode>>(() => assignment.value?.codes ?? {});
  const conflicts = computed<ConflictReport | null>(() => bundle.value?.result.conflicts ?? null);
  const summary = computed(() => {
    const report = conflicts.value;
    return {
      total: report?.total ?? 0,
      priority: report?.priority.length ?? 0,
      confirm: report?.confirm.length ?? 0,
      locked: report?.locked.length ?? 0,
    };
  });

  function lockCurrent(holdId: string) {
    const code = codes.value[holdId];
    if (!code) return false;
    prefs.lockCode(route.value.id, holdId, code);
    return true;
  }

  function unlock(holdId: string) {
    prefs.unlockCode(route.value.id, holdId);
  }

  function isLocked(holdId: string) {
    return Boolean(locks.value[holdId]);
  }

  function overrideLock(holdId: string, code: SoundCode) {
    prefs.lockCode(route.value.id, holdId, code);
  }

  /** 锁定音码是否在当前音码表里。若不在，保留原音码并显式提示。 */
  const orphanLocks = computed(() => {
    const keys = new Set(palette.value.tones.flatMap(tone => palette.value.rhythms.flatMap(rhythm =>
      palette.value.channels.map(channel => tone + ':' + rhythm + ':' + channel))));
    return Object.entries(locks.value)
      .filter(([, code]) => !keys.has(code.tone + ':' + code.rhythm + ':' + code.channel))
      .map(([holdId, code]) => ({ holdId, code }));
  });

  function lockAll() {
    for (const [holdId, code] of Object.entries(codes.value)) prefs.lockCode(route.value.id, holdId, code);
  }

  function unlockAll() {
    for (const holdId of Object.keys(locks.value)) prefs.unlockCode(route.value.id, holdId);
  }

  const lockList = computed(() => Object.entries(locks.value).map(([holdId, code]) => ({
    holdId,
    code,
    key: lockKey(route.value.id, holdId),
    inPalette: !orphanLocks.value.some(item => item.holdId === holdId),
  })));

  return reactive({
    version,
    lastDuration,
    locks,
    confusions,
    palette,
    analysis,
    assignment,
    codes,
    conflicts,
    summary,
    orphanLocks,
    lockList,
    recompute,
    lockCurrent,
    unlock,
    isLocked,
    overrideLock,
    lockAll,
    unlockAll,
  });
}

export type AudioAssignments = ReturnType<typeof useAudioAssignments>;
