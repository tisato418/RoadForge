import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CURB_WIDTH,
  MarkingKind,
  PoleStyle,
  Project,
  profilePavementHalf,
  profileRoadwayHalf,
  profileTotalHalf,
} from '../model/types';
import { getPoleStyle, getProfile } from '../model/presets';
import { StylePreset, getStyle } from '../model/styles';
import { Sample, sampleRoad, segIntersect2D } from './spline';
import { asphaltTexture, curbTexture, markingTexture, sidewalkTexture } from './textures';
import { buildBuildings, type BuildingBuildOptions } from './buildings';
import { resolveBuildOptions, type BuildOptions } from './lodConfig';
import {
  effectiveTierAt,
  type AngularLodBuildContext,
} from './angularLod';
import { profileAtDist, samplesInDistRange, splitSamplesBySection } from './sectionProfile';
import type { IntersectionConfig } from '../model/types';
import {
  applyCornerOverride,
  cornerOverrideKey,
  edgeOffsetsForSide,
  resolveRoadEdges,
  type ResolvedEdgeOffsets,
} from './roadEdges';

export interface IntersectionNode {
  id: string;
  center: THREE.Vector3;
  radius: number;
  roadIds: string[];
  kind: 'normal' | 'roundabout';
  islandRadius: number;
  ringWidth: number;
}

/** 舗装との干渉判定に使う粗いサンプル */
export interface PavementSample {
  x: number;
  z: number;
  /** 舗装（車道+路側帯）の半幅 */
  half: number;
  /** 歩道まで含めた全体の半幅 */
  totalHalf: number;
  roadId: string;
}

const DEFAULT_SAMPLE_STEP = 1;

function intersectionConfigFor(project: Project, node: IntersectionNode): IntersectionConfig | undefined {
  return project.intersections.find(
    (ix) => ix.id === node.id || Math.hypot(ix.x - node.center.x, ix.z - node.center.z) < 2,
  );
}

// ---- 画風対応の道路マテリアル
// テクスチャは UV がメートル単位で張られている前提の手続き生成（textures.ts 参照）
// roadTint はテクスチャに乗算する色調（1 超で明るく持ち上げる）

type Tint = [number, number, number];

interface RoadMats {
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  curb: THREE.Material;
  markingWhite: THREE.Material;
  markingYellow: THREE.Material;
  poleDark: THREE.Material;
  insulator: THREE.Material;
  poleConcrete: (color: string) => THREE.Material;
}

function makeRoadMaterial(
  style: StylePreset,
  name: string,
  map: THREE.Texture | null,
  baseHex: number,
  fallbackHex: number,
  tint: Tint,
  roughness: number,
): THREE.Material {
  const mat = style.roadShading === 'toon'
    ? new THREE.MeshToonMaterial({ map, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness });
  mat.color.set(map ? baseHex : fallbackHex);
  mat.color.setRGB(mat.color.r * tint[0], mat.color.g * tint[1], mat.color.b * tint[2]);
  mat.name = name;
  return mat;
}

const roadMatsCache = new Map<string, RoadMats>();
function getRoadMats(style: StylePreset): RoadMats {
  let mats = roadMatsCache.get(style.id);
  if (mats) return mats;
  const t = style.roadTint;
  const concreteCache = new Map<string, THREE.Material>();
  mats = {
    asphalt: makeRoadMaterial(
      style, 'asphalt', asphaltTexture, 0xffffff, 0x3d3d42, t.asphalt, 0.95,
    ),
    sidewalk: makeRoadMaterial(
      style, 'sidewalk', sidewalkTexture, 0xffffff, 0x9b978d, t.sidewalk, 0.9,
    ),
    curb: makeRoadMaterial(
      style, 'curb', curbTexture, 0xffffff, 0xb7b4aa, t.sidewalk, 0.85,
    ),
    markingWhite: makeRoadMaterial(style, 'markingWhite', markingTexture, 0xffffff, 0xf0f0e8, t.marking, 0.7),
    markingYellow: makeRoadMaterial(style, 'markingYellow', markingTexture, 0xe0b64a, 0xdfae2f, t.marking, 0.7),
    poleDark: makeRoadMaterial(style, 'poleDark', null, 0xffffff, 0x4d4d4d, t.pole, 0.8),
    insulator: makeRoadMaterial(style, 'insulator', null, 0xffffff, 0xe9e9e9, t.pole, 0.5),
    poleConcrete: (color: string) => {
      let m = concreteCache.get(color);
      if (!m) {
        m = makeRoadMaterial(
          style, `poleConcrete_${color.replace('#', '')}`, null,
          0xffffff, new THREE.Color(color).getHex(), t.pole, 0.95,
        );
        concreteCache.set(color, m);
      }
      return m;
    },
  };
  roadMatsCache.set(style.id, mats);
  return mats;
}

// ---- ジオメトリ基本部品 ----

