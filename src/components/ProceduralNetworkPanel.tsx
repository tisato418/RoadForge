import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { PropPanel } from './Panel';

export function ProceduralNetworkPanel() {
  const project = useStore((s) => s.project);
  const radialGenCenter = useStore((s) => s.radialGenCenter);
  const [kind, setKind] = useState<'grid' | 'radial'>('grid');
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const [profileId, setProfileId] = useState('urban2');
  const [cols, setCols] = useState('5');
  const [rows, setRows] = useState('5');
  const [spacing, setSpacing] = useState('40');
  const [arms, setArms] = useState('8');
  const [rings, setRings] = useState('2');
  const [radius, setRadius] = useState('120');
  const [sectorCenterDeg, setSectorCenterDeg] = useState('90');
  const [sectorSpreadDeg, setSectorSpreadDeg] = useState('180');
  const [sectorEnabled, setSectorEnabled] = useState(false);
  const [centerX, setCenterX] = useState('0');
  const [centerZ, setCenterZ] = useState('0');

  useEffect(() => {
    setCenterX(radialGenCenter.x.toFixed(1));
    setCenterZ(radialGenCenter.z.toFixed(1));
  }, [radialGenCenter.x, radialGenCenter.z]);

  useEffect(() => {
    const st = useStore.getState();
    if (kind === 'radial') {
      st.setRadialGenPreview({
        radius: Number(radius) || 120,
        sectorCenterDeg: sectorEnabled ? Number(sectorCenterDeg) : 0,
        sectorSpreadDeg: sectorEnabled ? Number(sectorSpreadDeg) : 360,
      });
    } else {
      st.setRadialGenPreview(null);
    }
    return () => {
      useStore.getState().setRadialGenPreview(null);
    };
  }, [kind, radius, sectorCenterDeg, sectorSpreadDeg, sectorEnabled]);

  const syncCenterFromInputs = () => {
    useStore.getState().setRadialGenCenter(Number(centerX) || 0, Number(centerZ) || 0);
  };

  const pickCenterOnPlan = () => {
    useStore.getState().setMode('pickRadialCenter');
  };

  const run = () => {
    const spacingN = Number(spacing);
    if (mode === 'replace' && project.roads.length > 0) {
      if (!confirm('既存道路を置き換えて道路網を生成します。よろしいですか？')) return;
    }
    const st = useStore.getState();
    if (kind === 'grid') {
      st.generateGridNetwork({
        centerX: 0,
        centerZ: 0,
        cols: Math.max(2, Number(cols)),
        rows: Math.max(2, Number(rows)),
        spacingX: spacingN,
        spacingZ: spacingN,
        profileId,
      }, mode === 'replace' ? 'replace' : 'append');
    } else {
      const cx = Number(centerX) || st.radialGenCenter.x;
      const cz = Number(centerZ) || st.radialGenCenter.z;
      st.setRadialGenCenter(cx, cz);
      st.generateRadialNetwork({
        centerX: cx,
        centerZ: cz,
        arms: Math.max(3, Number(arms)),
        rings: Math.max(1, Number(rings)),
        radius: Number(radius),
        profileId,
        sectorCenterDeg: sectorEnabled ? Number(sectorCenterDeg) : 0,
        sectorSpreadDeg: sectorEnabled ? Number(sectorSpreadDeg) : 360,
      }, mode === 'replace' ? 'replace' : 'append');
    }
  };

  return (
    <PropPanel title="道路網生成" meta={kind === 'grid' ? '格子' : '放射'} defaultOpen={false}>
      <p className="prop-empty">グリッドまたは放射状の道路網をワンクリック生成し、手動で崩して使えます。</p>
      <div className="prop-row">
        <span className="prop-row__label">形式</span>
        <span className="prop-row__control">
          <select value={kind} onChange={(e) => setKind(e.target.value as 'grid' | 'radial')}>
            <option value="grid">格子状</option>
            <option value="radial">放射＋環状</option>
          </select>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">断面</span>
        <span className="prop-row__control">
          <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {project.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">既存</span>
        <span className="prop-row__control">
          <select value={mode} onChange={(e) => setMode(e.target.value as 'replace' | 'append')}>
            <option value="replace">置き換え</option>
            <option value="append">追加</option>
          </select>
        </span>
      </div>
      {kind === 'grid' ? (
        <>
          <div className="prop-row">
            <span className="prop-row__label">列×行</span>
            <span className="prop-row__control">
              <input type="number" min={2} max={20} value={cols} onChange={(e) => setCols(e.target.value)} />
              <span>×</span>
              <input type="number" min={2} max={20} value={rows} onChange={(e) => setRows(e.target.value)} />
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">間隔</span>
            <span className="prop-row__control">
              <input type="number" min={10} max={200} value={spacing} onChange={(e) => setSpacing(e.target.value)} />
              <span className="prop-field__label">m</span>
            </span>
          </div>
        </>
      ) : (
        <>
          <div className="prop-row">
            <span className="prop-row__label">中心 X</span>
            <span className="prop-row__control">
              <input
                type="number"
                step={1}
                value={centerX}
                onChange={(e) => setCenterX(e.target.value)}
                onBlur={syncCenterFromInputs}
              />
              <span className="prop-field__label">m</span>
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">中心 Z</span>
            <span className="prop-row__control">
              <input
                type="number"
                step={1}
                value={centerZ}
                onChange={(e) => setCenterZ(e.target.value)}
                onBlur={syncCenterFromInputs}
              />
              <span className="prop-field__label">m</span>
            </span>
          </div>
          <button type="button" className="btn-block" onClick={pickCenterOnPlan}>
            平面で中心を指定
          </button>
          <div className="prop-row prop-row--check">
            <span className="prop-row__control">
              <input
                type="checkbox"
                checked={sectorEnabled}
                onChange={(e) => setSectorEnabled(e.target.checked)}
              />
            </span>
            <span className="prop-row__label">扇形に限定</span>
          </div>
          {sectorEnabled && (
            <>
              <div className="prop-row">
                <span className="prop-row__label">主方向</span>
                <span className="prop-row__control">
                  <input
                    type="number"
                    min={0}
                    max={359}
                    value={sectorCenterDeg}
                    onChange={(e) => setSectorCenterDeg(e.target.value)}
                  />
                  <span className="prop-field__label">°（0=東）</span>
                </span>
              </div>
              <div className="prop-row">
                <span className="prop-row__label">開き</span>
                <span className="prop-row__control">
                  <input
                    type="number"
                    min={30}
                    max={360}
                    value={sectorSpreadDeg}
                    onChange={(e) => setSectorSpreadDeg(e.target.value)}
                  />
                  <span className="prop-field__label">°</span>
                </span>
              </div>
              <p className="prop-hint">平面ビューに扇形プレビューが表示されます。海・山側を空ける片側開発向けです。</p>
            </>
          )}
          <div className="prop-row">
            <span className="prop-row__label">放射本数</span>
            <span className="prop-row__control">
              <input type="number" min={3} max={24} value={arms} onChange={(e) => setArms(e.target.value)} />
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">環数</span>
            <span className="prop-row__control">
              <input type="number" min={1} max={6} value={rings} onChange={(e) => setRings(e.target.value)} />
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">半径</span>
            <span className="prop-row__control">
              <input type="number" min={30} max={500} value={radius} onChange={(e) => setRadius(e.target.value)} />
              <span className="prop-field__label">m</span>
            </span>
          </div>
        </>
      )}
      <button type="button" className="btn-block btn-primary" onClick={run}>道路網を生成</button>
    </PropPanel>
  );
}
