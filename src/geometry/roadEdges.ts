import {
  CURB_WIDTH,
  CornerOverride,
  Project,
  Road,
  RoadEdgeOverride,
  RoadProfile,
  RoadSide,
  profilePavementHalf,
  profileTotalHalf,
} from '../model/types';
import { getProfile } from '../model/presets';
import { Sample } from './spline';

/** 中心線サンプルごとの解決済み横オフセット（左方向正） */
export interface ResolvedEdgeOffsets {
  pavHalf: number;
  curbOuter: number;
  sidewalkOuter: number;
}

export interface ResolvedRoadEdges {
  left: ResolvedEdgeOffsets[];
  right: ResolvedEdgeOffsets[];
}

/** 2D/3D 表示用の歩道外縁ポリライン */
export interface EdgePolyline {
  side: RoadSide;
  points: { x: number; z: number; elev: number; dist: number }[];
}

function sideSign(side: RoadSide): number {
  return side === 'left' ? 1 : -1;
}

function defaultOffsets(prof: RoadProfile): ResolvedEdgeOffsets {
  const pav = profilePavementHalf(prof);
  const total = profileTotalHalf(prof);
  return {
    pavHalf: pav,
    curbOuter: pav + CURB_WIDTH,
    sidewalkOuter: total,
  };
}

/** dist に最も近いオーバーライド点の歩道外縁オフセットを線形補間 */
function offsetAtDist(
  dist: number,
  prof: RoadProfile,
  override: RoadEdgeOverride | undefined,
): number {
  const base = defaultOffsets(prof);
  if (!override) return base.sidewalkOuter;

  if (override.sidewalkWidth != null && override.sidewalkWidth > 0) {
    return profilePavementHalf(prof) + CURB_WIDTH + override.sidewalkWidth;
  }

  const pts = override.points.filter((p) => p.sidewalkOuter != null || p.x != null);
  if (!pts.length) return base.sidewalkOuter;

  const sorted = [...pts].sort((a, b) => a.dist - b.dist);
  if (dist <= sorted[0].dist) {
    return sorted[0].sidewalkOuter ?? base.sidewalkOuter;
  }
  if (dist >= sorted[sorted.length - 1].dist) {
    return sorted[sorted.length - 1].sidewalkOuter ?? base.sidewalkOuter;
  }
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (dist >= a.dist && dist <= b.dist) {
      const oa = a.sidewalkOuter ?? base.sidewalkOuter;
      const ob = b.sidewalkOuter ?? base.sidewalkOuter;
      const t = (dist - a.dist) / Math.max(1e-6, b.dist - a.dist);
      return oa + (ob - oa) * t;
    }
  }
  return base.sidewalkOuter;
}

/** 道路の左右歩道オフセット列を解決（Phase A/B） */
export function resolveRoadEdges(
  project: Project,
  road: Road,
  samples: Sample[],
): ResolvedRoadEdges | null {
  const prof = getProfile(project, road.profileId);
  if (prof.sidewalkWidth <= 0 || samples.length < 2) return null;

  const buildSide = (side: RoadSide): ResolvedEdgeOffsets[] => {
    const ov = road.edgeOverrides?.find((candidate) => candidate.side === side);
    return samples.map((s) => {
      const base = defaultOffsets(prof);
      const abs = ov?.points.find((p) => Math.abs(p.dist - s.dist) < 0.5 && p.x != null && p.z != null);
      let outer = offsetAtDist(s.dist, prof, ov);
      if (abs) {
        outer = Math.hypot(abs.x! - s.pos.x, abs.z! - s.pos.z);
      }
      return {
        pavHalf: base.pavHalf,
        curbOuter: base.curbOuter,
        sidewalkOuter: outer,
      };
    });
  };

  return { left: buildSide('left'), right: buildSide('right') };
}

/** 歩道外縁ライン（2D 表示・編集用） */
export function sidewalkOuterPolylines(
  project: Project,
  road: Road,
  samples: Sample[],
): EdgePolyline[] {
  const edges = resolveRoadEdges(project, road, samples);
  if (!edges) return [];

  const toPoly = (side: RoadSide, offsets: ResolvedEdgeOffsets[]): EdgePolyline => ({
    side,
    points: samples.map((s, i) => {
      const sign = sideSign(side);
      const off = offsets[i].sidewalkOuter * sign;
      const ov = road.edgeOverrides?.find((candidate) => candidate.side === side);
      const abs = ov?.points.find((p) => Math.abs(p.dist - s.dist) < 0.5 && p.x != null && p.z != null);
      if (abs) {
        return { x: abs.x!, z: abs.z!, elev: abs.elev ?? s.pos.y, dist: s.dist };
      }
      return {
        x: s.pos.x + s.left.x * off,
        z: s.pos.z + s.left.z * off,
        elev: s.pos.y,
        dist: s.dist,
      };
    }),
  });

  return [toPoly('left', edges.left), toPoly('right', edges.right)];
}

/** サンプル index の可変オフセット取得 */
export function edgeOffsetsForSide(
  project: Project,
  road: Road,
  samples: Sample[],
  side: RoadSide,
): ResolvedEdgeOffsets[] | null {
  const edges = resolveRoadEdges(project, road, samples);
  if (!edges) return null;
  return side === 'left' ? edges.left : edges.right;
}

/** 交差点の角外隅オーバーライドを適用（Phase C） */
export function applyCornerOverride(
  key: string,
  defaultX: number,
  defaultZ: number,
  overrides: CornerOverride[] | undefined,
): [number, number] {
  const ov = overrides?.find((candidate) => candidate.key === key);
  if (ov) return [ov.outerX, ov.outerZ];
  return [defaultX, defaultZ];
}

export function cornerOverrideKey(
  roadA: string, sideA: number,
  roadB: string, sideB: number,
): string {
  return `${roadA}:${sideA}:${roadB}:${sideB}`;
}

/** 距離 dist に最も近いサンプル index */
export function nearestSampleIndex(samples: Sample[], dist: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = Math.abs(samples[i].dist - dist);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/** 外縁ライン上の最近傍 dist を求める */
export function distOnRoadFromWorld(
  road: Road,
  samples: Sample[],
  x: number,
  z: number,
): { dist: number; elev: number; index: number } {
  let best = { dist: 0, elev: 0, index: 0, d: Infinity };
  for (let i = 0; i < samples.length; i++) {
    const d = Math.hypot(samples[i].pos.x - x, samples[i].pos.z - z);
    if (d < best.d) {
      best = { dist: samples[i].dist, elev: samples[i].pos.y, index: i, d };
    }
  }
  return best;
}

/** 道路に edgeOverrides エントリを確保 */
export function ensureEdgeOverride(road: Road, side: RoadSide): RoadEdgeOverride {
  if (!road.edgeOverrides) road.edgeOverrides = [];
  let ov = road.edgeOverrides.find((candidate) => candidate.side === side);
  if (!ov) {
    ov = { side, points: [] };
    road.edgeOverrides.push(ov);
  }
  return ov;
}
