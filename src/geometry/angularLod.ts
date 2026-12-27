import type { AngularLodConfig } from '../model/types';
import type { LodTier } from './lodConfig';
import { resolveBuildOptions } from './lodConfig';

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function defaultAngularLod(): AngularLodConfig {
  return {
    enabled: false,
    originMode: 'fixed',
    originX: 0,
    originZ: 0,
    centerDeg: 90,
    nearSpreadDeg: 90,
    midSpreadDeg: 180,
  };
}

/** 2 方位角の最小差（0〜π） */
export function angularDeltaRad(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

/** カメラ注視点追従時の near 扇中心方向 */
export function resolveAngularCenterRad(
  config: AngularLodConfig,
  cameraTargetX: number,
  cameraTargetZ: number,
): number {
  if (config.originMode === 'camera') {
    return Math.atan2(cameraTargetZ - config.originZ, cameraTargetX - config.originX);
  }
  return degToRad(config.centerDeg);
}

/** 角度のみから LOD ティアを決定（カメラ距離 LOD とは別） */
export function angularTierAt(
  x: number,
  z: number,
  config: AngularLodConfig,
  centerRad: number,
): LodTier {
  const dx = x - config.originX;
  const dz = z - config.originZ;
  if (Math.hypot(dx, dz) < 0.5) return 'near';

  const pointRad = Math.atan2(dz, dx);
  const deltaDeg = angularDeltaRad(pointRad, centerRad) * (180 / Math.PI);
  const nearHalf = Math.max(1, config.nearSpreadDeg) / 2;
  const midHalf = Math.max(nearHalf + 1, config.midSpreadDeg) / 2;

  if (deltaDeg <= nearHalf) return 'near';
  if (deltaDeg <= midHalf) return 'mid';
  return 'far';
}

const TIER_RANK: Record<LodTier, number> = { near: 0, mid: 1, far: 2, edit: 3 };

/** 詳細度が低い方（rank が大きい方）を採用 */
export function combineLodTiers(base: LodTier, angular: LodTier): LodTier {
  if (base === 'edit') return 'edit';
  return TIER_RANK[angular] > TIER_RANK[base] ? angular : base;
}

export function effectiveTierAt(
  x: number,
  z: number,
  baseTier: LodTier,
  config: AngularLodConfig | undefined,
  centerRad: number,
): LodTier {
  if (baseTier === 'edit') return 'edit';
  if (config?.enabled) return angularTierAt(x, z, config, centerRad);
  return baseTier;
}

export function featureEnabledAt(
  x: number,
  z: number,
  baseTier: LodTier,
  config: AngularLodConfig | undefined,
  centerRad: number,
  feature: keyof ReturnType<typeof resolveBuildOptions>,
): boolean {
  const tier = effectiveTierAt(x, z, baseTier, config, centerRad);
  const opts = resolveBuildOptions(tier);
  const v = opts[feature];
  return typeof v === 'boolean' ? v : true;
}

export interface AngularLodBuildContext {
  config: AngularLodConfig;
  centerRad: number;
}
