import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { useStore } from '../state/store';
import { buildRoadModel } from '../geometry/roadBuilder';
import { cameraDistanceToTier, resolveBuildOptions, type LodTier } from '../geometry/lodConfig';
import { angularDeltaRad, resolveAngularCenterRad, type AngularLodBuildContext } from '../geometry/angularLod';
import { buildTerrainMesh, terrainGridFromMeta } from '../geometry/terrain';
import { buildPerspectiveGuides } from '../geometry/perspectiveGuides';
import { makeGroundTexture } from '../geometry/textures';
import { STYLE_PRESETS, getStyle } from '../model/styles';
import { WorkspacePanel } from './Panel';

const ASPECTS: Record<string, number | null> = {
  'ビューポート': null,
  '16:9 (横)': 16 / 9,
  '3:2 (横)': 3 / 2,
  '4:3 (横)': 4 / 3,
  '1:1': 1,
  'A4 縦 (√2)': 1 / Math.SQRT2,
  '9:16 (縦)': 9 / 16,
};

interface ThreeCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  model: THREE.Group | null;
  edges: THREE.Group | null;
  ground: THREE.Mesh;
  terrain: THREE.Mesh | null;
  guides: THREE.Group | null;
  grid: THREE.GridHelper;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  size: { w: number; h: number };
  aspect: number | null;
  lineart: boolean;
  styleBg: number;
  styleFog: { color: number; near: number; far: number } | null;
  lodTier: LodTier;
  rebuildScheduled: number;
  lastAngularCenterRad?: number;
  onLodTierChange?: (tier: LodTier) => void;
}

const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const edgeMat = new THREE.LineBasicMaterial({ color: 0x111111 });

function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });
}

function buildEdges(model: THREE.Group, threshold = 25): THREE.Group {
  const group = new THREE.Group();
  group.name = 'edges';
  model.updateWorldMatrix(true, true);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const eg = new THREE.EdgesGeometry(mesh.geometry, threshold);
    const line = new THREE.LineSegments(eg, edgeMat);
    line.matrixAutoUpdate = false;
    line.matrix.copy(mesh.matrixWorld);
    group.add(line);
  });
  return group;
}

function applyLineart(ctx: ThreeCtx, on: boolean, edgeThreshold = 25) {
  ctx.lineart = on;
  if (ctx.model) {
    ctx.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
      if (on) {
        if (!mesh.userData.origMat) mesh.userData.origMat = mesh.material;
        mesh.material = whiteMat;
      } else if (mesh.userData.origMat) {
        mesh.material = mesh.userData.origMat;
      }
    });
    if (on) {
      if (ctx.edges) {
        ctx.scene.remove(ctx.edges);
        disposeGroup(ctx.edges);
      }
      ctx.edges = buildEdges(ctx.model, edgeThreshold);
      ctx.scene.add(ctx.edges);
    } else if (ctx.edges) {
      ctx.scene.remove(ctx.edges);
      disposeGroup(ctx.edges);
      ctx.edges = null;
    }
  }
  ctx.scene.background = new THREE.Color(on ? 0xffffff : ctx.styleBg);
  ctx.scene.fog = !on && ctx.styleFog
    ? new THREE.Fog(ctx.styleFog.color, ctx.styleFog.near, ctx.styleFog.far)
    : null;
  ctx.ground.visible = !on && !ctx.terrain;
  ctx.grid.visible = !on;
  if (ctx.terrain) ctx.terrain.visible = !on;
}

function sceneBounds(project: ReturnType<typeof useStore.getState>['project']): THREE.Vector3 {
  const c = new THREE.Vector3();
  let n = 0;
  for (const road of project.roads) {
    for (const p of road.points) {
      c.x += p.x;
      c.y += p.elev;
      c.z += p.z;
      n += 1;
    }
  }
  if (n === 0) return new THREE.Vector3(0, 0, 0);
  return c.multiplyScalar(1 / n);
}

