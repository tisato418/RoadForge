import { useStore } from '../state/store';
import { PropPanel } from './Panel';

export function AngularLodPanel() {
  const lod = useStore((s) => s.project.angularLod!);

  const set = (patch: Parameters<ReturnType<typeof useStore.getState>['setAngularLod']>[0]) => {
    useStore.getState().setAngularLod(patch);
  };

  return (
    <PropPanel title="角度 LOD" meta={lod.enabled ? lod.originMode : 'off'} defaultOpen={false}>
      <p className="prop-empty">
        LOD 原点からの方位で 3D プレビューの詳細度を変えます。カメラ距離 LOD と合成されます。
      </p>
      <div className="prop-row prop-row--check">
        <span className="prop-row__control">
          <input
            type="checkbox"
            checked={lod.enabled}
            onChange={(e) => set({ enabled: e.target.checked })}
          />
        </span>
        <span className="prop-row__label">有効</span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">near 扇</span>
        <span className="prop-row__control">
          <select
            value={lod.originMode}
            disabled={!lod.enabled}
            onChange={(e) => set({ originMode: e.target.value as 'fixed' | 'camera' })}
          >
            <option value="fixed">主方向固定</option>
            <option value="camera">注視点に追従</option>
          </select>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">原点 X</span>
        <span className="prop-row__control">
          <input
            type="number"
            step={1}
            disabled={!lod.enabled}
            value={lod.originX}
            onChange={(e) => set({ originX: Number(e.target.value) })}
          />
          <span className="prop-field__label">m</span>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">原点 Z</span>
        <span className="prop-row__control">
          <input
            type="number"
            step={1}
            disabled={!lod.enabled}
            value={lod.originZ}
            onChange={(e) => set({ originZ: Number(e.target.value) })}
          />
          <span className="prop-field__label">m</span>
        </span>
      </div>
      <button
        type="button"
        className="btn-block"
        disabled={!lod.enabled}
        onClick={() => useStore.getState().setMode('pickLodOrigin')}
      >
        平面で原点を指定
      </button>
      {lod.originMode === 'fixed' && (
        <div className="prop-row">
          <span className="prop-row__label">主方向</span>
          <span className="prop-row__control">
            <input
              type="number"
              min={0}
              max={359}
              disabled={!lod.enabled}
              value={lod.centerDeg}
              onChange={(e) => set({ centerDeg: Number(e.target.value) })}
            />
            <span className="prop-field__label">°</span>
          </span>
        </div>
      )}
      <div className="prop-row">
        <span className="prop-row__label">near 開き</span>
        <span className="prop-row__control">
          <input
            type="number"
            min={20}
            max={360}
            disabled={!lod.enabled}
            value={lod.nearSpreadDeg}
            onChange={(e) => set({ nearSpreadDeg: Math.max(20, Number(e.target.value)) })}
          />
          <span className="prop-field__label">°</span>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">mid 開き</span>
        <span className="prop-row__control">
          <input
            type="number"
            min={30}
            max={360}
            disabled={!lod.enabled}
            value={lod.midSpreadDeg}
            onChange={(e) => set({
              midSpreadDeg: Math.max(lod.nearSpreadDeg + 10, Number(e.target.value)),
            })}
          />
          <span className="prop-field__label">°</span>
        </span>
      </div>
      <p className="prop-hint">
        near＝標線・電柱・建物フル / mid＝簡略 / それ以外＝舗装中心。平面ビューに扇形プレビュー表示。
      </p>
    </PropPanel>
  );
}
