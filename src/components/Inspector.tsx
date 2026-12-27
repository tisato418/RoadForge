import { useMemo } from 'react';
import { useStore } from '../state/store';
import { POLE_STYLES, getProfile } from '../model/presets';
import { profileTotalHalf, RoadSide } from '../model/types';
import { sampleRoad } from '../geometry/spline';
import { findIntersections, planIntersectionCorners } from '../geometry/roadBuilder';
import { PropPanel } from './Panel';
import { OsmImportPanel } from './OsmImportPanel';
import { ProceduralNetworkPanel } from './ProceduralNetworkPanel';
import { AngularLodPanel } from './AngularLodPanel';
import { SimpleInspector } from './SimpleInspector';

export function Inspector() {
  const project = useStore((s) => s.project);
  const uiSimple = useStore((s) => s.uiSimple);
  const selection = useStore((s) => s.selection);
  const road = project.roads.find((r) => r.id === selection.roadId) ?? null;
  const intersections = useMemo(() => findIntersections(
    project,
    new Map(project.roads
      .filter((candidate) => candidate.points.length >= 2)
      .map((candidate) => [candidate.id, sampleRoad(candidate.points, 1)])),
  ), [project]);
  const intersection = intersections.find((node) => node.id === selection.intersectionId) ?? null;
  const intersectionConfig = intersection
    ? project.intersections.find((candidate) => candidate.id === intersection.id) ?? null
    : null;
  const roadProfile = road ? getProfile(project, road.profileId) : null;

  const cornerHandles = useMemo(() => {
    if (!intersection || intersection.kind !== 'normal') return [];
    const sampled = new Map(
      project.roads
        .filter((candidate) => candidate.points.length >= 2)
        .map((candidate) => [candidate.id, sampleRoad(candidate.points, 1)]),
    );
    const nodes = findIntersections(project, sampled);
    const pavementSamples: { x: number; z: number; half: number; totalHalf: number; roadId: string }[] = [];
    for (const candidate of project.roads) {
      const ss = sampled.get(candidate.id);
      if (!ss) continue;
      const prof = getProfile(project, candidate.profileId);
      for (let i = 0; i < ss.length; i += 2) {
        pavementSamples.push({
          x: ss[i].pos.x,
          z: ss[i].pos.z,
          half: prof.laneCount * prof.laneWidth / 2 + prof.shoulderWidth,
          totalHalf: profileTotalHalf(prof),
          roadId: candidate.id,
        });
      }
    }
    return planIntersectionCorners(project, sampled, nodes, pavementSamples).handles
      .filter((handle) => handle.nodeId === intersection.id);
  }, [project, intersection]);

  return (
    <aside className="workspace-panel workspace-panel--props">
      <div className="panel-header">
        <span className="panel-header__title">プロパティ</span>
        <span className="panel-header__meta">N</span>
      </div>
      <div className="panel-body inspector">
        <OsmImportPanel defaultOpen={!uiSimple} compact={uiSimple} />
        {uiSimple ? (
          <SimpleInspector />
        ) : (
          <>
        <div className="inspector__head">
          <div className="inspector__head-title">ツールプロパティ</div>
          <div className="inspector__head-sub">道路・街路・書き出し設定</div>
          <button
            type="button"
            className="inspector__simple-toggle"
            onClick={() => useStore.getState().setUiSimple(true)}
          >
            かんたんモードへ
          </button>
        </div>

        <ProceduralNetworkPanel />
        <AngularLodPanel />

        <PropPanel title="参照画像" meta={project.reference ? '読込済' : '—'} defaultOpen>
          {!project.reference && (
            <>
              <p className="prop-empty">写真や線画を下敷きにして、パースに合わせながら道路をトレースできます。</p>
              <label className="btn-block btn-file">
                画像を読み込む…
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const dataUrl = reader.result as string;
                      const img = new Image();
                      img.onload = () => {
                        useStore.getState().setReferenceImage(dataUrl, img.width, img.height);
                        useStore.getState().setMode('calibrate');
                      };
                      img.src = dataUrl;
                    };
                    reader.readAsDataURL(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                className="btn-block"
                type="button"
                onClick={() => {
                  const img = new Image();
                  img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width;
                    canvas.height = img.height;
                    canvas.getContext('2d')!.drawImage(img, 0, 0);
                    const dataUrl = canvas.toDataURL('image/png');
                    useStore.getState().setReferenceImage(dataUrl, img.width, img.height);
                    useStore.getState().setMode('calibrate');
                  };
                  img.src = '/intersection-topdown.png';
                }}
              >
                試験用俯瞰交差点を読込
              </button>
            </>
          )}
          {project.reference && (
            <>
              <div className="prop-row prop-row--check">
                <span className="prop-row__control">
                  <input
                    type="checkbox"
                    checked={project.reference.enabled}
                    onChange={(e) => useStore.getState().setReferenceEnabled(e.target.checked)}
                  />
                </span>
                <span className="prop-row__label">表示</span>
              </div>
              <div className="prop-row">
                <span className="prop-row__label">不透明度</span>
                <span className="prop-row__control">
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={project.reference.opacity}
                    onChange={(e) => useStore.getState().setReferenceOpacity(Number(e.target.value))}
                  />
                  <span className="prop-field__label">{Math.round(project.reference.opacity * 100)}%</span>
                </span>
              </div>
              <div className="prop-row">
                <span className="prop-row__label">サイズ</span>
                <span className="prop-row__control prop-row__control--text">
                  {project.reference.imageWidth}×{project.reference.imageHeight}
                </span>
              </div>
              <button
                className="btn-block"
                onClick={() => useStore.getState().setMode('calibrate')}
              >
                パース合わせ (R)
              </button>
              <button
                className="btn-block"
                onClick={() => useStore.getState().resetReferenceCorners()}
              >
                四隅を矩形にリセット
              </button>
              <label className="btn-block btn-file">
                画像を差し替え…
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const dataUrl = reader.result as string;
                      const img = new Image();
                      img.onload = () => {
                        useStore.getState().setReferenceImage(dataUrl, img.width, img.height);
                        useStore.getState().setMode('calibrate');
                      };
                      img.src = dataUrl;
                    };
                    reader.readAsDataURL(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                className="btn-danger btn-block"
                onClick={() => {
                  if (confirm('参照画像を削除しますか？')) useStore.getState().clearReference();
                }}
              >
                参照画像を削除
              </button>
              <p className="prop-hint">
                1.「パース合わせ」で四隅をドラッグし、地面の矩形（交差点など）に合わせる<br />
                2. ツール「道路 (D)」で線画/写真に沿ってクリックしてトレース<br />
                3. 3Dプレビューで確認
              </p>
            </>
          )}
        </PropPanel>

        <PropPanel title="交差点" meta={intersection ? (intersection.kind === 'roundabout' ? 'ラウンドアバウト' : '通常') : '—'} defaultOpen>
          {!intersection && (
            <p className="prop-empty">平面ビューの赤い交差点ノードをクリックすると編集できます。</p>
          )}
          {intersection && (
            <>
              <div className="prop-row">
                <span className="prop-row__label">形式</span>
                <span className="prop-row__control">
                  <select
                    value={intersection.kind}
                    onChange={(e) => useStore.getState().setIntersection(
                      { id: intersection.id, x: intersection.center.x, z: intersection.center.z },
                      { kind: e.target.value as 'normal' | 'roundabout' },
                    )}
                  >
                    <option value="normal">通常交差点</option>
                    <option value="roundabout">ラウンドアバウト</option>
                  </select>
                </span>
              </div>
              {intersection.kind === 'roundabout' && (
                <>
                  <div className="prop-row">
                    <span className="prop-row__label">接続道路</span>
                    <span className="prop-row__control prop-row__control--text">
                      {intersection.roadIds.length} 本
                    </span>
                  </div>
                  <div className="prop-row">
                    <span className="prop-row__label">中央島半径</span>
                    <span className="prop-row__control">
                      <input
                        type="number"
                        min={1}
                        max={50}
                        step={0.5}
                        value={intersection.islandRadius}
                        onChange={(e) => useStore.getState().setIntersection(
                          { id: intersection.id, x: intersection.center.x, z: intersection.center.z },
                          { islandRadius: Number(e.target.value) },
                        )}
                      />
                      <span className="prop-field__label">m</span>
                    </span>
                  </div>
                  <div className="prop-row">
                    <span className="prop-row__label">環道幅</span>
                    <span className="prop-row__control">
                      <input
                        type="number"
                        min={2}
                        max={20}
                        step={0.5}
                        value={intersection.ringWidth}
                        onChange={(e) => useStore.getState().setIntersection(
                          { id: intersection.id, x: intersection.center.x, z: intersection.center.z },
                          { ringWidth: Number(e.target.value) },
                        )}
                      />
                      <span className="prop-field__label">m</span>
                    </span>
                  </div>
                  <p className="prop-hint">
                    平面ビューで緑/青の半径ハンドルをドラッグして中央島・環道幅を調整できます。
                  </p>
                </>
              )}
              {intersection.kind === 'normal' && (
                <>
                  <div className="prop-row prop-row--check">
                    <span className="prop-row__control">
                      <input
                        type="checkbox"
                        checked={intersectionConfig?.crosswalkEnabled !== false}
                        onChange={(e) => useStore.getState().setIntersection(
                          { id: intersection.id, x: intersection.center.x, z: intersection.center.z },
                          { crosswalkEnabled: e.target.checked },
                        )}
                      />
                    </span>
                    <span className="prop-row__label">横断歩道</span>
                  </div>
                  <div className="prop-row prop-row--check">
                    <span className="prop-row__control">
                      <input
                        type="checkbox"
                        checked={intersectionConfig?.stopLineEnabled !== false}
                        onChange={(e) => useStore.getState().setIntersection(
                          { id: intersection.id, x: intersection.center.x, z: intersection.center.z },
                          { stopLineEnabled: e.target.checked },
                        )}
                      />
                    </span>
                    <span className="prop-row__label">停止線</span>
                  </div>
                  <div className="prop-row">
                    <span className="prop-row__label">停止線距離</span>
                    <span className="prop-row__control">
                      <input
                        type="number"
                        min={1}
                        max={20}
                        step={0.5}
                        value={intersectionConfig?.stopLineOffsetM ?? 6.5}
                        onChange={(e) => useStore.getState().setIntersection(
                          { id: intersection.id, x: intersection.center.x, z: intersection.center.z },
                          { stopLineOffsetM: Number(e.target.value) },
                        )}
                      />
                      <span className="prop-field__label">m</span>
                    </span>
                  </div>
                </>
              )}
              {intersection.kind === 'normal' && cornerHandles.length > 0 && (
                <>
                  <div className="prop-subhead">角の外隅（Phase C）</div>
                  {cornerHandles.map((handle) => {
                    const ov = intersectionConfig?.cornerOverrides?.find((candidate) => candidate.key === handle.key);
                    const x = ov?.outerX ?? handle.x;
                    const z = ov?.outerZ ?? handle.z;
                    return (
                      <div key={handle.key} className="point-row">
                        <span className="idx" title={handle.key}>角</span>
                        <label>
                          X
                          <input
                            type="number"
                            step={0.1}
                            value={Number(x.toFixed(2))}
                            onChange={(e) => useStore.getState().setCornerOverride(
                              intersection.id,
                              handle.key,
                              Number(e.target.value),
                              z,
                              { x: intersection.center.x, z: intersection.center.z },
                            )}
                          />
                        </label>
                        <label>
                          Z
                          <input
                            type="number"
                            step={0.1}
                            value={Number(z.toFixed(2))}
                            onChange={(e) => useStore.getState().setCornerOverride(
                              intersection.id,
                              handle.key,
                              x,
                              Number(e.target.value),
                              { x: intersection.center.x, z: intersection.center.z },
                            )}
                          />
                        </label>
                        {ov && (
                          <button
                            className="btn-danger btn-small"
                            title="オーバーライドを解除"
                            onClick={() => useStore.getState().clearCornerOverride(intersection.id, handle.key)}
                          >×</button>
                        )}
                      </div>
                    );
                  })}
                  <p className="prop-hint">平面ビューで黄色い角ハンドルをドラッグしても調整できます。</p>
                </>
              )}
            </>
          )}
        </PropPanel>

        <PropPanel title="道路" meta={road ? road.name : '—'} defaultOpen={!intersection}>
          {!road && !intersection && (
            <p className="prop-empty">平面ビューで道路をクリックすると、ここで編集できます。</p>
          )}
          {road && (
            <>
              <div className="prop-row">
                <span className="prop-row__label">名前</span>
                <span className="prop-row__control">
                  <input
                    value={road.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      useStore.setState((s) => {
                        const p = structuredClone(s.project);
                        const r = p.roads.find((r) => r.id === road.id);
                        if (r) r.name = name;
                        return { project: p };
                      });
                    }}
                    onBlur={() => useStore.getState().commit()}
                  />
                </span>
              </div>
              <div className="prop-row">
                <span className="prop-row__label">断面</span>
                <span className="prop-row__control">
                  <select
                    value={road.profileId}
                    onChange={(e) => useStore.getState().setRoadProfile(road.id, e.target.value)}
                  >
                    {project.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </span>
              </div>
              <div className="prop-subhead">制御点（{road.points.length}）</div>
              {road.points.map((pt, i) => (
                <div
                  key={i}
                  className={`point-row ${selection.pointIndex === i ? 'active' : ''}`}
                  onClick={() => useStore.getState().select(road.id, i)}
                >
                  <span className="idx">{i}</span>
                  {(['x', 'z', 'elev'] as const).map((axis) => (
                    <label key={axis}>
                      {axis === 'elev' ? '高さ' : axis.toUpperCase()}
                      <input
                        type="number"
                        step={axis === 'elev' ? 0.5 : 1}
                        value={pt[axis]}
                        onChange={(e) =>
                          useStore.getState().setPoint(road.id, i, { [axis]: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                  <button
                    className="btn-danger btn-small"
                    title="この点を削除"
                    onClick={(e) => { e.stopPropagation(); useStore.getState().deletePoint(road.id, i); }}
                  >×</button>
                </div>
              ))}
              <p className="prop-hint">高さは標高 (m)。坂道は制御点ごとに変更してください。</p>
              <div className="prop-subhead">道路編集</div>
              <div className="prop-row">
                <span className="prop-row__control prop-row__control--wrap">
                  <button
                    type="button"
                    className="btn-chip"
                    disabled={selection.pointIndex == null || selection.pointIndex <= 0 || selection.pointIndex >= road.points.length - 1}
                    onClick={() => {
                      if (selection.pointIndex != null) {
                        useStore.getState().splitRoad(road.id, selection.pointIndex);
                      }
                    }}
                  >
                    選択点で分割
                  </button>
                  {project.roads.length >= 2 && (
                    <button
                      type="button"
                      className="btn-chip"
                      onClick={() => {
                        const others = project.roads.filter((r) => r.id !== road.id);
                        const target = others[0];
                        if (target) useStore.getState().mergeRoads(road.id, target.id);
                      }}
                    >
                      先頭道路と結合
                    </button>
                  )}
                </span>
              </div>
              <div className="prop-subhead">区間オーバーライド</div>
              {(road.sectionOverrides ?? []).map((sec, si) => (
                <div key={si} className="point-row">
                  <span className="idx">{si}</span>
                  <label>
                    始
                    <input
                      type="number"
                      step={1}
                      value={sec.startDist}
                      onChange={(e) => useStore.getState().updateSectionOverride(road.id, si, { startDist: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    終
                    <input
                      type="number"
                      step={1}
                      value={sec.endDist}
                      onChange={(e) => useStore.getState().updateSectionOverride(road.id, si, { endDist: Number(e.target.value) })}
                    />
                  </label>
                  <button className="btn-danger btn-small" onClick={() => useStore.getState().removeSectionOverride(road.id, si)}>×</button>
                </div>
              ))}
              <button
                type="button"
                className="btn-block"
                onClick={() => {
                  const ss = sampleRoad(road.points, 2);
                  const total = ss.length ? ss[ss.length - 1].dist : 50;
                  useStore.getState().addSectionOverride(road.id, {
                    startDist: 0,
                    endDist: Math.min(30, total),
                    profileId: road.profileId,
                  });
                }}
              >
                区間を追加
              </button>
              {roadProfile && roadProfile.sidewalkWidth > 0 && (
                <>
                  <div className="prop-subhead">歩道外縁ライン</div>
                  {(['left', 'right'] as RoadSide[]).map((side) => {
                    const ov = road.edgeOverrides?.find((candidate) => candidate.side === side);
                    const width = ov?.sidewalkWidth ?? roadProfile.sidewalkWidth;
                    return (
                      <div key={side} className="prop-row">
                        <span className="prop-row__label">{side === 'left' ? '左歩道幅' : '右歩道幅'}</span>
                        <span className="prop-row__control">
                          <input
                            type="number"
                            min={0.5}
                            max={10}
                            step={0.1}
                            value={width}
                            onChange={(e) => useStore.getState().setEdgeWidthOverride(
                              road.id,
                              side,
                              Number(e.target.value),
                            )}
                          />
                          <span className="prop-field__label">m</span>
                          {ov?.sidewalkWidth != null && (
                            <button
                              className="btn-small"
                              onClick={() => useStore.getState().setEdgeWidthOverride(road.id, side, undefined)}
                            >
                              リセット
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                  <p className="prop-hint">
                    道路選択時、平面ビューに表示される破線が歩道外縁です。ハンドルをドラッグして形状を調整できます。
                  </p>
                </>
              )}
              <button className="btn-danger btn-block" onClick={() => useStore.getState().deleteRoad(road.id)}>
                道路を削除
              </button>
            </>
          )}
        </PropPanel>

        <PropPanel title="電柱">
          <div className="prop-row prop-row--check">
            <span className="prop-row__control">
              <input
                type="checkbox"
                checked={project.poles.enabled}
                onChange={(e) => useStore.getState().setPoles({ enabled: e.target.checked })}
              />
            </span>
            <span className="prop-row__label">配置する</span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">スタイル</span>
            <span className="prop-row__control">
              <select
                value={project.poles.styleId}
                onChange={(e) => useStore.getState().setPoles({ styleId: e.target.value })}
                disabled={!project.poles.enabled}
              >
                {POLE_STYLES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">間隔</span>
            <span className="prop-row__control">
              <input
                type="number" min={10} max={100} step={5}
                value={project.poles.interval}
                disabled={!project.poles.enabled}
                onChange={(e) => useStore.getState().setPoles({ interval: Math.max(5, Number(e.target.value)) })}
              />
              <span className="prop-field__label">m</span>
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">配置側</span>
            <span className="prop-row__control">
              <select
                value={project.poles.side}
                disabled={!project.poles.enabled}
                onChange={(e) => useStore.getState().setPoles({ side: e.target.value as 'left' | 'right' | 'both' })}
              >
                <option value="left">左（進行方向）</option>
                <option value="right">右</option>
                <option value="both">両側</option>
              </select>
            </span>
          </div>
          <p className="prop-hint">
            電力会社別の特徴（腕金・変圧器など）を簡略化した下絵向けモデルです。
          </p>
        </PropPanel>

        <PropPanel title="建物（遠景）">
          <div className="prop-row prop-row--check">
            <span className="prop-row__control">
              <input
                type="checkbox"
                checked={project.buildings.enabled}
                onChange={(e) => useStore.getState().setBuildings({ enabled: e.target.checked })}
              />
            </span>
            <span className="prop-row__label">生成する</span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">セットバック</span>
            <span className="prop-row__control">
              <input
                type="number" min={0} max={20} step={0.5}
                value={project.buildings.setback}
                disabled={!project.buildings.enabled}
                onChange={(e) => useStore.getState().setBuildings({ setback: Math.max(0, Number(e.target.value)) })}
              />
              <span className="prop-field__label">m</span>
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">建物間隔</span>
            <span className="prop-row__control">
              <input
                type="number" min={0} max={30} step={1}
                value={project.buildings.gap}
                disabled={!project.buildings.enabled}
                onChange={(e) => useStore.getState().setBuildings({ gap: Math.max(0, Number(e.target.value)) })}
              />
              <span className="prop-field__label">m</span>
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">最大階数</span>
            <span className="prop-row__control">
              <input
                type="number" min={1} max={30} step={1}
                value={project.buildings.maxFloors}
                disabled={!project.buildings.enabled}
                onChange={(e) => useStore.getState().setBuildings({ maxFloors: Math.max(1, Math.round(Number(e.target.value))) })}
              />
            </span>
          </div>
          <div className="prop-row">
            <span className="prop-row__label">シード</span>
            <span className="prop-row__control">
              <input
                type="number" step={1}
                value={project.buildings.seed}
                disabled={!project.buildings.enabled}
                onChange={(e) => useStore.getState().setBuildings({ seed: Math.round(Number(e.target.value)) })}
              />
            </span>
          </div>
          <button
            className="btn-block"
            disabled={!project.buildings.enabled}
            onClick={() => useStore.getState().setBuildings({ seed: Math.floor(Math.random() * 100000) })}
          >
            街並みを振り直す
          </button>
          <p className="prop-hint">
            画風は 3D プレビューの設定に追従します。
          </p>
        </PropPanel>

        <PropPanel title="カメラ" meta={project.cameras.length ? `${project.cameras.length}` : undefined}>
          {project.cameras.length === 0 && (
            <p className="prop-empty">3D プレビュー下部の「カメラ保存」で視点を記録できます。</p>
          )}
          {project.cameras.map((c) => (
            <div className="camera-row" key={c.id}>
              {c.thumbnailDataUrl && (
                <img src={c.thumbnailDataUrl} alt="" width={48} height={36} style={{ objectFit: 'cover', borderRadius: 4 }} />
              )}
              <span>{c.name} · {c.focalLength}mm</span>
              <button className="btn-danger btn-small" onClick={() => useStore.getState().deleteCamera(c.id)}>×</button>
            </div>
          ))}
        </PropPanel>
          </>
        )}
      </div>
    </aside>
  );
}

