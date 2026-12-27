import { useStore } from '../state/store';

export function MobileDock() {
  const mode = useStore((s) => s.mode);
  const drawing = useStore((s) => s.drawing);
  const mobileTab = useStore((s) => s.mobileTab);
  const inspectorOpen = useStore((s) => s.inspectorOpen);

  const setMode = (m: 'select' | 'draw') => useStore.getState().setMode(m);
  const setTab = (t: 'plan' | '3d') => useStore.getState().setMobileTab(t);
  const toggleInspector = () => useStore.getState().setInspectorOpen(!inspectorOpen);

  return (
    <nav className="mobile-dock" aria-label="メインツール">
      <button
        type="button"
        className={`mobile-dock__btn ${mode === 'select' ? 'is-active' : ''}`}
        onClick={() => setMode('select')}
      >
        選択
      </button>
      <button
        type="button"
        className={`mobile-dock__btn ${mode === 'draw' ? 'is-active' : ''}`}
        onClick={() => {
          setMode('draw');
          setTab('plan');
        }}
      >
        道路
      </button>
      {drawing.length > 0 && (
        <button
          type="button"
          className="mobile-dock__btn mobile-dock__btn--accent"
          onClick={() => useStore.getState().finishDrawing()}
        >
          確定({drawing.length})
        </button>
      )}
      <span className="mobile-dock__sep" />
      <button
        type="button"
        className={`mobile-dock__btn ${mobileTab === 'plan' ? 'is-active' : ''}`}
        onClick={() => setTab('plan')}
      >
        平面
      </button>
      <button
        type="button"
        className={`mobile-dock__btn ${mobileTab === '3d' ? 'is-active' : ''}`}
        onClick={() => setTab('3d')}
      >
        3D
      </button>
      <button
        type="button"
        className={`mobile-dock__btn ${inspectorOpen ? 'is-active' : ''}`}
        onClick={toggleInspector}
      >
        設定
      </button>
    </nav>
  );
}