/** 中心線に沿った帯（o1..o2 は左方向オフセット、y は追加高さ） */
function stripGeometry(samples: Sample[], o1: number, o2: number, y: number): THREE.BufferGeometry | null {
  const n = samples.length;
  if (n < 2) return null;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const ax = s.pos.x + s.left.x * o1;
    const az = s.pos.z + s.left.z * o1;
    const bx = s.pos.x + s.left.x * o2;
    const bz = s.pos.z + s.left.z * o2;
    const ay = s.pos.y + y;
    pos.set([ax, ay, az, bx, ay, bz], i * 6);
    // UV はメートル単位（u: 横断方向オフセット、v: 弧長）
    uv.set([o1, s.dist, o2, s.dist], i * 4);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** サンプルごとにオフセットが変わる帯（歩道幅オーバーライド用） */
function variableStripGeometry(
  samples: Sample[],
  o1: (s: Sample, i: number) => number,
  o2: (s: Sample, i: number) => number,
  y: number,
): THREE.BufferGeometry | null {
  const n = samples.length;
  if (n < 2) return null;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const a1 = o1(s, i);
    const a2 = o2(s, i);
    const ax = s.pos.x + s.left.x * a1;
    const az = s.pos.z + s.left.z * a1;
    const bx = s.pos.x + s.left.x * a2;
    const bz = s.pos.z + s.left.z * a2;
    const ay = s.pos.y + y;
    pos.set([ax, ay, az, bx, ay, bz], i * 6);
    uv.set([a1, s.dist, a2, s.dist], i * 4);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** 垂直面（可変オフセット） */
function variableWallGeometry(
  samples: Sample[],
  o: (s: Sample, i: number) => number,
  y0: number,
  y1: number,
): THREE.BufferGeometry | null {
  const n = samples.length;
  if (n < 2) return null;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const off = o(s, i);
    const x = s.pos.x + s.left.x * off;
    const z = s.pos.z + s.left.z * off;
    pos.set([x, s.pos.y + y0, z, x, s.pos.y + y1, z], i * 6);
    uv.set([s.dist, y0, s.dist, y1], i * 4);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** 中心線に沿った垂直面（縁石の立ち上がりなど） */
function wallGeometry(samples: Sample[], o: number, y0: number, y1: number): THREE.BufferGeometry | null {
  const n = samples.length;
  if (n < 2) return null;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const x = s.pos.x + s.left.x * o;
    const z = s.pos.z + s.left.z * o;
    pos.set([x, s.pos.y + y0, z, x, s.pos.y + y1, z], i * 6);
    uv.set([s.dist, y0, s.dist, y1], i * 4);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** サンプル位置基準の任意の四角形（横断歩道・停止線用） */
function quadGeometry(
  center: THREE.Vector3,
  tangent: THREE.Vector3,
  left: THREE.Vector3,
  halfAlong: number,
  l1: number,
  l2: number,
  y: number,
): THREE.BufferGeometry {
  const t = tangent.clone().setY(0).normalize();
  const corners = [
    center.clone().addScaledVector(t, -halfAlong).addScaledVector(left, l1),
    center.clone().addScaledVector(t, -halfAlong).addScaledVector(left, l2),
    center.clone().addScaledVector(t, halfAlong).addScaledVector(left, l1),
    center.clone().addScaledVector(t, halfAlong).addScaledVector(left, l2),
  ];
  const pos = new Float32Array(12);
  corners.forEach((c, i) => pos.set([c.x, center.y + y, c.z], i * 3));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const along = halfAlong * 2;
  const across = Math.abs(l2 - l1);
  g.setAttribute('uv', new THREE.BufferAttribute(
    new Float32Array([0, 0, across, 0, 0, along, across, along]), 2,
  ));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

/** 水平な円環。keepAngle で進入路部分などを切り欠ける。 */
function ringGeometry(
  center: THREE.Vector3,
  inner: number,
  outer: number,
  y: number,
  keepAngle: (angle: number) => boolean = () => true,
): THREE.BufferGeometry | null {
  const segments = 72;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    if (!keepAngle((a0 + a1) / 2)) continue;
    const base = pos.length / 3;
    for (const [r, a] of [[inner, a0], [outer, a0], [inner, a1], [outer, a1]] as const) {
      const x = center.x + Math.cos(a) * r;
      const z = center.z + Math.sin(a) * r;
      pos.push(x, center.y + y, z);
      uv.push(x, z);
    }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function circularWallGeometry(
  center: THREE.Vector3,
  radius: number,
  y0: number,
  y1: number,
  keepAngle: (angle: number) => boolean = () => true,
): THREE.BufferGeometry {
  const segments = 72;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    if (i > 0 && i < segments && !keepAngle(a)) continue;
    const x = center.x + Math.cos(a) * radius;
    const z = center.z + Math.sin(a) * radius;
    const base = pos.length / 3;
    pos.push(x, center.y + y0, z, x, center.y + y1, z);
    uv.push((i / segments) * Math.PI * 2 * radius, y0, (i / segments) * Math.PI * 2 * radius, y1);
    if (base >= 2) {
      const prev = base - 2;
      idx.push(prev, prev + 1, base, prev + 1, base + 1, base);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** 中心線オフセット上の直線と円の交点（外側を優先） */
function intersectArmLineWithCircle(
  node: IntersectionNode,
  arm: CornerArm,
  s: number,
  off: number,
  radius: number,
): [number, number] | null {
  const sx = arm.ox + arm.lx * s * off;
  const sz = arm.oz + arm.lz * s * off;
  const tx = arm.tx;
  const tz = arm.tz;
  const dx = sx - node.center.x;
  const dz = sz - node.center.z;
  const a = tx * tx + tz * tz;
  const b = 2 * (dx * tx + dz * tz);
  const c = dx * dx + dz * dz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const candidates = [(-b + sqrtD) / (2 * a), (-b - sqrtD) / (2 * a)];
  let best: [number, number] | null = null;
  let bestD = -Infinity;
  for (const t of candidates) {
    const px = sx + t * tx;
    const pz = sz + t * tz;
    const d = Math.hypot(px - node.center.x, pz - node.center.z);
    if (d > bestD) {
      bestD = d;
      best = [px, pz];
    }
  }
  return best;
}

function normalizeAngle(d: number): number {
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** ラウンドアバウトの進入路コリドー（リング切欠用） */
export function roundaboutArmCorridors(
  project: Project,
  node: IntersectionNode,
  sampled: Map<string, Sample[]>,
): { center: number; half: number }[] {
  const corridors: { center: number; half: number }[] = [];
  for (const roadId of node.roadIds) {
    const arm = armFromRoad(project, node, roadId, sampled);
    if (!arm) continue;
    const entryAngle = Math.atan2(-arm.tz, -arm.tx);
    const half = Math.atan2(arm.totalHalf + 1.5, Math.max(node.radius, 1)) + 0.1;
    corridors.push({ center: entryAngle, half });
  }
  return corridors;
}

export function angleInRoundaboutCorridor(
  angle: number,
  corridors: { center: number; half: number }[],
): boolean {
  return corridors.some((corridor) => Math.abs(normalizeAngle(angle - corridor.center)) < corridor.half);
}

/**
 * ラウンドアバウトの進入路と外周歩道リングを接続するパッチと CutEvent。
 * 通常交差点の角パッチと同じスナップ機構で帯との隙間をなくす。
 */
export function planRoundaboutConnections(
  project: Project,
  sampled: Map<string, Sample[]>,
  nodes: IntersectionNode[],
  sidewalkWidthFor: (node: IntersectionNode) => number,
): CornerPlan {
  const events: CutEvent[] = [];
  const patches: CornerPlan['patches'] = [];
  const handles: CornerPlan['handles'] = [];

  for (const node of nodes) {
    if (node.kind !== 'roundabout') continue;
    const sw = sidewalkWidthFor(node);
    const outerInner = node.radius + CURB_WIDTH;
    const outerOuter = outerInner + sw;
    const curbH = Math.max(
      0.15,
      ...node.roadIds.map((id) => {
        const road = project.roads.find((candidate) => candidate.id === id);
        return road ? getProfile(project, road.profileId).curbHeight : 0;
      }),
    );

    for (const roadId of node.roadIds) {
      const arm = armFromRoad(project, node, roadId, sampled);
      if (!arm) continue;
      const applySign = Math.sign(
        (arm.ox - node.center.x) * arm.tx + (arm.oz - node.center.z) * arm.tz,
      ) || 1;

      for (const s of [1, -1] as const) {
        const pick = s === 1 ? arm.offsetsLeft : arm.offsetsRight;
        const outerPt = intersectArmLineWithCircle(node, arm, s, pick.sidewalkOuter, outerOuter);
        const innerPt = intersectArmLineWithCircle(node, arm, s, pick.curbOuter, outerInner);
        const pavPt = intersectArmLineWithCircle(node, arm, s, pick.pavHalf, outerInner);
        if (!outerPt || !innerPt) continue;

        const radAngle = Math.atan2(outerPt[1] - node.center.z, outerPt[0] - node.center.x);
        const dAng = 0.1;
        const ringInner: [number, number] = [
          node.center.x + Math.cos(radAngle + s * dAng) * outerInner,
          node.center.z + Math.sin(radAngle + s * dAng) * outerInner,
        ];
        const ringOuter: [number, number] = [
          node.center.x + Math.cos(radAngle + s * dAng) * outerOuter,
          node.center.z + Math.sin(radAngle + s * dAng) * outerOuter,
        ];
        const pavInner = pavPt ?? [
          node.center.x + Math.cos(radAngle) * (node.radius - 0.05),
          node.center.z + Math.sin(radAngle) * (node.radius - 0.05),
        ];

        const top = arm.elev + curbH;
        const ringPav: [number, number] = [
          node.center.x + Math.cos(radAngle + s * dAng) * (node.radius - 0.05),
          node.center.z + Math.sin(radAngle + s * dAng) * (node.radius - 0.05),
        ];
        patches.push(
          { key: 'sidewalk', geo: flatQuadGeometry([innerPt, outerPt, ringOuter, ringInner], top) },
          { key: 'curb', geo: flatQuadGeometry([pavInner, innerPt, ringInner, ringPav], top) },
          { key: 'curb', geo: segmentWallGeometry(pavInner, innerPt, arm.elev, top) },
          { key: 'curb', geo: segmentWallGeometry(innerPt, ringInner, arm.elev, top) },
        );

        const nx = Math.cos(radAngle);
        const nz = Math.sin(radAngle);
        events.push({
          px: outerPt[0], pz: outerPt[1],
          dx: -nz, dz: nx,
          nx, nz,
          roadId: arm.roadId,
          side: s,
          applySign,
          nodeX: node.center.x, nodeZ: node.center.z,
          tx: arm.tx, tz: arm.tz,
          endInner: innerPt,
          endOuter: outerPt,
          elev: arm.elev,
        });
      }
    }
  }
  return { events, patches, handles };
}

/** 2D 直線（点＋方向）同士の交点。ほぼ平行なら null。 */
function intersectLines2D(
  ax: number, az: number, adx: number, adz: number,
  bx: number, bz: number, bdx: number, bdz: number,
): [number, number] | null {
  const det = adx * bdz - adz * bdx;
  if (Math.abs(det) < 1e-4) return null;
  const t = ((bx - ax) * bdz - (bz - az) * bdx) / det;
  return [ax + adx * t, az + adz * t];
}

/** 周回順の4隅を持つ水平な四角形。UV はメートル単位のワールド XZ。 */
function flatQuadGeometry(corners: [number, number][], y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [x, z] of corners) {
    pos.push(x, y, z);
    uv.push(x, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** 2点間の鉛直壁 */
function segmentWallGeometry(
  a: [number, number], b: [number, number], y0: number, y1: number,
): THREE.BufferGeometry {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(
    [a[0], y0, a[1], a[0], y1, a[1], b[0], y0, b[1], b[0], y1, b[1]], 3,
  ));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, y0, 0, y1, len, y0, len, y1], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  return g;
}

/** 交差点コーナー生成用の、交差点位置での道路1本ぶんの情報 */
interface CornerArm {
  roadId: string;
  ox: number; oz: number;
  /** 交差点付近の中心線標高 */
  elev: number;
  tx: number; tz: number;
  lx: number; lz: number;
  pavHalf: number;
  curbOuter: number;
  totalHalf: number;
  curbHeight: number;
  extendsFwd: boolean;
  extendsBack: boolean;
  offsetsLeft: ResolvedEdgeOffsets;
  offsetsRight: ResolvedEdgeOffsets;
}

/** 歩道帯を切断する境界直線。法線は「交差点から離れる向き（残す側）」が正 */
interface CutLine {
  px: number; pz: number;
  dx: number; dz: number;
  nx: number; nz: number;
}

/**
 * コーナーパッチの縁で歩道帯を切断するためのイベント。
 * endInner / endOuter は角パッチと共有する辺の両端（車道端〜歩道外端）で、
 * 帯の終端をここにスナップすることで曲線道路でも隙間が出ない。
 */
interface CutEvent extends CutLine {
  roadId: string;
  /** 帯の側 (±1) */
  side: number;
  /** 交差点からみた道なり方向の符号。反対側の帯へ影響しないためのゲート */
  applySign: number;
  nodeX: number; nodeZ: number;
  tx: number; tz: number;
  /** 帯終端の内側（車道端側）ワールド XZ */
  endInner: [number, number];
  /** 帯終端の外側（歩道外縁側）ワールド XZ */
  endOuter: [number, number];
  /** 終端サンプルの中心線標高（角パッチと同じ） */
  elev: number;
}

interface CornerPlan {
  events: CutEvent[];
  patches: { key: 'sidewalk' | 'curb'; geo: THREE.BufferGeometry }[];
  handles: { key: string; nodeId: string; x: number; z: number }[];
}

/** サンプル列上で交差点円を横切る区間を探し、交差位置の向き・標高を返す */
function crossingAtNode(ss: Sample[], node: IntersectionNode): Sample {
  for (let i = 1; i < ss.length; i++) {
    const d0 = horizDist(ss[i - 1].pos, node.center);
    const d1 = horizDist(ss[i].pos, node.center);
    const inner = d0 <= node.radius + 0.5;
    const outer = d1 > node.radius + 0.5;
    if (inner && outer || (!inner && d0 > node.radius + 0.5 && d1 <= node.radius + 0.5)) {
      const span = d0 + d1;
      const t = span > 1e-6 ? d0 / span : 0.5;
      const pos = ss[i - 1].pos.clone().lerp(ss[i].pos, t);
      const tangent = ss[i - 1].tangent.clone().lerp(ss[i].tangent, t).normalize();
      const left = ss[i - 1].left.clone().lerp(ss[i].left, t);
      left.y = 0;
      if (left.lengthSq() < 1e-8) left.set(1, 0, 0);
      left.normalize();
      const dist = ss[i - 1].dist + (ss[i].dist - ss[i - 1].dist) * t;
      return { pos, tangent, left, dist };
    }
  }
  let best = ss[0];
  let bestD = Infinity;
  for (const s of ss) {
    const d = horizDist(s.pos, node.center);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

function armFromRoad(
  project: Project,
  node: IntersectionNode,
  roadId: string,
  sampled: Map<string, Sample[]>,
): CornerArm | null {
  const road = project.roads.find((candidate) => candidate.id === roadId);
  const ss = road ? sampled.get(roadId) : undefined;
  if (!road || !ss || ss.length < 2) return null;
  const prof = getProfile(project, road.profileId);
  if (prof.sidewalkWidth <= 0) return null;

  const cross = crossingAtNode(ss, node);
  const tx = cross.tangent.x;
  const tz = cross.tangent.z;
  let crossIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < ss.length; i++) {
    const d = horizDist(ss[i].pos, node.center);
    if (d < bestD) { bestD = d; crossIdx = i; }
  }
  const edges = resolveRoadEdges(project, road, ss);
  const fallback = {
    pavHalf: profilePavementHalf(prof),
    curbOuter: profilePavementHalf(prof) + CURB_WIDTH,
    sidewalkOuter: profileTotalHalf(prof),
  };
  let maxProj = 0;
  let minProj = 0;
  for (const s of ss) {
    const proj = (s.pos.x - node.center.x) * tx + (s.pos.z - node.center.z) * tz;
    maxProj = Math.max(maxProj, proj);
    minProj = Math.min(minProj, proj);
  }
  const pick = (side: 1 | -1): ResolvedEdgeOffsets => {
    if (!edges) return fallback;
    const arr = side === 1 ? edges.left : edges.right;
    return arr[crossIdx] ?? arr[Math.min(crossIdx, arr.length - 1)] ?? fallback;
  };
  // 曲線交差では横断位置とノード中心がずれる。ずれが小さい（直交/T字）ときは従来どおり中心を使う
  const crossDrift = Math.hypot(cross.pos.x - node.center.x, cross.pos.z - node.center.z);
  const anchorX = crossDrift > 0.75 ? cross.pos.x : node.center.x;
  const anchorZ = crossDrift > 0.75 ? cross.pos.z : node.center.z;
  return {
    roadId,
    ox: anchorX, oz: anchorZ,
    elev: cross.pos.y,
    tx, tz,
    lx: cross.left.x, lz: cross.left.z,
    pavHalf: profilePavementHalf(prof),
    curbOuter: profilePavementHalf(prof) + CURB_WIDTH,
    totalHalf: profileTotalHalf(prof),
    curbHeight: prof.curbHeight,
    extendsFwd: maxProj > node.radius * 0.5,
    extendsBack: minProj < -node.radius * 0.5,
    offsetsLeft: pick(1),
    offsetsRight: pick(-1),
  };
}

/** arm の縁（オフセット off・側 s）の延長線を、交差点から離れる向きの法線つきで返す */
function armEdgeLine(arm: CornerArm, s: number, off: number, nodeX: number, nodeZ: number): CutLine {
  const px = arm.ox + arm.lx * s * off;
  const pz = arm.oz + arm.lz * s * off;
  let nx = -arm.tz;
  let nz = arm.tx;
  if ((nodeX - px) * nx + (nodeZ - pz) * nz > 0) { nx = -nx; nz = -nz; }
  return { px, pz, dx: arm.tx, dz: arm.tz, nx, nz };
}

/**
 * 通常交差点の角を「道路の縁に平行な直線」で囲った四角形で埋める計画を立てる。
 * 両道路の車道端・縁石外端・歩道外端の延長線同士の交点を隅に使うため、
 * 格子や円弧に頼らず実際の街路のような直線エッジのコーナーになる。
 * 同時に、隣接する歩道帯をパッチの縁ぴったりで切断するための CutEvent を発行し、
 * 帯とパッチが同一高さで隙間も段差もなくタイル状に繋がるようにする。
 */
export function planIntersectionCorners(
  project: Project,
  sampled: Map<string, Sample[]>,
  nodes: IntersectionNode[],
  pavementSamples: PavementSample[],
): CornerPlan {
  const events: CutEvent[] = [];
  const patches: CornerPlan['patches'] = [];
  const handles: CornerPlan['handles'] = [];

  for (const node of nodes) {
    if (node.kind !== 'normal') continue;
    const ixCfg = project.intersections.find((candidate) => candidate.id === node.id);
    const arms = node.roadIds
      .map((id) => armFromRoad(project, node, id, sampled))
      .filter((a): a is CornerArm => a !== null);

    for (let i = 0; i < arms.length; i++) {
      for (let j = i + 1; j < arms.length; j++) {
        const A = arms[i];
        const B = arms[j];
        // ほぼ平行（合流に近い）ペアは直線交点が遠方に飛ぶためスキップ
        if (Math.abs(A.tx * B.tz - A.tz * B.tx) < 0.25) continue;
        const others = pavementSamples.filter(
          (p) => p.roadId !== A.roadId && p.roadId !== B.roadId,
        );
        for (const sA of [1, -1]) {
          for (const sB of [1, -1]) {
            // 角の存在条件: 双方の道路が角のある側へ実際に延びている（T字路対応）
            const alongB = (A.lx * B.tx + A.lz * B.tz) * sA;
            if (!(alongB > 0 ? B.extendsFwd : B.extendsBack)) continue;
            const alongA = (B.lx * A.tx + B.lz * A.tz) * sB;
            if (!(alongA > 0 ? A.extendsFwd : A.extendsBack)) continue;

            const pickA = sA === 1 ? A.offsetsLeft : A.offsetsRight;
            const pickB = sB === 1 ? B.offsetsLeft : B.offsetsRight;
            const offA = [pickA.pavHalf, pickA.curbOuter, pickA.sidewalkOuter];
            const offB = [pickB.pavHalf, pickB.curbOuter, pickB.sidewalkOuter];
            const grid: [number, number][][] = [];
            for (const oa of offA) {
              const row: [number, number][] = [];
              for (const ob of offB) {
                const p = intersectLines2D(
                  A.ox + A.lx * sA * oa, A.oz + A.lz * sA * oa, A.tx, A.tz,
                  B.ox + B.lx * sB * ob, B.oz + B.lz * sB * ob, B.tx, B.tz,
                );
                if (p) row.push(p);
              }
              grid.push(row);
            }
            if (grid.some((row) => row.length < 3)) continue;

            const maxHalfA = Math.max(A.offsetsLeft.sidewalkOuter, A.offsetsRight.sidewalkOuter);
            const maxHalfB = Math.max(B.offsetsLeft.sidewalkOuter, B.offsetsRight.sidewalkOuter);
            const reach = node.radius + maxHalfA + maxHalfB + 4;
            if (grid.some((row) => row.some(([x, z]) =>
              Math.hypot(x - node.center.x, z - node.center.z) > reach))) continue;
            // 3叉以上で角が第三の道路の歩道・車道と重なる場合は生成しない
            // （同一高さで面を張るため、重なりは Z-fighting になる）
            if (grid.some((row) => row.some(([x, z]) => others.some((p) =>
              Math.hypot(x - p.x, z - p.z) < p.totalHalf - 0.05)))) continue;

            const cornerKey = cornerOverrideKey(A.roadId, sA, B.roadId, sB);
            const [outerX, outerZ] = applyCornerOverride(
              cornerKey,
              grid[2][2][0],
              grid[2][2][1],
              ixCfg?.cornerOverrides,
            );
            grid[2][2] = [outerX, outerZ];
            handles.push({ key: cornerKey, nodeId: node.id, x: outerX, z: outerZ });

            const curbH = Math.max(A.curbHeight, B.curbHeight);
            // 角の標高は両腕の平均。帯終端も同じ値にスナップして垂直段差をなくす
            const elev = (A.elev + B.elev) / 2;
            const top = elev + curbH;
            const base = elev;
            // 縁石天面を両車道端に沿った L 字に、残りを歩道面にする
            patches.push(
              { key: 'curb', geo: flatQuadGeometry([grid[0][0], grid[0][2], grid[1][2], grid[1][0]], top) },
              { key: 'curb', geo: flatQuadGeometry([grid[1][0], grid[1][1], grid[2][1], grid[2][0]], top) },
              { key: 'sidewalk', geo: flatQuadGeometry([grid[1][1], grid[1][2], grid[2][2], grid[2][1]], top) },
              // 縁石の立ち上がり。外周側は隣接する帯の壁と一点で閉じるため不要
              { key: 'curb', geo: segmentWallGeometry(grid[0][0], grid[0][2], base, top) },
              { key: 'curb', geo: segmentWallGeometry(grid[0][0], grid[2][0], base, top) },
            );

            // A の帯は B の歩道外縁 (grid[*][2]) で終わり、B の帯は A の歩道外縁 (grid[2][*]) で終わる。
            // 終端座標をイベントに埋め込み、帯側で角パッチ辺へ強制スナップする。
            events.push({
              ...armEdgeLine(B, sB, pickB.sidewalkOuter, node.center.x, node.center.z),
              roadId: A.roadId,
              side: sA,
              applySign: Math.sign(alongA) || 1,
              nodeX: node.center.x, nodeZ: node.center.z,
              tx: A.tx, tz: A.tz,
              endInner: grid[0][2],
              endOuter: grid[2][2],
              elev,
            });
            events.push({
              ...armEdgeLine(A, sA, pickA.sidewalkOuter, node.center.x, node.center.z),
              roadId: B.roadId,
              side: sB,
              applySign: Math.sign(alongB) || 1,
              nodeX: node.center.x, nodeZ: node.center.z,
              tx: B.tx, tz: B.tz,
              endInner: grid[2][0],
              endOuter: grid[2][2],
              elev,
            });
          }
        }
      }
    }
  }
  return { events, patches, handles };
}

/** 帯サンプルの切断判定結果。m > 0 で残す。event があれば角パッチ辺へスナップできる */
interface BandMargin {
  m: number;
  event: CutEvent | null;
}

/**
 * 角パッチと共有する辺 (endInner〜endOuter) に帯終端を強制スナップした仮想サンプル。
 * 曲線道路では局所 left と角の辺が回転ずれを起こすため、曲線補間ではなく
 * パッチ頂点そのものから pos / left を逆算する。
 */
function snapBoundarySample(
  from: Sample,
  event: CutEvent,
  o1: number,
  o2: number,
): Sample | null {
  if (Math.abs(o2 - o1) < 1e-6) return null;
  const left = new THREE.Vector3(
    (event.endOuter[0] - event.endInner[0]) / (o2 - o1),
    0,
    (event.endOuter[1] - event.endInner[1]) / (o2 - o1),
  );
  if (left.lengthSq() < 1e-10) return null;
  const pos = new THREE.Vector3(
    event.endInner[0] - left.x * o1,
    event.elev,
    event.endInner[1] - left.z * o1,
  );
  const dt = (pos.x - from.pos.x) * from.tangent.x + (pos.z - from.pos.z) * from.tangent.z;
  return {
    pos,
    tangent: from.tangent.clone(),
    left,
    dist: from.dist + dt,
  };
}

/**
 * margin が正の連続区間ごとにサンプル列を分割する。
 * CutEvent がある切断では角パッチ辺へスナップした仮想サンプルを端に足す。
 */
function splitRunsSmooth(
  samples: Sample[],
  margin: (s: Sample) => BandMargin,
  refOffsets: (s: Sample) => [number, number],
): Sample[][] {
  const info = samples.map(margin);
  const runs: Sample[][] = [];
  let cur: Sample[] = [];
  const close = () => {
    if (cur.length > 1) runs.push(cur);
    cur = [];
  };
  for (let i = 0; i < samples.length; i++) {
    if (info[i].m > 0) {
      if (cur.length === 0 && i > 0 && info[i - 1].event) {
        const [o1, o2] = refOffsets(samples[i]);
        const b = snapBoundarySample(samples[i], info[i - 1].event!, o1, o2);
        if (b) cur.push(b);
      }
      cur.push(samples[i]);
    } else {
      if (cur.length > 0 && info[i].event) {
        const [o1, o2] = refOffsets(samples[i - 1]);
        const b = snapBoundarySample(samples[i - 1], info[i].event!, o1, o2);
        if (b) cur.push(b);
      }
      close();
    }
  }
  close();
  return runs;
}

/** 条件を満たす連続区間ごとにサンプル列を分割する */
function splitRuns(samples: Sample[], keep: (s: Sample) => boolean): Sample[][] {
  const runs: Sample[][] = [];
  let cur: Sample[] = [];
  for (const s of samples) {
    if (keep(s)) {
      cur.push(s);
    } else if (cur.length > 1) {
      runs.push(cur);
      cur = [];
    } else {
      cur = [];
    }
  }
  if (cur.length > 1) runs.push(cur);
  return runs;
}

/** 破線パターン（on/off 長）でさらに分割する */
function dashRuns(run: Sample[], on: number, off: number): Sample[][] {
  const period = on + off;
  return splitRuns(run, (s) => s.dist % period < on);
}

function horizDist(a: THREE.Vector3, b: THREE.Vector3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.hypot(dx, dz);
}

// ---- 交差点検出 ----

/** 点 p を線分 ab へ投影。線分上なら [x, z, t] を返す */
function projectPointToSeg2D(
  px: number, pz: number,
  ax: number, az: number, bx: number, bz: number,
): [number, number, number] | null {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  if (len2 < 1e-10) return null;
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / len2));
  return [ax + abx * t, az + abz * t, t];
}

export function findIntersections(project: Project, sampled: Map<string, Sample[]>): IntersectionNode[] {
  const nodes: Omit<IntersectionNode, 'id' | 'kind' | 'islandRadius' | 'ringWidth'>[] = [];
  const roads = project.roads.filter((r) => r.points.length >= 2);

  for (let i = 0; i < roads.length; i++) {
    for (let j = i + 1; j < roads.length; j++) {
      const a = sampled.get(roads[i].id) ?? [];
      const b = sampled.get(roads[j].id) ?? [];
      const pa = getProfile(project, roads[i].profileId);
      const pb = getProfile(project, roads[j].profileId);
      const radius = Math.max(profilePavementHalf(pa), profilePavementHalf(pb)) * 1.25 + 1.5;
      // 1m サンプル済みスプライン同士の交差（制御点折れ線ではなく実際の道路形状）
      for (let k = 1; k < a.length; k++) {
        for (let l = 1; l < b.length; l++) {
          const hit = segIntersect2D(
            a[k - 1].pos.x, a[k - 1].pos.z, a[k].pos.x, a[k].pos.z,
            b[l - 1].pos.x, b[l - 1].pos.z, b[l].pos.x, b[l].pos.z,
          );
          if (hit) {
            const t1 = hit[2];
            const t2 = hit[3];
            const y = a[k - 1].pos.y + (a[k].pos.y - a[k - 1].pos.y) * t1;
            nodes.push({
              center: new THREE.Vector3(hit[0], y, hit[1]),
              radius,
              roadIds: [roads[i].id, roads[j].id],
            });
          }
        }
      }
      // T字路: 端点を相手道路の中心線へ投影した位置を交差点中心にする
      for (const [endRoad, otherSamples, endProf, otherProf, otherId] of [
        [roads[i], b, pa, pb, roads[j].id],
        [roads[j], a, pb, pa, roads[i].id],
      ] as const) {
        const endSamples = sampled.get(endRoad.id) ?? [];
        const ends = [endSamples[0], endSamples[endSamples.length - 1]];
        for (const end of ends) {
          if (!end) continue;
          let bestProj: [number, number, number] | null = null;
          let bestDist = Infinity;
          let bestY = end.pos.y;
          for (let s = 1; s < otherSamples.length; s++) {
            const prev = otherSamples[s - 1];
            const cur = otherSamples[s];
            const proj = projectPointToSeg2D(
              end.pos.x, end.pos.z,
              prev.pos.x, prev.pos.z, cur.pos.x, cur.pos.z,
            );
            if (!proj) continue;
            const d = Math.hypot(end.pos.x - proj[0], end.pos.z - proj[1]);
            if (d < bestDist) {
              bestDist = d;
              bestProj = proj;
              bestY = prev.pos.y + (cur.pos.y - prev.pos.y) * proj[2];
            }
          }
          const limit = profilePavementHalf(otherProf) + profilePavementHalf(endProf) * 0.5 + 0.5;
          if (bestProj && bestDist < limit) {
            const r = Math.max(profilePavementHalf(endProf), profilePavementHalf(otherProf)) * 1.25 + 1.5;
            nodes.push({
              center: new THREE.Vector3(bestProj[0], (end.pos.y + bestY) / 2, bestProj[1]),
              radius: r,
              roadIds: [endRoad.id, otherId],
            });
          }
        }
      }
    }
  }

  // 近接ノードのマージ
  const merged: typeof nodes = [];
  for (const n of nodes) {
    const near = merged.find((m) => horizDist(m.center, n.center) < Math.max(m.radius, n.radius));
    if (near) {
      near.center.lerp(n.center, 0.5);
      near.radius = Math.max(near.radius, n.radius);
      near.roadIds = [...new Set([...near.roadIds, ...n.roadIds])];
    } else {
      merged.push({ center: n.center.clone(), radius: n.radius, roadIds: [...n.roadIds] });
    }
  }
  const unusedConfigs = new Set(project.intersections ?? []);
  return merged.map((node) => {
    let config = [...unusedConfigs].find((candidate) =>
      Math.hypot(candidate.x - node.center.x, candidate.z - node.center.z)
        < Math.max(5, node.radius * 2),
    );
    if (config) unusedConfigs.delete(config);
    const baseId = `intersection_${node.roadIds.sort().join('_')}`;
    const id = config?.id ?? `${baseId}_${Math.round(node.center.x)}_${Math.round(node.center.z)}`;
    const kind = config?.kind ?? 'normal';
    const islandRadius = config?.islandRadius ?? 5;
    const ringWidth = config?.ringWidth ?? 5;
    return {
      ...node,
      id,
      kind,
      islandRadius,
      ringWidth,
      radius: kind === 'roundabout' ? islandRadius + ringWidth : node.radius,
    };
  });
}

// ---- 電柱 ----

export interface PolePlacement {
  position: THREE.Vector3;
  rotationY: number;
  roadId: string;
}

function buildPoleObject(style: PoleStyle, mats: RoadMats): THREE.Group {
  const g = new THREE.Group();
  g.name = `pole_${style.id}`;
  const mat = mats.poleConcrete(style.color);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.22, style.height, 10), mat);
  shaft.position.y = style.height / 2;
  shaft.name = 'shaft';
  g.add(shaft);

  for (const arm of style.arms) {
    const yTop = style.height - arm.yFromTop;
    if (arm.vertical) {
      // 縦型配列（関西風）: 柱の横に縦の支持材、横向きの碍子を等間隔に
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.09, arm.length, 0.09), mats.poleDark);
      bracket.position.set(0.55, yTop - arm.length / 2, 0);
      g.add(bracket);
      const support = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.07), mats.poleDark);
      support.position.set(0.3, yTop, 0);
      g.add(support);
      const count = Math.max(2, style.insulatorsPerArm);
      for (let i = 0; i < count; i++) {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8), mats.insulator);
        ins.rotation.z = Math.PI / 2;
        ins.position.set(0.72, yTop - (arm.length / (count - 1)) * i, 0);
        g.add(ins);
      }
    } else {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(arm.length, 0.09, 0.09), mats.poleDark);
      beam.position.y = yTop;
      g.add(beam);
      const count = style.insulatorsPerArm;
      for (let i = 0; i < count; i++) {
        const fx = count === 1 ? 0 : -0.5 + i / (count - 1);
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8), mats.insulator);
        ins.position.set(fx * arm.length * 0.8, yTop + 0.11, 0);
        g.add(ins);
      }
    }
  }

  for (let i = 0; i < style.transformers; i++) {
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 1.1, 12), mats.poleDark);
    tr.position.set(0, style.height - 3.4 - i * 1.5, 0.48);
    tr.name = 'transformer';
    g.add(tr);
  }
  return g;
}

