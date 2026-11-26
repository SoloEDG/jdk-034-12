import type { AudioOption, Contacts, Limb, Preview, SoundCode } from '../../../shared/types';
import type { ConflictReport } from '../lib/solve';
import { codeKey, isDistinct } from '../lib/palette';

export interface Candidate {
  holdId: string;
  risk: boolean;
  preview: Preview;
}

/** 一个“可分辨的声音组”：组内任意两个候选，玩家都分不出来。 */
export interface SignalGroup {
  key: string;
  members: AudioOption[];
  /** 组内是否共用同一基础音码（这种情况只能靠二次确认） */
  sameCode: boolean;
}

export interface AudioPrompt {
  limb: Limb;
  contacts: Contacts;
  options: AudioOption[];
  groups: SignalGroup[];
}

/**
 * 把当前可触及的岩点变成听得到的选项。
 * 分组用的是“听感可辨性”：基础音码不同、但被用户记为分不清的，也会并进同一组，
 * 训练器就不会假装那两个声音可以靠耳朵分开。
 */
export function buildPrompt(
  limb: Limb,
  contacts: Contacts,
  candidates: Candidate[],
  codes: Record<string, SoundCode>,
  confusions?: ReadonlySet<string>,
): AudioPrompt | null {
  const options: AudioOption[] = [];
  for (const candidate of candidates) {
    const code = codes[candidate.holdId];
    if (!code) continue;
    options.push({
      index: 0,
      holdId: candidate.holdId,
      code: { ...code },
      risk: candidate.risk,
    });
  }
  if (!options.length) return null;
  options.sort((a, b) => a.holdId.localeCompare(b.holdId));
  options.forEach((option, index) => { option.index = index; });

  const parent = options.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  for (let i = 0; i < options.length; i++) {
    for (let j = i + 1; j < options.length; j++) {
      if (!isDistinct(options[i].code, options[j].code, confusions)) union(i, j);
    }
  }
  const buckets = new Map<number, AudioOption[]>();
  options.forEach((option, index) => {
    const root = find(index);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root)!.push(option);
  });
  const groups: SignalGroup[] = [...buckets.values()].map(members => ({
    key: members.map(option => option.holdId).sort().join('|'),
    members,
    sameCode: new Set(members.map(option => codeKey(option.code))).size === 1,
  }));
  groups.sort((a, b) => a.members[0].holdId.localeCompare(b.members[0].holdId));

  return { limb, contacts: { ...contacts }, options, groups };
}

export function groupOfHold(prompt: AudioPrompt, holdId: string) {
  return prompt.groups.find(group => group.members.some(option => option.holdId === holdId)) ?? null;
}

export function optionOf(prompt: AudioPrompt, holdId: string) {
  return prompt.options.find(option => option.holdId === holdId) ?? null;
}

/** 这个姿态里哪些候选在全局方案中仍有冲突。 */
export function conflictingPairs(report: ConflictReport | null, ids: string[]) {
  if (!report) return [];
  const set = new Set(ids);
  const seen = new Set<string>();
  return [...report.priority, ...report.confirm].filter(item => {
    if (!set.has(item.a) || !set.has(item.b)) return false;
    const key = item.a + '|' + item.b;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
