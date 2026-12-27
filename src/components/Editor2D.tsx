import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { CURB_WIDTH, profilePavementHalf, profileTotalHalf, RoadSide } from '../model/types';
import { getProfile } from '../model/presets';
import { sampleRoad } from '../geometry/spline';
import { findIntersections, planIntersectionCorners } from '../geometry/roadBuilder';
import { sidewalkOuterPolylines } from '../geometry/roadEdges';
import { drawReferenceOnCanvas } from '../geometry/referenceLayer';
import { snapPoint } from '../geometry/snap';
import { resolveSectorAngles, degToRad } from '../geometry/proceduralNetwork';
import { resolveAngularCenterRad } from '../geometry/angularLod';
import { WorkspacePanel } from './Panel';

interface View {
  cx: number;
  cz: number;
  /** 1m あたりのピクセル数 */
  ppm: number;
}

type DragState =
  | { type: 'pan'; startX: number; startZ: number; pointerX: number; pointerY: number }
  | { type: 'point'; roadId: string; index: number }
  | { type: 'edge'; roadId: string; side: RoadSide; index: number }
  | { type: 'corner'; intersectionId: string; key: string; nodeX: number; nodeZ: number }
  | { type: 'rbRadius'; intersectionId: string; mode: 'island' | 'ring'; nodeX: number; nodeZ: number; islandRadius: number; ringWidth: number }
  | { type: 'refCorner'; index: number }
  | null;

