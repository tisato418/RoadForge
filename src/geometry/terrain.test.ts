import { describe, expect, it } from 'vitest';
import {
  applyTerrainToRoads,
  sampleTerrain,
  terrainGridFromMeta,
  terrainMetaFromGrid,
  type TerrainGrid,
} from './terrain';
import { cameraDistanceToTier, resolveBuildOptions } from './lodConfig';

function makeFlatGrid(heights: number[], cols: number, rows: number): TerrainGrid {
  return {
    centerLat: 35.681,
    centerLon: 139.767,
    originX: -50,
    originZ: -50,
    resolutionM: 10,
    cols,
    rows,
    heights: new Float32Array(heights),
  };
}

describe('terrain', () => {
  it('sampleTerrain bilinear interpolates', () => {
    const grid = makeFlatGrid([0, 10, 0, 10], 2, 2);
    expect(sampleTerrain(grid, -50, -50)).toBeCloseTo(0);
    expect(sampleTerrain(grid, -40, -40)).toBeCloseTo(10);
    expect(sampleTerrain(grid, -45, -45)).toBeCloseTo(5);
  });

  it('applyTerrainToRoads sets elev from grid', () => {
    const grid = makeFlatGrid([5, 5, 5, 5], 2, 2);
    const roads = applyTerrainToRoads([{
      id: 'r1', name: 'r', profileId: 'urban2',
      points: [{ x: -45, z: -45, elev: 0 }, { x: -40, z: -40, elev: 0 }],
    }], grid);
    expect(roads[0].points[0].elev).toBeCloseTo(5);
  });

  it('terrain meta roundtrips', () => {
    const grid = makeFlatGrid([1, 2, 3, 4], 2, 2);
    const meta = terrainMetaFromGrid(grid);
    const back = terrainGridFromMeta(meta);
    expect(back.heights[3]).toBe(4);
  });
});

describe('lodConfig', () => {
  it('resolveBuildOptions export disables instancing', () => {
    const opts = resolveBuildOptions('near', 'export');
    expect(opts.useInstancing).toBe(false);
    expect(opts.sampleStep).toBe(1);
  });

  it('cameraDistanceToTier uses hysteresis', () => {
    expect(cameraDistanceToTier(50)).toBe('near');
    expect(cameraDistanceToTier(150, 'near')).toBe('mid');
    expect(cameraDistanceToTier(150, 'mid')).toBe('mid');
    expect(cameraDistanceToTier(250, 'mid')).toBe('far');
  });
});
