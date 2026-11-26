<script setup lang="ts">
import { computed } from 'vue';
import { Check, EyeOff, Headphones, Lock, LockOpen, Play, RotateCcw, SlidersHorizontal, Volume2, VolumeX } from 'lucide-vue-next';
import type { SoundCode } from '../../../shared/types';
import { PALETTES, codeShort, type PaletteId } from '../lib/palette';
import type { AudioPrefsStore } from '../model/useAudioPrefs';
import type { AudioAssignments } from '../model/useAudioAssignments';

const props = defineProps<{
  prefs: AudioPrefsStore;
  assignments: AudioAssignments;
  summary: { total: number; priority: number; confirm: number; locked: number };
  sample: (code: SoundCode) => void;
}>();

const emit = defineEmits<{ lockAll: []; unlockAll: []; strengthen: []; toggleBlind: []; toggleQuiz: [] }>();

const lockedCount = computed(() => props.assignments.lockList.length);
const palette = computed(() => PALETTES.find(item => item.id === props.prefs.palette.value) ?? PALETTES[2]);
</script>

<template>
  <section class="console-section signal-editor" aria-label="音码设置">
    <h2><SlidersHorizontal :size="16" /> 音码设置</h2>

    <div class="sound-toggle-row">
      <button class="toggle" :class="{ on: prefs.blind.value }" :aria-pressed="prefs.blind.value"
        @click="emit('toggleBlind')">
        <EyeOff :size="14" /> {{ prefs.blind.value ? '只听声音' : '显示画面' }}
      </button>
      <button class="toggle" :class="{ on: prefs.quiz.value }" :aria-pressed="prefs.quiz.value"
        @click="emit('toggleQuiz')">
        <Check :size="14" /> {{ prefs.quiz.value ? '出题考核' : '自由听点' }}
      </button>
      <button class="toggle" :class="{ on: !prefs.muted.value }" :aria-pressed="!prefs.muted.value"
        @click="prefs.muted.value = !prefs.muted.value">
        <VolumeX v-if="prefs.muted.value" :size="14" /><Volume2 v-else :size="14" />
        {{ prefs.muted.value ? '已静音' : '声音开' }}
      </button>
    </div>
    <label class="volume-row">
      <Headphones :size="14" />
      <input type="range" min="0" max="1" step="0.05" :value="prefs.volume.value"
        aria-label="音量" @input="prefs.volume.value = Number(($event.target as HTMLInputElement).value)" />
    </label>

    <div class="palette-row" role="radiogroup" aria-label="音码表">
      <button v-for="item in PALETTES" :key="item.id" class="palette-button" :class="{ current: prefs.palette.value === item.id }"
        role="radio" :aria-checked="prefs.palette.value === item.id" :title="item.note"
        @click="prefs.setPalette(item.id as PaletteId)">
        <b>{{ item.name }}</b>
        <small>{{ item.tones.length }}×{{ item.rhythms.length }}×{{ item.channels.length }}</small>
      </button>
    </div>
    <p class="editor-note">{{ palette.note }}；当前方案耗时 {{ assignments.lastDuration }} ms。</p>

    <div class="conflict-summary" :class="{ clean: summary.total === 0, danger: summary.priority > 0 }">
      <span v-if="summary.total === 0"><Check :size="14" /> 无撞车</span>
      <span v-else><strong>{{ summary.total }}</strong> 处撞车 · 终点/风险 {{ summary.priority }} · 需二次确认 {{ summary.confirm }}</span>
      <button v-if="summary.priority > 0" class="mini-button" @click="emit('strengthen')">换更丰富的音码表</button>
    </div>

    <div class="lock-head">
      <span><Lock :size="13" /> 已锁 {{ lockedCount }} 个</span>
      <div class="lock-actions">
        <button class="mini-button" :disabled="!lockedCount" @click="emit('unlockAll')"><LockOpen :size="12" /> 全解</button>
        <button class="mini-button" @click="emit('lockAll')"><Lock :size="12" /> 锁当前</button>
      </div>
    </div>

    <p class="editor-hint">在岩壁上点击某点即可听它的音码并锁定；锁定的声音在重算时原样保留，冲突会单独列出。</p>

    <ol v-if="lockedCount" class="lock-list">
      <li v-for="item in assignments.lockList" :key="item.key" :class="{ orphan: !item.inPalette }">
        <button class="lock-play" :aria-label="'试听锁定 ' + item.holdId" @click="sample(item.code)"><Play :size="11" /></button>
        <b>{{ item.holdId }}</b>
        <span>{{ codeShort(item.code) }}</span>
        <em v-if="!item.inPalette">不在当前音码表</em>
        <button class="lock-remove" :aria-label="'解锁 ' + item.holdId" @click="assignments.unlock(item.holdId)"><RotateCcw :size="11" /></button>
      </li>
    </ol>
  </section>
</template>