export function Editor2D() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const mode = useStore((s) => s.mode);
  const drawing = useStore((s) => s.drawing);
  const snap = useStore((s) => s.snap);
  const snapEndpoints = useStore((s) => s.snapEndpoints);
  const snapAngles = useStore((s) => s.snapAngles);
  const planFitTick = useStore((s) => s.planFitTick);
  const radialGenCenter = useStore((s) => s.radialGenCenter);
  const radialGenPreview = useStore((s) => s.radialGenPreview);
  const angularLodPreviewCenterRad = useStore((s) => s.angularLodPreviewCenterRad);
  const cameraLookTarget = useStore((s) => s.cameraLookTarget);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const refImageRef = useRef<HTMLImageElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<View>({ cx: 0, cz: 0, ppm: 5 });
  const dragRef = useRef<DragState>(null);
  const [refImageTick, setRefImageTick] = useState(0);
  const [cursor, setCursor] = useState<{ x: number; z: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const viewW = size.w / view.ppm;
  const viewH = size.h / view.ppm;
  const viewX = view.cx - viewW / 2;
  const viewZ = view.cz - viewH / 2;

  const toWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    return {
      x: viewX + ((clientX - rect.left) / rect.width) * viewW,
      z: viewZ + ((clientY - rect.top) / rect.height) * viewH,
    };
  };

  const applySnap = (x: number, z: number, roadId?: string, pointIndex?: number) => {
    if (!snap || mode === 'calibrate') return { x, z };
    const r = snapPoint(x, z, {
      grid: true,
      endpoints: snapEndpoints,
      angles: snapAngles,
      roads: project.roads,
      excludePoint: roadId != null && pointIndex != null ? { roadId, index: pointIndex } : undefined,
    });
    return { x: r.x, z: r.z };
  };

  const reference = project.reference;

  useEffect(() => {
    const layer = project.reference;
    if (!layer?.imageDataUrl) {
      refImageRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      refImageRef.current = img;
      setRefImageTick((t) => t + 1);
    };
    img.src = layer.imageDataUrl;
  }, [project.reference?.imageDataUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const layer = project.reference;
    const img = refImageRef.current;
    if (!canvas || !layer?.enabled || !img) {
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawReferenceOnCanvas(ctx, img, layer, view, size.w, size.h);
  }, [project.reference, view, size, refImageTick, reference?.opacity, reference?.enabled, reference?.corners]);

  const onWheel = (e: React.WheelEvent) => {
    const w = toWorld(e.clientX, e.clientY);
    const factor = e.deltaY > 0 ? 1 / 1.15 : 1.15;
    setView((v) => {
      const ppm = Math.min(60, Math.max(0.5, v.ppm * factor));
      const k = 1 - v.ppm / ppm;
      return { ppm, cx: v.cx + (w.x - v.cx) * k, cz: v.cz + (w.z - v.cz) * k };
    });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    svg.setPointerCapture(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    const st = useStore.getState();

    if (e.button === 1 || e.button === 2) {
      dragRef.current = { type: 'pan', startX: view.cx, startZ: view.cz, pointerX: e.clientX, pointerY: e.clientY };
      return;
    }
    if (mode === 'calibrate' && e.button === 0) {
      if ((e.target as Element).tagName === 'svg') {
        dragRef.current = { type: 'pan', startX: view.cx, startZ: view.cz, pointerX: e.clientX, pointerY: e.clientY };
      }
      return;
    }
    if (mode === 'pickRadialCenter' && e.button === 0) {
      const p = applySnap(w.x, w.z);
      st.setRadialGenCenter(p.x, p.z);
      st.setMode('select');
      return;
    }
    if (mode === 'pickLodOrigin' && e.button === 0) {
      const p = applySnap(w.x, w.z);
      st.setAngularLod({ originX: p.x, originZ: p.z });
      st.setMode('select');
      return;
    }
    if (mode === 'select' && e.button === 0) {
      dragRef.current = { type: 'pan', startX: view.cx, startZ: view.cz, pointerX: e.clientX, pointerY: e.clientY };
      if ((e.target as Element).tagName === 'svg') st.select(null);
      return;
    }
    if (mode === 'draw' && e.button === 0) {
      const p = applySnap(w.x, w.z);
      const last = st.drawing[st.drawing.length - 1];
      if (last && Math.hypot(last.x - p.x, last.z - p.z) < 0.3) return;
      const elev = last ? last.elev : 0;
      st.addDrawingPoint({ x: p.x, z: p.z, elev });
    }
  };

  const onSvgPointerDownCapture = (e: React.PointerEvent<SVGSVGElement>) => {
    // 左ボタンで空白部をドラッグしたときのパン（select モード）
    void e;
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const w = toWorld(e.clientX, e.clientY);
    setCursor(w);
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.type === 'pan') {
      const dx = (e.clientX - drag.pointerX) / view.ppm;
      const dz = (e.clientY - drag.pointerY) / view.ppm;
      setView((v) => ({ ...v, cx: drag.startX - dx, cz: drag.startZ - dz }));
    } else if (drag.type === 'point') {
      const p = applySnap(w.x, w.z, drag.roadId, drag.index);
      useStore.getState().movePoint(drag.roadId, drag.index, p.x, p.z);
    } else if (drag.type === 'edge') {
      const p = applySnap(w.x, w.z);
      useStore.getState().moveEdgePoint(drag.roadId, drag.side, drag.index, p.x, p.z);
    } else if (drag.type === 'corner') {
      const p = applySnap(w.x, w.z);
      useStore.getState().setCornerOverride(
        drag.intersectionId,
        drag.key,
        p.x,
        p.z,
        { x: drag.nodeX, z: drag.nodeZ },
      );
    } else if (drag.type === 'rbRadius') {
      const dist = Math.hypot(w.x - drag.nodeX, w.z - drag.nodeZ);
      const st = useStore.getState();
      if (drag.mode === 'island') {
        st.setIntersection(
          { id: drag.intersectionId, x: drag.nodeX, z: drag.nodeZ },
          { islandRadius: Math.max(2, Math.min(dist, drag.islandRadius + drag.ringWidth - 2)) },
        );
      } else {
        st.setIntersection(
          { id: drag.intersectionId, x: drag.nodeX, z: drag.nodeZ },
          { ringWidth: Math.max(2, dist - drag.islandRadius) },
        );
      }
    } else if (drag.type === 'refCorner') {
      const p = applySnap(w.x, w.z);
      useStore.getState().setReferenceCorner(drag.index, p.x, p.z);
    }
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    if (drag?.type === 'point' || drag?.type === 'edge' || drag?.type === 'corner' || drag?.type === 'rbRadius' || drag?.type === 'refCorner') {
      useStore.getState().commit();
    }
    dragRef.current = null;
  };

  const fitAllRoads = useCallback(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const road of project.roads) {
      for (const p of road.points) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
    }
    if (!Number.isFinite(minX)) return;
    const pad = 20;
    const w = maxX - minX + pad * 2;
    const h = maxZ - minZ + pad * 2;
    const ppm = Math.min(size.w / w, size.h / h, 60);
    setView({
      cx: (minX + maxX) / 2,
      cz: (minZ + maxZ) / 2,
      ppm: Math.max(0.5, ppm),
    });
  }, [project.roads, size.h, size.w]);

  useEffect(() => {
    if (planFitTick > 0) fitAllRoads();
  }, [planFitTick, fitAllRoads]);

  const onDoubleClick = (e: React.MouseEvent) => {
    if (mode === 'draw') {
      useStore.getState().finishDrawing();
      return;
    }
    if (mode !== 'select') return;
    fitAllRoads();
    void e;
  };

  // グリッド線
  const grid = useMemo(() => {
    const step = view.ppm > 12 ? 5 : view.ppm > 2 ? 10 : 50;
    const lines: { x1: number; z1: number; x2: number; z2: number; major: boolean }[] = [];
    const x0 = Math.floor(viewX / step) * step;
    const z0 = Math.floor(viewZ / step) * step;
    for (let x = x0; x <= viewX + viewW; x += step) {
      lines.push({ x1: x, z1: viewZ, x2: x, z2: viewZ + viewH, major: Math.abs(x % (step * 5)) < 1e-6 });
    }
    for (let z = z0; z <= viewZ + viewH; z += step) {
      lines.push({ x1: viewX, z1: z, x2: viewX + viewW, z2: z, major: Math.abs(z % (step * 5)) < 1e-6 });
    }
    return lines;
  }, [viewX, viewZ, viewW, viewH, view.ppm]);

  const px = (n: number) => n / view.ppm; // px 指定サイズを world 単位へ
  const intersections = useMemo(() => {
    const sampled = new Map(
      project.roads
        .filter((road) => road.points.length >= 2)
        .map((road) => [road.id, sampleRoad(road.points, 1)]),
    );
    return findIntersections(project, sampled);
  }, [project]);

  const cornerHandles = useMemo(() => {
    const sampled = new Map(
      project.roads
        .filter((road) => road.points.length >= 2)
        .map((road) => [road.id, sampleRoad(road.points, 1)]),
    );
    const nodes = findIntersections(project, sampled);
    const pavementSamples: { x: number; z: number; half: number; totalHalf: number; roadId: string }[] = [];
    for (const road of project.roads) {
      const ss = sampled.get(road.id);
      if (!ss) continue;
      const prof = getProfile(project, road.profileId);
      const half = profilePavementHalf(prof);
      const totalHalf = profileTotalHalf(prof);
      for (let i = 0; i < ss.length; i += 2) {
        pavementSamples.push({ x: ss[i].pos.x, z: ss[i].pos.z, half, totalHalf, roadId: road.id });
      }
    }
    return planIntersectionCorners(project, sampled, nodes, pavementSamples).handles;
  }, [project]);

  const radialPreviewGeom = useMemo(() => {
    if (!radialGenPreview) return null;
    const { radius, sectorCenterDeg, sectorSpreadDeg } = radialGenPreview;
    const cx = radialGenCenter.x;
    const cz = radialGenCenter.z;
    const sector = resolveSectorAngles(sectorCenterDeg, sectorSpreadDeg);
    const segs = Math.max(8, Math.round(24 * ((sector.fullCircle ? 360 : sectorSpreadDeg) / 360)));
    const arcSpan = sector.fullCircle ? Math.PI * 2 : sector.endRad - sector.startRad;
    const outer: string[] = [];
    for (let i = 0; i <= segs; i++) {
      const ang = sector.fullCircle
        ? (i / segs) * Math.PI * 2
        : sector.startRad + (i / segs) * arcSpan;
      outer.push(`${cx + Math.cos(ang) * radius},${cz + Math.sin(ang) * radius}`);
    }
    let wedge: string | null = null;
    if (!sector.fullCircle) {
      wedge = `${cx},${cz} ${outer.join(' ')}`;
    }
    const centerLineAng = sector.fullCircle
      ? degToRad(sectorCenterDeg)
      : (sector.startRad + sector.endRad) / 2;
    return {
      outer: outer.join(' '),
      wedge,
      centerX: cx,
      centerZ: cz,
      axisX: cx + Math.cos(centerLineAng) * radius,
      axisZ: cz + Math.sin(centerLineAng) * radius,
    };
  }, [radialGenCenter.x, radialGenCenter.z, radialGenPreview]);

  const angularLodPreviewGeom = useMemo(() => {
    const lod = project.angularLod;
    if (!lod?.enabled) return null;
    const previewR = 120;
    const cx = lod.originX;
    const cz = lod.originZ;
    const centerRad = lod.originMode === 'camera'
      ? resolveAngularCenterRad(lod, cameraLookTarget.x, cameraLookTarget.z)
      : resolveAngularCenterRad(lod, 0, 0);

    const wedge = (spreadDeg: number) => {
      const sector = resolveSectorAngles(
        (centerRad * 180) / Math.PI,
        spreadDeg,
      );
      const segs = Math.max(8, Math.round(24 * (spreadDeg / 360)));
      const arcSpan = sector.fullCircle ? Math.PI * 2 : sector.endRad - sector.startRad;
      const pts: string[] = [`${cx},${cz}`];
      for (let i = 0; i <= segs; i++) {
        const ang = sector.fullCircle
          ? (i / segs) * Math.PI * 2
          : sector.startRad + (i / segs) * arcSpan;
        pts.push(`${cx + Math.cos(ang) * previewR},${cz + Math.sin(ang) * previewR}`);
      }
      return pts.join(' ');
    };

    const axisAng = lod.originMode === 'camera'
      ? angularLodPreviewCenterRad
      : degToRad(lod.centerDeg);

    return {
      near: wedge(lod.nearSpreadDeg),
      mid: wedge(lod.midSpreadDeg),
      axisX: cx + Math.cos(axisAng) * previewR,
      axisZ: cz + Math.sin(axisAng) * previewR,
      cx,
      cz,
    };
  }, [project.angularLod, cameraLookTarget.x, cameraLookTarget.z, angularLodPreviewCenterRad]);

  return (
    <WorkspacePanel
      title="平面ビュー"
      meta="Top"
      className="workspace-panel--plan"
      footer={
        <div className="editor2d-hud">
          <span>
            {mode === 'draw'
              ? 'クリックで点追加 · Enter / ダブルクリックで確定 · Esc で取消'
              : mode === 'calibrate'
                ? '四隅ハンドルをドラッグして写真/線画のパースに合わせる · 完了後 D で道路トレース'
                : mode === 'pickRadialCenter'
                  ? 'クリックで放射道路網の中心を指定 · Esc で取消'
                  : mode === 'pickLodOrigin'
                    ? 'クリックで角度 LOD の原点を指定 · Esc で取消'
                    : '選択 · ドラッグで移動 · ホイールでズーム · 中ボタンでパン · ダブルクリックで Fit'}
          </span>
          {cursor && <span className="coords">X {cursor.x.toFixed(1)}  Z {cursor.z.toFixed(1)}</span>}
        </div>
      }
    >
      <div className="editor2d" ref={containerRef}>
      <canvas ref={canvasRef} className="editor2d__ref-canvas" aria-hidden />
      <svg
        className="editor2d__svg"
        width="100%"
        height="100%"
        viewBox={`${viewX} ${viewZ} ${viewW} ${viewH}`}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerDownCapture={onSvgPointerDownCapture}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        style={{ cursor: mode === 'draw' || mode === 'pickRadialCenter' || mode === 'pickLodOrigin' ? 'crosshair' : mode === 'calibrate' ? 'crosshair' : 'default', touchAction: 'none', display: 'block' }}
      >
        {angularLodPreviewGeom && (
          <g pointerEvents="none" className="angular-lod-preview">
            <polygon points={angularLodPreviewGeom.mid} fill="rgba(255, 200, 80, 0.08)" stroke="none" />
            <polygon points={angularLodPreviewGeom.near} fill="rgba(100, 220, 140, 0.14)" stroke="none" />
            <line
              x1={angularLodPreviewGeom.cx}
              y1={angularLodPreviewGeom.cz}
              x2={angularLodPreviewGeom.axisX}
              y2={angularLodPreviewGeom.axisZ}
              stroke="#7dcea0"
              strokeWidth={px(1.5)}
              strokeDasharray={`${px(4)} ${px(3)}`}
            />
            <circle
              cx={angularLodPreviewGeom.cx}
              cy={angularLodPreviewGeom.cz}
              r={px(7)}
              fill="#7dcea0"
              stroke="#1a1c22"
              strokeWidth={px(1.5)}
            />
          </g>
        )}
        {radialPreviewGeom && (
          <g pointerEvents="none" className="radial-gen-preview">
            {radialPreviewGeom.wedge && (
              <polygon
                points={radialPreviewGeom.wedge}
                fill="rgba(100, 180, 255, 0.12)"
                stroke="none"
              />
            )}
            <polyline
              points={radialPreviewGeom.outer}
              fill="none"
              stroke="#6eb5ff"
              strokeWidth={px(2)}
              strokeDasharray={`${px(5)} ${px(4)}`}
            />
            <line
              x1={radialPreviewGeom.centerX}
              y1={radialPreviewGeom.centerZ}
              x2={radialPreviewGeom.axisX}
              y2={radialPreviewGeom.axisZ}
              stroke="#6eb5ff"
              strokeWidth={px(1.5)}
              strokeDasharray={`${px(3)} ${px(3)}`}
              opacity={0.7}
            />
            <circle
              cx={radialGenCenter.x}
              cy={radialGenCenter.z}
              r={px(6)}
              fill="#6eb5ff"
              stroke="#1a1c22"
              strokeWidth={px(1.5)}
            />
          </g>
        )}
        {mode === 'calibrate' && reference?.enabled && (
          <g pointerEvents="none">
            <polygon
              points={reference.corners.map((c) => `${c.worldX},${c.worldZ}`).join(' ')}
              fill="none"
              stroke="#e8c547"
              strokeWidth={px(2)}
              strokeDasharray={`${px(6)} ${px(4)}`}
            />
          </g>
        )}
        {mode === 'calibrate' && reference?.corners.map((corner, i) => (
          <g key={i}>
            <circle
              cx={corner.worldX}
              cy={corner.worldZ}
              r={px(selection.refCornerIndex === i ? 9 : 7)}
              fill={selection.refCornerIndex === i ? '#e8a045' : '#e8c547'}
              stroke="#1a1c22"
              strokeWidth={px(1.5)}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                useStore.getState().selectRefCorner(i);
                dragRef.current = { type: 'refCorner', index: i };
              }}
            />
            <text
              x={corner.worldX + px(10)}
              y={corner.worldZ - px(8)}
              fontSize={px(10)}
              fill="#e8c547"
              pointerEvents="none"
            >
              {['左上', '右上', '右下', '左下'][i]}
            </text>
          </g>
        ))}

        {grid.map((l, i) => (
          <line key={i} x1={l.x1} y1={l.z1} x2={l.x2} y2={l.z2}
            stroke={l.major ? '#454a55' : '#333842'} strokeWidth={px(1)} />
        ))}
        <line x1={viewX} y1={0} x2={viewX + viewW} y2={0} stroke="#6ea8d6" strokeWidth={px(1.2)} opacity={0.7} />
        <line x1={0} y1={viewZ} x2={0} y2={viewZ + viewH} stroke="#e8a045" strokeWidth={px(1.2)} opacity={0.7} />

        {project.roads.map((road) => {
          if (road.points.length < 2) return null;
          const prof = getProfile(project, road.profileId);
          const samples = sampleRoad(road.points, 2);
          const d = samples.map((s, i) => `${i === 0 ? 'M' : 'L'}${s.pos.x.toFixed(2)},${s.pos.z.toFixed(2)}`).join(' ');
          const selected = selection.roadId === road.id;
          const edgeLines = prof.sidewalkWidth > 0
            ? sidewalkOuterPolylines(project, road, samples)
            : [];
          return (
            <g key={road.id}>
              {edgeLines.map((line) => {
                const edgeSelected = selected && selection.edgeSide === line.side;
                const path = line.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.z.toFixed(2)}`).join(' ');
                return (
                  <g key={line.side}>
                    <path
                      d={path}
                      fill="none"
                      stroke={edgeSelected ? '#c9a227' : '#8a8578'}
                      strokeWidth={px(edgeSelected ? 2 : 1.2)}
                      strokeDasharray={edgeSelected ? undefined : `${px(4)} ${px(3)}`}
                      pointerEvents="none"
                    />
                    {edgeSelected && line.points.filter((_, i) => i % 4 === 0).map((p, i) => {
                      const idx = i * 4;
                      return (
                        <circle
                          key={idx}
                          cx={p.x}
                          cy={p.z}
                          r={px(selection.edgePointIndex === idx ? 7 : 5)}
                          fill={selection.edgePointIndex === idx ? '#e8a045' : '#c9a227'}
                          stroke="#1a1c22"
                          strokeWidth={px(1.2)}
                          style={{ cursor: 'grab' }}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                            useStore.getState().selectEdge(road.id, line.side, idx);
                            dragRef.current = { type: 'edge', roadId: road.id, side: line.side, index: idx };
                          }}
                        />
                      );
                    })}
                  </g>
                );
              })}
              {prof.sidewalkWidth > 0 && (
                <path d={d} fill="none" stroke="#6d6a61" strokeWidth={profileTotalHalf(prof) * 2} strokeLinecap="round" />
              )}
              <path d={d} fill="none" stroke={selected ? '#4a4a52' : '#41414a'}
                strokeWidth={profilePavementHalf(prof) * 2} strokeLinecap="round" />
              <path d={d} fill="none" stroke={selected ? '#6ea8d6' : '#b8bcc4'}
                strokeWidth={px(selected ? 2 : 1)} strokeDasharray={`${px(6)} ${px(4)}`} />
              {/* クリック判定用の透明太線 */}
              <path d={d} fill="none" stroke="transparent"
                strokeWidth={Math.max(profileTotalHalf(prof) * 2, px(14))}
                style={{ cursor: 'pointer' }}
                onPointerDown={(e) => {
                  if (mode !== 'select' || e.button !== 0) return;
                  e.stopPropagation();
                  (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                  useStore.getState().select(road.id);
                }}
                onDoubleClick={(e) => {
                  if (mode !== 'select') return;
                  e.stopPropagation();
                  const world = toWorld(e.clientX, e.clientY);
                  let best: { after: number; x: number; z: number; elev: number; distance: number } | null = null;
                  for (let i = 0; i < road.points.length - 1; i++) {
                    const a = road.points[i];
                    const b = road.points[i + 1];
                    const dx = b.x - a.x;
                    const dz = b.z - a.z;
                    const lengthSq = dx * dx + dz * dz;
                    if (lengthSq < 1e-8) continue;
                    const t = Math.max(0, Math.min(1, ((world.x - a.x) * dx + (world.z - a.z) * dz) / lengthSq));
                    const x = a.x + dx * t;
                    const z = a.z + dz * t;
                    const distance = Math.hypot(world.x - x, world.z - z);
                    if (!best || distance < best.distance) {
                      best = { after: i, x, z, elev: a.elev + (b.elev - a.elev) * t, distance };
                    }
                  }
                  if (best) {
                    useStore.getState().insertPoint(
                      road.id,
                      best.after,
                      { x: best.x, z: best.z, elev: best.elev },
                    );
                  }
                }}
              />
              {selected && road.points.map((p, i) => (
                <g key={i}>
                  <circle cx={p.x} cy={p.z} r={px(selection.pointIndex === i ? 8 : 6)}
                    fill={selection.pointIndex === i ? '#e8a045' : '#6ea8d6'}
                    stroke="#1a1c22" strokeWidth={px(1.5)}
                    style={{ cursor: 'grab' }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                      useStore.getState().select(road.id, i);
                      dragRef.current = { type: 'point', roadId: road.id, index: i };
                    }}
                  />
                  {view.ppm > 4 && (
                    <text x={p.x + px(10)} y={p.z - px(8)} fontSize={px(11)} fill="#9aa3b5"
                      style={{ userSelect: 'none', pointerEvents: 'none' }}>
                      {p.elev.toFixed(1)}m
                    </text>
                  )}
                </g>
              ))}
            </g>
          );
        })}

        {intersections.map((node) => {
          const selected = selection.intersectionId === node.id;
          const hitR = px(node.kind === 'roundabout' ? 12 : 9);
          const profSw = node.roadIds.reduce((max, id) => {
            const road = project.roads.find((candidate) => candidate.id === id);
            if (!road) return max;
            return Math.max(max, getProfile(project, road.profileId).sidewalkWidth);
          }, 2.5);
          const outerSw = node.kind === 'roundabout'
            ? node.radius + CURB_WIDTH + profSw
            : node.radius;
          return (
            <g
              key={node.id}
              style={{ cursor: mode === 'select' ? 'pointer' : 'default' }}
              onPointerDown={(e) => {
                if (mode !== 'select' || e.button !== 0) return;
                e.stopPropagation();
                useStore.getState().selectIntersection(node.id);
              }}
            >
              {node.kind === 'roundabout' && (
                <>
                  <circle
                    cx={node.center.x}
                    cy={node.center.z}
                    r={outerSw}
                    fill="none"
                    stroke="#5a6a7a"
                    strokeWidth={px(1)}
                    strokeDasharray={`${px(3)} ${px(3)}`}
                    pointerEvents="none"
                    opacity={0.6}
                  />
                  <circle
                    cx={node.center.x}
                    cy={node.center.z}
                    r={node.radius}
                    fill="none"
                    stroke="#6ea8d6"
                    strokeWidth={px(selected ? 2 : 1.2)}
                    pointerEvents="none"
                    opacity={0.85}
                  />
                  <circle
                    cx={node.center.x}
                    cy={node.center.z}
                    r={node.islandRadius}
                    fill="none"
                    stroke="#7aad7a"
                    strokeWidth={px(selected ? 2 : 1.2)}
                    pointerEvents="none"
                    opacity={0.85}
                  />
                  {selected && (
                    <>
                      <circle
                        cx={node.center.x + node.islandRadius}
                        cy={node.center.z}
                        r={px(6)}
                        fill="#7aad7a"
                        stroke="#1a1c22"
                        strokeWidth={px(1.2)}
                        style={{ cursor: 'ew-resize' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                          dragRef.current = {
                            type: 'rbRadius',
                            intersectionId: node.id,
                            mode: 'island',
                            nodeX: node.center.x,
                            nodeZ: node.center.z,
                            islandRadius: node.islandRadius,
                            ringWidth: node.ringWidth,
                          };
                        }}
                      />
                      <circle
                        cx={node.center.x + node.radius}
                        cy={node.center.z}
                        r={px(6)}
                        fill="#6ea8d6"
                        stroke="#1a1c22"
                        strokeWidth={px(1.2)}
                        style={{ cursor: 'ew-resize' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                          dragRef.current = {
                            type: 'rbRadius',
                            intersectionId: node.id,
                            mode: 'ring',
                            nodeX: node.center.x,
                            nodeZ: node.center.z,
                            islandRadius: node.islandRadius,
                            ringWidth: node.ringWidth,
                          };
                        }}
                      />
                    </>
                  )}
                </>
              )}
              <circle
                cx={node.center.x}
                cy={node.center.z}
                r={hitR}
                fill={node.kind === 'roundabout' ? '#d94a4a88' : '#d94a4a'}
                stroke={selected ? '#fff' : '#721f26'}
                strokeWidth={px(selected ? 2.5 : 1.5)}
              />
              {node.kind === 'normal' && selected && cornerHandles.filter((handle) => handle.nodeId === node.id).map((handle) => (
                <rect
                  key={handle.key}
                  x={handle.x - px(5)}
                  y={handle.z - px(5)}
                  width={px(10)}
                  height={px(10)}
                  fill={selection.cornerKey === handle.key ? '#e8a045' : '#c9a227'}
                  stroke="#1a1c22"
                  strokeWidth={px(1.2)}
                  style={{ cursor: 'grab' }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                    useStore.getState().selectCorner(node.id, handle.key);
                    dragRef.current = {
                      type: 'corner',
                      intersectionId: node.id,
                      key: handle.key,
                      nodeX: node.center.x,
                      nodeZ: node.center.z,
                    };
                  }}
                />
              ))}
            </g>
          );
        })}

        {drawing.length > 0 && (
          <g>
            <path
              d={drawing.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.z}`).join(' ')
                + (cursor ? ` L${cursor.x},${cursor.z}` : '')}
              fill="none" stroke="#7aad7a" strokeWidth={px(2)} strokeDasharray={`${px(5)} ${px(4)}`} />
            {drawing.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.z} r={px(5)} fill="#7aad7a" stroke="#1a1c22" strokeWidth={px(1)} />
            ))}
          </g>
        )}
      </svg>
      </div>
    </WorkspacePanel>
  );
}
