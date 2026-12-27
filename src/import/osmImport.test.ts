import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRoadModel, findIntersections } from '../geometry/roadBuilder';
import { sampleRoad } from '../geometry/spline';
import { defaultProject } from '../model/presets';
import {
  bboxFromCenter,
  buildOverpassQuery,
  highwayToProfileId,
  importOsmRoads,
  latLonToLocal,
  overpassToRoads,
  simplifyPolyline,
  type OverpassResponse,
} from './osmImport';

const fixturePath = join(import.meta.dirname, '../../test-fixtures/osm-overpass-sample.json');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as OverpassResponse;

describe('osmImport', () => {
  it('bboxFromCenter produces symmetric bounds', () => {
    const b = bboxFromCenter(35.681, 139.767, 1000);
    expect(b.north - 35.681).toBeCloseTo(35.681 - b.south, 5);
    expect(b.east - 139.767).toBeCloseTo(139.767 - b.west, 5);
  });

  it('latLonToLocal: east is +x, north is +z', () => {
    const origin = latLonToLocal(35.681, 139.767, 35.681, 139.767);
    expect(origin.x).toBeCloseTo(0);
    expect(origin.z).toBeCloseTo(0);

    const east = latLonToLocal(35.681, 139.768, 35.681, 139.767);
    expect(east.x).toBeGreaterThan(50);
    expect(Math.abs(east.z)).toBeLessThan(1);

    const north = latLonToLocal(35.682, 139.767, 35.681, 139.767);
    expect(north.z).toBeGreaterThan(50);
    expect(Math.abs(north.x)).toBeLessThan(1);
  });

  it('highwayToProfileId maps tags', () => {
    expect(highwayToProfileId({ highway: 'primary' })).toBe('arterial4');
    expect(highwayToProfileId({ highway: 'residential' })).toBe('residential');
    expect(highwayToProfileId({ highway: 'tertiary', lanes: '4' })).toBe('arterial4');
    expect(highwayToProfileId({ highway: 'service' })).toBe('alley');
  });

  it('simplifyPolyline reduces collinear points', () => {
    const pts = [
      { x: 0, z: 0 },
      { x: 10, z: 0.1 },
      { x: 20, z: 0 },
      { x: 30, z: 0 },
    ];
    const out = simplifyPolyline(pts, 1);
    expect(out.length).toBeLessThan(pts.length);
    expect(out[0]).toEqual({ x: 0, z: 0 });
    expect(out[out.length - 1]).toEqual({ x: 30, z: 0 });
  });

  it('overpassToRoads skips footway and short service', () => {
    const centerLat = 35.681;
    const centerLon = 139.767;
    const { roads, skippedCount } = overpassToRoads(fixture, centerLat, centerLon, {
      minServiceLengthM: 20,
    });
    expect(roads).toHaveLength(2);
    expect(skippedCount).toBeGreaterThanOrEqual(2);
    expect(roads.find((r) => r.id === 'osm_2001')?.profileId).toBe('urban2');
    expect(roads.find((r) => r.id === 'osm_2002')?.profileId).toBe('residential');
  });

  it('imported fixture roads build 3D mesh with intersection', () => {
    const centerLat = 35.681;
    const centerLon = 139.767;
    const { roads } = overpassToRoads(fixture, centerLat, centerLon, { minServiceLengthM: 20 });
    const project = defaultProject();
    project.roads = roads;
    project.intersections = [];

    const sampled = new Map(roads.map((r) => [r.id, sampleRoad(r.points, 1)]));
    const nodes = findIntersections(project, sampled);
    expect(nodes.length).toBeGreaterThanOrEqual(1);

    const { group } = buildRoadModel(project);
    expect(group.children.find((c) => c.name === 'asphalt')).toBeDefined();
  });

  it('buildOverpassQuery contains bbox', () => {
    const q = buildOverpassQuery(bboxFromCenter(35, 139, 500));
    expect(q).toContain('way["highway"]');
    expect(q).toContain('out body');
  });

  it('importOsmRoads uses fetchImpl', async () => {
    const result = await importOsmRoads({
      centerLat: 35.681,
      centerLon: 139.767,
      sizeM: 500,
      minServiceLengthM: 20,
      fetchImpl: async () => new Response(JSON.stringify(fixture), { status: 200 }),
      overpassUrl: 'https://example.test/overpass',
    });
    expect(result.wayCount).toBe(2);
    expect(result.roads[0].points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z))).toBe(true);
  });

  it('importOsm with followTerrain snaps elevation', async () => {
    let call = 0;
    const result = await importOsmRoads({
      centerLat: 35.681,
      centerLon: 139.767,
      sizeM: 500,
      minServiceLengthM: 20,
      followTerrain: true,
      terrainResolutionM: 500,
      fetchImpl: async (input) => {
        call += 1;
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('open-meteo')) {
          const n = new URL(url).searchParams.get('latitude')?.split(',').length ?? 0;
          return new Response(JSON.stringify({ elevation: Array(n).fill(42) }), { status: 200 });
        }
        return new Response(JSON.stringify(fixture), { status: 200 });
      },
      overpassUrl: 'https://example.test/overpass',
    });
    expect(call).toBeGreaterThan(1);
    expect(result.roads.some((r) => r.points.some((p) => p.elev === 42))).toBe(true);
  });
});
