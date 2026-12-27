import type { ControlPoint, Road } from '../model/types';

export interface SnapOptions {
  grid?: boolean;
  gridSize?: number;
  endpoints?: boolean;
  midpoints?: boolean;
  angles?: boolean;
  angleStep?: number;
  roads: Road[];
  excludeRoadId?: string;
  /** スナップ候補から除外する点 (roadId, index) */
  excludePoint?: { roadId: string; index: number };
}

const ENDPOINT_TOL = 1.5;
const MIDPOINT_TOL = 1.2;

/** 2D スナップ。最も近い候補が tol 以内ならスナップ座標を返す */
export function snapPoint(
  x: number,
  z: number,
  opts: SnapOptions,
): { x: number; z: number; snapped: boolean } {
  let bestX = x;
  let bestZ = z;
  let bestD = Infinity;

  const consider = (cx: number, cz: number, tol: number) => {
    const d = Math.hypot(x - cx, z - cz);
    if (d < bestD && d <= tol) {
      bestD = d;
      bestX = cx;
      bestZ = cz;
    }
  };

  if (opts.grid) {
    const g = opts.gridSize ?? 1;
    consider(Math.round(x / g) * g, Math.round(z / g) * g, g * 0.6);
  }

  for (const road of opts.roads) {
    const pts = road.points;
    for (let i = 0; i < pts.length; i++) {
      if (opts.excludePoint?.roadId === road.id && opts.excludePoint.index === i) continue;
      if (opts.endpoints || opts.midpoints) {
        if (opts.endpoints) consider(pts[i].x, pts[i].z, ENDPOINT_TOL);
        if (opts.midpoints && i < pts.length - 1) {
          consider(
            (pts[i].x + pts[i + 1].x) / 2,
            (pts[i].z + pts[i + 1].z) / 2,
            MIDPOINT_TOL,
          );
        }
      }
    }
  }

  if (opts.angles && opts.excludePoint) {
    const road = opts.roads.find((r) => r.id === opts.excludePoint!.roadId);
    const idx = opts.excludePoint.index;
    if (road && idx > 0 && idx < road.points.length - 1) {
      const prev = road.points[idx - 1];
      const next = road.points[idx + 1];
      const ref = idx === road.points.length - 1 ? prev : next;
      const anchor = road.points[idx];
      const dx = x - anchor.x;
      const dz = z - anchor.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.01) {
        const ang = Math.atan2(dz, dx);
        const step = ((opts.angleStep ?? 15) * Math.PI) / 180;
        const snapped = Math.round(ang / step) * step;
        consider(anchor.x + Math.cos(snapped) * len, anchor.z + Math.sin(snapped) * len, len * 0.25);
        void ref;
      }
    }
  }

  return { x: bestX, z: bestZ, snapped: bestD < Infinity };
}

export function collectEndpointCandidates(roads: Road[]): ControlPoint[] {
  const out: ControlPoint[] = [];
  for (const road of roads) {
    if (road.points.length >= 1) {
      out.push(road.points[0]);
      if (road.points.length > 1) out.push(road.points[road.points.length - 1]);
    }
  }
  return out;
}
