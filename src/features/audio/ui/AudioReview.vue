<script setup lang="ts">
import { computed } from 'vue';
import { Check, Headphones, Info, Play, TriangleAlert, Volume2, X } from 'lucide-vue-next';
import type { Attempt, MoveRecord, SoundCode } from '../../../shared/types';
import { codeShort } from '../lib/palette';

const props = defineProps<{
  attempt: Attempt;
  frame: MoveRecord;
  step: number;
  blind: boolean;
}>();

const emit = defineEmits<{
  jump: [index: number];
  close: [];
  play: [code: SoundCode];
}>();

const audio = computed(() => props.frame.audio ?? null);

function play(option: { code: SoundCode } | null | undefined) {
  if (option) emit('play', option.code);
}
</script>

<template>
  <section class="console-section replay audio-review" aria-label="动作回看">
    <div class="section-heading"><h2>动作回看</h2>
      <button class="icon-button" aria-label="关闭回看" @click="emit('close')"><X :size="17" /></button>
    </div>
    <div class="review-nav">
      <button class="icon-button" aria-label="上一步" :disabled="step === 0" @click="emit('jump', step - 1)">‹</button>
      <b>第 {{ step + 1 }} / {{ attempt.moves.length }} 步</b>
      <button class="icon-button" aria-label="下一步" :disabled="step === attempt.moves.length - 1" @click="emit('jump', step + 1)">›</button>
    </div>

    <dl class="action-data">
      <div><dt>落点</dt><dd>{{ frame.before[frame.move.limb] }} → {{ frame.move.target }}</dd></div>
      <div><dt>体力变化</dt><dd>{{ frame.energyBefore }} → {{ frame.energyAfter }}</dd></div>
    </dl>

    <template v-if="audio">
      <div class="audio-review-head">
        <Headphones :size="14" />
        <span>{{ audio.quiz ? (audio.correct ? '听声作答 · 正确' : '听声作答 · 听错') : '自由试听' }}</span>
        <span v-if="audio.viaConfirm" class="review-chip">二次确认</span>
        <span v-if="audio.quiz && !audio.correct" class="review-chip bad"><TriangleAlert :size="11" /> 误选</span>
      </div>

      <div class="review-play-row">
        <button class="prompt-play" @click="play(audio.prompt)">
          <Play :size="14" /> 回听题目
        </button>
        <span v-if="!blind" class="prompt-code">{{ codeShort(audio.prompt.code) }}</span>
      </div>

      <ol class="review-options">
        <li v-for="option in audio.options" :key="option.holdId"
          :class="{ chosen: option.holdId === audio.chosen.holdId, missed: audio.quiz && !audio.correct && option.holdId === audio.prompt.holdId && option.holdId !== audio.chosen.holdId }">
          <button class="review-play" :aria-label="'回听 ' + option.holdId" @click="play(option)">
            <Volume2 :size="13" />
          </button>
          <b>{{ blind ? '候选 ' + (option.index + 1) : option.holdId }}</b>
          <span v-if="!blind" class="review-code">{{ codeShort(option.code) }}</span>
          <em v-if="option.holdId === audio.chosen.holdId" class="review-mark"><Check :size="11" /> 已选</em>
          <em v-else-if="option.holdId === audio.prompt.holdId" class="review-mark"><Info :size="11" /> 题目</em>
          <em v-if="option.holdId === frame.move.target" class="review-mark quiet">执行</em>
        </li>
      </ol>

      <p v-if="audio.quiz && !audio.correct" class="action-warning" role="status">
        题目是 {{ blind ? '另一组声音' : codeShort(audio.prompt.code) }}，实际选了 {{ blind ? '另一组' : codeShort(audio.chosen.code) }}，本次动作按所选落点结算。
      </p>
    </template>
    <p v-else class="empty">这一步没有音码记录（画面模式下的动作）。</p>

    <p v-if="frame.failure" class="action-warning" role="status">{{ frame.failure === 'reach' ? '超出可触及范围' : frame.failure === 'support' ? '身体支撑不足，发生失衡' : '剩余体力不足' }}</p>
  </section>
</template>
