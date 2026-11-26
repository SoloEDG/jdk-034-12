<script setup lang="ts">
import { computed } from 'vue';
import { CircleHelp, Ear, Music2, Play, ShieldCheck, X } from 'lucide-vue-next';
import type { SoundCode } from '../../../shared/types';
import { TONES, RHYTHMS, CHANNELS, codeShort, parseCodeKey, SEPARATION_THRESHOLD, separation } from '../lib/palette';
import type { AudioPrefsStore } from '../model/useAudioPrefs';

const props = defineProps<{ prefs: AudioPrefsStore; sample: (code: SoundCode) => void }>();

const pairs = computed(() => [...props.prefs.confusions.value]);

function decode(pair: string) {
  const [a, b] = pair.split('|');
  return { left: parseCodeKey(a), right: parseCodeKey(b) };
}

function label(code: SoundCode | null) {
  return code ? codeShort(code) : '?';
}

function separationText(pair: string) {
  const { left, right } = decode(pair);
  if (!left || !right) return '';
  return Math.round(separation(left, right, new Set()) * 100) + '%';
}
</script>

<template>
  <section class="console-section confusion-board" aria-label="自报易混声音">
    <div class="confusion-head">
      <h2><Ear :size="16" /> 易混声音</h2>
      <span>{{ pairs.length }} 对</span>
    </div>
    <p class="editor-note">
      {{ pairs.length
        ? '这些声音对会被当作同一个声音：求解器不再指望靠它们区分候选，落进同一候选组时直接进入二次确认。'
        : '把训练中听混的两个声音记下来，求解器会避免把它们留给同一姿态的候选。' }}
    </p>

    <div class="confusion-add">
      <span class="confusion-swatches">
        <button v-for="tone in TONES" :key="tone.id" class="swatch" :title="'试听 ' + tone.name"
          @click="sample({ tone: TONES.indexOf(tone), rhythm: 0, channel: 0 })">{{ tone.name.replace('4', '') }}</button>
      </span>
      <small>听声训练里每组右侧的“记混”，可直接记下当前这组声音。</small>
    </div>

    <p v-if="!pairs.length" class="empty"><CircleHelp :size="14" /> 还没有记录易混声音对。</p>
    <ol v-else class="confusion-list">
      <li v-for="pair in pairs" :key="pair">
        <div class="confusion-pair">
          <button class="confusion-side" @click="decode(pair).left && sample(decode(pair).left!)">
            <Play :size="11" /> {{ label(decode(pair).left) }}
          </button>
          <Music2 :size="12" />
          <button class="confusion-side" @click="decode(pair).right && sample(decode(pair).right!)">
            <Play :size="11" /> {{ label(decode(pair).right) }}
          </button>
          <span class="confusion-score">{{ separationText(pair) }}</span>
          <button class="lock-remove" :aria-label="'移除易混记录'" @click="prefs.removeConfusion(pair)"><X :size="11" /></button>
        </div>
      </li>
    </ol>

    <div class="confusion-foot">
      <span><ShieldCheck :size="12" /> 可辨阈值 {{ Math.round(SEPARATION_THRESHOLD * 100) }}%</span>
      <button v-if="pairs.length" class="mini-button" @click="prefs.clearConfusions()">清空</button>
    </div>
    <p class="confusion-legend">{{ RHYTHMS.length }} 种节奏 · {{ CHANNELS.length }} 个声道 · 先听音高，再听节奏与左右耳</p>
  </section>
</template>
