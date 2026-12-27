import { genId, type ControlPoint, type Road, type TerrainMeta } from '../model/types';
import {
  applyTerrainToRoads,
  fetchTerrainGrid,
  terrainMetaFromGrid,
} from '../geometry/terrain';

const EARTH_RADIUS_M = 6378137;

/** OSM import で取り込む highway 値 */
export const OSM_INCLUDED_HIGHWAYS = new Set([
  'motorway', 'motorway_link',
  'trunk', 'trunk_link',
  'primary', 'primary_link',
  'secondary', 'secondary_link',
  'tertiary', 'tertiary_link',
  'unclassified', 'residential', 'living_street', 'service',
]);

export const OSM_EXCLUDED_HIGHWAYS = new Set([
  'footway', 'pedestrian', 'cycleway', 'path', 'steps', 'bridleway',
  'corridor', 'elevator', 'platform', 'raceway', 'proposed', 'construction',
]);

export interface OsmImportOptions {
  centerLat: number;
  centerLon: number;
  /** 正方形エリアの一辺 (m) */
  sizeM: number;
  /** 制御点間引き許容誤差 (m) */
  simplifyToleranceM?: number;
  /** service 道路の最短長 (m)。これより短い駐車場通路等は除外 */
  minServiceLengthM?: number;
  /** fetch の上書き（テスト用） */
  fetchImpl?: typeof fetch;
  /** Overpass URL の上書き */
  overpassUrl?: string;
  /** import 後に Open-Meteo 標高 DEM へ道路をスナップ */
  followTerrain?: boolean;
  /** 地形格子の解像度 (m) */
  terrainResolutionM?: number;
}

export interface OsmImportResult {
  roads: Road[];
  centerLat: number;
  centerLon: number;
  sizeM: number;
  wayCount: number;
  skippedCount: number;
  terrain?: TerrainMeta;
}

export interface OsmBbox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  elements: OverpassElement[];
}

/** 中心＋一辺長から Overpass 用 bbox を求める */
export function bboxFromCenter(centerLat: number, centerLon: number, sizeM: number): OsmBbox {
  const half = sizeM / 2;
  const latRad = (centerLat * Math.PI) / 180;
  const dLat = (half / EARTH_RADIUS_M) * (180 / Math.PI);
  const dLon = (half / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);
  return {
    south: centerLat - dLat,
    west: centerLon - dLon,
    north: centerLat + dLat,
    east: centerLon + dLon,
  };
}

/** WGS84 → ローカル平面座標 (m)。原点は centerLat/Lon、+X=東、+Z=北 */
export function latLonToLocal(
  lat: number,
  lon: number,
  centerLat: number,
  centerLon: number,
): { x: number; z: number } {
  const latRad = (centerLat * Math.PI) / 180;
  const dLat = ((lat - centerLat) * Math.PI) / 180;
  const dLon = ((lon - centerLon) * Math.PI) / 180;
  return {
    x: dLon * Math.cos(latRad) * EARTH_RADIUS_M,
    z: dLat * EARTH_RADIUS_M,
  };
}

export function buildOverpassQuery(bbox: OsmBbox): string {
  const { south, west, north, east } = bbox;
  return `[out:json][timeout:90];
(
  way["highway"](${south},${west},${north},${east});
);
out body;
>;
out skel qt;`;
}

const OVERPASS_ENDPOINTS = [
  '/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OVERPASS_HEADERS = {
  'Content-Type': 'application/x-www-form-urlencoded',
  'User-Agent': 'RoadForge/0.1 (illustration road tool; local dev)',
};

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchOverpassData(
  query: string,
  fetchImpl: typeof fetch = fetch,
  overpassUrl?: string,
): Promise<OverpassResponse> {
  const urls = overpassUrl
    ? [overpassUrl]
    : OVERPASS_ENDPOINTS.filter((url) => typeof window !== 'undefined' || !url.startsWith('/'));
  const body = new URLSearchParams({ data: query });
  let lastError: unknown;
  for (const url of urls) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          body,
          headers: OVERPASS_HEADERS,
        });
        if ((res.status === 429 || res.status === 504) && attempt === 0) {
          await sleep(2500);
          continue;
        }
        if (!res.ok) {
          lastError = new Error(`Overpass ${url}: HTTP ${res.status}`);
          break;
        }
        const json = await res.json() as OverpassResponse;
        if (!Array.isArray(json.elements)) {
          lastError = new Error(`Overpass ${url}: invalid response`);
          break;
        }
        return json;
      } catch (err) {
        lastError = err;
        break;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Overpass API に接続できませんでした。しばらく待って再試行してください。');
}

function parseLanes(tags: Record<string, string>): number | null {
  const raw = tags.lanes ?? tags['lanes:forward'];
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** OSM tags から RoadForge 断面 ID を推定 */
export function highwayToProfileId(tags: Record<string, string>): string {
  const lanes = parseLanes(tags);
  if (lanes != null && lanes >= 4) return 'arterial4';
  if (lanes != null && lanes >= 2) return 'urban2';

  const hw = tags.highway ?? '';
  switch (hw) {
    case 'motorway':
    case 'trunk':
    case 'primary':
      return 'arterial4';
    case 'motorway_link':
    case 'trunk_link':
    case 'primary_link':
    case 'secondary':
    case 'secondary_link':
    case 'tertiary':
    case 'tertiary_link':
      return 'urban2';
    case 'living_street':
    case 'residential':
    case 'unclassified':
      return 'residential';
    case 'service':
      return 'alley';
    default:
      return 'urban2';
  }
}

function roadNameFromTags(tags: Record<string, string>, wayId: number): string {
  return tags.name
    ?? tags['name:ja']
    ?? tags.ref
    ?? tags['name:en']
    ?? `${tags.highway ?? 'road'} ${wayId}`;
}

function polylineLength(points: { x: number; z: number }[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dz = points[i].z - points[i - 1].z;
    len += Math.hypot(dx, dz);
  }
  return len;
}

function perpendicularDistance(
  p: { x: number; z: number },
  a: { x: number; z: number },
  b: { x: number; z: number },
): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  return Math.hypot(p.x - px, p.z - pz);
}

