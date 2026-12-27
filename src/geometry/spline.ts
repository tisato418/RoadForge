import * as THREE from 'three';
import { ControlPoint } from '../model/types';

export interface Sample {
  pos: THREE.Vector3;
  /** 進行方向（正規化、XZ 平面に投影しない生のタンジェント） */
  tangent: THREE.Vector3;
  /** 進行方向左手側（up × tangent、XZ 平面上で正規化） */
  left: THREE.Vector3;
  /** 始点からの弧長 (m) */
  dist: number;
}

const UP = new THREE.Vector3(0, 1, 0);

export function makeCurve(points: ControlPoint[]): THREE.CatmullRomCurve3 {
  const v = points.map((p) => new THREE.Vector3(p.x, p.elev, p.z));
  return new THREE.CatmullRomCurve3(v, false, 'centripetal', 0.5);
}

/** 中心線を等間隔にサンプリングする */
export function sampleRoad(points: ControlPoint[], step = 1): Sample[] {
  if (points.length < 2) return [];
  const curve = makeCurve(points);
  const length = curve.getLength();
  const n = Math.max(2, Math.ceil(length / step) + 1);
  const samples: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const left = new THREE.Vector3().crossVectors(UP, tangent);
    left.y = 0;
    if (left.lengthSq() < 1e-8) left.set(1, 0, 0);
    left.normalize();
    samples.push({ pos, tangent, left, dist: t * length });
  }
  return samples;
}

/** 2D（XZ平面）での線分交差。交点があれば [x, z, t1, t2] を返す */
export function segIntersect2D(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): [number, number, number, number] | null {
  const r1x = bx - ax, r1z = bz - az;
  const r2x = dx - cx, r2z = dz - cz;
  const denom = r1x * r2z - r1z * r2x;
  if (Math.abs(denom) < 1e-10) return null;
  const t1 = ((cx - ax) * r2z - (cz - az) * r2x) / denom;
  const t2 = ((cx - ax) * r1z - (cz - az) * r1x) / denom;
  if (t1 < 0 || t1 > 1 || t2 < 0 || t2 > 1) return null;
  return [ax + r1x * t1, az + r1z * t1, t1, t2];
}