function rebuildModel(ctx: ThreeCtx, project: ReturnType<typeof useStore.getState>['project'], viewMode: string) {
  const st = useStore.getState();
  if (ctx.model) {
    ctx.scene.remove(ctx.model);
    disposeGroup(ctx.model);
    ctx.model = null;
  }
  if (ctx.edges) {
    ctx.scene.remove(ctx.edges);
    disposeGroup(ctx.edges);
    ctx.edges = null;
  }
  const tier = st.isEditing ? 'edit' : ctx.lodTier;
  const baseOpts = resolveBuildOptions(tier);

  let angularCtx: AngularLodBuildContext | undefined;
  const lodCfg = project.angularLod;
  if (lodCfg?.enabled && tier !== 'edit') {
    const centerRad = resolveAngularCenterRad(lodCfg, ctx.controls.target.x, ctx.controls.target.z);
    angularCtx = { config: lodCfg, centerRad };
    ctx.lastAngularCenterRad = centerRad;
  } else {
    ctx.lastAngularCenterRad = undefined;
  }

  const { group } = buildRoadModel(project, baseOpts, angularCtx);
  ctx.model = group;
  ctx.scene.add(group);
  applyLineart(ctx, viewMode === 'lineart', st.lineArt.edgeThreshold);
}

function updatePerspectiveGuides(ctx: ThreeCtx) {
  if (ctx.guides) {
    ctx.scene.remove(ctx.guides);
    disposeGroup(ctx.guides);
    ctx.guides = null;
  }
  const st = useStore.getState();
  if (!st.showPerspectiveGuides || st.viewMode === 'lineart') return;
  ctx.guides = buildPerspectiveGuides(ctx.camera, ctx.controls.target, {
    showHorizon: true,
    showVanishingPoints: true,
  });
  ctx.scene.add(ctx.guides);
}

function updateTerrainMesh(ctx: ThreeCtx, project: ReturnType<typeof useStore.getState>['project']) {
  if (ctx.terrain) {
    ctx.scene.remove(ctx.terrain);
    ctx.terrain.geometry.dispose();
    ctx.terrain = null;
  }
  const terrainMeta = project.meta.terrain;
  if (!terrainMeta?.enabled) {
    ctx.ground.visible = !ctx.lineart;
    return;
  }
  const grid = terrainGridFromMeta(terrainMeta);
  const groundMat = ctx.ground.material as THREE.MeshStandardMaterial;
  ctx.terrain = buildTerrainMesh(grid, groundMat.clone());
  ctx.scene.add(ctx.terrain);
  ctx.ground.visible = false;
  if (!ctx.lineart) ctx.terrain.visible = true;
}

