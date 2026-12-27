import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { zipSync, strToU8 } from 'fflate';
import { buildRoadModel } from '../geometry/roadBuilder';
import { resolveBuildOptions } from '../geometry/lodConfig';
import { computePolePlacementPoints } from '../geometry/placements';
import { sampleRoad } from '../geometry/spline';
import { Project } from '../model/types';
import { exportPlacementsJSON, exportUSD as writeUsdFile } from './placementsExporter';
export { exportSVG } from './svgExporter';

function download(data: BlobPart, filename: string, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function safeName(project: Project) {
  return (project.meta.name || 'roadforge').replace(/[\\/:*?"<>|]/g, '_');
}

export function exportGLB(project: Project) {
  const { group } = buildRoadModel(project, resolveBuildOptions('near', 'export'));
  const exporter = new GLTFExporter();
  exporter.parse(
    group,
    (result) => {
      if (result instanceof ArrayBuffer) {
        download(result, `${safeName(project)}.glb`, 'model/gltf-binary');
      } else {
        download(JSON.stringify(result), `${safeName(project)}.gltf`, 'model/gltf+json');
      }
    },
    (err) => {
      console.error(err);
      alert('glTF エクスポートに失敗しました');
    },
    { binary: true },
  );
}

function dataUrlToBytes(url: string): Uint8Array {
  const b64 = url.split(',')[1];
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * OBJ + MTL + テクスチャ PNG を ZIP にまとめて書き出す。
 * OBJ 形式自体は材質を持てないため、MTL とテクスチャを同梱しないと
 * 取り込み先で色・テクスチャが失われる。
 */
export function exportOBJZip(project: Project) {
  const { group } = buildRoadModel(project, resolveBuildOptions('near', 'export'));
  group.updateMatrixWorld(true);
  const name = safeName(project);

  const obj: string[] = [`mtllib ${name}.mtl`];
  const matNames = new Map<THREE.Material, string>();
  let vOff = 1;
  let vtOff = 1;
  let vnOff = 1;
  let meshCount = 0;

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  group.traverse((o) => {
    const inst = o as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const geom = inst.geometry;
      const mats = (Array.isArray(inst.material) ? inst.material : [inst.material]) as THREE.MeshStandardMaterial[];
      const primary = mats[0];
      const matrix = new THREE.Matrix4();
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      const normalMatrix = new THREE.Matrix3();

      for (let ii = 0; ii < inst.count; ii++) {
        inst.getMatrixAt(ii, matrix);
        if (!geom.getAttribute('normal')) geom.computeVertexNormals();
        for (const m of mats) {
          if (!matNames.has(m)) matNames.set(m, m.name || `mat_${matNames.size}`);
        }

        const pos = geom.getAttribute('position');
        const uv = geom.getAttribute('uv');
        const nor = geom.getAttribute('normal');
        normalMatrix.getNormalMatrix(matrix);
        const rep = primary.map ? primary.map.repeat : null;

        meshCount += 1;
        obj.push(`o ${inst.name || 'inst'}_${meshCount}`);

        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(matrix);
          obj.push(`v ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}`);
        }
        if (uv) {
          for (let i = 0; i < uv.count; i++) {
            const u = uv.getX(i) * (rep ? rep.x : 1);
            const w = uv.getY(i) * (rep ? rep.y : 1);
            obj.push(`vt ${u.toFixed(4)} ${w.toFixed(4)}`);
          }
        }
        for (let i = 0; i < nor.count; i++) {
          n.fromBufferAttribute(nor as THREE.BufferAttribute, i).applyMatrix3(normalMatrix).normalize();
          obj.push(`vn ${n.x.toFixed(4)} ${n.y.toFixed(4)} ${n.z.toFixed(4)}`);
        }

        const writeFace = (a: number, b: number, c: number) => {
          const f = (i: number) =>
            uv ? `${i + vOff}/${i + vtOff}/${i + vnOff}` : `${i + vOff}//${i + vnOff}`;
          obj.push(`f ${f(a)} ${f(b)} ${f(c)}`);
        };
        const index = geom.getIndex();
        const faceAt = (i: number) => (index ? index.getX(i) : i);
        const groups = geom.groups.length
          ? geom.groups
          : [{ start: 0, count: index ? index.count : pos.count, materialIndex: 0 }];
        for (const g of groups) {
          const mat = mats[Math.min(g.materialIndex ?? 0, mats.length - 1)];
          obj.push(`usemtl ${matNames.get(mat)}`);
          const end = g.count === Infinity ? (index ? index.count : pos.count) : g.start + g.count;
          for (let i = g.start; i < end; i += 3) {
            writeFace(faceAt(i), faceAt(i + 1), faceAt(i + 2));
          }
        }
        vOff += pos.count;
        if (uv) vtOff += uv.count;
        vnOff += nor.count;
      }
      return;
    }

    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geom = mesh.geometry;
    if (!geom.getAttribute('normal')) geom.computeVertexNormals();
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
    for (const m of mats) {
      if (!matNames.has(m)) matNames.set(m, m.name || `mat_${matNames.size}`);
    }
    const primary = mats[0];

    const pos = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    const nor = geom.getAttribute('normal');
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    // レンダリング時は texture.repeat で UV をスケールしているため、OBJ には焼き込んで出力
    const rep = primary.map ? primary.map.repeat : null;

    meshCount += 1;
    obj.push(`o ${mesh.name || 'mesh'}_${meshCount}`);

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
      obj.push(`v ${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}`);
    }
    if (uv) {
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i) * (rep ? rep.x : 1);
        const w = uv.getY(i) * (rep ? rep.y : 1);
        obj.push(`vt ${u.toFixed(4)} ${w.toFixed(4)}`);
      }
    }
    for (let i = 0; i < nor.count; i++) {
      n.fromBufferAttribute(nor as THREE.BufferAttribute, i).applyMatrix3(normalMatrix).normalize();
      obj.push(`vn ${n.x.toFixed(4)} ${n.y.toFixed(4)} ${n.z.toFixed(4)}`);
    }

    const writeFace = (a: number, b: number, c: number) => {
      const f = (i: number) =>
        uv ? `${i + vOff}/${i + vtOff}/${i + vnOff}` : `${i + vOff}//${i + vnOff}`;
      obj.push(`f ${f(a)} ${f(b)} ${f(c)}`);
    };
    const index = geom.getIndex();
    const faceAt = (i: number) => (index ? index.getX(i) : i);
    // マルチマテリアルはジオメトリのグループごとに usemtl を切り替えて出力
    const groups = geom.groups.length
      ? geom.groups
      : [{ start: 0, count: index ? index.count : pos.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[Math.min(g.materialIndex ?? 0, mats.length - 1)];
      obj.push(`usemtl ${matNames.get(mat)}`);
      const end = g.count === Infinity ? (index ? index.count : pos.count) : g.start + g.count;
      for (let i = g.start; i < end; i += 3) {
        writeFace(faceAt(i), faceAt(i + 1), faceAt(i + 2));
      }
    }
    vOff += pos.count;
    if (uv) vtOff += uv.count;
    vnOff += nor.count;
  });

  const files: Record<string, Uint8Array> = {};
  const mtl: string[] = [];
  for (const [mat, mName] of matNames) {
    mtl.push(`newmtl ${mName}`);
    const std = mat as THREE.MeshStandardMaterial;
    const img = std.map?.image as HTMLCanvasElement | undefined;
    if (img && typeof img.toDataURL === 'function') {
      const texFile = `${mName}.png`;
      files[texFile] = dataUrlToBytes(img.toDataURL('image/png'));
      // テクスチャがある場合は Kd で暗くならないよう白にする
      mtl.push('Kd 1.0 1.0 1.0', `map_Kd ${texFile}`);
    } else {
      const c = std.color;
      mtl.push(`Kd ${c.r.toFixed(4)} ${c.g.toFixed(4)} ${c.b.toFixed(4)}`);
    }
    mtl.push('Ka 0 0 0', 'Ks 0.05 0.05 0.05', 'Ns 10', 'd 1', 'illum 2', '');
  }

  files[`${name}.obj`] = strToU8(obj.join('\n'));
  files[`${name}.mtl`] = strToU8(mtl.join('\n'));
  const zip = zipSync(files, { level: 6 });
  download(new Uint8Array(zip), `${name}_obj.zip`, 'application/zip');
}

