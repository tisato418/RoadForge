import type { MarkingKind, Project, Road, RoadProfile, SectionOverride } from '../model/types';
import { getProfile } from '../model/presets';
import { profilePavementHalf, profileRoadwayHalf, profileTotalHalf } from '../model/types';

/** 弧長 dist (m) における有効断面（区間オーバーライド適用） */
export function resolveProfileAtDist(
  project: Project,
  road: Road,
  dist: number,
): RoadProfile {
  const base = getProfile(project, road.profileId);
  const ov = road.sectionOverrides?.find(
    (s) => dist >= s.startDist && dist <= s.endDist,
  );
  if (!ov) return base;

  let profileId = base.id;
  if (ov.profileId) {
    const swapped = getProfile(project, ov.profileId);
    if (swapped) profileId = swapped.id;
  }
  const src = ov.profileId ? getProfile(project, ov.profileId) : base;

  return {
    ...src,
    id: profileId,
    laneCount: ov.laneCount ?? src.laneCount,
    laneWidth: ov.laneWidth ?? src.laneWidth,
    shoulderWidth: ov.shoulderWidth ?? src.shoulderWidth,
    sidewalkWidth: ov.sidewalkWidth ?? src.sidewalkWidth,
    centerLine: ov.centerLine ?? src.centerLine,
    laneLine: ov.laneLine ?? src.laneLine,
    edgeLine: ov.edgeLine ?? src.edgeLine,
  };
}

export function profileAtDist(
  project: Project,
  road: Road,
  dist: number,
): { prof: RoadProfile; roadHalf: number; pavHalf: number; totalHalf: number } {
  const prof = resolveProfileAtDist(project, road, dist);
  return {
    prof,
    roadHalf: profileRoadwayHalf(prof),
    pavHalf: profilePavementHalf(prof),
    totalHalf: profileTotalHalf(prof),
  };
}

/** サンプル列を区間ごとに分割（標示用） */
export function splitSamplesBySection<T extends { dist: number }>(
  samples: T[],
  overrides: SectionOverride[] | undefined,
): { start: number; end: number; override?: SectionOverride }[] {
  if (!overrides?.length || samples.length < 2) {
    return [{ start: 0, end: samples.length - 1 }];
  }
  const total = samples[samples.length - 1].dist;
  const bounds = new Set<number>([0, total]);
  for (const ov of overrides) {
    bounds.add(Math.max(0, ov.startDist));
    bounds.add(Math.min(total, ov.endDist));
  }
  const sorted = [...bounds].sort((a, b) => a - b);
  const ranges: { start: number; end: number; override?: SectionOverride }[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (b - a < 0.01) continue;
    const mid = (a + b) / 2;
    const ov = overrides.find((o) => mid >= o.startDist && mid <= o.endDist);
    ranges.push({ start: a, end: b, override: ov });
  }
  return ranges;
}

export function samplesInDistRange<T extends { dist: number }>(
  samples: T[],
  startDist: number,
  endDist: number,
): T[] {
  return samples.filter((s) => s.dist >= startDist - 0.01 && s.dist <= endDist + 0.01);
}

export type { MarkingKind };
