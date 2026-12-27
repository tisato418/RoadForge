/** 路面標示の種別 */
export type MarkingKind = 'none' | 'white-solid' | 'white-dashed' | 'yellow-solid';

/** 道路中心線の制御点（メートル、Y-up。elev が標高） */
export interface ControlPoint {
  x: number;
  z: number;
  elev: number;
}

export interface Road {
  id: string;
  name: string;
  profileId: string;
  points: ControlPoint[];
  /** 歩道外縁ラインのオーバーライド（Phase B） */
  edgeOverrides?: RoadEdgeOverride[];
  /** 区間ごとの断面・標示オーバーライド */
  sectionOverrides?: SectionOverride[];
}

/** 道路中心線弧長に沿った区間オーバーライド */
export interface SectionOverride {
  startDist: number;
  endDist: number;
  profileId?: string;
  laneCount?: number;
  laneWidth?: number;
  shoulderWidth?: number;
  sidewalkWidth?: number;
  centerLine?: MarkingKind;
  laneLine?: MarkingKind;
  edgeLine?: MarkingKind;
}

export type RoadSide = 'left' | 'right';

/** 歩道外縁ラインの区間オーバーライド点 */
export interface EdgeOverridePoint {
  /** 中心線上の弧長 (m) */
  dist: number;
  /** 歩道外縁までの距離 (m)。side に応じた符号は内部で処理 */
  sidewalkOuter?: number;
  /** ドラッグ編集時の絶対 XZ */
  x?: number;
  z?: number;
  elev?: number;
}

/** 道路片側の歩道エッジ設定 */
export interface RoadEdgeOverride {
  side: RoadSide;
  /** 全区間の歩道幅 (m)。points が優先 */
  sidewalkWidth?: number;
  points: EdgeOverridePoint[];
}

export type IntersectionKind = 'normal' | 'roundabout';

/** 交差点角の手動調整（Phase C） */
export interface CornerOverride {
  /** `${roadAId}:${sideA}:${roadBId}:${sideB}` */
  key: string;
  outerX: number;
  outerZ: number;
}

/** 自動検出された交差点に対する永続設定。座標は道路編集後の再対応にも使う。 */
export interface IntersectionConfig {
  id: string;
  x: number;
  z: number;
  kind: IntersectionKind;
  /** 中央島の半径 (m) */
  islandRadius: number;
  /** 環状車道の幅 (m) */
  ringWidth: number;
  /** 角の外隅座標オーバーライド */
  cornerOverrides?: CornerOverride[];
  /** 横断歩道を描く（デフォルト true） */
  crosswalkEnabled?: boolean;
  /** 停止線を描く（デフォルト true） */
  stopLineEnabled?: boolean;
  /** 停止線の交差点端からの距離 (m) */
  stopLineOffsetM?: number;
  /** 角のフィレット半径 (m)。未設定時は自動 */
  cornerRadiusM?: number;
}

/** 道路断面プロファイル（中心から左右対称） */
export interface RoadProfile {
  id: string;
  name: string;
  laneCount: number;
  laneWidth: number;
  centerLine: MarkingKind;
  laneLine: MarkingKind;
  edgeLine: MarkingKind;
  /** 路側帯（外側線の外のアスファルト部分）の幅 */
  shoulderWidth: number;
  /** 歩道幅。0 なら歩道なし */
  sidewalkWidth: number;
  curbHeight: number;
}

/** 電柱の腕金 1 本分の定義 */
export interface PoleArm {
  /** 柱の頂部からの下方向オフセット (m) */
  yFromTop: number;
  /** 腕金の全長 (m) */
  length: number;
  /** true なら縦型配列（腕金を柱に沿わせて縦に張る関西風） */
  vertical?: boolean;
}

/** 電力会社別などの電柱スタイル */
export interface PoleStyle {
  id: string;
  name: string;
  company: string;
  height: number;
  color: string;
  arms: PoleArm[];
  insulatorsPerArm: number;
  /** 柱上変圧器の数 */
  transformers: number;
}

