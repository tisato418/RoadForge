import type { Project } from '../model/types';
import type { IntersectionNode } from './roadBuilder';
import { computePolePlacements } from './roadBuilder';
import type { Sample } from './spline';

export interface PlacementPoint {
  kind: 'pole';
  x: number;
  y: number;
  z: number;
  rotationY: number;
  roadId?: string;
}

/** DCC エクスポート用：電柱配置点のみ */
export function computePolePlacementPoints(
  project: Project,
  sampled: Map<string, Sample[]>,
  nodes: IntersectionNode[],
  sampleStep = 1,
): PlacementPoint[] {
  return computePolePlacements(project, sampled, nodes, sampleStep).map((pl) => ({
    kind: 'pole' as const,
    x: pl.position.x,
    y: pl.position.y,
    z: pl.position.z,
    rotationY: pl.rotationY,
    roadId: pl.roadId,
  }));
}
