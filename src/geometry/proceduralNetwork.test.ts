import { describe, expect, it } from 'vitest';
import { generateGridNetwork, generateRadialNetwork, resolveSectorAngles } from './proceduralNetwork';
import { snapPoint } from './snap';

describe('proceduralNetwork', () => {
  it('generateGridNetwork creates cols+rows roads', () => {
    const roads = generateGridNetwork({
      centerX: 0, centerZ: 0, cols: 3, rows: 3, spacingX: 20, spacingZ: 20, profileId: 'urban2',
    });
    expect(roads.length).toBe(6);
    expect(roads[0].points.length).toBeGreaterThanOrEqual(3);
  });

  it('generateRadialNetwork creates arms and rings', () => {
    const roads = generateRadialNetwork({
      centerX: 0, centerZ: 0, arms: 6, rings: 2, radius: 50, profileId: 'urban2',
    });
    expect(roads.length).toBe(8);
  });

  it('generateRadialNetwork respects sector spread', () => {
    const roads = generateRadialNetwork({
      centerX: 10,
      centerZ: 20,
      arms: 4,
      rings: 1,
      radius: 40,
      profileId: 'urban2',
      sectorCenterDeg: 90,
      sectorSpreadDeg: 90,
    });
    expect(roads.length).toBe(5);
    const ring = roads.find((r) => r.name.startsWith('環状'))!;
    const sector = resolveSectorAngles(90, 90);
    expect(ring.points.length).toBeGreaterThan(2);
    expect(ring.points.length).toBeLessThan(14);
    for (const road of roads) {
      for (const pt of road.points) {
        if (Math.hypot(pt.x - 10, pt.z - 20) < 1) continue;
        const ang = Math.atan2(pt.z - 20, pt.x - 10);
        expect(ang).toBeGreaterThanOrEqual(sector.startRad - 0.01);
        expect(ang).toBeLessThanOrEqual(sector.endRad + 0.01);
      }
    }
  });
});

describe('snap', () => {
  it('snaps to grid', () => {
    const r = snapPoint(10.2, 20.7, { grid: true, roads: [] });
    expect(r.x).toBe(10);
    expect(r.z).toBe(21);
    expect(r.snapped).toBe(true);
  });
});
