import * as THREE from 'three';
import { Project, RoadProfile, profileTotalHalf } from '../model/types';
import { getProfile } from '../model/presets';
import { StylePreset, getStyle } from '../model/styles';
import { Sample } from './spline';
import type { IntersectionNode, PavementSample } from './roadBuilder';

/** 建物の種類 */
type BuildingType = 'office' | 'apartment' | 'shop' | 'house';

// ---- 乱数（シードから決定的に生成。同じシードなら同じ街並み） ----
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

// ---- ファサード（外壁）テクスチャ ----
// 4フロア × 4スパン（12m × 12.8m）を 1 パターンとして繰り返す。UV はメートル単位。
const FACADE_W = 12;
const FACADE_H = 12.8;

const texCache = new Map<string, THREE.CanvasTexture | null>();
const matCache = new Map<string, THREE.Material>();

function facadeTexture(style: StylePreset, type: BuildingType, palIdx: number): THREE.CanvasTexture | null {
  const key = `${style.id}|${type}|${palIdx}`;
  if (texCache.has(key)) return texCache.get(key)!;
  if (typeof document === 'undefined') {
    texCache.set(key, null);
    return null;
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(hashStr(key));
  const wall = style.wallPalette[palIdx % style.wallPalette.length];

  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, size, size);
  // 壁の粒子ノイズ（夜は控えめ）
  const noise = style.buildingShading === 'basic' ? 250 : 1200;
  for (let i = 0; i < noise; i++) {
    const g = Math.floor(rng() * 40) - 20;
    ctx.fillStyle = `rgba(${128 + g},${128 + g},${128 + g},0.06)`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }

  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const ch = size / rows;
  const litWindow = () => rng() < style.litRatio;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * ch;
      const lit = litWindow();
      const glass = lit ? style.glassLit : style.glass;
      if (type === 'office') {
        // カーテンウォール: フロア全幅のガラス帯 + スパンドレル
        ctx.fillStyle = glass;
        ctx.fillRect(x + 2, y + ch * 0.18, cw - 4, ch * 0.55);
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(x + 2, y + ch * 0.18, cw - 4, 3);
        // マリオン（縦桟）
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(x + cw / 2 - 1, y + ch * 0.18, 2, ch * 0.55);
      } else if (type === 'apartment') {
        // マンション: 窓 + バルコニー手すり
        ctx.fillStyle = glass;
        ctx.fillRect(x + cw * 0.2, y + ch * 0.15, cw * 0.6, ch * 0.45);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(x + 2, y + ch * 0.68, cw - 4, ch * 0.22);
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.strokeRect(x + 2, y + ch * 0.68, cw - 4, ch * 0.22);
      } else if (type === 'shop') {
        if (r === rows - 1) {
          // 1階（テクスチャ最下段）: 大きなショーウィンドウ
          ctx.fillStyle = glass;
          ctx.fillRect(x + 3, y + ch * 0.25, cw - 6, ch * 0.7);
        } else if (r === rows - 2 && c === 0) {
          // 看板帯
          const sign = style.signPalette[Math.floor(rng() * style.signPalette.length)];
          ctx.fillStyle = sign;
          ctx.fillRect(x, y + ch * 0.55, size, ch * 0.4);
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          for (let k = 0; k < 5; k++) {
            ctx.fillRect(x + 10 + k * 26 + rng() * 6, y + ch * 0.66, 14, ch * 0.16);
          }
        } else {
          ctx.fillStyle = glass;
          ctx.fillRect(x + cw * 0.22, y + ch * 0.2, cw * 0.56, ch * 0.5);
        }
      } else {
        // 戸建て: まばらな窓
        if (rng() < 0.65) {
          ctx.fillStyle = glass;
          ctx.fillRect(x + cw * 0.28, y + ch * 0.25, cw * 0.44, ch * 0.42);
          ctx.strokeStyle = 'rgba(0,0,0,0.3)';
          ctx.strokeRect(x + cw * 0.28, y + ch * 0.25, cw * 0.44, ch * 0.42);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(1 / FACADE_W, 1 / FACADE_H);
  tex.anisotropy = 8;
  texCache.set(key, tex);
  return tex;
}

function makeMaterial(
  style: StylePreset,
  name: string,
  opts: { map?: THREE.Texture | null; color?: string },
): THREE.Material {
  const params: THREE.MeshStandardMaterialParameters = {
    map: opts.map ?? null,
    color: opts.map ? 0xffffff : new THREE.Color(opts.color ?? '#aaaaaa').getHex(),
    side: THREE.DoubleSide,
  };
  let mat: THREE.Material;
  if (style.buildingShading === 'toon') {
    mat = new THREE.MeshToonMaterial(params);
  } else if (style.buildingShading === 'basic') {
    mat = new THREE.MeshBasicMaterial(params);
  } else {
    mat = new THREE.MeshStandardMaterial({ ...params, roughness: 0.9 });
  }
  mat.name = name;
  return mat;
}

function wallMaterial(style: StylePreset, type: BuildingType, palIdx: number): THREE.Material {
  const key = `wall|${style.id}|${type}|${palIdx}`;
  let m = matCache.get(key);
  if (!m) {
    m = makeMaterial(style, `bldg_${type}_${palIdx}_${style.id}`, {
      map: facadeTexture(style, type, palIdx),
      color: style.wallPalette[palIdx % style.wallPalette.length],
    });
    matCache.set(key, m);
  }
  return m;
}

function roofMaterial(style: StylePreset): THREE.Material {
  const key = `roof|${style.id}`;
  let m = matCache.get(key);
  if (!m) {
    m = makeMaterial(style, `bldg_roof_${style.id}`, { color: style.roofColor });
    matCache.set(key, m);
  }
  return m;
}

function houseRoofMaterial(style: StylePreset, idx: number): THREE.Material {
  const key = `houseroof|${style.id}|${idx}`;
  let m = matCache.get(key);
  if (!m) {
    m = makeMaterial(style, `bldg_houseroof_${idx}_${style.id}`, {
      color: style.houseRoofPalette[idx % style.houseRoofPalette.length],
    });
    matCache.set(key, m);
  }
  return m;
}

/** BoxGeometry の UV をメートル単位に変換（側面のみ。上下面は屋根マテリアル） */
function scaleBoxUVs(geom: THREE.BoxGeometry, w: number, h: number, d: number) {
  const uv = geom.getAttribute('uv');
  // 面の順序: +x, -x, +y, -y, +z, -z（各面 4 頂点）
  const scales: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [su, sv] = scales[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
}

/** 切妻屋根（戸建て用）。底面中心が原点、棟は X 軸方向 */
function gableRoofGeometry(w: number, d: number, h: number): THREE.BufferGeometry {
  const hw = w / 2;
  const hd = d / 2;
  const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd];
  const R1 = [-hw, h, 0], R2 = [hw, h, 0];
  const tris = [
    A, B, R2, A, R2, R1,      // 前面スロープ
    C, D, R1, C, R1, R2,      // 背面スロープ
    D, A, R1,                 // 妻面 -x
    B, C, R2,                 // 妻面 +x
  ];
  const pos = new Float32Array(tris.length * 3);
  const uvArr = new Float32Array(tris.length * 2);
  tris.forEach((p, i) => {
    pos.set(p, i * 3);
    uvArr.set([p[0] + hw, p[2] + hd], i * 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  g.computeVertexNormals();
  return g;
}

// ---- 配置 ----

interface TypeSpec {
  w: [number, number];
  depth: [number, number];
  floors: [number, number];
  floorH: number;
}
const TYPE_SPECS: Record<BuildingType, TypeSpec> = {
  office: { w: [10, 18], depth: [10, 16], floors: [5, 12], floorH: 3.5 },
  shop: { w: [8, 14], depth: [8, 12], floors: [2, 4], floorH: 3.2 },
  apartment: { w: [12, 20], depth: [8, 12], floors: [4, 9], floorH: 2.9 },
  house: { w: [7, 9], depth: [7, 9], floors: [2, 2], floorH: 2.9 },
};

/** 道路の断面に応じた建物種類の出やすさ */
function pickType(prof: RoadProfile, rng: () => number): BuildingType {
  const r = rng();
  if (prof.laneCount >= 4) {
    return r < 0.4 ? 'office' : r < 0.7 ? 'shop' : r < 0.9 ? 'apartment' : 'house';
  }
  if (prof.sidewalkWidth > 0) {
    return r < 0.25 ? 'office' : r < 0.55 ? 'shop' : r < 0.8 ? 'apartment' : 'house';
  }
  return r < 0.5 ? 'house' : r < 0.8 ? 'apartment' : 'shop';
}

export interface BuildingBuildOptions {
  simplified?: boolean;
  sampleStep?: number;
  resolveAt?: (x: number, z: number) => { include: boolean; simplified: boolean };
}

export function buildBuildings(
  project: Project,
  sampled: Map<string, Sample[]>,
  nodes: IntersectionNode[],
  pavementSamples: PavementSample[],
  buildOpts: BuildingBuildOptions = {},
): THREE.Group | null {
  const { simplified = false, sampleStep = 1, resolveAt } = buildOpts;
  const cfg = project.buildings;
  if (!cfg?.enabled) return null;
  const style = getStyle(project.style);
  const group = new THREE.Group();
  group.name = 'buildings';

  const placed: { x: number; z: number; r: number }[] = [];

  for (const road of project.roads) {
    const samples = sampled.get(road.id);
    if (!samples || samples.length < 2) continue;
    const prof = getProfile(project, road.profileId);
    const totalHalf = profileTotalHalf(prof);
    const totalLen = samples[samples.length - 1].dist;
    const rng = mulberry32((cfg.seed * 2654435761) ^ hashStr(road.id));

    for (const side of [1, -1]) {
      let d = 3 + rng() * 4;
      while (d < totalLen - 4) {
        const type = pickType(prof, rng);
        const spec = TYPE_SPECS[type];
        const w = spec.w[0] + rng() * (spec.w[1] - spec.w[0]);
        const depth = spec.depth[0] + rng() * (spec.depth[1] - spec.depth[0]);
        const floors = Math.min(
          cfg.maxFloors,
          Math.round(spec.floors[0] + rng() * (spec.floors[1] - spec.floors[0])),
        );
        const h = floors * spec.floorH;

        const idx = Math.min(samples.length - 1, Math.round((d + w / 2) / sampleStep));
        const s = samples[idx];
        const t = s.tangent.clone().setY(0).normalize();
        const centerOffset = totalHalf + cfg.setback + depth / 2;
        const center = s.pos.clone().addScaledVector(s.left, centerOffset * side);
        const halfDiag = Math.hypot(w, depth) / 2;

        let ok = true;
        // 交差点から離す
        for (const n of nodes) {
          const dd = Math.hypot(center.x - n.center.x, center.z - n.center.z);
          if (dd < n.radius + halfDiag + 1) { ok = false; break; }
        }
        // 建物の四隅＋中心が道路の舗装に乗らないこと
        if (ok) {
          const corners = [
            center,
            center.clone().addScaledVector(t, w / 2).addScaledVector(s.left, (depth / 2) * side),
            center.clone().addScaledVector(t, w / 2).addScaledVector(s.left, (-depth / 2) * side),
            center.clone().addScaledVector(t, -w / 2).addScaledVector(s.left, (depth / 2) * side),
            center.clone().addScaledVector(t, -w / 2).addScaledVector(s.left, (-depth / 2) * side),
          ];
          outer: for (const p of pavementSamples) {
            for (const c of corners) {
              if (Math.hypot(c.x - p.x, c.z - p.z) < p.half + 0.6) { ok = false; break outer; }
            }
          }
        }
        // 既存の建物との重なり
        if (ok) {
          for (const b of placed) {
            if (Math.hypot(center.x - b.x, center.z - b.z) < (halfDiag + b.r) * 0.82) {
              ok = false;
              break;
            }
          }
        }

        if (!ok) {
          d += 3;
          continue;
        }

        const lod = resolveAt?.(center.x, center.z);
        if (lod && !lod.include) {
          d += w + cfg.gap;
          continue;
        }
        const buildingSimplified = lod?.simplified ?? simplified;

        const palIdx = Math.floor(rng() * style.wallPalette.length);
        const bodyH = h + 0.5; // 斜面でも接地するよう 0.5m 沈める
        const geom = new THREE.BoxGeometry(w, bodyH, depth);
        scaleBoxUVs(geom, w, bodyH, depth);
        geom.translate(0, bodyH / 2 - 0.5, 0);
        const wall = wallMaterial(style, type, palIdx);
        const roof = roofMaterial(style);
        const mesh = new THREE.Mesh(geom, [wall, wall, roof, roof, wall, wall]);
        mesh.name = `bldg_${type}`;
        mesh.position.copy(center);
        mesh.rotation.y = Math.atan2(-t.z, t.x);

        if (type === 'house' && !buildingSimplified) {
          const roofGeom = gableRoofGeometry(w + 0.7, depth + 0.7, 2.2);
          const roofMesh = new THREE.Mesh(
            roofGeom,
            houseRoofMaterial(style, Math.floor(rng() * style.houseRoofPalette.length)),
          );
          roofMesh.name = 'bldg_house_roof';
          roofMesh.position.y = h;
          mesh.add(roofMesh);
        } else if (!buildingSimplified && type !== 'shop' && rng() < 0.6) {
          // 屋上のペントハウス（塔屋）
          const pw = w * 0.3;
          const pd = depth * 0.35;
          const pg = new THREE.BoxGeometry(pw, 2.6, pd);
          const pent = new THREE.Mesh(pg, roof);
          pent.name = 'bldg_penthouse';
          pent.position.set((rng() - 0.5) * (w - pw) * 0.6, h + 1.3, (rng() - 0.5) * (depth - pd) * 0.6);
          mesh.add(pent);
        }

        group.add(mesh);
        placed.push({ x: center.x, z: center.z, r: halfDiag });
        d += w + cfg.gap + rng() * 5;
      }
    }
  }

  return group.children.length ? group : null;
}
