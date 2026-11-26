import type { SoundCode } from '../../../shared/types';
import type { RouteAnalysis } from './analyze';
import { PRIORITY_WEIGHT } from './analyze';
import { SEPARATION_THRESHOLD, codeKey, isDistinct, landmarkCode, paletteCodes, sameCode, type PaletteDef } from './palette';

export interface SolverInput {
  analysis: RouteAnalysis;
  palette: PaletteDef;
  confusions: ReadonlySet<string>;
  /** 用户已熟悉的、不可改写的音码 */
  locks: Record<string, SoundCode>;
  holdIds: string[];
  finishId: string;
  version: number;
}

export interface Assignment {
  version: number;
  paletteId: string;
  routeId: string;
  codes: Record<string, SoundCode>;
  /** 加权代价；priority 级冲突每个另计巨大罚分，保证硬优先级 */
  score: number;
  locked: string[];
  /** 锁定音码不在当前音码表内（保留原音码，播放时仍可用） */
  offPalette: string[];
}

export interface Conflict {
  a: string;
  b: string;
  weight: number;
  reasons: string[];
  lockedA: boolean;
  lockedB: boolean;
  examples: RouteAnalysis['edges'][number]['examples'];
}

export interface ConflictReport {
  total: number;
  /** 终点或风险动作共用同一声音：优先级保证失效，必须显式提示 */
  priority: Conflict[];
  /** 非优先级撞车：作答后进入二次确认缩小选择 */
  confirm: Conflict[];
  /** 与锁定信号相邻的冲突 */
  locked: Conflict[];
  offPalette: string[];
  duplicateLocks: Array<{ code: string; ids: string[] }>;
}

export interface SolveResult {
  assignment: Assignment;
  conflicts: ConflictReport;
}

