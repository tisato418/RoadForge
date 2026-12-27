import * as THREE from 'three';
import type { ControlPoint, Road, TerrainMeta } from '../model/types';

const EARTH_RADIUS_M = 6378137;
const OPEN_METEO_ELEVATION = 'https://api.open-meteo.com/v1/elevation';
const BATCH_SIZE = 80;

/** メートル格子の標高データ（原点はローカル XZ） */
export interface TerrainGrid {
  centerLat: number;
  centerLon: number;
  originX: number;
  originZ: number;
  resolutionM: number;
  cols: number;
  rows: number;
  /** row-major: heights[j * cols + i] */
  heights: Float32Array;
}

export function localToLatLon(
  x: number,
  z: number,
  centerLat: number,
  centerLon: number,
): { lat: number; lon: number } {
  const latRad = (centerLat * Math.PI) / 180;
  const dLat = (z / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLon = (x / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);
  return { lat: centerLat + dLat, lon: centerLon + dLon };
}

/** 格子内の標高を双線形補間 (m) */
export function sampleTerrain(grid: TerrainGrid, x: number, z: number): number {
  const { originX, originZ, resolutionM, cols, rows, heights } = grid;
  const fx = (x - originX) / resolutionM;
  const fz = (z - originZ) / resolutionM;
  const ix = Math.max(0, Math.min(cols - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(rows - 2, Math.floor(fz)));
  const tx = fx - ix;
  const tz = fz - iz;

  const h = (ci: number, ri: number) => heights[ri * cols + ci];
  const h00 = h(ix, iz);
  const h10 = h(ix + 1, iz);
  const h01 = h(ix, iz + 1);
  const h11 = h(ix + 1, iz + 1);
  const top = h00 * (1 - tx) + h10 * tx;
  const bot = h01 * (1 - tx) + h11 * tx;
  return top * (1 - tz) + bot * tz;
}

export function terrainGridFromMeta(meta: TerrainMeta): TerrainGrid {
  return {
    centerLat: meta.centerLat,
    centerLon: meta.centerLon,
    originX: meta.originX,
    originZ: meta.originZ,
    resolutionM: meta.resolutionM,
    cols: meta.cols,
    rows: meta.rows,
    heights: new Float32Array(meta.heights),
  };
}

export function terrainMetaFromGrid(grid: TerrainGrid): TerrainMeta {
  return {
    enabled: true,
    centerLat: grid.centerLat,
    centerLon: grid.centerLon,
    originX: grid.originX,
    originZ: grid.originZ,
    resolutionM: grid.resolutionM,
    cols: grid.cols,
    rows: grid.rows,
    heights: Array.from(grid.heights),
  };
}

async function fetchElevationBatch(
  lats: number[],
  lons: number[],
  fetchImpl: typeof fetch = fetch,
): Promise<number[]> {
  const latStr = lats.map((v) => v.toFixed(6)).join(',');
  const lonStr = lons.map((v) => v.toFixed(6)).join(',');
  const url = `${OPEN_METEO_ELEVATION}?latitude=${latStr}&longitude=${lonStr}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`標高 API: HTTP ${res.status}`);
  const json = await res.json() as { elevation?: number[] };
  if (!Array.isArray(json.elevation) || json.elevation.length !== lats.length) {
    throw new Error('標高 API: 不正なレスポンス');
  }
  return json.elevation;
}

/** Open-Meteo 標高 API から DEM 格子を取得 */
export async function fetchTerrainGrid(
  centerLat: number,
  centerLon: number,
  sizeM: number,
  resolutionM = 30,
  fetchImpl: typeof fetch = fetch,
): Promise<TerrainGrid> {
  const half = sizeM / 2;
  const originX = -half;
  const originZ = -half;
  const cols = Math.max(2, Math.ceil(sizeM / resolutionM) + 1);
  const rows = cols;
  const heights = new Float32Array(cols * rows);

  const lats: number[] = [];
  const lons: number[] = [];
  const indices: number[] = [];

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = originX + i * resolutionM;
      const z = originZ + j * resolutionM;
      const { lat, lon } = localToLatLon(x, z, centerLat, centerLon);
      lats.push(lat);
      lons.push(lon);
      indices.push(j * cols + i);
    }
  }

  for (let start = 0; start < lats.length; start += BATCH_SIZE) {
    const end = Math.min(start + BATCH_SIZE, lats.length);
    const batchLats = lats.slice(start, end);
    const batchLons = lons.slice(start, end);
    const elevs = await fetchElevationBatch(batchLats, batchLons, fetchImpl);
    for (let k = 0; k < elevs.length; k++) {
      heights[indices[start + k]] = elevs[k] ?? 0;
    }
  }

  return {
    centerLat,
    centerLon,
    originX,
    originZ,
    resolutionM,
    cols,
    rows,
    heights,
  };
}

/** 道路制御点の標高を地形にスナップ */
export function applyTerrainToRoads(
  roads: Road[],
  grid: TerrainGrid,
  strength = 1,
): Road[] {
  const t = Math.max(0, Math.min(1, strength));
  return roads.map((road) => ({
    ...road,
    points: road.points.map((p) => ({
      ...p,
      elev: p.elev * (1 - t) + sampleTerrain(grid, p.x, p.z) * t,
    })),
  }));
}

export function applyTerrainToPoints(
  points: ControlPoint[],
  grid: TerrainGrid,
  strength = 1,
): ControlPoint[] {
  const t = Math.max(0, Math.min(1, strength));
  return points.map((p) => ({
    ...p,
    elev: p.elev * (1 - t) + sampleTerrain(grid, p.x, p.z) * t,
  }));
}

/** 地形メッシュ（Y-up） */
export function buildTerrainMesh(
  grid: TerrainGrid,
  material: THREE.Material,
): THREE.Mesh {
  const { cols, rows, heights, originX, originZ, resolutionM } = grid;
  const width = (cols - 1) * resolutionM;
  const depth = (rows - 1) * resolutionM;
  const geo = new THREE.PlaneGeometry(width, depth, cols - 1, rows - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const vi = j * cols + i;
      pos.setY(vi, heights[j * cols + i]);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'terrain';
  mesh.position.set(originX + width / 2, -0.05, originZ + depth / 2);
  mesh.receiveShadow = true;
  return mesh;
}
