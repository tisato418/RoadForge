import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from './state/store';
import { Editor2D } from './components/Editor2D';
import { Viewport3D } from './components/Viewport3D';
import { Inspector } from './components/Inspector';
import { MobileDock } from './components/MobileDock';
import { SimpleMenu } from './components/SimpleMenu';
import { UiModeToggle } from './components/UiModeToggle';
import { exportGLB, exportOBJZip, exportProjectJSON, exportPlacements, exportSVG, exportUSD, openProjectJSON } from './export/exporters';

const SPLIT_KEY = 'roadforge.workspaceSplit';

function useWorkspaceSplit() {
  const [split, setSplit] = useState(() => {
    const saved = Number(localStorage.getItem(SPLIT_KEY));
    return saved >= 0.15 && saved <= 0.85 ? saved : 0.5;
  });
  const workspaceRef = useRef<HTMLElement>(null);

  const onSplitterPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const move = (ev: PointerEvent) => {
      const rect = workspace.getBoundingClientRect();
      const ratio = (ev.clientX - rect.left) / Math.max(1, rect.width - PANEL_WIDTH);
      setSplit(Math.min(0.85, Math.max(0.15, ratio)));
    };
    const up = (ev: PointerEvent) => {
      move(ev);
      setSplit((v) => { localStorage.setItem(SPLIT_KEY, String(v)); return v; });
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, []);

  const onSplitterDoubleClick = useCallback(() => {
    setSplit(0.5);
    localStorage.setItem(SPLIT_KEY, '0.5');
  }, []);

  return { split, workspaceRef, onSplitterPointerDown, onSplitterDoubleClick };
}

function useIsMobile(breakpoint = 768) {
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < breakpoint,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const fn = () => setMobile(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [breakpoint]);
  return mobile;
}

const PANEL_WIDTH = 288;