export function solve(input: SolverInput): SolveResult {
  const codes = paletteCodes(input.palette);
  const paletteKeys = new Set(codes.map(codeKey));
  const nodes = [...new Set([...input.holdIds, ...Object.keys(input.locks)])].sort();
  const nodeSet = new Set(nodes);
  const edges = input.analysis.edges.filter(edge => nodeSet.has(edge.a) && nodeSet.has(edge.b));
  const neighbours = new Map<string, Array<{ to: string; weight: number }>>(nodes.map(id => [id, []]));
  for (const edge of edges) {
    neighbours.get(edge.a)!.push({ to: edge.b, weight: edge.weight });
    neighbours.get(edge.b)!.push({ to: edge.a, weight: edge.weight });
  }

  const assign = new Map<string, SoundCode>();
  const offPalette: string[] = [];
  for (const id of Object.keys(input.locks)) {
    assign.set(id, { ...input.locks[id] });
    if (!paletteKeys.has(codeKey(input.locks[id]))) offPalette.push(id);
  }

  // 终点是整条路线的地标：未锁定时优先拿一个与全表（含锁定信号）最远的音码。
  if (!assign.has(input.finishId)) {
    assign.set(input.finishId, landmarkCode(codes, input.confusions, [...assign.values()]));
  }

  /**
   * 优先级子图：终点与所有会出现在风险动作边上的岩点。
   * 音码再少，也必须先把这个集合染开，再谈其余岩点。
   */
  const priorityEdges = edges.filter(edge => edge.weight >= PRIORITY_WEIGHT);
  const priorityNodes = new Set<string>();
  for (const edge of priorityEdges) {
    priorityNodes.add(edge.a);
    priorityNodes.add(edge.b);
  }

  /** DSATUR 贪心：优先处理邻居已占用音码最多的岩点。scope 限定邻居子集。 */
  const greedyAssign = (candidates: Set<string>, scope?: Set<string>) => {
    const remaining = new Set(candidates);
    while (remaining.size) {
      let pick: string | null = null;
      let saturation = -1;
      let degree = -1;
      for (const id of remaining) {
        const used = new Set<string>();
        for (const neighbour of neighbours.get(id) ?? []) {
          if (scope && !scope.has(neighbour.to)) continue;
          const code = assign.get(neighbour.to);
          if (code) used.add(codeKey(code));
        }
        const deg = (neighbours.get(id) ?? []).filter(neighbour => !scope || scope.has(neighbour.to)).length;
        if (used.size > saturation || (used.size === saturation && deg > degree)) {
          saturation = used.size;
          degree = deg;
          pick = id;
        }
      }
      if (!pick) break;
      let chosen: SoundCode | null = null;
      let best = -Infinity;
      const domain = input.locks[pick] ? [input.locks[pick]] : codes;
      for (const code of domain) {
        let score = 0;
        for (const neighbour of neighbours.get(pick) ?? []) {
          if (scope && !scope.has(neighbour.to)) continue;
          const other = assign.get(neighbour.to);
          if (!other) continue;
          score += isDistinct(code, other, input.confusions) ? neighbour.weight : -3 * neighbour.weight;
        }
        if (input.locks[pick]) score += 1e6;
        if (score > best) {
          best = score;
          chosen = code;
        }
      }
      if (chosen) assign.set(pick, chosen);
      remaining.delete(pick);
    }
  };

  // 先只解优先级子图（含终点，未锁定时已由地标音码占位）。
  const priorityScope = new Set([...priorityNodes, input.finishId]);
  greedyAssign(new Set([...priorityScope].filter(id => !assign.has(id))), priorityScope);

  const priorityViolations = () => {
    let count = 0;
    for (const edge of priorityEdges) {
      const a = assign.get(edge.a);
      const b = assign.get(edge.b);
      if (a && b && !isDistinct(a, b, input.confusions)) count++;
    }
    return count;
  };

  /**
   * 优先级子图单独修补（确定性 min-conflicts）：
   * 音码不够时也要把终点/风险动作之间的撞车压到最少；
   * 任何会改到锁定音码的移动都被排除。
   */
  const repairPriority = () => {
    const movable = [...priorityScope].filter(id => !input.locks[id]);
    let seed = 0x2f6e2b1;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    let bestCount = priorityViolations();
    const snapshot = new Map(assign);
    for (let attempt = 0; attempt < 24 && bestCount > 0; attempt++) {
      // 每次尝试把优先级节点随机重染，再用 min-conflicts 下降。
      for (const id of movable) assign.set(id, codes[Math.floor(random() * codes.length)]);
      for (let step = 0; step < 400 && priorityViolations() > 0; step++) {
        const hot = priorityEdges.filter(edge => {
          const a = assign.get(edge.a);
          const b = assign.get(edge.b);
          return a && b && !isDistinct(a, b, input.confusions);
        });
        if (!hot.length) break;
        const edge = hot[Math.floor(random() * hot.length)];
        const id = random() < 0.5 ? edge.a : edge.b;
        if (input.locks[id]) continue;
        let bestCode = assign.get(id)!;
        let bestLocal = Infinity;
        for (const code of codes) {
          assign.set(id, code);
          let cost = 0;
          for (const other of priorityEdges) {
            if (other.a !== id && other.b !== id) continue;
            const a = assign.get(other.a);
            const b = assign.get(other.b);
            if (a && b && !isDistinct(a, b, input.confusions)) cost++;
          }
          if (cost < bestLocal) {
            bestLocal = cost;
            bestCode = code;
          }
        }
        assign.set(id, bestCode);
      }
      const count = priorityViolations();
      if (count < bestCount) {
        bestCount = count;
        snapshot.clear();
        for (const [id, code] of assign) snapshot.set(id, code);
      }
    }
    for (const [id, code] of snapshot) if (!input.locks[id]) assign.set(id, code);
  };
  repairPriority();

  // 再解其余岩点，此时邻居已含完整的优先级配色。
  greedyAssign(new Set(nodes.filter(id => !assign.has(id))));

  /**
   * 代价按优先级分层：终点/风险动作的撞车另计巨大罚分，
   * 保证“音码不足时优先保住终点与风险动作的区分”是硬优先级，而不是加权权衡。
   */
  const PRIORITY_PENALTY = 1e6;
  const costOf = () => {
    let cost = 0;
    for (const edge of edges) {
      const a = assign.get(edge.a);
      const b = assign.get(edge.b);
      if (!a || !b || isDistinct(a, b, input.confusions)) continue;
      cost += edge.weight >= PRIORITY_WEIGHT ? PRIORITY_PENALTY + edge.weight : edge.weight;
    }
    return cost;
  };

  // 全局局部搜索：只动未锁定的岩点；任何会改写锁定信号的候选直接排除。
  let current = costOf();
  for (let round = 0; round < 30 && current > 0; round++) {
    let improved = false;
    const conflicts = edges
      .filter(edge => {
        const a = assign.get(edge.a);
        const b = assign.get(edge.b);
        return a && b && !isDistinct(a, b, input.confusions);
      })
      .sort((x, y) => y.weight - x.weight);
    for (const edge of conflicts) {
      for (const id of [edge.a, edge.b]) {
        if (input.locks[id]) continue;
        const original = assign.get(id)!;
        let bestCode = original;
        let bestCost = current;
        for (const code of codes) {
          if (sameCode(code, original)) continue;
          assign.set(id, code);
          const cost = costOf();
          if (cost < bestCost) {
            bestCost = cost;
            bestCode = code;
          }
        }
        assign.set(id, bestCode);
        if (bestCost < current) {
          current = bestCost;
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
    if (!improved) break;
  }

  const finalCodes: Record<string, SoundCode> = {};
  for (const id of nodes) {
    const code = assign.get(id);
    if (code) finalCodes[id] = { ...code };
  }

  const assignment: Assignment = {
    version: input.version,
    paletteId: input.palette.id,
    routeId: input.analysis.routeId,
    codes: finalCodes,
    score: current,
    locked: Object.keys(input.locks).sort(),
    offPalette: offPalette.sort(),
  };

  return { assignment, conflicts: reportOf(assignment, input) };
}

function reportOf(assignment: Assignment, input: SolverInput): ConflictReport {
  const priority: Conflict[] = [];
  const confirm: Conflict[] = [];
  const locked: Conflict[] = [];
  const seen = new Set<string>();

  for (const edge of input.analysis.edges) {
    const a = assignment.codes[edge.a];
    const b = assignment.codes[edge.b];
    if (!a || !b) continue;
    if (isDistinct(a, b, input.confusions)) continue;
    const key = edge.a + '|' + edge.b;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry: Conflict = {
      a: edge.a,
      b: edge.b,
      weight: edge.weight,
      reasons: [...edge.reasons],
      lockedA: Boolean(input.locks[edge.a]),
      lockedB: Boolean(input.locks[edge.b]),
      examples: edge.examples,
    };
    if (edge.weight >= PRIORITY_WEIGHT) priority.push(entry);
    else confirm.push(entry);
    if (entry.lockedA || entry.lockedB) locked.push(entry);
  }

  const sort = (items: Conflict[]) => items.sort((x, y) =>
    y.weight - x.weight || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
  sort(priority);
  sort(confirm);
  sort(locked);

  const byCode = new Map<string, string[]>();
  for (const [id, code] of Object.entries(input.locks)) {
    const key = codeKey(code);
    if (!byCode.has(key)) byCode.set(key, []);
    byCode.get(key)!.push(id);
  }
  const duplicateLocks = [...byCode.entries()].filter(([, ids]) => ids.length > 1)
    .map(([code, ids]) => ({ code, ids: ids.sort() }));

  return {
    total: priority.length + confirm.length,
    priority,
    confirm,
    locked,
    offPalette: [...assignment.offPalette],
    duplicateLocks,
  };
}

/** 候选里共用同一声音的分组：同组必须靠二次确认挑。 */
export function codeCollisions(ids: string[], codes: Record<string, SoundCode>) {
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const code = codes[id];
    if (!code) continue;
    const key = codeKey(code);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(id);
  }
  return [...groups.values()].filter(group => group.length > 1).map(group => group.sort());
}

export const DISTINCT_THRESHOLD = SEPARATION_THRESHOLD;