export function computePolePlacements(
  project: Project,
  sampled: Map<string, Sample[]>,
  nodes: IntersectionNode[],
  sampleStep = DEFAULT_SAMPLE_STEP,
): PolePlacement[] {
  const cfg = project.poles;
  if (!cfg.enabled) return [];
  const placements: PolePlacement[] = [];
  for (const road of project.roads) {
    const samples = sampled.get(road.id);
    if (!samples || samples.length < 2) continue;
    const prof = getProfile(project, road.profileId);
    const pavHalf = profilePavementHalf(prof);
    const offset = prof.sidewalkWidth > 0
      ? pavHalf + CURB_WIDTH + prof.sidewalkWidth * 0.55
      : pavHalf + 0.45;
    const yBase = prof.sidewalkWidth > 0 ? prof.curbHeight : 0;
    const total = samples[samples.length - 1].dist;
    const sides: number[] = cfg.side === 'both' ? [1, -1] : cfg.side === 'left' ? [1] : [-1];
    for (let d = cfg.interval * 0.5; d < total; d += cfg.interval) {
      const idx = Math.min(samples.length - 1, Math.round(d / sampleStep));
      const s = samples[idx];
      if (nodes.some((n) => horizDist(s.pos, n.center) < n.radius + 2)) continue;
      for (const side of sides) {
        const p = s.pos.clone().addScaledVector(s.left, offset * side);
        p.y += yBase;
        const t = s.tangent;
        placements.push({ position: p, rotationY: Math.atan2(-t.z, t.x), roadId: road.id });
      }
    }
  }
  return placements;
}

