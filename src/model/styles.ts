/**
 * 画風（レンダラースタイル）プリセット。
 * 背景・霧・ライティング・建物の配色/シェーディングを一括で切り替える。
 */
export interface StylePreset {
  id: string;
  name: string;
  background: number;
  fog: { color: number; near: number; far: number } | null;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  /** 地面（草地テクスチャ）に乗算する色 */
  groundTint: number;
  /** 建物のシェーディング方式 */
  buildingShading: 'standard' | 'toon' | 'basic';
  /** 道路・電柱のシェーディング方式 */
  roadShading: 'standard' | 'toon';
  /**
   * 道路系マテリアルへの色調（RGB乗算。1 超で明るく持ち上げ可能）。
   * テクスチャの上から画風のトーンを乗せる。
   */
  roadTint: {
    asphalt: [number, number, number];
    sidewalk: [number, number, number];
    marking: [number, number, number];
    pole: [number, number, number];
  };
  /** 外壁の配色候補 */
  wallPalette: string[];
  roofColor: string;
  houseRoofPalette: string[];
  /** 窓ガラスの基本色 / 点灯色 / 点灯率 */
  glass: string;
  glassLit: string;
  litRatio: number;
  /** 看板・アクセントの配色候補 */
  signPalette: string[];
}

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: 'standard',
    name: '標準（昼・実写寄り）',
    background: 0x8fa6bd,
    fog: { color: 0x9db2c6, near: 300, far: 1400 },
    hemiSky: 0xdde4f0, hemiGround: 0x51504a, hemiIntensity: 1.0,
    sunColor: 0xfff2dd, sunIntensity: 1.6, sunPos: [80, 120, 40],
    groundTint: 0xffffff,
    buildingShading: 'standard',
    roadShading: 'standard',
    roadTint: {
      asphalt: [1, 1, 1],
      sidewalk: [1, 1, 1],
      marking: [1, 1, 1],
      pole: [1, 1, 1],
    },
    wallPalette: ['#c8c4bb', '#b0adaa', '#9fa4ab', '#d8d5cc', '#8e8b86'],
    roofColor: '#6b6e73',
    houseRoofPalette: ['#5a626e', '#6e5a5a', '#4d5a4d'],
    glass: '#3e4a58', glassLit: '#ffd98c', litRatio: 0.06,
    signPalette: ['#c04848', '#3a6ea8', '#3f8f5f', '#c8963c'],
  },
  {
    id: 'bluearchive',
    name: 'ブルアカ風（青空アニメ）',
    background: 0xbfe3ff,
    fog: { color: 0xdcefff, near: 220, far: 1100 },
    hemiSky: 0xf2f9ff, hemiGround: 0xbcd0e4, hemiIntensity: 1.6,
    sunColor: 0xffffff, sunIntensity: 1.0, sunPos: [60, 150, 80],
    groundTint: 0xd8e6f0,
    buildingShading: 'toon',
    roadShading: 'toon',
    roadTint: {
      // 青空の環境光を受けたアニメ背景らしい、明るく青みがかった路面
      asphalt: [1.55, 1.65, 1.9],
      sidewalk: [1.12, 1.16, 1.24],
      marking: [1.05, 1.08, 1.15],
      pole: [1.18, 1.24, 1.35],
    },
    // 現実の建材寄りの色味（クリーム・ベージュ・暖灰・青灰）に、青空でアニメ感を出す
    wallPalette: ['#e9e4da', '#d8d3c9', '#cfd5dc', '#e2d6c4', '#c8ccd2'],
    roofColor: '#9aa6b4',
    houseRoofPalette: ['#7fa8d4', '#8b7a6e', '#5d8fc7'],
    glass: '#a9cbe8', glassLit: '#ffffff', litRatio: 0,
    signPalette: ['#63a8e8', '#f4c95d', '#e88ca0', '#7fd0c8'],
  },
  {
    id: 'sunset',
    name: '夕暮れ（エモ・逆光）',
    background: 0xf0a468,
    fog: { color: 0xecab7c, near: 180, far: 950 },
    hemiSky: 0xffd2a0, hemiGround: 0x7a5a48, hemiIntensity: 0.9,
    sunColor: 0xff8c4a, sunIntensity: 2.4, sunPos: [-140, 35, 60],
    groundTint: 0xe0a880,
    buildingShading: 'standard',
    roadShading: 'standard',
    roadTint: {
      asphalt: [1.05, 0.92, 0.82],
      sidewalk: [1.05, 0.93, 0.85],
      marking: [1.05, 0.95, 0.85],
      pole: [1.0, 0.9, 0.82],
    },
    wallPalette: ['#c9b3a4', '#b39d90', '#a89286', '#d6c2b2', '#96837a'],
    roofColor: '#77685e',
    houseRoofPalette: ['#84584a', '#6e5a50', '#5f5464'],
    glass: '#f2b465', glassLit: '#ffca7a', litRatio: 0.3,
    signPalette: ['#b85a48', '#a86a3a', '#7a5a88', '#c8963c'],
  },
  {
    id: 'night',
    name: '夜景（ネオン）',
    background: 0x0d1120,
    fog: { color: 0x0d1120, near: 140, far: 800 },
    hemiSky: 0x2a3350, hemiGround: 0x11141f, hemiIntensity: 0.55,
    sunColor: 0x9db6e8, sunIntensity: 0.35, sunPos: [-60, 100, -40],
    groundTint: 0x2c313c,
    buildingShading: 'basic',
    roadShading: 'standard',
    roadTint: {
      asphalt: [0.75, 0.8, 1.0],
      sidewalk: [0.7, 0.75, 0.95],
      marking: [0.8, 0.85, 1.05],
      pole: [0.7, 0.75, 0.95],
    },
    wallPalette: ['#2c3140', '#242836', '#31364a', '#20242f'],
    roofColor: '#1c202c',
    houseRoofPalette: ['#232838', '#2a2632'],
    glass: '#141824', glassLit: '#ffd98c', litRatio: 0.55,
    signPalette: ['#ff6b81', '#59c2ff', '#ffd166', '#7bffb2'],
  },
];

export function getStyle(id: string): StylePreset {
  return STYLE_PRESETS.find((s) => s.id === id) ?? STYLE_PRESETS[0];
}
