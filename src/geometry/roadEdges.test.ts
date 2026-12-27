import { describe, expect, it } from 'vitest';
import { defaultProject } from '../model/presets';
import { sampleRoad } from './spline';
import {
  applyCornerOverride,
  cornerOverrideKey,
  resolveRoadEdges,
  sidewalkOuterPolylines,
} from './roadEdges';

describe('roadEdges', () => {
  it('resolveRoadEdges returns per-sample sidewalk offsets', () => {
    const project = defaultProject();
    const road = project.roads[0];
    const samples = sampleRoad(road.points, 2);
    const edges = resolveRoadEdges(project, road, samples);
    expect(edges).not.toBeNull();
    expect(edges!.left.length).toBe(samples.length);
    expect(edges!.right.length).toBe(samples.length);
    expect(edges!.left[0].sidewalkOuter).toBeGreaterThan(edges!.left[0].curbOuter);
  });

  it('width override changes resolved sidewalk outer offset', () => {
    const project = defaultProject();
    const road = project.roads[0];
    road.edgeOverrides = [{ side: 'left', sidewalkWidth: 4, points: [] }];
    const samples = sampleRoad(road.points, 2);
    const edges = resolveRoadEdges(project, road, samples)!;
    const prof = project.profiles.find((p) => p.id === road.profileId)!;
    const expected = prof.laneCount * prof.laneWidth / 2 + prof.shoulderWidth + 0.15 + 4;
    expect(edges.left[0].sidewalkOuter).toBeCloseTo(expected, 3);
  });

  it('sidewalkOuterPolylines returns left and right polylines', () => {
    const project = defaultProject();
    const road = project.roads[0];
    const samples = sampleRoad(road.points, 2);
    const lines = sidewalkOuterPolylines(project, road, samples);
    expect(lines).toHaveLength(2);
    expect(lines[0].points.length).toBe(samples.length);
  });

  it('applyCornerOverride returns override when present', () => {
    const key = cornerOverrideKey('a', 1, 'b', -1);
    const [x, z] = applyCornerOverride(key, 10, 20, [{ key, outerX: 11, outerZ: 22 }]);
    expect(x).toBe(11);
    expect(z).toBe(22);
  });
});