/** Douglas–Peucker による 2D 折れ線間引き */
export function simplifyPolyline(
  points: { x: number; z: number }[],
  toleranceM: number,
): { x: number; z: number }[] {
  if (points.length <= 2) return points.slice();

  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > toleranceM) {
    const left = simplifyPolyline(points.slice(0, index + 1), toleranceM);
    const right = simplifyPolyline(points.slice(index), toleranceM);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

function shouldIncludeHighway(tags: Record<string, string>, lengthM: number, minServiceLengthM: number): boolean {
  const hw = tags.highway;
  if (!hw || OSM_EXCLUDED_HIGHWAYS.has(hw)) return false;
  if (!OSM_INCLUDED_HIGHWAYS.has(hw)) return false;
  if (hw === 'service' && lengthM < minServiceLengthM) return false;
  if (tags.area === 'yes') return false;
  return true;
}

/** Overpass JSON → RoadForge roads */
export function overpassToRoads(
  data: OverpassResponse,
  centerLat: number,
  centerLon: number,
  options: Pick<OsmImportOptions, 'simplifyToleranceM' | 'minServiceLengthM'> = {},
): { roads: Road[]; skippedCount: number } {
  const simplifyToleranceM = options.simplifyToleranceM ?? 2.5;
  const minServiceLengthM = options.minServiceLengthM ?? 12;

  const nodeMap = new Map<number, { lat: number; lon: number }>();
  for (const el of data.elements) {
    if (el.type === 'node' && el.lat != null && el.lon != null) {
      nodeMap.set(el.id, { lat: el.lat, lon: el.lon });
    }
  }

  const roads: Road[] = [];
  let skippedCount = 0;

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.nodes?.length || !el.tags?.highway) continue;

    const rawPoints: { x: number; z: number; elev: number }[] = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (!node) continue;
      const local = latLonToLocal(node.lat, node.lon, centerLat, centerLon);
      rawPoints.push({ x: local.x, z: local.z, elev: 0 });
    }

    if (rawPoints.length < 2) {
      skippedCount += 1;
      continue;
    }

    const lengthM = polylineLength(rawPoints);
    if (!shouldIncludeHighway(el.tags, lengthM, minServiceLengthM)) {
      skippedCount += 1;
      continue;
    }

    const simplified = simplifyPolyline(rawPoints, simplifyToleranceM);
    const points: ControlPoint[] = simplified.map((p) => {
      let best = rawPoints[0];
      let bestD = Infinity;
      for (const candidate of rawPoints) {
        const d = Math.hypot(candidate.x - p.x, candidate.z - p.z);
        if (d < bestD) {
          bestD = d;
          best = candidate;
        }
      }
      return { x: p.x, z: p.z, elev: best.elev };
    });

    if (points.length < 2) {
      skippedCount += 1;
      continue;
    }

    roads.push({
      id: `osm_${el.id}`,
      name: roadNameFromTags(el.tags, el.id),
      profileId: highwayToProfileId(el.tags),
      points,
    });
  }

  return { roads, skippedCount };
}

export async function importOsmRoads(options: OsmImportOptions): Promise<OsmImportResult> {
  const bbox = bboxFromCenter(options.centerLat, options.centerLon, options.sizeM);
  const query = buildOverpassQuery(bbox);
  const fetchImpl = options.fetchImpl ?? fetch;
  const data = await fetchOverpassData(query, fetchImpl, options.overpassUrl);
  const { roads: rawRoads, skippedCount } = overpassToRoads(data, options.centerLat, options.centerLon, options);

  if (rawRoads.length === 0) {
    throw new Error('この範囲に取り込める道路がありませんでした。座標や範囲を変えてください。');
  }

  let roads = rawRoads;
  let terrain: TerrainMeta | undefined;
  if (options.followTerrain) {
    const grid = await fetchTerrainGrid(
      options.centerLat,
      options.centerLon,
      options.sizeM,
      options.terrainResolutionM ?? 30,
      options.fetchImpl,
    );
    roads = applyTerrainToRoads(roads, grid);
    terrain = terrainMetaFromGrid(grid);
  }

  return {
    roads,
    centerLat: options.centerLat,
    centerLon: options.centerLon,
    sizeM: options.sizeM,
    wayCount: roads.length,
    skippedCount,
    terrain,
  };
}

/** 既存 roads と ID が衝突しないよう必要なら再採番 */
export function mergeOsmRoads(existing: Road[], imported: Road[]): Road[] {
  const used = new Set(existing.map((r) => r.id));
  return imported.map((road) => {
    if (!used.has(road.id)) return road;
    const id = genId('osm');
    return { ...road, id };
  });
}
