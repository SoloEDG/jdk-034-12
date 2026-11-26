import { computed, nextTick, ref, watch } from 'vue';
import type { AudioOption, Limb, MoveAudio, SoundCode } from '../shared/types';
import { holdAt, routes, useWall } from '../features/wall';
import { balance, limbNames, useLimbs } from '../features/limbs';
import { useStamina } from '../features/stamina';
import { evaluate, failures, useActions } from '../features/actions';
import { useRecords } from '../features/records';
import { bindSound, sound } from '../features/audio/model/useAudio';
import { useAudioPrefs } from '../features/audio/model/useAudioPrefs';
import { useAudioAssignments } from '../features/audio/model/useAudioAssignments';
import { priorityTarget, useBlindSession } from '../features/audio/model/useBlindSession';
import { optionOf, type Candidate } from '../features/audio/model/prompt';
import { codeKey } from '../features/audio/lib/palette';

const LIMB_ORDER: Limb[] = ['lh', 'rh', 'lf', 'rf'];

export function useChallenge() {
  const wall = useWall();
  const limbs = useLimbs(wall.route.value.start);
  const stamina = useStamina(wall.route.value.energy);
  const actions = useActions(wall.route, limbs.contacts, limbs.selected, stamina.remaining);
  const records = useRecords();
  const prefs = useAudioPrefs();
  bindSound(prefs);
  const assignments = useAudioAssignments(wall.route, prefs);
  const session = useBlindSession();
  const busy = ref(false);
  const confusionPending = ref<SoundCode | null>(null);
  const confusionNote = ref('');
  const notice = ref('');

  const shownRoute = computed(() => routes.find(item => item.id === records.active.value?.routeId) ?? wall.route.value);
  const shownContacts = computed(() => {
    const frame = records.frame.value;
    return frame ? (frame.failure ? frame.before : frame.next) : limbs.contacts.value;
  });
  const shownBalance = computed(() => balance(shownRoute.value, shownContacts.value));
  const targetMark = computed(() => {
    const target = records.frame.value?.move.target ?? actions.target.value;
    return target ? holdAt(shownRoute.value, target) : null;
  });
  const reviewing = computed(() => Boolean(records.active.value));
  const locked = computed(() => Boolean(reviewing.value || actions.result.value));
  const blind = computed(() => prefs.blind.value && !reviewing.value);

  /**
   * 盲练时不显示可触及高亮与目标环：候选范围本身就是要靠耳朵判断的信息。
   * 身体已占用的点仍然显示，因为那是姿态而非答案。
   */
  const shownStates = computed(() => {
    if (reviewing.value) {
      return {
        ...Object.fromEntries(Object.values(shownContacts.value).map(id => [id, 'occupied'])),
        ...(targetMark.value ? { [targetMark.value.id]: 'target' } : {}),
      };
    }
    if (blind.value) {
      return Object.fromEntries(Object.values(limbs.contacts.value).map(id => [id, 'occupied']));
    }
    return actions.states.value;
  });

  /** 某个肢体在当前姿态下能落到、且听得到声音的岩点。 */
  function candidatesFor(limb: Limb): Candidate[] {
    if (locked.value) return [];
    const list: Candidate[] = [];
    for (const hold of wall.route.value.holds) {
      const preview = evaluate(wall.route.value, limbs.contacts.value, { limb, target: hold.id }, stamina.remaining.value);
      if (!preview || preview.failure === 'reach') continue;
      if (!codes.value[hold.id]) continue;
      list.push({ holdId: hold.id, risk: Boolean(preview.failure), preview });
    }
    return list;
  }

  const candidates = computed<Candidate[]>(() => candidatesFor(limbs.selected.value));

  const codes = computed(() => assignments.codes);
  const selectedCode = computed(() => actions.target.value ? codes.value[actions.target.value] ?? null : null);
  const lockedIds = computed(() => Object.keys(assignments.locks));

  /** 声音选项的显示名：盲练时用“候选 N”，看得见画面时用岩点号。 */
  const optionLabel = computed(() => {
    const map = new Map<string, string>();
    const prompt = session.prompt;
    if (!prompt) return map;
    prompt.options.forEach((option, index) => {
      map.set(option.holdId, blind.value ? '候选 ' + (index + 1) : option.holdId);
    });
    return map;
  });

  function replaySound(code: SoundCode | null | undefined) {
    if (!code) return;
    void sound.playCode(code);
    session.notePlayed();
  }

  function playTarget() {
    const target = session.target;
    if (!target) return;
    replaySound(target.code);
  }

  function playGroup(code: SoundCode) {
    replaySound(code);
  }

  /** 先听 A 再听 B，用于亲自核对一对冲突声音。 */
  async function compareSounds(a: SoundCode, b: SoundCode) {
    busy.value = true;
    try {
      await sound.playCode(a);
      session.notePlayed();
      await sound.playCode(b, { gap: 260 });
      session.notePlayed();
    } finally {
      busy.value = false;
    }
  }

  async function playAll() {
    const prompt = session.prompt;
    if (!prompt) return;
    busy.value = true;
    try {
      for (const group of prompt.groups) {
        await sound.playCode(group.members[0].code);
        session.notePlayed();
      }
    } finally {
      busy.value = false;
    }
  }

  /** 选中肢体即把当前可触及的岩点编码成声音。 */
  function openForLimb(limb: Limb = limbs.selected.value) {
    if (locked.value) return;
    actions.target.value = null;
    let list = candidatesFor(limb);
    if (!list.length) {
      // 这个姿态下该肢体没有可听落点：自动切到还有落点的肢体，并说明原因。
      const alternatives = LIMB_ORDER.filter(item => item !== limb && candidatesFor(item).length);
      if (!alternatives.length) {
        session.reset();
        notice.value = '当前姿态已没有可执行落点。';
        return;
      }
      const fallback = alternatives[0];
      notice.value = limbNames[limb] + ' 已无可听落点，已切到' + limbNames[fallback] + '。';
      limb = fallback;
      list = candidatesFor(limb);
    } else {
      notice.value = '';
    }
    if (limb !== limbs.selected.value) limbs.selected.value = limb;
    const built = session.open(
      limb,
      limbs.contacts.value,
      list,
      codes.value,
      prefs.confusionSet.value,
      {
        quiz: prefs.quiz.value,
        target: options => priorityTarget(options, wall.route.value.finish),
      },
    );
    if (!built) return;
    if (session.quiz) void playTarget();
    else if (blind.value && prefs.autoPlay.value) void playAll();
  }

  // 同步同步：落点一确定，动作预览/体力预扣立刻指向同一个岩点，避免中间态不一致。
  watch(() => session.resolved, option => {
    actions.target.value = option ? option.holdId : actions.target.value;
  }, { flush: 'sync' });

  function toggleBlind() {
    prefs.blind.value = !prefs.blind.value;
    if (!locked.value) openForLimb(limbs.selected.value);
  }

  function toggleQuiz() {
    prefs.quiz.value = !prefs.quiz.value;
    if (!locked.value) openForLimb(limbs.selected.value);
  }

  function chooseLimb(limb: Limb) {
    if (locked.value) return;
    openForLimb(limb);
  }

  function answerGroup(key: string) {
    const outcome = session.answerGroup(key);
    if ((outcome === 'done' || outcome === 'wrong' || outcome === 'confirm') && session.resolved) {
      replaySound(session.resolved.code);
    }
    return outcome;
  }

  function answerHold(holdId: string) {
    const outcome = session.answerHold(holdId);
    if ((outcome === 'done' || outcome === 'wrong') && session.resolved) replaySound(session.resolved.code);
    return outcome;
  }

  function confirmHold(holdId: string) {
    const option = session.confirm(holdId);
    if (option) replaySound(option.code);
    return option;
  }

  /** 重听同一题：不动出题目标，只清空本次作答。 */
  function retrySession() {
    if (!session.prompt) {
      openForLimb(limbs.selected.value);
      return;
    }
    session.retry();
    actions.target.value = null;
  }

  function markConfusion(code: SoundCode) {
    if (!confusionPending.value) {
      confusionPending.value = { ...code };
      confusionNote.value = '再点另一组的“记混”，就能把这对声音记为分不清。';
      return;
    }
    if (codeKey(confusionPending.value) === codeKey(code)) {
      confusionPending.value = null;
      confusionNote.value = '同一组声音不需要记录。';
      return;
    }
    const added = prefs.addConfusion(confusionPending.value, code);
    confusionNote.value = added ? '已记录易混声音，音码表重算中。' : '这对声音已经记录过了。';
    confusionPending.value = null;
  }

  function lockSound(holdId: string) {
    const code = codes.value[holdId];
    if (!code) return;
    if (assignments.isLocked(holdId)) {
      assignments.unlock(holdId);
      confusionNote.value = '已解锁 ' + holdId + ' 的声音。';
    } else {
      assignments.lockCurrent(holdId);
      confusionNote.value = '已锁定 ' + holdId + ' 的声音；重算不会改动它。';
    }
    replaySound(code);
  }

  function start(id: string) {
    records.close();
    wall.choose(id);
    limbs.reset(wall.route.value.start);
    stamina.reset(wall.route.value.energy);
    actions.reset();
    session.reset();
    confusionPending.value = null;
    confusionNote.value = '';
    notice.value = '';
    // 等这条路线的新音码方案算完再开听题，避免用上一条路线的分配。
    void nextTick(() => openForLimb('lh'));
  }

  function chooseHold(id: string) {
    if (locked.value || blind.value) return;
    const option = session.prompt ? optionOf(session.prompt, id) : null;
    if (option) {
      session.resolveDirect(id);
      replaySound(option.code);
      return;
    }
    actions.choose(id);
    replaySound(codes.value[id]);
  }

  function previewLabel(holdId: string) {
    return optionLabel.value.get(holdId) ?? holdId;
  }

  /**
   * 执行前冻结“这一次听到/选中的声音”。
   * 与 execute、扣体力、写记录共享同一份 actions.target 与 session 快照，
   * 保证听声、预览、体力与挑战记录指向同一个落点。
   */
  function audioRecord(): MoveAudio | null {
    const targetId = actions.target.value;
    if (!targetId) return null;
    const code = codes.value[targetId];
    if (!code) return null;
    const snap = session.done ? session.snapshot() : null;
    if (snap && snap.chosen.holdId === targetId) {
      return {
        mode: 'blind',
        quiz: snap.quiz,
        paletteId: assignments.palette.id,
        limb: limbs.selected.value,
        contacts: { ...(session.prompt?.contacts ?? limbs.contacts.value) },
        prompt: { ...snap.promptCode },
        options: snap.options.map(option => ({ ...option })),
        chosen: { ...snap.chosen },
        correct: snap.correct,
        viaConfirm: snap.viaConfirm,
        at: Date.now(),
      };
    }
    const known = session.prompt ? optionOf(session.prompt, targetId) : null;
    const chosen: AudioOption = known ?? {
      index: 0, holdId: targetId, code,
      risk: Boolean(actions.preview.value?.failure),
    };
    return {
      mode: 'blind',
      quiz: false,
      paletteId: assignments.palette.id,
      limb: limbs.selected.value,
      contacts: { ...(session.prompt?.contacts ?? limbs.contacts.value) },
      prompt: { ...chosen },
      options: session.prompt?.options.map(option => ({ ...option })) ?? [{ ...chosen }],
      chosen: { ...chosen },
      correct: true,
      viaConfirm: false,
      at: Date.now(),
    };
  }

  function execute() {
    if (locked.value) return;
    if (blind.value && !session.done) return;
    if (!actions.preview.value) return;
    const audio = audioRecord();
    const move = actions.execute(audio);
    if (!move) return;
    stamina.spend(move.cost);
    if (!move.failure) limbs.land(move.next);
    session.reset();
    if (actions.result.value) {
      records.add(wall.route.value.id, actions.result.value, actions.moves.value);
    } else {
      openForLimb(limbs.selected.value);
    }
  }

  const executionLabel = computed(() => {
    if (!actions.preview.value) return '';
    return previewLabel(actions.preview.value.move.target);
  });

  const confusionActive = computed(() => confusionPending.value !== null);

  // 音码表或锁定项变化会让方案重算；只在“还没作答”时刷新听题，别打断已选的落点。
  watch(() => assignments.assignment, () => {
    if (locked.value) return;
    if (session.phase === 'listening' || session.phase === 'confirming') openForLimb(limbs.selected.value);
  });

  return {
    ...wall, ...limbs, ...stamina, ...actions, ...records,
    prefs, assignments, session, sound,
    shownRoute, shownContacts, shownBalance, shownStates, targetMark, locked, blind, reviewing,
    candidates, codes, selectedCode, lockedIds, optionLabel,
    executionLabel, confusionPending, confusionNote, confusionActive, notice, busy,
    start, chooseLimb, chooseHold, execute, toggleBlind, toggleQuiz,
    playGroup, playTarget, playAll, compareSounds, answerGroup, answerHold, confirmHold,
    markConfusion, lockSound, replaySound, previewLabel, retrySession,
    failures,
  };
}