export default function App() {
  const project = useStore((s) => s.project);
  const mode = useStore((s) => s.mode);
  const drawing = useStore((s) => s.drawing);
  const snap = useStore((s) => s.snap);
  const snapEndpoints = useStore((s) => s.snapEndpoints);
  const snapAngles = useStore((s) => s.snapAngles);
  const uiSimple = useStore((s) => s.uiSimple);
  const mobileTab = useStore((s) => s.mobileTab);
  const inspectorOpen = useStore((s) => s.inspectorOpen);
  const drawProfileId = useStore((s) => s.drawProfileId);
  const historyIndex = useStore((s) => s.historyIndex);
  const historyLen = useStore((s) => s.history.length);
  const { split, workspaceRef, onSplitterPointerDown, onSplitterDoubleClick } = useWorkspaceSplit();
  const isMobile = useIsMobile();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const st = useStore.getState();
      if (e.key === 'Escape') {
        if (st.inspectorOpen) st.setInspectorOpen(false);
        else if (st.mode === 'pickRadialCenter' || st.mode === 'pickLodOrigin') st.setMode('select');
        else if (st.drawing.length) st.cancelDrawing();
        else st.select(null);
      } else if (e.key === 'Enter' && st.mode === 'draw') {
        st.finishDrawing();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const { roadId, pointIndex } = st.selection;
        if (roadId && pointIndex !== null) st.deletePoint(roadId, pointIndex);
        else if (roadId) st.deleteRoad(roadId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo(); else st.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
      } else if (e.key.toLowerCase() === 'v') {
        st.setMode('select');
      } else if (e.key.toLowerCase() === 'd') {
        st.setMode('draw');
      } else if (e.key.toLowerCase() === 'r' && st.project.reference) {
        st.setMode('calibrate');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showMobileLayout = isMobile && uiSimple;
  const showProToolShelf = !uiSimple || !isMobile;

  return (
    <div className={`app ${uiSimple ? 'app--simple' : ''} ${showMobileLayout ? 'app--mobile' : ''}`}>
      <header className="app-bar">
        <div className="app-bar__brand">
          <span className="app-logo">RF</span>
          {!showMobileLayout && <span className="app-title">RoadForge</span>}
          <input
            className="project-name"
            value={project.meta.name}
            onChange={(e) => useStore.getState().setProjectName(e.target.value)}
            title="プロジェクト名"
          />
        </div>

        {uiSimple ? (
          <div className="app-bar__simple">
            {showMobileLayout && <UiModeToggle />}
            <SimpleMenu />
            {!showMobileLayout && (
              <button type="button" className="btn-primary" onClick={() => exportGLB(project)}>
                glTF
              </button>
            )}
          </div>
        ) : (
          <nav className="app-bar__menus">
            <div className="menu-block">
              <span className="menu-block__label">ファイル</span>
              <button onClick={() => { if (confirm('新規プロジェクトを作成しますか？')) useStore.getState().newProject(); }}>新規</button>
              <button onClick={() => openProjectJSON().then((p) => useStore.getState().loadProject(p)).catch(() => {})}>開く</button>
              <button
                onClick={() => {
                  fetch('/demo-trace.roadforge.json')
                    .then((r) => r.json())
                    .then((p) => useStore.getState().loadProject(p))
                    .catch(() => alert('デモファイルが見つかりません。'));
                }}
              >
                デモ
              </button>
              <button onClick={() => exportProjectJSON(project)}>保存</button>
              <button onClick={() => exportSVG(project)}>SVG</button>
              <button onClick={() => exportPlacements(project)}>電柱配置点</button>
            </div>
            <div className="menu-block menu-block--end">
              <span className="menu-block__label">3Dデータ</span>
              <button className="btn-primary" onClick={() => exportGLB(project)}>glTF</button>
              <button className="btn-primary" onClick={() => exportOBJZip(project)}>OBJ</button>
              <button onClick={() => exportUSD(project)}>USD</button>
            </div>
          </nav>
        )}
      </header>

      {showProToolShelf && (
        <div className="tool-shelf">
          <span className="tool-shelf__label">ツール</span>
          <div className="tool-shelf__group">
            <button
              className={`tool-btn ${mode === 'select' ? 'active' : ''}`}
              onClick={() => useStore.getState().setMode('select')}
              title="選択 (V)"
            >
              選択
              <span className="key">V</span>
            </button>
            <button
              className={`tool-btn ${mode === 'draw' ? 'active' : ''}`}
              onClick={() => useStore.getState().setMode('draw')}
              title="道路を描く (D)"
            >
              道路
              <span className="key">D</span>
            </button>
            {project.reference && (
              <button
                className={`tool-btn ${mode === 'calibrate' ? 'active' : ''}`}
                onClick={() => useStore.getState().setMode('calibrate')}
                title="参照画像のパース合わせ (R)"
              >
                パース合わせ
                <span className="key">R</span>
              </button>
            )}
          </div>
          {mode === 'draw' && (
            <>
              <span className="tool-shelf__sep" />
              <div className="tool-shelf__group">
                <span className="tool-shelf__label">断面</span>
                <select
                  value={drawProfileId}
                  onChange={(e) => useStore.getState().setDrawProfileId(e.target.value)}
                >
                  {project.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </>
          )}
          {drawing.length > 0 && (
            <>
              <span className="tool-shelf__sep" />
              <button className="btn-primary" onClick={() => useStore.getState().finishDrawing()}>
                確定 ({drawing.length}点)
              </button>
            </>
          )}
          <span className="tool-shelf__sep" />
          <label className="prop-row prop-row--check tool-shelf__check">
            <span className="prop-row__control">
              <input type="checkbox" checked={snap} onChange={(e) => useStore.getState().setSnap(e.target.checked)} />
            </span>
            <span className="prop-row__label">グリッド</span>
          </label>
          {!uiSimple && (
            <>
              <label className="prop-row prop-row--check tool-shelf__check">
                <span className="prop-row__control">
                  <input type="checkbox" checked={snapEndpoints} onChange={(e) => useStore.getState().setSnapEndpoints(e.target.checked)} />
                </span>
                <span className="prop-row__label">端点</span>
              </label>
              <label className="prop-row prop-row--check tool-shelf__check">
                <span className="prop-row__control">
                  <input type="checkbox" checked={snapAngles} onChange={(e) => useStore.getState().setSnapAngles(e.target.checked)} />
                </span>
                <span className="prop-row__label">角度</span>
              </label>
            </>
          )}
          <span className="tool-shelf__sep" />
          <button disabled={historyIndex <= 0} onClick={() => useStore.getState().undo()}>元に戻す</button>
          <button disabled={historyIndex >= historyLen - 1} onClick={() => useStore.getState().redo()}>やり直す</button>
          <span className="tool-shelf__sep" />
          <UiModeToggle />
        </div>
      )}

      <main className="workspace" ref={workspaceRef}>
        {showMobileLayout ? (
          <div className={`workspace-mobile-view workspace-mobile-view--${mobileTab}`}>
            <div className="workspace-pane workspace-pane--mobile">
              {mobileTab === 'plan' ? <Editor2D /> : <Viewport3D />}
            </div>
          </div>
        ) : (
          <>
            <div className="workspace-pane" style={{ flex: `${split} 1 0` }}>
              <Editor2D />
            </div>
            <div
              className="workspace-splitter"
              onPointerDown={onSplitterPointerDown}
              onDoubleClick={onSplitterDoubleClick}
              title="ドラッグで比率変更"
            />
            <div className="workspace-pane" style={{ flex: `${1 - split} 1 0` }}>
              <Viewport3D />
            </div>
          </>
        )}

        {!showMobileLayout && <Inspector />}

        {showMobileLayout && inspectorOpen && (
          <>
            <button
              type="button"
              className="inspector-backdrop"
              aria-label="閉じる"
              onClick={() => useStore.getState().setInspectorOpen(false)}
            />
            <aside className="inspector-sheet">
              <div className="inspector-sheet__handle" />
              <Inspector />
            </aside>
          </>
        )}
      </main>

      {showMobileLayout && <MobileDock />}
    </div>
  );
}
