<script setup lang="ts">
import { computed } from 'vue';
import { AlertOctagon, AlertTriangle, Info, Lock } from 'lucide-vue-next';
import type { ConflictReport } from '../lib/solve';
import { REASON_LABEL, type CocoReason } from '../lib/analyze';
import { codeShort } from '../lib/palette';
import type { SoundCode } from '../../../shared/types';

const props = defineProps<{
  report: ConflictReport | null;
  codes: Record<string, SoundCode>;
  compact?: boolean;
}>();

const emit = defineEmits<{ play: [code: SoundCode]; compare: [a: SoundCode, b: SoundCode] }>();

const blocks = computed(() => {
  if (!props.report) return [];
  return [
    { id: 'priority', title: '终点 / 风险动作撞车', tone: 'danger', items: props.report.priority, note: '音码不足时本应最优先保住的一组。当前仍未保住，必须调整。' },
    { id: 'confirm', title: '落进同一候选组', tone: 'warn', items: props.report.confirm, note: '同姿态下共用同一声音；作答后会要求二次确认缩小选择。' },
    { id: 'locked', title: '与锁定信号相邻', tone: 'lock', items: props.report.locked, note: '锁定的音码绝不改写；这里列出它会带来的代价。' },
  ].filter(block => block.items.length);
});

function reasonText(reasons: string[]) {
  return reasons.map(reason => REASON_LABEL[reason as CocoReason] ?? reason).join(' · ');
}

function codeOf(id: string) {
  const code = props.codes[id];
  return code ? codeShort(code) : '未编码';
}
</script>

<template>
  <div class="conflict-board">
    <p v-if="!report" class="empty">尚未求解。</p>
    <template v-else>
      <p v-if="report.total === 0" class="conflict-clear" role="status">当前音码表能区分所有同姿态候选。</p>

      <div v-if="report.offPalette.length" class="conflict-alert" role="alert">
        <AlertOctagon :size="15" />
        <span>锁定的信号不在当前音码表内（原音码被保留）：{{ report.offPalette.join('、') }}</span>
      </div>
      <div v-if="report.duplicateLocks.length" class="conflict-alert" role="alert">
        <AlertOctagon :size="15" />
        <span>多个岩点锁定了同一个声音：{{ report.duplicateLocks.map(item => item.ids.join('+') + ' = ' + item.code).join('；') }}</span>
      </div>

      <section v-for="block in blocks" :key="block.id" class="conflict-block" :class="block.tone">
        <h3>
          <AlertOctagon v-if="block.tone === 'danger'" :size="15" />
          <AlertTriangle v-else-if="block.tone === 'warn'" :size="15" />
          <Lock v-else :size="15" />
          {{ block.title }} <small>{{ block.items.length }}</small>
        </h3>
        <p class="conflict-note">{{ block.note }}</p>
        <ol class="conflict-list">
          <li v-for="item in block.items" :key="item.a + '-' + item.b + block.id">
            <div class="conflict-pair">
              <button class="conflict-hold" :aria-label="'试听 ' + item.a" @click="codes[item.a] && emit('play', codes[item.a])">
                <b>{{ item.a }}</b><span>{{ codeOf(item.a) }}</span>
              </button>
              <em>≈</em>
              <button class="conflict-hold" :aria-label="'试听 ' + item.b" @click="codes[item.b] && emit('play', codes[item.b])">
                <b>{{ item.b }}</b><span>{{ codeOf(item.b) }}</span>
              </button>
              <button class="conflict-focus" :disabled="!codes[item.a] || !codes[item.b]"
                @click="codes[item.a] && codes[item.b] && emit('compare', codes[item.a], codes[item.b])">连听两项</button>
            </div>
            <div class="conflict-meta">
              <span class="conflict-reasons">{{ reasonText(item.reasons) }}</span>
              <span v-if="item.lockedA || item.lockedB" class="conflict-lock"><Lock :size="11" /> 锁定</span>
            </div>
            <p v-if="!compact && item.examples[0]" class="conflict-example">
              <Info :size="12" />
              同姿态例：{{ item.examples[0].contacts.lh }}/{{ item.examples[0].contacts.rh }}/{{ item.examples[0].contacts.lf }}/{{ item.examples[0].contacts.rf }}
              时 {{ item.examples[0].limb }} 的候选 {{ item.examples[0].ids.join('、') }}
            </p>
          </li>
        </ol>
      </section>

    </template>
  </div>
</template>
