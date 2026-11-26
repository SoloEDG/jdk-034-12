import type { Contacts, Limb, Route } from '../../../shared/types';
import { grip } from '../../wall/lib/holds';

export type CocoReason = 'finish' | 'risk' | 'twin' | 'material' | 'plain';

export interface CocoExample {
  limb: Limb;
  contacts: Contacts;
  ids: string[];
  risks: string[];
}

export interface CocoEdge {
  a: string;
  b: string;
  weight: number;
  reasons: CocoReason[];
  examples: CocoExample[];
}

export interface RouteAnalysis {
  routeId: string;
  states: number;
  maxCandidates: number;
  maxByLimb: Record<Limb, number>;
  edges: CocoEdge[];
  crowded: CocoExample[];
  truncated: boolean;
}

export const WEIGHTS: Record<CocoReason, number> = { finish: 1000, risk: 40, twin: 8, material: 6, plain: 2 };

export const REASON_LABEL: Record<CocoReason, string> = {
  finish: '终点',
  risk: '风险动作',
  twin: '同材质同朝向',
  material: '同材质',
  plain: '同姿态候选',
};

/** 优先级：终点 > 风险动作 > 其余。 */
export const PRIORITY_WEIGHT = WEIGHTS.risk;

const LIMBS: Limb[] = ['lh', 'rh', 'lf', 'rf'];
const HAND: Record<Limb, boolean> = { lh: true, rh: true, lf: false, rf: false };
const STATE_LIMIT = 60000;

interface Shape {
  route: Route;
  ids: string[];
  index: Map<string, number>;
  x: number[];
  y: number[];
  kind: string[];
  support: number[];
  reach: number[];
  finish: number;
}

function shapeOf(route: Route): Shape {
  return {
    route,
    ids: route.holds.map(hold => hold.id),
    index: new Map(route.holds.map((hold, i) => [hold.id, i])),
    x: route.holds.map(hold => hold.x),
    y: route.holds.map(hold => hold.y),
    kind: route.holds.map(hold => hold.kind),
    support: route.holds.map(hold => grip[hold.kind].support),
    reach: route.holds.map(hold => grip[hold.kind].reach),
    finish: route.holds.findIndex(hold => hold.id === route.finish),
  };
}

function bodyOf(shape: Shape, state: Int16Array) {
  return {
    x: ((shape.x[state[0]] + shape.x[state[1]]) / 2) * 0.52 + ((shape.x[state[2]] + shape.x[state[3]]) / 2) * 0.48,
    y: ((shape.y[state[0]] + shape.y[state[1]]) / 2) * 0.53 + ((shape.y[state[2]] + shape.y[state[3]]) / 2) * 0.47,
  };
}

function marginOf(shape: Shape, state: Int16Array, skip: number) {
  const center = bodyOf(shape, state);
  let sumX = 0;
  let strength = 0;
  let span = 0;
  let count = 0;
  for (let limb = 0; limb < 4; limb++) {
    if (limb === skip) continue;
    const hold = state[limb];
    sumX += shape.x[hold];
    strength += shape.support[hold];
    span = Math.max(span, Math.hypot(center.x - shape.x[hold], center.y - shape.y[hold]));
    count++;
  }
  const leverage = Math.abs(center.x - sumX / count) / 34;
  const demand = 4.1 + shape.route.tilt / 36 + leverage + Math.max(0, span - 106) / 62;
  return Math.round((strength - demand) * 10) / 10;
}

function contactsOf(shape: Shape, state: Int16Array): Contacts {
  return { lh: shape.ids[state[0]], rh: shape.ids[state[1]], lf: shape.ids[state[2]], rf: shape.ids[state[3]] };
}

function reasonsFor(shape: Shape, a: number, b: number, riskA: boolean, riskB: boolean, center: { x: number; y: number }): CocoReason[] {
  const reasons: CocoReason[] = [];
  if (a === shape.finish || b === shape.finish) reasons.push('finish');
  if (riskA || riskB) reasons.push('risk');
  if (shape.kind[a] === shape.kind[b]) {
    const ax = shape.x[a] - center.x;
    const ay = shape.y[a] - center.y;
    const bx = shape.x[b] - center.x;
    const by = shape.y[b] - center.y;
    const lengths = Math.hypot(ax, ay) * Math.hypot(bx, by) || 1;
    const cos = (ax * bx + ay * by) / lengths;
    const near = Math.hypot(shape.x[a] - shape.x[b], shape.y[a] - shape.y[b]) < 130;
    reasons.push(cos > 0.9 && near ? 'twin' : 'material');
  }
  return reasons.length ? reasons : ['plain'];
}

function weightOf(reasons: CocoReason[]) {
  return Math.max(...reasons.map(reason => WEIGHTS[reason]));
}

