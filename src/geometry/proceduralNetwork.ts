import { genId, type ControlPoint, type Road } from '../model/types';

export interface GridNetworkParams {
  centerX: number;
  centerZ: number;
  cols: number;
  rows: number;
  spacingX: number;
  spacingZ: number;
  profileId: string;
  /** 外周を閉じる */
  closed?: boolean;
}

export interface RadialNetworkParams {
  centerX: number;
  centerZ: number;
  /** 放射状の本数 */
  arms: number;
  /** 環状道路の数 */
  rings: number;
  radius: number;
  profileId: string;
  /** 扇の中心方向（度）。0=+X（東）、90=+Z（南） */
  sectorCenterDeg?: number;
  /** 扇の開き（度）。360 で全周（既定） */
  sectorSpreadDeg?: number;
}

/** 度 → ラジアン（0=+X, π/2=+Z） */
export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export interface SectorAngles {
  startRad: number;
  endRad: number;
  fullCircle: boolean;
}

export function resolveSectorAngles(
  sectorCenterDeg = 0,
  sectorSpreadDeg = 360,
): SectorAngles {
  const spread = Math.max(1, Math.min(360, sectorSpreadDeg));
  const center = degToRad(sectorCenterDeg);
  if (spread >= 360) {
    return { startRad: 0, endRad: Math.PI * 2, fullCircle: true };
  }
  const half = degToRad(spread / 2);
  return { startRad: center - half, endRad: center + half, fullCircle: false };
}

function radialArmAngles(arms: number, sector: SectorAngles): number[] {
  const count = Math.max(3, arms);
  if (sector.fullCircle) {
    const step = (Math.PI * 2) / count;
    return Array.from({ length: count }, (_, i) => i * step);
  }
  if (count === 1) return [(sector.startRad + sector.endRad) / 2];
  const step = (sector.endRad - sector.startRad) / (count - 1);
  return Array.from({ length: count }, (_, i) => sector.startRad + i * step);
}

function ringArcSegments(arms: number, sector: SectorAngles): number {
  const arcSpan = sector.fullCircle ? Math.PI * 2 : sector.endRad - sector.startRad;
  const base = Math.max(12, arms * 2);
  return Math.max(4, Math.round(base * (arcSpan / (Math.PI * 2))));
}

function lineRoad(
  name: string,
  profileId: string,
  points: ControlPoint[],
): Road {
  return { id: genId('road'), name, profileId, points };
}

/** グリッド状道路網 */
export function generateGridNetwork(p: GridNetworkParams): Road[] {
  const roads: Road[] = [];
  const ox = p.centerX - ((p.cols - 1) * p.spacingX) / 2;
  const oz = p.centerZ - ((p.rows - 1) * p.spacingZ) / 2;

  for (let row = 0; row < p.rows; row++) {
    const z = oz + row * p.spacingZ;
    const pts: ControlPoint[] = [];
    for (let col = 0; col < p.cols; col++) {
      pts.push({ x: ox + col * p.spacingX, z, elev: 0 });
    }
    roads.push(lineRoad(`横路 ${row + 1}`, p.profileId, pts));
  }

  for (let col = 0; col < p.cols; col++) {
    const x = ox + col * p.spacingX;
    const pts: ControlPoint[] = [];
    for (let row = 0; row < p.rows; row++) {
      pts.push({ x, z: oz + row * p.spacingZ, elev: 0 });
    }
    roads.push(lineRoad(`縦路 ${col + 1}`, p.profileId, pts));
  }

  if (p.closed && p.cols >= 2 && p.rows >= 2) {
    const corners: ControlPoint[] = [
      { x: ox, z: oz, elev: 0 },
      { x: ox + (p.cols - 1) * p.spacingX, z: oz, elev: 0 },
      { x: ox + (p.cols - 1) * p.spacingX, z: oz + (p.rows - 1) * p.spacingZ, elev: 0 },
      { x: ox, z: oz + (p.rows - 1) * p.spacingZ, elev: 0 },
      { x: ox, z: oz, elev: 0 },
    ];
    roads.push(lineRoad('外周', p.profileId, corners));
  }

  return roads;
}

/** 放射状＋環状道路網（扇形マスク対応） */
export function generateRadialNetwork(p: RadialNetworkParams): Road[] {
  const roads: Road[] = [];
  const sector = resolveSectorAngles(p.sectorCenterDeg, p.sectorSpreadDeg);
  const armAngles = radialArmAngles(p.arms, sector);

  for (let i = 0; i < armAngles.length; i++) {
    const ang = armAngles[i];
    roads.push(lineRoad(
      `放射 ${i + 1}`,
      p.profileId,
      [
        { x: p.centerX, z: p.centerZ, elev: 0 },
        { x: p.centerX + Math.cos(ang) * p.radius, z: p.centerZ + Math.sin(ang) * p.radius, elev: 0 },
      ],
    ));
  }

  const segs = ringArcSegments(p.arms, sector);
  const arcSpan = sector.fullCircle ? Math.PI * 2 : sector.endRad - sector.startRad;

  for (let ring = 1; ring <= p.rings; ring++) {
    const r = (p.radius / p.rings) * ring;
    const pts: ControlPoint[] = [];
    for (let i = 0; i <= segs; i++) {
      const ang = sector.fullCircle
        ? (i / segs) * Math.PI * 2
        : sector.startRad + (i / segs) * arcSpan;
      pts.push({
        x: p.centerX + Math.cos(ang) * r,
        z: p.centerZ + Math.sin(ang) * r,
        elev: 0,
      });
    }
    roads.push(lineRoad(`環状 ${ring}`, p.profileId, pts));
  }

  return roads;
}
