import { create } from 'zustand';
import {
  BuildingConfig,
  CameraDef,
  ControlPoint,
  IntersectionConfig,
  PoleConfig,
  Project,
  Road,
  RoadSide,
  SectionOverride,
  AngularLodConfig,
  genId,
} from '../model/types';
import { defaultProject } from '../model/presets';
import { defaultAngularLod } from '../geometry/angularLod';
import { defaultReferenceCorners, emptyReferenceLayer } from '../geometry/referenceLayer';
import { distOnRoadFromWorld } from '../geometry/roadEdges';
import { generateGridNetwork, generateRadialNetwork, type GridNetworkParams, type RadialNetworkParams } from '../geometry/proceduralNetwork';
import { sampleRoad } from '../geometry/spline';
import { applyTerrainToRoads, terrainGridFromMeta } from '../geometry/terrain';
import { importOsmRoads, mergeOsmRoads, type OsmImportOptions } from '../import/osmImport';

export type EditorMode = 'select' | 'draw' | 'calibrate' | 'pickRadialCenter' | 'pickLodOrigin';

export interface RadialGenPreview {
  radius: number;
  sectorCenterDeg: number;
  sectorSpreadDeg: number;
}
export type ViewMode = 'shaded' | 'lineart';

export interface LineArtSettings {
  edgeThreshold: number;
  backgroundLight: boolean;
}

export type MobileTab = 'plan' | '3d';

const UI_SIMPLE_KEY = 'roadforge.uiSimple';

