/** 3D プレビュー／書き出しの品質ティア */
export type LodTier = 'edit' | 'near' | 'mid' | 'far';

export interface BuildOptions {
  tier: LodTier;
  /** 中心線サンプル間隔 (m) */
  sampleStep: number;
  includeMarkings: boolean;
  includeDashedMarkings: boolean;
  includeCrosswalks: boolean;
  includePoles: boolean;
  includeBuildings: boolean;
  /** 建物の装飾（塔屋・切妻屋根等）を省略 */
  simplifiedBuildings: boolean;
  includeCornerPatches: boolean;
  /** InstancedMesh を使う（書き出し時は false に展開） */
  useInstancing: boolean;
}

const TIER_PRESETS: Record<LodTier, Omit<BuildOptions, 'tier' | 'useInstancing'>> = {
  edit: {
    sampleStep: 4,
    includeMarkings: false,
    includeDashedMarkings: false,
    includeCrosswalks: false,
    includePoles: false,
    includeBuildings: false,
    simplifiedBuildings: true,
    includeCornerPatches: true,
  },
  near: {
    sampleStep: 1,
    includeMarkings: true,
    includeDashedMarkings: true,
    includeCrosswalks: true,
    includePoles: true,
    includeBuildings: true,
    simplifiedBuildings: false,
    includeCornerPatches: true,
  },
  mid: {
    sampleStep: 2,
    includeMarkings: true,
    includeDashedMarkings: false,
    includeCrosswalks: true,
    includePoles: true,
    includeBuildings: true,
    simplifiedBuildings: true,
    includeCornerPatches: true,
  },
  far: {
    sampleStep: 4,
    includeMarkings: false,
    includeDashedMarkings: false,
    includeCrosswalks: false,
    includePoles: false,
    includeBuildings: false,
    simplifiedBuildings: true,
    includeCornerPatches: true,
  },
};

export function resolveBuildOptions(
  tier: LodTier,
  quality: 'preview' | 'export' = 'preview',
): BuildOptions {
  if (quality === 'export') {
    return { tier: 'near', ...TIER_PRESETS.near, useInstancing: false };
  }
  return { tier, ...TIER_PRESETS[tier], useInstancing: true };
}

/** カメラ距離から LOD ティアを決定（ヒステリシス付き） */
export function cameraDistanceToTier(dist: number, prev?: LodTier): LodTier {
  if (prev === 'near') {
    if (dist > 100) return 'mid';
    return 'near';
  }
  if (prev === 'mid') {
    if (dist < 80) return 'near';
    if (dist > 220) return 'far';
    return 'mid';
  }
  if (prev === 'far') {
    if (dist < 180) return 'mid';
    return 'far';
  }
  if (dist < 90) return 'near';
  if (dist < 200) return 'mid';
  return 'far';
}