/** RoadForge JSON（中間フォーマット）。DCC 側インポータの一次入力 */
export function exportProjectJSON(project: Project) {
  download(JSON.stringify(project, null, 2), `${safeName(project)}.roadforge.json`, 'application/json');
}

export function exportPlacements(project: Project) {
  const sampled = new Map(
    project.roads
      .filter((r) => r.points.length >= 2)
      .map((r) => [r.id, sampleRoad(r.points, 1)]),
  );
  const { nodes } = buildRoadModel(project, resolveBuildOptions('near', 'export'));
  const placements = computePolePlacementPoints(project, sampled, nodes, 1);
  exportPlacementsJSON(project, placements);
}

export function exportUSD(project: Project) {
  const { group } = buildRoadModel(project, resolveBuildOptions('near', 'export'));
  const summary: { name: string; vertexCount: number }[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    if (pos) summary.push({ name: mesh.name || 'mesh', vertexCount: pos.count });
  });
  writeUsdFile(project, summary);
}

export function openProjectJSON(): Promise<Project> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return reject(new Error('cancelled'));
      file.text().then((text) => {
        const data = JSON.parse(text);
        if (data?.schema !== 'roadforge-project') {
          alert('RoadForge のプロジェクトファイルではありません');
          return reject(new Error('invalid schema'));
        }
        resolve(data as Project);
      }).catch(reject);
    };
    input.click();
  });
}
