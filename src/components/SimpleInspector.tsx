import { useStore } from '../state/store';
import { exportGLB, exportProjectJSON } from '../export/exporters';

/** かんたんモード用：最小限の設定と書き出し */
export function SimpleInspector() {
  const project = useStore((s) => s.project);
  const mode = useStore((s) => s.mode);
  const drawing = useStore((s) => s.drawing);
  const drawProfileId = useStore((s) => s.drawProfileId);
  const roads = project.roads.length;

  return (
    <div className="simple-inspector">
      <p className="simple-inspector__lead">
        OSM から取り込むか、タップで道路を描き、3D で確認して glTF を書き出せます。
      </p>
      <ol className="simple-inspector__steps">
        <li className={roads > 0 ? 'is-done' : ''}>上の「OSM 道路 import」で地図から取得</li>
        <li className={mode === 'draw' || drawing.length > 0 ? 'is-active' : roads > 0 ? 'is-done' : ''}>
          または「道路」→ 平面でタップ
        </li>
        <li className={roads > 0 ? 'is-active' : ''}>「3D」で見た目を確認</li>
        <li>「glTF で書き出し」</li>
      </ol>

      {mode === 'draw' && (
        <div className="prop-row">
          <span className="prop-row__label">幅</span>
          <span className="prop-row__control simple-profile-picks">
            {[
              { id: 'alley', label: '細' },
              { id: 'urban2', label: '市街' },
              { id: 'arterial4', label: '幹線' },
            ].map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`simple-chip ${drawProfileId === id ? 'is-on' : ''}`}
                onClick={() => useStore.getState().setDrawProfileId(id)}
              >
                {label}
              </button>
            ))}
          </span>
        </div>
      )}

      <div className="simple-inspector__actions">
        <button type="button" className="btn-block btn-primary" onClick={() => exportGLB(project)}>
          glTF で書き出し
        </button>
        <button type="button" className="btn-block" onClick={() => exportProjectJSON(project)}>
          プロジェクト保存
        </button>
      </div>

      <button
        type="button"
        className="btn-block simple-inspector__pro-link"
        onClick={() => useStore.getState().setUiSimple(false)}
      >
        詳細設定（OSM・LOD・電柱…）
      </button>
    </div>
  );
}
