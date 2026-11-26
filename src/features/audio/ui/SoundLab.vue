<script setup lang="ts">
import { computed } from 'vue';
import { AudioLines, Check, Ear, Lock, LockOpen, Play, RotateCcw, TriangleAlert, Volume2 } from 'lucide-vue-next';
import type { AudioOption, SoundCode } from '../../../shared/types';
import { codeShort } from '../lib/palette';
import type { SignalGroup } from '../model/prompt';

const props = defineProps<{
  groups: SignalGroup[];
  options: AudioOption[];
  pending: AudioOption[];
  phase: string;
  quiz: boolean;
  plays: number;
  target: AudioOption | null;
  resolved: AudioOption | null;
  correct: boolean | null;
  viaConfirm: boolean;
  finishId: string;
  lockedIds: string[];
  blind: boolean;
  busy: boolean;
}>();

const emit = defineEmits<{
  play: [code: SoundCode];
  replay: [];
  answerGroup: [key: string];
  answerHold: [holdId: string];
  confirm: [holdId: string];
  reset: [];
  confusion: [code: SoundCode];
  lock: [holdId: string];
}>();

const phaseLabel = computed(() => {
  if (props.phase === 'confirming') return '二次确认';
  if (props.phase === 'resolved') return '已锁定落点';
  if (props.phase === 'listening') return props.quiz ? '听题' : '试听';
  return '待命';
});

function candidateNo(holdId: string) {
  return props.options.findIndex(option => option.holdId === holdId) + 1;
}

function groupNo(group: SignalGroup) {
  return props.groups.findIndex(item => item.key === group.key) + 1;
}

function lead(group: SignalGroup) {
  return group.members[0];
}

function canPick(option: AudioOption) {
  if (props.phase !== 'confirming') return true;
  return props.pending.some(item => item.holdId === option.holdId);
}
</script>

<template>
  <section class="sound-lab" aria-label="只听声音挑选落点">
    <div class="sound-head">
      <div class="sound-title"><AudioLines :size="17" /><b>听声落点</b><span class="sound-phase">{{ phaseLabel }}</span></div>
      <span class="sound-count">已播放 {{ plays }} 次</span>
    </div>

    <p v-if="phase === 'idle'" class="empty">选一个肢体后开始试听。</p>

    <template v-else>
      <p class="sound-hint">
        {{ phase === 'confirming'
          ? '这组声音对应多个候选，请再点一次确认落点。'
          : quiz
            ? '先听题目，再点出与它相同的那一组声音。'
            : '每组声音都可试听；点中哪一组，就执行那组里的落点。' }}
      </p>

      <div v-if="target" class="prompt-line">
        <button class="prompt-play" :disabled="busy" @click="emit('replay')"><Play :size="15" /> 重播题目</button>
        <span v-if="blind" class="prompt-hidden">题目音码已隐藏</span>
        <span v-else class="prompt-code">{{ codeShort(target.code) }}</span>
      </div>

      <ol class="option-list" :class="{ confirming: phase === 'confirming' }">
        <li v-for="group in groups" :key="group.key" class="option-card">
          <div class="option-main">
            <button class="option-play" :disabled="busy" :aria-label="'试听第 ' + groupNo(group) + ' 组声音'"
              @click="emit('play', lead(group).code)">
              <Volume2 :size="15" />
            </button>
            <button class="option-label" :disabled="phase === 'resolved' || busy" @click="emit('answerGroup', group.key)">
              <span class="option-index">声音 {{ groupNo(group) }}</span>
              <span v-if="blind" class="option-code">{{ group.members.length }} 个候选</span>
              <span v-else class="option-code">{{ codeShort(lead(group).code) }}</span>
              <span class="option-tail">{{ group.members.length > 1 ? '需二次确认' : '可直接锁定' }}</span>
            </button>
            <button class="option-confuse" :disabled="busy" :aria-label="'把第 ' + groupNo(group) + ' 组声音记为容易混淆'"
              @click="emit('confusion', lead(group).code)">
              <Ear :size="13" /> 记混
            </button>
          </div>
          <div class="option-choices">
            <button v-for="option in group.members" :key="option.holdId" class="option-choice"
              :class="{ chosen: resolved?.holdId === option.holdId, locked: lockedIds.includes(option.holdId), pending: pending.some(item => item.holdId === option.holdId) }"
              :disabled="phase === 'resolved' || !canPick(option)"
              @click="phase === 'confirming' ? emit('confirm', option.holdId) : emit('answerHold', option.holdId)">
              <Lock v-if="lockedIds.includes(option.holdId)" :size="12" />
              <span>{{ blind ? '候选 ' + candidateNo(option.holdId) : option.holdId }}</span>
              <em v-if="option.holdId === finishId">终点</em>
              <em v-else-if="option.risk && !blind" class="risk">风险</em>
              <span class="option-lock" :class="{ on: lockedIds.includes(option.holdId) }" role="button" tabindex="0"
                :aria-label="(lockedIds.includes(option.holdId) ? '解锁 ' : '锁定 ') + (blind ? '候选 ' + candidateNo(option.holdId) : option.holdId) + ' 的声音'"
                :title="lockedIds.includes(option.holdId) ? '解锁这个声音' : '锁定这个声音（重算时保持不变）'"
                @click.stop="emit('lock', option.holdId)"
                @keydown.enter.stop.prevent="emit('lock', option.holdId)"
                @keydown.space.stop.prevent="emit('lock', option.holdId)">
                <LockOpen v-if="lockedIds.includes(option.holdId)" :size="11" />
                <Lock v-else :size="11" />
              </span>
            </button>
          </div>
        </li>
      </ol>

      <p v-if="phase === 'resolved'" class="sound-result" :class="correct === false ? 'bad' : 'good'" role="status">
        <Check v-if="correct !== false" :size="15" />
        <TriangleAlert v-else :size="15" />
        <template v-if="quiz && correct === false">
          听错了：题目是 {{ blind ? '另一组' : codeShort(target!.code) }}，你选了 {{ blind ? '另一组' : codeShort(resolved!.code) }}。
        </template>
        <template v-else-if="viaConfirm">经二次确认锁定落点。</template>
        <template v-else>已按听到的声音锁定落点。</template>
        <button class="sound-reset" @click="emit('reset')"><RotateCcw :size="13" /> 重听本题</button>
      </p>
    </template>
  </section>
</template>
