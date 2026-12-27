/**
 * テスト用交差点画像を読み込み、参照レイヤー付きデモプロジェクトを書き出す。
 */
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pngPath = join(root, 'test-fixtures', 'intersection-topdown.png');
const publicPath = join(root, 'public', 'intersection-topdown.png');
const outPath = join(root, 'test-fixtures', 'demo-trace.roadforge.json');

const buf = readFileSync(pngPath);
const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
const W = 800;
const H = 600;

const aspect = W / H;
const spanM = 40;
const w = aspect >= 1 ? spanM : spanM * aspect;
const h = aspect >= 1 ? spanM / aspect : spanM;
const halfW = w / 2;
const halfH = h / 2;

const corners = [
  { imgU: 0, imgV: 0, worldX: -halfW, worldZ: -halfH },
  { imgU: 1, imgV: 0, worldX: halfW, worldZ: -halfH },
  { imgU: 1, imgV: 1, worldX: halfW, worldZ: halfH },
  { imgU: 0, imgV: 1, worldX: -halfW, worldZ: halfH },
];

const project = {
  version: 1,
  name: '参照トレース試験（俯瞰交差点）',
  style: 'urban2',
  roads: [
    {
      id: 'rd_ew',
      name: '東西道路',
      profileId: 'urban2',
      points: [
        { x: -18, z: 0 },
        { x: -6, z: 0 },
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 18, z: 0 },
      ],
    },
    {
      id: 'rd_ns',
      name: '南北道路',
      profileId: 'urban2',
      points: [
        { x: 0, z: -13 },
        { x: 0, z: -4 },
        { x: 0, z: 0 },
        { x: 0, z: 4 },
        { x: 0, z: 13 },
      ],
    },
  ],
  intersections: [
    {
      id: 'ix_center',
      x: 0,
      z: 0,
      kind: 'cross',
      islandRadius: 0,
      ringWidth: 0,
    },
  ],
  poles: { enabled: false, spacing: 30, styleId: 'tepco', offset: 3 },
  buildings: { enabled: false, spacing: 20, depth: 8, height: 10 },
  reference: {
    enabled: true,
    opacity: 0.55,
    imageDataUrl: dataUrl,
    imageWidth: W,
    imageHeight: H,
    corners,
  },
};

writeFileSync(outPath, JSON.stringify(project, null, 2), 'utf8');
mkdirSync(join(root, 'public'), { recursive: true });
copyFileSync(pngPath, publicPath);
copyFileSync(outPath, join(root, 'public', 'demo-trace.roadforge.json'));
console.log(`Demo project: ${outPath}`);
console.log(`Public copy:  ${publicPath}`);
console.log(`Data URL size: ${Math.round(dataUrl.length / 1024)} KB`);