export interface PoleConfig {
  enabled: boolean;
  styleId: string;
  /** 配置間隔 (m) */
  interval: number;
  side: 'left' | 'right' | 'both';
}

export interface BuildingConfig {
  enabled: boolean;
  /** 歩道外縁から建物までの距離 (m) */
  setback: number;
  /** 建物間の基本すきま (m) */
  gap: number;
  /** 配置の乱数シード（同じ値なら同じ街並みを再現） */
  seed: number;
  /** 最大階数 */
  maxFloors: number;
}

/** 原点からの方位角で詳細度を変える LOD（3D プレビュー用） */
export interface AngularLodConfig {
  enabled: boolean;
  /** fixed=主方向固定 / camera=注視点方向に near 扇が追従 */
  originMode: 'fixed' | 'camera';
  originX: number;
  originZ: number;
  /** fixed 時の near 扇中心（度、0=東、90=南） */
  centerDeg: number;
  /** near 扇の全開き（度） */
  nearSpreadDeg: number;
  /** mid 扇の全開き（度）。near より大きく */
  midSpreadDeg: number;
}

export interface CameraDef {
  id: string;
  name: string;
  position: [number, number, number];
  target: [number, number, number];
  /** 35mm 判換算焦点距離 (mm) */
  focalLength: number;
  /** サムネイル PNG data URL */
  thumbnailDataUrl?: string;
}

/** 参照画像の四隅（画像 UV ↔ 平面ワールド XZ） */
export interface ReferenceCorner {
  /** 画像上 0–1 */
  imgU: number;
  imgV: number;
  /** 平面図ワールド (m) */
  worldX: number;
  worldZ: number;
}

/** 写真・線画の下敷き（F-108）。四隅キャリブでパースに合わせる */
export interface ReferenceLayer {
  enabled: boolean;
  /** 0–1 */
  opacity: number;
  imageDataUrl: string;
  imageWidth: number;
  imageHeight: number;
  /** TL, TR, BR, BL */
  corners: ReferenceCorner[];
}

/** OSM import の記録（再 import・帰属表示用） */
export interface OsmImportMeta {
  centerLat: number;
  centerLon: number;
  sizeM: number;
  importedAt: string;
  wayCount: number;
}

/** 地形 DEM 格子（Open-Meteo 等から取得） */
export interface TerrainMeta {
  enabled: boolean;
  centerLat: number;
  centerLon: number;
  originX: number;
  originZ: number;
  resolutionM: number;
  cols: number;
  rows: number;
  heights: number[];
}

export interface Project {
  schema: 'roadforge-project';
  version: 1;
  meta: {
    name: string;
    unit: 'm';
    traffic: 'left';
    /** OSM から import した場合のメタ情報 */
    osm?: OsmImportMeta;
    /** 地形追従用 DEM */
    terrain?: TerrainMeta;
  };
  roads: Road[];
  /** 未設定の旧 Project JSON では空配列として扱う */
  intersections: IntersectionConfig[];
  profiles: RoadProfile[];
  poles: PoleConfig;
  buildings: BuildingConfig;
  /** 角度 LOD（プレビュー） */
  angularLod?: AngularLodConfig;
  /** 画風プリセット ID（styles.ts 参照） */
  style: string;
  cameras: CameraDef[];
  /** 参照画像レイヤー（任意） */
  reference?: ReferenceLayer | null;
}

export function profileRoadwayHalf(p: RoadProfile): number {
  return (p.laneCount * p.laneWidth) / 2;
}

/** 縁石の水平幅 (m)。プロファイル共通の固定値 */
export const CURB_WIDTH = 0.15;

/** 舗装部（車道+路側帯）の半幅 */
export function profilePavementHalf(p: RoadProfile): number {
  return profileRoadwayHalf(p) + p.shoulderWidth;
}

/** 歩道まで含めた全体の半幅 */
export function profileTotalHalf(p: RoadProfile): number {
  const pav = profilePavementHalf(p);
  return p.sidewalkWidth > 0 ? pav + CURB_WIDTH + p.sidewalkWidth : pav;
}

let idCounter = 0;
export function genId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}