export function Viewport3D() {
  const mountRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<ThreeCtx | null>(null);
  const project = useStore((s) => s.project);
  const viewMode = useStore((s) => s.viewMode);
  const isEditing = useStore((s) => s.isEditing);
  const lineArt = useStore((s) => s.lineArt);
  const showPerspectiveGuides = useStore((s) => s.showPerspectiveGuides);
  const [focal, setFocal] = useState(35);
  const [aspectKey, setAspectKey] = useState('ビューポート');
  const [resolution, setResolution] = useState(2560);
  const [displayLod, setDisplayLod] = useState<LodTier>('near');

  useEffect(() => {
    const mount = mountRef.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1b1e26);

    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 3000);
    camera.position.set(50, 45, 60);
    camera.setFocalLength(35);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;

    const hemi = new THREE.HemisphereLight(0xdde4f0, 0x51504a, 1.0);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
    sun.position.set(80, 120, 40);
    scene.add(sun);

    const groundTex = makeGroundTexture(4000);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(4000, 4000),
      new THREE.MeshStandardMaterial({
        color: groundTex ? 0xffffff : 0x4c554a, map: groundTex, roughness: 1,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    scene.add(ground);

    const grid = new THREE.GridHelper(1000, 100, 0x3a4152, 0x272c38);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    grid.position.y = -0.04;
    scene.add(grid);

    const ctx: ThreeCtx = {
      renderer, scene, camera, controls,
      model: null, edges: null, ground, terrain: null, guides: null, grid, hemi, sun,
      size: { w: 100, h: 100 }, aspect: null, lineart: false,
      styleBg: 0x1b1e26, styleFog: null,
      lodTier: 'near', rebuildScheduled: 0,
      onLodTierChange: setDisplayLod,
    };
    ctxRef.current = ctx;

    const ro = new ResizeObserver(() => {
      ctx.size = { w: mount.clientWidth, h: mount.clientHeight };
      renderer.setSize(ctx.size.w, ctx.size.h);
    });
    ro.observe(mount);
    ctx.size = { w: mount.clientWidth, h: mount.clientHeight };
    renderer.setSize(ctx.size.w, ctx.size.h);

    const center = new THREE.Vector3();
    renderer.setAnimationLoop(() => {
      controls.update();
      const { w, h } = ctx.size;
      if (w === 0 || h === 0) return;

      const st = useStore.getState();
      center.copy(sceneBounds(st.project));
      const camDist = camera.position.distanceTo(center);
      const nextTier = st.isEditing ? 'edit' : cameraDistanceToTier(camDist, ctx.lodTier);
      if (nextTier !== ctx.lodTier && !st.isEditing) {
        ctx.lodTier = nextTier;
        ctx.onLodTierChange?.(nextTier);
        rebuildModel(ctx, st.project, st.viewMode);
      }

      const lodCfg = st.project.angularLod;
      if (lodCfg?.enabled && lodCfg.originMode === 'camera' && !st.isEditing) {
        const centerRad = resolveAngularCenterRad(lodCfg, controls.target.x, controls.target.z);
        const prev = ctx.lastAngularCenterRad ?? centerRad;
        if (angularDeltaRad(centerRad, prev) > 0.035) {
          ctx.lastAngularCenterRad = centerRad;
          rebuildModel(ctx, st.project, st.viewMode);
        }
        st.setCameraLookTarget(controls.target.x, controls.target.z);
        st.setAngularLodPreviewCenterRad(centerRad);
      } else if (lodCfg?.enabled) {
        st.setCameraLookTarget(controls.target.x, controls.target.z);
      }

      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
      if (ctx.aspect) {
        renderer.setClearColor(0x101218);
        renderer.clear();
        let rw = w, rh = w / ctx.aspect;
        if (rh > h) { rh = h; rw = h * ctx.aspect; }
        const x = (w - rw) / 2, y = (h - rh) / 2;
        renderer.setViewport(x, y, rw, rh);
        renderer.setScissor(x, y, rw, rh);
        renderer.setScissorTest(true);
        camera.aspect = ctx.aspect;
      } else {
        camera.aspect = w / h;
      }
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    });

    return () => {
      ro.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      if (ctx.model) { scene.remove(ctx.model); disposeGroup(ctx.model); }
      if (ctx.edges) { scene.remove(ctx.edges); disposeGroup(ctx.edges); }
      if (ctx.terrain) { scene.remove(ctx.terrain); ctx.terrain.geometry.dispose(); }
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    const delay = isEditing ? 32 : 0;
    if (ctx.rebuildScheduled) cancelAnimationFrame(ctx.rebuildScheduled);

    const run = () => {
      ctx.rebuildScheduled = 0;
      rebuildModel(ctx, project, viewMode);
    };

    if (delay > 0) {
      ctx.rebuildScheduled = requestAnimationFrame(() => {
        ctx.rebuildScheduled = requestAnimationFrame(run);
      });
    } else {
      run();
    }

    return () => {
      if (ctx.rebuildScheduled) cancelAnimationFrame(ctx.rebuildScheduled);
    };
  }, [project, viewMode, isEditing, lineArt.edgeThreshold]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    updatePerspectiveGuides(ctx);
  }, [showPerspectiveGuides, viewMode, focal, project]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    updateTerrainMesh(ctx, project);
    applyLineart(ctx, viewMode === 'lineart', useStore.getState().lineArt.edgeThreshold);
  }, [project.meta.terrain, project.style, viewMode]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    ctx.camera.setFocalLength(focal);
    ctx.aspect = ASPECTS[aspectKey] ?? null;
  }, [focal, aspectKey]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const st = getStyle(project.style);
    ctx.hemi.color.set(st.hemiSky);
    ctx.hemi.groundColor.set(st.hemiGround);
    ctx.hemi.intensity = st.hemiIntensity;
    ctx.sun.color.set(st.sunColor);
    ctx.sun.intensity = st.sunIntensity;
    ctx.sun.position.set(...st.sunPos);
    (ctx.ground.material as THREE.MeshStandardMaterial).color.set(st.groundTint);
    ctx.styleBg = st.background;
    ctx.styleFog = st.fog;
    applyLineart(ctx, viewMode === 'lineart', lineArt.edgeThreshold);
  }, [project.style, viewMode, lineArt.edgeThreshold]);

  const capture = () => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const ratio = ctx.aspect ?? ctx.size.w / ctx.size.h;
    const w = resolution;
    const h = Math.round(w / ratio);
    const { renderer, camera, scene } = ctx;
    const prevPixelRatio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    camera.aspect = ratio;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(ctx.size.w, ctx.size.h);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.meta.name || 'roadforge'}_${viewMode}.png`;
    a.click();
  };

  const saveCamera = () => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    const st = useStore.getState();
    ctx.renderer.render(ctx.scene, ctx.camera);
    const thumb = ctx.renderer.domElement.toDataURL('image/jpeg', 0.7);
    st.addCamera({
      name: `カメラ ${st.project.cameras.length + 1}`,
      position: ctx.camera.position.toArray() as [number, number, number],
      target: ctx.controls.target.toArray() as [number, number, number],
      focalLength: focal,
      thumbnailDataUrl: thumb,
    });
  };

  const applyCamera = (id: string) => {
    const ctx = ctxRef.current;
    const cam = project.cameras.find((c) => c.id === id);
    if (!ctx || !cam) return;
    ctx.camera.position.fromArray(cam.position);
    ctx.controls.target.fromArray(cam.target);
    setFocal(cam.focalLength);
  };

  const lodLabel = isEditing
    ? '編集中'
    : ({ near: '近', mid: '中', far: '遠', edit: '編集' } as Record<LodTier, string>)[displayLod] ?? '近';

  return (
    <WorkspacePanel
      title="3D プレビュー"
      meta={`Persp · LOD ${lodLabel}`}
      className="workspace-panel--3d"
      footer={
        <div className="viewport-props">
          <div className="viewport-props__row">
            <label className="prop-field">
              <span className="prop-field__label">画風</span>
              <select value={project.style} onChange={(e) => useStore.getState().setStyle(e.target.value)}>
                {STYLE_PRESETS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="prop-field">
              <span className="prop-field__label">表示</span>
              <select value={viewMode} onChange={(e) => useStore.getState().setViewMode(e.target.value as 'shaded' | 'lineart')}>
                <option value="shaded">シェーディング</option>
                <option value="lineart">線画</option>
              </select>
            </label>
            <label className="prop-field">
              <span className="prop-field__label">アス比</span>
              <select value={aspectKey} onChange={(e) => setAspectKey(e.target.value)}>
                {Object.keys(ASPECTS).map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
            <label className="prop-field">
              <span className="prop-field__label">解像度</span>
              <select value={resolution} onChange={(e) => setResolution(Number(e.target.value))}>
                <option value={1920}>1920</option>
                <option value={2560}>2560</option>
                <option value={3840}>3840</option>
              </select>
            </label>
          </div>
          <div className="viewport-props__row">
            <label className="prop-field prop-field--wide">
              <span className="prop-field__label">線画角度</span>
              <input
                type="range"
                min={1}
                max={89}
                value={lineArt.edgeThreshold}
                onChange={(e) => useStore.getState().setLineArt({ edgeThreshold: Number(e.target.value) })}
                disabled={viewMode !== 'lineart'}
              />
              <span className="prop-field__label">{lineArt.edgeThreshold}°</span>
            </label>
            <label className="prop-field prop-row--check">
              <input
                type="checkbox"
                checked={showPerspectiveGuides}
                onChange={(e) => useStore.getState().setShowPerspectiveGuides(e.target.checked)}
              />
              <span className="prop-field__label">パースガイド</span>
            </label>
            <label className="prop-field prop-field--wide">
              <span className="prop-field__label">焦点</span>
              <input type="range" min={14} max={135} value={focal} onChange={(e) => setFocal(Number(e.target.value))} />
              <span className="prop-field__label">{focal}mm</span>
            </label>
            <div className="prop-actions">
              <button className="btn-primary" onClick={capture}>PNG 書き出し</button>
              <button onClick={saveCamera}>カメラ保存</button>
              {project.cameras.length > 0 && (
                <select defaultValue="" onChange={(e) => { if (e.target.value) applyCamera(e.target.value); }}>
                  <option value="" disabled>カメラ呼出…</option>
                  {project.cameras.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>
          </div>
        </div>
      }
    >
      <div className="viewport3d-canvas" ref={mountRef} />
    </WorkspacePanel>
  );
}