/**
 * 满体力枚举所有可达姿态，找出“同一姿态、同一肢体都能落到”的岩点对。
 * 体力下降只缩小可触及范围，故满体力分析得到的候选对覆盖实玩全集；
 * 坠落与完攀都是终局，不再继续扩展。
 */
export function analyzeRoute(route: Route): RouteAnalysis {
  const shape = shapeOf(route);
  const start = new Int16Array([
    shape.index.get(route.start.lh)!,
    shape.index.get(route.start.rh)!,
    shape.index.get(route.start.lf)!,
    shape.index.get(route.start.rf)!,
  ]);
  const keyOf = (state: Int16Array) => state[0] + ',' + state[1] + ',' + state[2] + ',' + state[3];
  const seen = new Set<string>([keyOf(start)]);
  const queue: Int16Array[] = [start];
  const edges = new Map<string, CocoEdge>();
  const crowded: CocoExample[] = [];
  const maxByLimb: Record<Limb, number> = { lh: 0, rh: 0, lf: 0, rf: 0 };
  let maxCandidates = 0;
  let truncated = false;

  while (queue.length) {
    if (seen.size > STATE_LIMIT) {
      truncated = true;
      break;
    }
    const state = queue.pop()!;
    const center = bodyOf(shape, state);
    const contacts = contactsOf(shape, state);

    for (let index = 0; index < 4; index++) {
      const limb = LIMBS[index];
      const hand = HAND[limb];
      const originX = center.x + (limb.startsWith('l') ? -18 : 18);
      const originY = center.y + (hand ? -33 : 26);
      const leaving = marginOf(shape, state, index);
      const candidates: Array<{ hold: number; risk: boolean }> = [];

      for (let hold = 0; hold < shape.ids.length; hold++) {
        if (state[0] === hold || state[1] === hold || state[2] === hold || state[3] === hold) continue;
        if (hand === (shape.kind[hold] === 'step')) continue;
        const limit = Math.round((hand ? 169 : 130) + shape.reach[hold] - route.tilt * 0.45);
        if (Math.round(Math.hypot(originX - shape.x[hold], originY - shape.y[hold])) > limit) continue;
        const next = new Int16Array(state);
        next[index] = hold;
        candidates.push({ hold, risk: leaving < 0 || marginOf(shape, next, -1) < 0 });
      }

      if (candidates.length > maxByLimb[limb]) maxByLimb[limb] = candidates.length;
      if (candidates.length > maxCandidates) maxCandidates = candidates.length;

      if (candidates.length > 1) {
        const ids = candidates.map(candidate => shape.ids[candidate.hold]);
        const example: CocoExample = {
          limb,
          contacts,
          ids,
          risks: candidates.filter(candidate => candidate.risk).map(candidate => shape.ids[candidate.hold]),
        };
        crowded.push(example);
        crowded.sort((x, y) => y.ids.length - x.ids.length);
        if (crowded.length > 3) crowded.length = 3;

        for (let i = 0; i < candidates.length; i++) {
          for (let j = i + 1; j < candidates.length; j++) {
            const left = candidates[i];
            const right = candidates[j];
            const a = Math.min(left.hold, right.hold);
            const b = Math.max(left.hold, right.hold);
            const key = a + '|' + b;
            const reasons = reasonsFor(shape, a, b, left.risk, right.risk, center);
            const weight = weightOf(reasons);
            let edge = edges.get(key);
            if (!edge) {
              edge = { a: shape.ids[a], b: shape.ids[b], weight, reasons: [...reasons], examples: [] };
              edges.set(key, edge);
            } else {
              if (weight > edge.weight) {
                edge.weight = weight;
                edge.reasons = [...reasons];
              } else {
                for (const reason of reasons) if (!edge.reasons.includes(reason)) edge.reasons.push(reason);
              }
            }
            const signature = example.limb + ':' + example.ids.join(',');
            if (edge.examples.length < 2 && !edge.examples.some(item => item.limb + ':' + item.ids.join(',') === signature)) {
              edge.examples.push(example);
            }
          }
        }
      }

      for (const candidate of candidates) {
        if (candidate.risk || candidate.hold === shape.finish) continue;
        const next = new Int16Array(state);
        next[index] = candidate.hold;
        const key = keyOf(next);
        if (!seen.has(key) && seen.size < STATE_LIMIT) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
  }

  return {
    routeId: route.id,
    states: seen.size,
    maxCandidates,
    maxByLimb,
    edges: [...edges.values()].sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b)),
    crowded,
    truncated,
  };
}

const cache = new Map<string, RouteAnalysis>();

export function analysisFor(route: Route): RouteAnalysis {
  const cached = cache.get(route.id);
  if (cached) return cached;
  const analysis = analyzeRoute(route);
  cache.set(route.id, analysis);
  return analysis;
}

export function reasonText(reason: CocoReason) {
  return REASON_LABEL[reason];
}