interface PolePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
}

function collectPoleParts(proto: THREE.Group): PolePart[] {
  const parts: PolePart[] = [];
  proto.updateMatrixWorld(true);
  proto.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    parts.push({
      geometry: mesh.geometry.clone(),
      material: mesh.material as THREE.Material,
      localMatrix: mesh.matrix.clone(),
    });
  });
  return parts;
}

function addPolesToGroup(
  group: THREE.Group,
  style: PoleStyle,
  mats: RoadMats,
  placements: PolePlacement[],
  useInstancing: boolean,
): void {
  if (!placements.length) return;
  const proto = buildPoleObject(style, mats);
  const polesGroup = new THREE.Group();
  polesGroup.name = `poles_${style.id}`;

  if (useInstancing) {
    const parts = collectPoleParts(proto);
    const dummy = new THREE.Object3D();
    const count = placements.length;
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, count);
      im.name = `pole_inst_${style.id}`;
      for (let i = 0; i < count; i++) {
        const pl = placements[i];
        dummy.position.copy(pl.position);
        dummy.rotation.set(0, pl.rotationY, 0);
        dummy.updateMatrix();
        const m = new THREE.Matrix4().multiplyMatrices(dummy.matrix, part.localMatrix);
        im.setMatrixAt(i, m);
      }
      im.instanceMatrix.needsUpdate = true;
      polesGroup.add(im);
    }
    parts.forEach((p) => p.geometry.dispose());
  } else {
    for (const pl of placements) {
      const inst = proto.clone(true);
      inst.position.copy(pl.position);
      inst.rotation.y = pl.rotationY;
      polesGroup.add(inst);
    }
  }

  proto.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });

  group.add(polesGroup);
}

