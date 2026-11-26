import { computed, reactive, ref } from 'vue';
import type { AudioOption, Contacts, Limb, SoundCode } from '../../../shared/types';
import { buildPrompt, groupOfHold, optionOf, type AudioPrompt, type Candidate, type SignalGroup } from './prompt';

export type BlindPhase = 'idle' | 'listening' | 'confirming' | 'resolved';

export interface BlindSnapshot {
  quiz: boolean;
  promptCode: AudioOption;
  options: AudioOption[];
  chosen: AudioOption;
  viaConfirm: boolean;
  correct: boolean;
}

/**
 * 一次“只靠听”的落点选择。
 *
 * - 听点（默认）：把当前可触及的岩点编码成声音，玩家逐一试听后挑一组；
 * - 点名（quiz）：系统先播放某个落点（优先终点与风险动作），玩家凭声音找出它。
 *
 * 若几个候选共用一组分不开的声音，作答会进入二次确认，只在这组候选里再点一次。
 * 无论哪条路径，最后都只有一个确定落点，动作预览、体力扣减与挑战记录都与它同源。
 */
export function useBlindSession() {
  const phase = ref<BlindPhase>('idle');
  const quiz = ref(false);
  const prompt = ref<AudioPrompt | null>(null);
  const target = ref<AudioOption | null>(null);
  const group = ref<SignalGroup | null>(null);
  const resolved = ref<AudioOption | null>(null);
  const pending = ref<AudioOption[]>([]);
  const viaConfirm = ref(false);
  const plays = ref(0);
  const wrongPicks = ref(0);

  const active = computed(() => phase.value !== 'idle');
  const listening = computed(() => phase.value === 'listening');
  const confirming = computed(() => phase.value === 'confirming');
  const done = computed(() => phase.value === 'resolved' && Boolean(resolved.value));
  const groups = computed(() => prompt.value?.groups ?? []);

  function reset() {
    phase.value = 'idle';
    quiz.value = false;
    prompt.value = null;
    target.value = null;
    group.value = null;
    resolved.value = null;
    pending.value = [];
    viaConfirm.value = false;
    plays.value = 0;
    wrongPicks.value = 0;
  }

  function open(
    limb: Limb,
    contacts: Contacts,
    list: Candidate[],
    codes: Record<string, SoundCode>,
    confusions: ReadonlySet<string>,
    options: { quiz?: boolean; target?: (options: AudioOption[]) => AudioOption | null } = {},
  ) {
    reset();
    const built = buildPrompt(limb, contacts, list, codes, confusions);
    if (!built) return null;
    prompt.value = built;
    quiz.value = options.quiz === true;
    if (quiz.value) {
      target.value = options.target?.(built.options) ?? built.options[0] ?? null;
      phase.value = target.value ? 'listening' : 'idle';
    } else {
      phase.value = 'listening';
    }
    return built;
  }

  function notePlayed() {
    plays.value++;
  }

  function finishWith(option: AudioOption, confirmed: boolean) {
    resolved.value = option;
    viaConfirm.value = confirmed;
    phase.value = 'resolved';
  }

  /**
   * 玩家点选一“组”作答。
   * @returns 'done' 已锁定；'confirm' 组内还有多个候选；'wrong' 听错（点名模式，已按误选结算）；'ignored' 无效
   */
  function answerGroup(key: string): 'done' | 'confirm' | 'wrong' | 'ignored' {
    if (!prompt.value || phase.value === 'resolved') return 'ignored';
    const chosen = prompt.value.groups.find(item => item.key === key);
    if (!chosen) return 'ignored';
    group.value = chosen;

    let wrong = false;
    if (quiz.value && target.value) {
      const targetGroup = groupOfHold(prompt.value, target.value.holdId);
      if (!targetGroup || targetGroup.key !== chosen.key) {
        wrong = true;
        wrongPicks.value++;
      }
    }

    // 自由听点：听得唯一，即锁定。
    if (chosen.members.length === 1) {
      finishWith(chosen.members[0], false);
      return wrong ? 'wrong' : 'done';
    }
    // 同组候选只能靠二次确认收窄；这里绝不替玩家默认选一个。
    // 即使听错（wrong），也要先在这一组里确认，最终记录才带 correct=false。
    pending.value = [...chosen.members];
    phase.value = 'confirming';
    return 'confirm';
  }

  /**
   * 重听同一道题：保留出题目标与候选集，只清掉作答状态。
   * 避免“重听”变成反复抽题。
   */
  function retry() {
    if (!prompt.value || !target.value && quiz.value) return;
    phase.value = 'listening';
    group.value = null;
    resolved.value = null;
    pending.value = [];
    viaConfirm.value = false;
    wrongPicks.value = 0;
  }

  /** 画面可见时直接点岩点；仍走同一套分组/二次确认逻辑。 */
  function answerHold(holdId: string): 'done' | 'confirm' | 'wrong' | 'ignored' {
    if (!prompt.value) return 'ignored';
    const chosen = groupOfHold(prompt.value, holdId);
    if (!chosen) return 'ignored';
    return answerGroup(chosen.key);
  }

  /** 不经过声音直接确定一个落点（画面模式点岩点）。 */
  function resolveDirect(holdId: string) {
    if (!prompt.value) return null;
    const option = optionOf(prompt.value, holdId);
    if (!option) return null;
    group.value = groupOfHold(prompt.value, holdId);
    finishWith(option, false);
    return option;
  }

  /** 二次确认：只接受缩小后集合里的落点。 */
  function confirm(holdId: string): AudioOption | null {
    if (!prompt.value || phase.value !== 'confirming') return null;
    if (!pending.value.some(option => option.holdId === holdId)) return null;
    const option = optionOf(prompt.value, holdId);
    if (!option) return null;
    finishWith(option, true);
    return option;
  }

  const correct = computed(() => {
    if (!resolved.value) return null;
    if (!quiz.value || !target.value) return true;
    return resolved.value.holdId === target.value.holdId;
  });

  function snapshot(): BlindSnapshot | null {
    if (!prompt.value || !resolved.value) return null;
    return {
      quiz: quiz.value,
      promptCode: { ...(target.value ?? resolved.value) },
      options: prompt.value.options.map(option => ({ ...option })),
      chosen: { ...resolved.value },
      viaConfirm: viaConfirm.value,
      correct: correct.value === true,
    };
  }

  return reactive({
    phase, quiz, prompt, target, group, resolved, pending, viaConfirm, plays, wrongPicks,
    active, listening, confirming, done, correct, groups,
    reset, open, notePlayed, answerGroup, answerHold, resolveDirect, confirm, retry, snapshot,
  });
}

export type BlindSession = ReturnType<typeof useBlindSession>;

/**
 * 出题：终点与风险动作获得更高权重（终点 ×4，风险 ×2），其余 ×1，
 * 保证它们被充分练习，但不至于每道题都只问终点。
 */
export function priorityTarget(options: AudioOption[], finishId: string, random = Math.random) {
  if (!options.length) return null;
  const pool: AudioOption[] = [];
  for (const option of options) {
    const weight = option.holdId === finishId ? 4 : option.risk ? 2 : 1;
    for (let i = 0; i < weight; i++) pool.push(option);
  }
  return pool[Math.floor(random() * pool.length)] ?? null;
}