function readUiSimpleDefault(): boolean {
  if (typeof localStorage === 'undefined') return true;
  const saved = localStorage.getItem(UI_SIMPLE_KEY);
  if (saved === '0') return false;
  if (saved === '1') return true;
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

interface StoreState {
  project: Project;
  selection: Selection;
  mode: EditorMode;
  drawing: ControlPoint[];
  drawProfileId: string;
  viewMode: ViewMode;
  snap: boolean;
  snapEndpoints: boolean;
  snapAngles: boolean;
  lineArt: LineArtSettings;
  showPerspectiveGuides: boolean;
  history: string[];
  historyIndex: number;
  planFitTick: number;
  /** ドラッグ編集中（Edit LOD 用） */
  isEditing: boolean;
  terrainLoading: boolean;
  /** 放射道路網生成の中心（平面座標） */
  radialGenCenter: { x: number; z: number };
  /** 平面ビュー上の扇形プレビュー（null で非表示） */
  radialGenPreview: RadialGenPreview | null;

  /** 3D カメラ注視点（角度 LOD プレビュー用・Viewport3D が更新） */
  cameraLookTarget: { x: number; z: number };
  angularLodPreviewCenterRad: number;
  /** かんたん UI（スマホ向け） */
  uiSimple: boolean;
  mobileTab: MobileTab;
  inspectorOpen: boolean;

  setMode: (m: EditorMode) => void;
  setViewMode: (m: ViewMode) => void;
  setSnap: (v: boolean) => void;
  setSnapEndpoints: (v: boolean) => void;
  setSnapAngles: (v: boolean) => void;
  setLineArt: (p: Partial<LineArtSettings>) => void;
  setShowPerspectiveGuides: (v: boolean) => void;
  setDrawProfileId: (id: string) => void;
  setProjectName: (name: string) => void;

  addDrawingPoint: (p: ControlPoint) => void;
  finishDrawing: () => void;
  cancelDrawing: () => void;

  select: (roadId: string | null, pointIndex?: number | null) => void;
  selectIntersection: (id: string | null) => void;
  selectEdge: (roadId: string, side: RoadSide, pointIndex?: number | null) => void;
  selectCorner: (intersectionId: string, key: string | null) => void;
  movePoint: (roadId: string, index: number, x: number, z: number) => void;
  moveEdgePoint: (roadId: string, side: RoadSide, pointIndex: number, x: number, z: number) => void;
  setEdgeWidthOverride: (roadId: string, side: RoadSide, width: number | undefined) => void;
  setCornerOverride: (intersectionId: string, key: string, outerX: number, outerZ: number, node?: { x: number; z: number }) => void;
  clearCornerOverride: (intersectionId: string, key: string) => void;
  insertPoint: (roadId: string, afterIndex: number, point: ControlPoint) => void;
  setPoint: (roadId: string, index: number, p: Partial<ControlPoint>) => void;
  deletePoint: (roadId: string, index: number) => void;
  deleteRoad: (roadId: string) => void;
  splitRoad: (roadId: string, pointIndex: number) => void;
  mergeRoads: (roadIdA: string, roadIdB: string) => void;
  extendRoadEndpoint: (roadId: string, end: 'start' | 'end', x: number, z: number) => void;
  setRoadProfile: (roadId: string, profileId: string) => void;
  addSectionOverride: (roadId: string, override: SectionOverride) => void;
  updateSectionOverride: (roadId: string, index: number, patch: Partial<SectionOverride>) => void;
  removeSectionOverride: (roadId: string, index: number) => void;
  setIntersection: (
    node: Pick<IntersectionConfig, 'id' | 'x' | 'z'>,
    patch: Partial<Omit<IntersectionConfig, 'id' | 'x' | 'z'>>,
  ) => void;
  setPoles: (p: Partial<PoleConfig>) => void;
  setBuildings: (p: Partial<BuildingConfig>) => void;
  setAngularLod: (p: Partial<AngularLodConfig>) => void;
  setStyle: (styleId: string) => void;

  generateGridNetwork: (params: GridNetworkParams, mode: 'replace' | 'append') => void;
  generateRadialNetwork: (params: RadialNetworkParams, mode: 'replace' | 'append') => void;

  setReferenceImage: (dataUrl: string, width: number, height: number) => void;
  setReferenceCorner: (index: number, worldX: number, worldZ: number) => void;
  setReferenceOpacity: (opacity: number) => void;
  setReferenceEnabled: (enabled: boolean) => void;
  resetReferenceCorners: () => void;
  clearReference: () => void;
  selectRefCorner: (index: number | null) => void;

  addCamera: (cam: Omit<CameraDef, 'id'>) => void;
  deleteCamera: (id: string) => void;

  commit: () => void;
  undo: () => void;
  redo: () => void;
  newProject: () => void;
  loadProject: (p: Project) => void;

  importOsm: (
    options: OsmImportOptions & { mode: 'replace' | 'merge' },
  ) => Promise<{ wayCount: number; skippedCount: number }>;
  resnapRoadsToTerrain: () => Promise<void>;
  bumpPlanFit: () => void;
  setRadialGenCenter: (x: number, z: number) => void;
  setRadialGenPreview: (preview: RadialGenPreview | null) => void;
  setCameraLookTarget: (x: number, z: number) => void;
  setAngularLodPreviewCenterRad: (rad: number) => void;
  setUiSimple: (v: boolean) => void;
  setMobileTab: (tab: MobileTab) => void;
  setInspectorOpen: (open: boolean) => void;
}

interface Selection {
  roadId: string | null;
  pointIndex: number | null;
  intersectionId: string | null;
  edgeSide: RoadSide | null;
  edgePointIndex: number | null;
  cornerKey: string | null;
  refCornerIndex: number | null;
}

function snapshot(p: Project): string {
  return JSON.stringify(p);
}

/** 旧 Project JSON の不足フィールドを補完する。 */
export function normalizeProject(raw: Project): Project {
  const def = defaultProject();
  const roads = (raw.roads ?? []).map((road) => ({
    ...road,
    edgeOverrides: Array.isArray(road.edgeOverrides) ? structuredClone(road.edgeOverrides) : undefined,
    sectionOverrides: Array.isArray(road.sectionOverrides) ? structuredClone(road.sectionOverrides) : undefined,
  }));
  const intersections = Array.isArray((raw as Partial<Project>).intersections)
    ? (raw.intersections ?? []).map((ix) => ({
      ...ix,
      cornerOverrides: Array.isArray(ix.cornerOverrides)
        ? structuredClone(ix.cornerOverrides)
        : undefined,
    }))
    : [];
  return {
    ...def,
    ...raw,
    roads,
    intersections,
    poles: { ...def.poles, ...raw.poles },
    buildings: { ...def.buildings, ...(raw as Partial<Project>).buildings },
    angularLod: (raw as Partial<Project>).angularLod
      ? { ...defaultAngularLod(), ...(raw as Partial<Project>).angularLod! }
      : defaultAngularLod(),
    meta: { ...def.meta, ...raw.meta },
    style: raw.style ?? def.style,
    reference: (raw as Partial<Project>).reference
      ? structuredClone((raw as Partial<Project>).reference!)
      : null,
  };
}

export const useStore = create<StoreState>((set, get) => {
  const initial = defaultProject();

  /** project を書き換えて履歴に積む（commit=false でドラッグ中の中間状態） */
  const mutate = (fn: (p: Project) => void, commitNow = true) => {
    const next = structuredClone(get().project);
    fn(next);
    set({ project: next, isEditing: !commitNow });
    if (commitNow) pushHistory(next);
  };

  const pushHistory = (p: Project) => {
    const { history, historyIndex } = get();
    const snap = snapshot(p);
    if (history[historyIndex] === snap) return;
    const trimmed = history.slice(0, historyIndex + 1);
    trimmed.push(snap);
    if (trimmed.length > 100) trimmed.shift();
    set({ history: trimmed, historyIndex: trimmed.length - 1 });
  };

  return {
    project: initial,
    selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
    mode: 'select',
    drawing: [],
    drawProfileId: 'urban2',
    viewMode: 'shaded',
    snap: true,
    snapEndpoints: true,
    snapAngles: false,
    lineArt: { edgeThreshold: 25, backgroundLight: true },
    showPerspectiveGuides: false,
    history: [snapshot(initial)],
    historyIndex: 0,
    planFitTick: 0,
    isEditing: false,
    terrainLoading: false,
    radialGenCenter: { x: 0, z: 0 },
    radialGenPreview: null,
    cameraLookTarget: { x: 0, z: 0 },
    angularLodPreviewCenterRad: Math.PI / 2,
    uiSimple: readUiSimpleDefault(),
    mobileTab: 'plan',
    inspectorOpen: false,

    setMode: (m) => set({ mode: m, drawing: [] }),
    setViewMode: (m) => set({ viewMode: m }),
    setSnap: (v) => set({ snap: v }),
    setSnapEndpoints: (v) => set({ snapEndpoints: v }),
    setSnapAngles: (v) => set({ snapAngles: v }),
    setLineArt: (p) => set((s) => ({ lineArt: { ...s.lineArt, ...p } })),
    setShowPerspectiveGuides: (v) => set({ showPerspectiveGuides: v }),
    setDrawProfileId: (id) => set({ drawProfileId: id }),
    setProjectName: (name) => mutate((p) => { p.meta.name = name; }),

    addDrawingPoint: (pt) => set((s) => ({ drawing: [...s.drawing, pt] })),
    finishDrawing: () => {
      const { drawing, drawProfileId } = get();
      if (drawing.length >= 2) {
        mutate((p) => {
          const road: Road = {
            id: genId('road'),
            name: `道路 ${p.roads.length + 1}`,
            profileId: drawProfileId,
            points: drawing,
          };
          p.roads.push(road);
        });
        const added = get().project.roads.slice(-1)[0];
        set({
          drawing: [],
          selection: { roadId: added.id, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
          mode: 'select',
        });
      } else {
        set({ drawing: [] });
      }
    },
    cancelDrawing: () => set({ drawing: [] }),

    select: (roadId, pointIndex = null) =>
      set({
        selection: {
          roadId, pointIndex, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null,
        },
      }),
    selectIntersection: (intersectionId) =>
      set({
        selection: {
          roadId: null, pointIndex: null, intersectionId, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null,
        },
      }),
    selectEdge: (roadId, side, pointIndex = null) =>
      set({
        selection: {
          roadId, pointIndex: null, intersectionId: null, edgeSide: side, edgePointIndex: pointIndex, cornerKey: null, refCornerIndex: null,
        },
      }),
    selectCorner: (intersectionId, key) =>
      set({
        selection: {
          roadId: null, pointIndex: null, intersectionId, edgeSide: null, edgePointIndex: null, cornerKey: key, refCornerIndex: null,
        },
      }),

    movePoint: (roadId, index, x, z) =>
      mutate((p) => {
        const r = p.roads.find((r) => r.id === roadId);
        if (r?.points[index]) { r.points[index].x = x; r.points[index].z = z; }
      }, false),

    moveEdgePoint: (roadId, side, pointIndex, x, z) =>
      mutate((p) => {
        const road = p.roads.find((candidate) => candidate.id === roadId);
        if (!road || road.points.length < 2) return;
        const ss = sampleRoad(road.points, 2);
        const onRoad = distOnRoadFromWorld(road, ss, x, z);
        if (!road.edgeOverrides) road.edgeOverrides = [];
        let ov = road.edgeOverrides.find((candidate) => candidate.side === side);
        if (!ov) {
          ov = { side, points: [] };
          road.edgeOverrides.push(ov);
        }
        while (ov.points.length <= pointIndex) {
          ov.points.push({ dist: onRoad.dist });
        }
        ov.points[pointIndex].dist = onRoad.dist;
        ov.points[pointIndex].elev = onRoad.elev;
        ov.points[pointIndex].x = x;
        ov.points[pointIndex].z = z;
      }, false),

    setEdgeWidthOverride: (roadId, side, width) =>
      mutate((p) => {
        const road = p.roads.find((candidate) => candidate.id === roadId);
        if (!road) return;
        if (!road.edgeOverrides) road.edgeOverrides = [];
        let ov = road.edgeOverrides.find((candidate) => candidate.side === side);
        if (!ov) {
          ov = { side, points: [] };
          road.edgeOverrides.push(ov);
        }
        if (width == null || width <= 0 || Number.isNaN(width)) {
          delete ov.sidewalkWidth;
        } else {
          ov.sidewalkWidth = width;
        }
      }),

    setCornerOverride: (intersectionId, key, outerX, outerZ, node) =>
      mutate((p) => {
        let ix = p.intersections.find((candidate) => candidate.id === intersectionId);
        if (!ix && node) {
          ix = {
            id: intersectionId,
            x: node.x,
            z: node.z,
            kind: 'normal',
            islandRadius: 5,
            ringWidth: 5,
          };
          p.intersections.push(ix);
        }
        if (!ix) return;
        if (!ix.cornerOverrides) ix.cornerOverrides = [];
        let ov = ix.cornerOverrides.find((candidate) => candidate.key === key);
        if (!ov) {
          ov = { key, outerX, outerZ };
          ix.cornerOverrides.push(ov);
        } else {
          ov.outerX = outerX;
          ov.outerZ = outerZ;
        }
      }, false),

    clearCornerOverride: (intersectionId, key) =>
      mutate((p) => {
        const node = p.intersections.find((candidate) => candidate.id === intersectionId);
        if (!node?.cornerOverrides) return;
        node.cornerOverrides = node.cornerOverrides.filter((candidate) => candidate.key !== key);
      }),

    insertPoint: (roadId, afterIndex, point) => {
      mutate((p) => {
        const r = p.roads.find((candidate) => candidate.id === roadId);
        if (r) r.points.splice(afterIndex + 1, 0, point);
      });
      set({
        selection: { roadId, pointIndex: afterIndex + 1, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
      });
    },

    setPoint: (roadId, index, pt) =>
      mutate((p) => {
        const r = p.roads.find((r) => r.id === roadId);
        if (r?.points[index]) Object.assign(r.points[index], pt);
      }),

    deletePoint: (roadId, index) => {
      const road = get().project.roads.find((r) => r.id === roadId);
      if (!road) return;
      if (road.points.length <= 2) {
        get().deleteRoad(roadId);
        return;
      }
      mutate((p) => {
        const r = p.roads.find((r) => r.id === roadId);
        r?.points.splice(index, 1);
      });
      set({ selection: { roadId, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null } });
    },

    deleteRoad: (roadId) => {
      mutate((p) => { p.roads = p.roads.filter((r) => r.id !== roadId); });
      set({ selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null } });
    },

    splitRoad: (roadId, pointIndex) => {
      mutate((p) => {
        const road = p.roads.find((r) => r.id === roadId);
        if (!road || pointIndex <= 0 || pointIndex >= road.points.length - 1) return;
        const b: Road = {
          id: genId('road'),
          name: `${road.name} (2)`,
          profileId: road.profileId,
          points: road.points.slice(pointIndex),
          edgeOverrides: road.edgeOverrides ? structuredClone(road.edgeOverrides) : undefined,
          sectionOverrides: road.sectionOverrides ? structuredClone(road.sectionOverrides) : undefined,
        };
        road.points = road.points.slice(0, pointIndex + 1);
        road.name = `${road.name} (1)`;
        p.roads.push(b);
      });
    },

    mergeRoads: (roadIdA, roadIdB) => {
      mutate((p) => {
        const a = p.roads.find((r) => r.id === roadIdA);
        const b = p.roads.find((r) => r.id === roadIdB);
        if (!a || !b || a.id === b.id) return;
        const tol = 1.5;
        const near = (p1: ControlPoint, p2: ControlPoint) => Math.hypot(p1.x - p2.x, p1.z - p2.z) < tol;
        if (near(a.points[a.points.length - 1], b.points[0])) {
          a.points.push(...b.points.slice(1));
        } else if (near(a.points[0], b.points[b.points.length - 1])) {
          a.points.unshift(...b.points.slice(0, -1));
        } else if (near(a.points[a.points.length - 1], b.points[b.points.length - 1])) {
          a.points.push(...b.points.slice(0, -1).reverse());
        } else if (near(a.points[0], b.points[0])) {
          a.points.unshift(...b.points.slice(1).reverse());
        } else return;
        a.name = `${a.name}+${b.name}`;
        p.roads = p.roads.filter((r) => r.id !== b.id);
      });
    },

    extendRoadEndpoint: (roadId, end, x, z) => {
      mutate((p) => {
        const road = p.roads.find((r) => r.id === roadId);
        if (!road || road.points.length < 1) return;
        const pt = end === 'start' ? road.points[0] : road.points[road.points.length - 1];
        pt.x = x;
        pt.z = z;
      });
    },

    setRoadProfile: (roadId, profileId) =>
      mutate((p) => {
        const r = p.roads.find((r) => r.id === roadId);
        if (r) r.profileId = profileId;
      }),

    setIntersection: (node, patch) =>
      mutate((p) => {
        let config = p.intersections.find((candidate) => candidate.id === node.id);
        if (!config) {
          config = {
            ...node,
            kind: 'normal',
            islandRadius: 5,
            ringWidth: 5,
          };
          p.intersections.push(config);
        }
        Object.assign(config, patch, { x: node.x, z: node.z });
        if (patch.kind === 'roundabout') {
          delete config.cornerOverrides;
        }
        config.islandRadius = Math.max(1, config.islandRadius);
        config.ringWidth = Math.max(2, config.ringWidth);
      }),

    addSectionOverride: (roadId, override) =>
      mutate((p) => {
        const road = p.roads.find((r) => r.id === roadId);
        if (!road) return;
        if (!road.sectionOverrides) road.sectionOverrides = [];
        road.sectionOverrides.push(override);
      }),

    updateSectionOverride: (roadId, index, patch) =>
      mutate((p) => {
        const road = p.roads.find((r) => r.id === roadId);
        if (!road?.sectionOverrides?.[index]) return;
        Object.assign(road.sectionOverrides[index], patch);
      }),

    removeSectionOverride: (roadId, index) =>
      mutate((p) => {
        const road = p.roads.find((r) => r.id === roadId);
        if (!road?.sectionOverrides) return;
        road.sectionOverrides.splice(index, 1);
      }),

    setPoles: (patch) => mutate((p) => { Object.assign(p.poles, patch); }),
    setBuildings: (patch) => mutate((p) => { Object.assign(p.buildings, patch); }),
    setAngularLod: (patch) => mutate((p) => {
      if (!p.angularLod) p.angularLod = defaultAngularLod();
      Object.assign(p.angularLod, patch);
    }),
    setStyle: (styleId) => mutate((p) => { p.style = styleId; }),

    generateGridNetwork: (params, mode) => {
      const roads = generateGridNetwork(params);
      mutate((p) => {
        if (mode === 'replace') {
          p.roads = roads;
          p.intersections = [];
        } else {
          p.roads.push(...roads);
        }
      });
      get().bumpPlanFit();
    },

    generateRadialNetwork: (params, mode) => {
      const roads = generateRadialNetwork(params);
      mutate((p) => {
        if (mode === 'replace') {
          p.roads = roads;
          p.intersections = [];
        } else {
          p.roads.push(...roads);
        }
      });
      get().bumpPlanFit();
    },

    setReferenceImage: (dataUrl, width, height) =>
      mutate((p) => {
        p.reference = emptyReferenceLayer(dataUrl, width, height);
      }),

    setReferenceCorner: (index, worldX, worldZ) =>
      mutate((p) => {
        if (!p.reference?.corners[index]) return;
        p.reference.corners[index].worldX = worldX;
        p.reference.corners[index].worldZ = worldZ;
      }, false),

    setReferenceOpacity: (opacity) =>
      mutate((p) => {
        if (!p.reference) return;
        p.reference.opacity = Math.max(0.05, Math.min(1, opacity));
      }),

    setReferenceEnabled: (enabled) =>
      mutate((p) => {
        if (!p.reference) return;
        p.reference.enabled = enabled;
      }),

    resetReferenceCorners: () =>
      mutate((p) => {
        if (!p.reference) return;
        const cx = p.reference.corners.reduce((s, c) => s + c.worldX, 0) / 4;
        const cz = p.reference.corners.reduce((s, c) => s + c.worldZ, 0) / 4;
        p.reference.corners = defaultReferenceCorners(
          p.reference.imageWidth,
          p.reference.imageHeight,
          cx,
          cz,
        );
      }),

    clearReference: () =>
      mutate((p) => {
        p.reference = null;
      }),

    selectRefCorner: (index) =>
      set({
        selection: {
          roadId: null, pointIndex: null, intersectionId: null,
          edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: index,
        },
      }),

    addCamera: (cam) => mutate((p) => { p.cameras.push({ ...cam, id: genId('cam') }); }),
    deleteCamera: (id) => mutate((p) => { p.cameras = p.cameras.filter((c) => c.id !== id); }),

    commit: () => {
      pushHistory(get().project);
      set({ isEditing: false });
    },

    undo: () => {
      const { history, historyIndex } = get();
      if (historyIndex <= 0) return;
      const idx = historyIndex - 1;
      set({
        project: JSON.parse(history[idx]),
        historyIndex: idx,
        selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
      });
    },
    redo: () => {
      const { history, historyIndex } = get();
      if (historyIndex >= history.length - 1) return;
      const idx = historyIndex + 1;
      set({
        project: JSON.parse(history[idx]),
        historyIndex: idx,
        selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
      });
    },

    newProject: () => {
      const p = defaultProject();
      p.roads = [];
      set({
        project: p,
        selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
        drawing: [],
        history: [snapshot(p)],
        historyIndex: 0,
      });
    },

    loadProject: (raw) => {
      const p = normalizeProject(raw);
      set({
        project: p,
        selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
        drawing: [],
        history: [snapshot(p)],
        historyIndex: 0,
      });
      get().bumpPlanFit();
    },

    importOsm: async (options) => {
      set({ terrainLoading: options.followTerrain ?? false });
      try {
        const result = await importOsmRoads(options);
        const roads = options.mode === 'merge'
          ? [...get().project.roads, ...mergeOsmRoads(get().project.roads, result.roads)]
          : result.roads;

        mutate((p) => {
          p.roads = roads;
          if (options.mode === 'replace') {
            p.intersections = [];
            p.reference = null;
          }
          p.meta.osm = {
            centerLat: result.centerLat,
            centerLon: result.centerLon,
            sizeM: result.sizeM,
            importedAt: new Date().toISOString(),
            wayCount: result.wayCount,
          };
          if (result.terrain) {
            p.meta.terrain = result.terrain;
          } else if (options.mode === 'replace') {
            delete p.meta.terrain;
          }
          if (options.mode === 'replace' || !p.meta.name || p.meta.name === '無題の道路') {
            p.meta.name = `OSM ${result.centerLat.toFixed(4)}, ${result.centerLon.toFixed(4)}`;
          }
        });

        get().bumpPlanFit();
        return { wayCount: result.wayCount, skippedCount: result.skippedCount };
      } finally {
        set({ terrainLoading: false });
      }
    },

    resnapRoadsToTerrain: async () => {
      const { project } = get();
      const terrain = project.meta.terrain;
      if (!terrain?.enabled) {
        throw new Error('地形データがありません。OSM import で「地形追従」を有効にしてください。');
      }
      set({ terrainLoading: true });
      try {
        const grid = terrainGridFromMeta(terrain);
        mutate((p) => {
          p.roads = applyTerrainToRoads(p.roads, grid);
        });
      } finally {
        set({ terrainLoading: false });
      }
    },

    bumpPlanFit: () => set((s) => ({ planFitTick: s.planFitTick + 1 })),
    setRadialGenCenter: (x, z) => set({ radialGenCenter: { x, z } }),
    setRadialGenPreview: (preview) => set({ radialGenPreview: preview }),
    setCameraLookTarget: (x, z) => set({ cameraLookTarget: { x, z } }),
    setAngularLodPreviewCenterRad: (rad) => set({ angularLodPreviewCenterRad: rad }),
    setUiSimple: (v) => {
      localStorage.setItem(UI_SIMPLE_KEY, v ? '1' : '0');
      set({ uiSimple: v, inspectorOpen: false });
    },
    setMobileTab: (tab) => set({ mobileTab: tab }),
    setInspectorOpen: (open) => set({ inspectorOpen: open }),
  };
});