// ---- 本体 ----

export interface BuiltModel {
  group: THREE.Group;
  nodes: IntersectionNode[];
}

export function buildRoadModel(
  project: Project,
  buildOpts?: BuildOptions,
  angularLod?: AngularLodBuildContext,
): BuiltModel {
  const opts = buildOpts ?? resolveBuildOptions('near');
  const sampleStep = opts.sampleStep;

  const tierAt = (x: number, z: number) =>
    effectiveTierAt(x, z, opts.tier, angularLod?.config, angularLod?.centerRad ?? 0);

  const tierOptsAt = (x: number, z: number) => resolveBuildOptions(tierAt(x, z));

  const group = new THREE.Group();
  group.name = 'RoadForge';

  const style = getStyle(project.style);
  const mats = getRoadMats(style);

  const sampled = new Map<string, Sample[]>();
  for (const road of project.roads) {
    if (road.points.length >= 2) sampled.set(road.id, sampleRoad(road.points, sampleStep));
  }
  const nodes = findIntersections(project, sampled);

  const buckets: Record<string, THREE.BufferGeometry[]> = {
    asphalt: [], sidewalk: [], curb: [], markingWhite: [], markingYellow: [],
  };
  const push = (key: keyof typeof buckets, g: THREE.BufferGeometry | null) => {
    if (g) buckets[key].push(g);
  };
  const outsideNodes = (margin: number) => (s: Sample) =>
    nodes.every((n) => horizDist(s.pos, n.center) > n.radius + margin);

  // 他道路の舗装との干渉判定用の粗いサンプル（歩道の交差点カット・建物配置に使用）
  const pavementSamples: PavementSample[] = [];
  for (const road of project.roads) {
    const ss = sampled.get(road.id);
    if (!ss) continue;
    const prof = getProfile(project, road.profileId);
    const half = profilePavementHalf(prof);
    const totalHalf = profileTotalHalf(prof);
    for (let i = 0; i < ss.length; i += 2) {
      pavementSamples.push({ x: ss[i].pos.x, z: ss[i].pos.z, half, totalHalf, roadId: road.id });
    }
  }
  const nodeSidewalkWidth = (node: IntersectionNode) => Math.max(
    2,
    ...node.roadIds.map((id) => {
      const road = project.roads.find((candidate) => candidate.id === id);
      return road ? getProfile(project, road.profileId).sidewalkWidth : 0;
    }),
  );

  // 交差点コーナーの計画（角パッチと、その縁で帯を切断するイベント）
  const cornerPlan = planIntersectionCorners(project, sampled, nodes, pavementSamples);
  const rbPlan = planRoundaboutConnections(project, sampled, nodes, nodeSidewalkWidth);
  const mergedCornerPlan = {
    events: [...cornerPlan.events, ...rbPlan.events],
    patches: [...cornerPlan.patches, ...rbPlan.patches],
    handles: cornerPlan.handles,
  };

  /**
   * 歩道・縁石帯のカット判定。優先順位は
   * 1. ラウンドアバウトの外周歩道リング内 → カット
   * 2. コーナーパッチの縁の直線（CutEvent）→ 境界を正確に補間してカット
   * 3. 他道路の舗装との重なり（コーナーが張れなかった場合の保険）→ カット
   * CutEvent の直線はコーナーパッチと同じ線なので、帯とパッチが隙間なく繋がる。
   */
  const bandMargin = (
    roadId: string,
    side: number,
    offsetsFor: (s: Sample) => number[],
  ) => {
    const myEvents = mergedCornerPlan.events.filter((ev) => ev.roadId === roadId && ev.side === side);
    return (s: Sample): BandMargin => {
      let best: BandMargin = { m: Infinity, event: null };
      const consider = (m: number, event: CutEvent | null) => {
        if (m < best.m) best = { m, event };
      };
      const checkOffsets = offsetsFor(s);

      for (const n of nodes) {
        if (n.kind !== 'roundabout' || !n.roadIds.includes(roadId)) continue;
        const sidewalkOuter = n.radius + CURB_WIDTH + nodeSidewalkWidth(n);
        for (const off of checkOffsets) {
          const x = s.pos.x + s.left.x * off * side;
          const z = s.pos.z + s.left.z * off * side;
          consider(Math.hypot(x - n.center.x, z - n.center.z) - sidewalkOuter, null);
        }
      }

      // このサンプルが角カットの担当側にいるか。いるなら舗装フォールバックは使わない
      // （フォールバックが先に切ると line=null になり、角パッチとの間に隙間が残る）
      let onCornerSide = false;
      for (const ev of myEvents) {
        const proj = (s.pos.x - ev.nodeX) * ev.tx + (s.pos.z - ev.nodeZ) * ev.tz;
        // 交差点中心付近 (proj≈0) も角カット対象に含める。厳密な sign 一致だと
        // 帯が舗装フォールバックで先に切られ、角パッチとの間に隙間が残る
        if (proj * ev.applySign < -1.5) continue;
        onCornerSide = true;
        for (const off of checkOffsets) {
          const x = s.pos.x + s.left.x * off * side;
          const z = s.pos.z + s.left.z * off * side;
          consider((x - ev.px) * ev.nx + (z - ev.pz) * ev.nz, ev);
        }
      }

      if (!onCornerSide && nodes.some((n) => horizDist(s.pos, n.center) < n.radius + 15)) {
        for (const off of checkOffsets) {
          const bx = s.pos.x + s.left.x * off * side;
          const bz = s.pos.z + s.left.z * off * side;
          for (const p of pavementSamples) {
            if (p.roadId === roadId) continue;
            consider(Math.hypot(bx - p.x, bz - p.z) - (p.half + CURB_WIDTH + 0.5), null);
          }
        }
      }
      return best;
    };
  };

  const markingGeo = (runs: Sample[][], kind: MarkingKind, offset: number) => {
    if (kind === 'none') return;
    for (const run of runs) {
      const tierRuns = splitRuns(run, (s) => {
        const o = tierOptsAt(s.pos.x, s.pos.z);
        if (!o.includeMarkings) return false;
        if (kind === 'white-dashed' && !o.includeDashedMarkings) return false;
        return true;
      });
      for (const tierRun of tierRuns) {
        const subRuns = kind === 'white-dashed' ? dashRuns(tierRun, 5, 5) : [tierRun];
        for (const sub of subRuns) {
          if (sub.length < 2) continue;
          const key = kind === 'yellow-solid' ? 'markingYellow' : 'markingWhite';
          push(key, stripGeometry(sub, offset - 0.075, offset + 0.075, 0.02));
        }
      }
    }
  };

  for (const road of project.roads) {
    const samples = sampled.get(road.id);
    if (!samples) continue;
    const prof = getProfile(project, road.profileId);
    const roadHalf = profileRoadwayHalf(prof);
    const pavHalf = profilePavementHalf(prof);

    // 通常交差点は連続、ラウンドアバウトでは中央島の下を通さず環道外縁で止める
    const asphaltRuns = splitRuns(samples, (s) => nodes.every((n) =>
      n.kind !== 'roundabout'
      || !n.roadIds.includes(road.id)
      || horizDist(s.pos, n.center) > n.radius - 0.75,
    ));
    for (const run of asphaltRuns) push('asphalt', stripGeometry(run, -pavHalf, pavHalf, 0));

    // 縁石・歩道（コーナーパッチの縁・他道路の舗装と重なる部分のみカット。左右で独立に判定）
    if (prof.sidewalkWidth > 0) {
      const leftOffsets = edgeOffsetsForSide(project, road, samples, 'left');
      const rightOffsets = edgeOffsetsForSide(project, road, samples, 'right');
      const resolveOffset = (s: Sample, side: number): ResolvedEdgeOffsets => {
        const list = side === 1 ? leftOffsets : rightOffsets;
        if (!list) {
          return {
            pavHalf,
            curbOuter: pavHalf + CURB_WIDTH,
            sidewalkOuter: profileTotalHalf(prof),
          };
        }
        let idx = 0;
        let best = Infinity;
        for (let i = 0; i < samples.length; i++) {
          const d = Math.abs(samples[i].dist - s.dist);
          if (d < best) { best = d; idx = i; }
        }
        return list[idx];
      };
      const checkOffsetsFor = (s: Sample, side: number) => {
        const off = resolveOffset(s, side);
        return [
          side * off.pavHalf,
          side * (off.curbOuter + (off.sidewalkOuter - off.curbOuter) * 0.5),
          side * off.sidewalkOuter,
        ];
      };
      // 角手前 ~8m の標高を角パッチ elev へ滑らかに寄せ、終端スナップ時の急坂を消す
      const roadCornerEvents = mergedCornerPlan.events.filter((ev) => ev.roadId === road.id);
      const leveled = roadCornerEvents.length === 0 ? samples : samples.map((s) => {
        let elev = s.pos.y;
        let wSum = 0;
        let eSum = 0;
        for (const ev of roadCornerEvents) {
          const along = (s.pos.x - ev.nodeX) * ev.tx + (s.pos.z - ev.nodeZ) * ev.tz;
          if (Math.sign(along) !== ev.applySign) continue;
          const dist = Math.abs(along);
          if (dist > 8) continue;
          const w = 1 - dist / 8;
          wSum += w;
          eSum += w * ev.elev;
        }
        if (wSum > 0) {
          const t = Math.min(1, wSum);
          elev = s.pos.y * (1 - t) + (eSum / wSum) * t;
        }
        if (elev === s.pos.y) return s;
        return {
          ...s,
          pos: new THREE.Vector3(s.pos.x, elev, s.pos.z),
        };
      });
      for (const side of [1, -1]) {
        const refOffsets = (s: Sample): [number, number] => {
          const off = resolveOffset(s, side);
          return [side * off.pavHalf, side * off.sidewalkOuter];
        };
        const runs = splitRunsSmooth(
          leveled,
          bandMargin(road.id, side, (s) => checkOffsetsFor(s, side)),
          refOffsets,
        );
        for (const run of runs) {
          const offAt = (s: Sample) => resolveOffset(s, side);
          push('curb', wallGeometry(run, side * pavHalf, 0, prof.curbHeight));
          push('curb', variableStripGeometry(
            run,
            (s) => side * offAt(s).pavHalf,
            (s) => side * offAt(s).curbOuter,
            prof.curbHeight,
          ));
          push('sidewalk', variableStripGeometry(
            run,
            (s) => side * offAt(s).curbOuter,
            (s) => side * offAt(s).sidewalkOuter,
            prof.curbHeight,
          ));
          push('sidewalk', variableWallGeometry(
            run,
            (s) => side * offAt(s).sidewalkOuter,
            0,
            prof.curbHeight,
          ));
        }
      }
    }

    // 路面標示（交差点手前で止める・区間オーバーライド・角度 LOD 対応）
    if (opts.includeMarkings || angularLod?.config.enabled) {
      const outside = outsideNodes(prof.sidewalkWidth > 0 ? 7 : 3);
      const sections = splitSamplesBySection(samples, road.sectionOverrides);
      for (const sec of sections) {
        const subSamples = samplesInDistRange(samples, sec.start, sec.end);
        if (subSamples.length < 2) continue;
        const midDist = (sec.start + sec.end) / 2;
        const { prof: secProf, roadHalf: secRoadHalf } = profileAtDist(project, road, midDist);
        const markRuns = splitRuns(subSamples, outside);
        if (secProf.laneCount >= 2) markingGeo(markRuns, secProf.centerLine, 0);
        for (let i = 1; i < secProf.laneCount; i++) {
          const off = -secRoadHalf + i * secProf.laneWidth;
          if (Math.abs(off) < 1e-6) continue;
          markingGeo(markRuns, secProf.laneLine, off);
        }
        markingGeo(markRuns, secProf.edgeLine, secRoadHalf);
        markingGeo(markRuns, secProf.edgeLine, -secRoadHalf);
      }
    }

    // 交差点まわり: 横断歩道と停止線
    if (opts.includeMarkings || angularLod?.config.enabled) for (const node of nodes) {
      if (node.kind === 'roundabout') continue;
      const ixCfg = intersectionConfigFor(project, node);
      const crosswalkOn = ixCfg?.crosswalkEnabled !== false;
      const stopLineOn = ixCfg?.stopLineEnabled !== false;
      for (let i = 1; i < samples.length; i++) {
        const dPrev = horizDist(samples[i - 1].pos, node.center);
        const dCur = horizDist(samples[i].pos, node.center);
        const exiting = dPrev <= node.radius && dCur > node.radius;
        const entering = dPrev > node.radius && dCur <= node.radius;
        if (!exiting && !entering) continue;
        const boundaryIdx = exiting ? i : i - 1;
        const outward = exiting ? 1 : -1;
        const at = (m: number) => samples[
          Math.max(0, Math.min(samples.length - 1, boundaryIdx + outward * Math.round(m / sampleStep)))
        ];

        const cSample = at(3);
        const hasCrosswalk = crosswalkOn && prof.sidewalkWidth > 0
          && tierOptsAt(cSample.pos.x, cSample.pos.z).includeCrosswalks;
        if (hasCrosswalk) {
          for (let off = -roadHalf + 0.45; off <= roadHalf - 0.45; off += 0.9) {
            push('markingWhite', quadGeometry(cSample.pos, cSample.tangent, cSample.left, 2.0, off - 0.225, off + 0.225, 0.025));
          }
        }
        if (stopLineOn) {
          const stopOff = ixCfg?.stopLineOffsetM ?? (hasCrosswalk ? 6.5 : 2);
          const s = at(stopOff);
          if (tierOptsAt(s.pos.x, s.pos.z).includeMarkings) {
            const towardNode = (node.center.x - s.pos.x) * s.tangent.x + (node.center.z - s.pos.z) * s.tangent.z;
            const laneSide = towardNode > 0 ? 1 : -1;
            push('markingWhite', quadGeometry(
              s.pos, s.tangent, s.left, 0.225,
              laneSide * 0.3, laneSide * (roadHalf - 0.2), 0.025,
            ));
          }
        }
      }
    }
  }

  // 交差点パッチ。通常交差点は車道円のみ（歩道の角は cornerPlan.patches が担当）、
  // ラウンドアバウトは中央島・環道・進入路部分を切り欠いた外周歩道を作る。
  for (const node of nodes) {
    if (node.kind === 'roundabout') {
      const corridors = roundaboutArmCorridors(project, node, sampled);
      const keepRing = (angle: number) => !angleInRoundaboutCorridor(angle, corridors);

      push('asphalt', ringGeometry(
        node.center,
        node.islandRadius,
        node.islandRadius + node.ringWidth,
        0.015,
      ));
      const sidewalkWidth = nodeSidewalkWidth(node);
      const curbHeight = Math.max(
        0.15,
        ...node.roadIds.map((id) => {
          const road = project.roads.find((candidate) => candidate.id === id);
          return road ? getProfile(project, road.profileId).curbHeight : 0;
        }),
      );
      push('sidewalk', ringGeometry(node.center, 0, node.islandRadius, curbHeight + 0.004));
      push('curb', circularWallGeometry(node.center, node.islandRadius, 0, curbHeight));
      const outerInner = node.radius + CURB_WIDTH;
      const outerOuter = outerInner + sidewalkWidth;
      push('sidewalk', ringGeometry(
        node.center,
        outerInner,
        outerOuter,
        curbHeight + 0.004,
        keepRing,
      ));
      push('curb', ringGeometry(
        node.center,
        outerInner - 0.001,
        outerInner + CURB_WIDTH,
        curbHeight,
        keepRing,
      ));
      push('curb', circularWallGeometry(node.center, outerOuter, 0, curbHeight, keepRing));
      continue;
    }

    push('asphalt', ringGeometry(node.center, 0, node.radius, 0.015));
  }

  // 直線エッジの歩道コーナーパッチ
  if (opts.includeCornerPatches) {
    for (const patch of mergedCornerPlan.patches) push(patch.key, patch.geo);
  }

  for (const [key, geos] of Object.entries(buckets)) {
    if (!geos.length) continue;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    mergeVertices(merged, 0.002);
    merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, mats[key as keyof Omit<RoadMats, 'poleConcrete'>]);
    mesh.name = key;
    group.add(mesh);
  }

  // 電柱（角度 LOD で配置を間引き）
  if (opts.includePoles || angularLod?.config.enabled) {
    let placements = computePolePlacements(project, sampled, nodes, sampleStep);
    placements = placements.filter((pl) => tierOptsAt(pl.position.x, pl.position.z).includePoles);
    if (placements.length) {
      const poleStyle = getPoleStyle(project.poles.styleId);
      addPolesToGroup(group, poleStyle, mats, placements, opts.useInstancing);
    }
  }

  // 建物（角度 LOD で区間ごとに詳細度変更）
  if (opts.includeBuildings || angularLod?.config.enabled) {
    const buildingOpts: BuildingBuildOptions = {
      sampleStep,
      simplified: opts.simplifiedBuildings,
      resolveAt: (x, z) => {
        const o = tierOptsAt(x, z);
        return { include: o.includeBuildings, simplified: o.simplifiedBuildings };
      },
    };
    const buildings = buildBuildings(project, sampled, nodes, pavementSamples, buildingOpts);
    if (buildings) group.add(buildings);
  }

  return { group, nodes };
}
