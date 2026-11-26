<script setup lang="ts">
import { Activity, ChevronRight, Mountain, Target } from 'lucide-vue-next';
import { computed } from 'vue';
import { RouteList, WallBoard } from '../features/wall';
import { ClimberPose, LimbControls, limbNames } from '../features/limbs';
import { StaminaGauge } from '../features/stamina';
import { ActionPanel } from '../features/actions';
import { AttemptList, AttemptReview } from '../features/records';
import { AudioReview, ConfusionBoard, ConflictBoard, SignalEditor, SoundLab, codeShort } from '../features/audio';
import { useChallenge } from './useChallenge';

const {
  routeId, shownRoute, shownContacts, selected, shownStates, shownBalance, targetMark, locked,
  remaining, max, preview, result, target, moves, attempts, active, frame, step, stored,
  start, chooseLimb, chooseHold, execute, open, close, jump, toggleBlind, toggleQuiz,
  prefs, assignments, session,
  codes, selectedCode, lockedIds,
  executionLabel, confusionNote, notice, busy,
  playGroup, playTarget, answerGroup, answerHold, confirmHold, markConfusion, lockSound, replaySound, retrySession,
  compareSounds,
} = useChallenge();

const caption = computed(() => active.value ? '历史记录 · 第 ' + (step.value + 1) + ' 步'
  : result.value === 'success' ? '完攀 · ' + moves.value.length + ' 步'
    : result.value === 'fall' ? '坠落 · 可从挑战记录回看'
      : limbNames[selected.value] + ' · ' + moves.value.length + ' 步');

const soundCodes = computed(() => Object.fromEntries(
  Object.entries(codes.value).map(([id, code]) => [id, codeShort(code)]),
));

const blind = computed(() => prefs.blind.value && !active.value);

function sample(code: import('../shared/types').SoundCode) {
  replaySound(code);
}

function strengthen() {
  prefs.setPalette(prefs.palette.value === 'mini' ? 'standard' : 'rich');
}
</script>

<template>
  <header class="masthead">
    <div class="brand"><span class="brand-icon"><Mountain :size="24" /></span><strong>CRUX</strong><span>攀岩路线挑战</span></div>
    <div class="top-status"><i></i> {{ active ? '历史回看' : result === 'success' ? '已完攀' : result === 'fall' ? '已结束' : blind ? '听声训练' : '抱石挑战' }}</div>
  </header>

  <main class="workspace">
    <div class="dashboard">
      <RouteList :active="routeId" :reviewing="Boolean(active)" @choose="start" />
      <WallBoard :route="shownRoute" :states="shownStates" :locked="locked || blind" :caption="caption" :blind="blind"
        :locked-ids="lockedIds" :sound-codes="soundCodes" @choose="chooseHold" @reset="start(routeId)">
        <template #climber>
          <ClimberPose :route="shownRoute" :contacts="shownContacts" :selected="frame?.move.limb ?? selected"
            :attempted="frame?.failure ? frame.move.target : targetMark?.id" />
        </template>
      </WallBoard>
      <aside class="console" aria-label="攀岩控制台">
        <div class="console-head"><Target :size="18" /><b>攀岩控制台</b></div>
        <div v-if="!active && !result" class="blind-quick">
          <button class="toggle" :class="{ on: prefs.blind.value }" :aria-pressed="prefs.blind.value" @click="toggleBlind">
            {{ prefs.blind.value ? '只听声音（点此切回画面）' : '显示画面（点此进入只听模式）' }}
          </button>
          <button class="toggle" :class="{ on: prefs.quiz.value }" :aria-pressed="prefs.quiz.value" @click="toggleQuiz">
            {{ prefs.quiz.value ? '出题考核：开' : '出题考核：关' }}
          </button>
        </div>
        <div v-if="frame && active">
          <StaminaGauge :remaining="frame.energyAfter" :max="shownRoute.energy" :pending="0" />
          <AttemptReview v-if="!frame.audio" :attempt="active" :frame="frame" :step="step" @jump="jump" @close="close" />
          <AudioReview v-else :attempt="active" :frame="frame" :step="step" :blind="prefs.blind.value"
            @jump="jump" @close="close" @play="replaySound" />
        </div>
        <template v-else>
          <StaminaGauge :remaining="remaining" :max="max" :pending="preview?.cost ?? 0" />
          <div class="balance-line"><span><Activity :size="15" /> 当前支撑</span><b>{{ shownBalance.margin }} 余量</b></div>
          <LimbControls :contacts="shownContacts" :selected="selected" :locked="locked" @choose="chooseLimb" />
          <SoundLab :groups="session.groups" :options="session.prompt?.options ?? []" :pending="session.pending"
            :phase="session.phase" :quiz="session.quiz" :plays="session.plays" :target="session.target"
            :resolved="session.resolved" :correct="session.correct" :via-confirm="session.viaConfirm"
            :finish-id="shownRoute.finish" :locked-ids="lockedIds" :blind="blind" :busy="busy"
            @play="playGroup" @replay="playTarget" @answer-group="answerGroup" @answer-hold="answerHold"
            @confirm="confirmHold" @reset="retrySession" @confusion="markConfusion" @lock="lockSound" />
          <p v-if="notice" class="confusion-toast" role="status">{{ notice }}</p>
          <p v-if="confusionNote" class="confusion-toast" role="status">{{ confusionNote }}</p>
          <ActionPanel :preview="preview" :invalid-target="Boolean(target && !preview)" :locked="locked || (blind && session.active && !session.done)"
            :label="executionLabel" :blind="blind" :chosen-code="selectedCode"
            :sound-locked="target ? lockedIds.includes(target) : false"
            @execute="execute" @play="selectedCode && replaySound(selectedCode)"
            @lock="target && lockSound(target)" />
          <button v-if="result" class="review-button" @click="attempts[0] && open(attempts[0])">回看本次挑战 <ChevronRight :size="16" /></button>
        </template>
      </aside>
    </div>

    <div class="sound-dashboard">
      <SignalEditor :prefs="prefs" :assignments="assignments"
        :summary="assignments.summary" :sample="sample"
        @lock-all="assignments.lockAll()" @unlock-all="assignments.unlockAll()" @strengthen="strengthen"
        @toggle-blind="toggleBlind" @toggle-quiz="toggleQuiz" />
      <ConfusionBoard :prefs="prefs" :sample="sample" />
      <div class="conflict-panel">
        <div class="section-heading"><h2>同姿态冲突</h2><span>{{ assignments.summary.total }} 处</span></div>
        <ConflictBoard :report="assignments.conflicts" :codes="codes" @play="sample" @compare="compareSounds" />
      </div>
    </div>

    <AttemptList :attempts="attempts" :stored="stored" @open="open" />
  </main>
</template>
