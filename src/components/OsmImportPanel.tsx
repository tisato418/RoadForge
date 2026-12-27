import { useState } from 'react';
import { useStore } from '../state/store';
import { PropPanel } from './Panel';

const PRESETS = [
  { label: '東京駅', lat: 35.681236, lon: 139.767125 },
  { label: '渋谷', lat: 35.658034, lon: 139.701636 },
  { label: '京都駅', lat: 34.985849, lon: 135.758766 },
  { label: '大阪・梅田', lat: 34.705, lon: 135.498 },
] as const;

interface OsmImportPanelProps {
  defaultOpen?: boolean;
  /** かんたんモード向け：説明を短く */
  compact?: boolean;
}

export function OsmImportPanel({ defaultOpen = true, compact = false }: OsmImportPanelProps) {
  const project = useStore((s) => s.project);
  const osm = project.meta.osm;

  const [lat, setLat] = useState(() => String(osm?.centerLat ?? PRESETS[0].lat));
  const [lon, setLon] = useState(() => String(osm?.centerLon ?? PRESETS[0].lon));
  const [sizeM, setSizeM] = useState(() => String(osm?.sizeM ?? 1000));
  const [mode, setMode] = useState<'replace' | 'merge'>('replace');
  const [followTerrain, setFollowTerrain] = useState(true);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const runImport = async () => {
    const centerLat = Number(lat);
    const centerLon = Number(lon);
    const size = Number(sizeM);
    if (!Number.isFinite(centerLat) || !Number.isFinite(centerLon)) {
      setMessage('緯度・経度を正しく入力してください。');
      return;
    }
    if (!Number.isFinite(size) || size < 100 || size > 3000) {
      setMessage('範囲は 100〜3000 m の間で指定してください。');
      return;
    }
    if (mode === 'replace' && project.roads.length > 0) {
      const ok = confirm('既存の道路を削除して OSM から取り込みます。よろしいですか？');
      if (!ok) return;
    }

    setLoading(true);
    setMessage(null);
    try {
      const result = await useStore.getState().importOsm({
        centerLat,
        centerLon,
        sizeM: size,
        mode,
        followTerrain,
      });
      const terrainNote = followTerrain ? ' 地形追従あり。' : '';
      setMessage(`${result.wayCount} 本の道路を取り込みました（${result.skippedCount} 本スキップ）。${terrainNote}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'OSM import に失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PropPanel title="OSM 道路 import" meta={osm ? `${osm.wayCount}本` : '—'} defaultOpen={defaultOpen}>
      {!compact && (
        <p className="prop-empty">
          OpenStreetMap から指定範囲の道路網を自動生成します。手描きトレースは不要です。
        </p>
      )}

      <div className="prop-row">
        <span className="prop-row__label">クイック</span>
        <span className="prop-row__control prop-row__control--wrap">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn-chip"
              disabled={loading}
              onClick={() => {
                setLat(String(p.lat));
                setLon(String(p.lon));
              }}
            >
              {p.label}
            </button>
          ))}
        </span>
      </div>

      <div className="prop-row">
        <span className="prop-row__label">緯度</span>
        <span className="prop-row__control">
          <input
            type="number"
            step={0.000001}
            value={lat}
            disabled={loading}
            onChange={(e) => setLat(e.target.value)}
          />
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">経度</span>
        <span className="prop-row__control">
          <input
            type="number"
            step={0.000001}
            value={lon}
            disabled={loading}
            onChange={(e) => setLon(e.target.value)}
          />
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">範囲</span>
        <span className="prop-row__control">
          <select value={sizeM} disabled={loading} onChange={(e) => setSizeM(e.target.value)}>
            <option value="500">500 m 四方</option>
            <option value="1000">1 km 四方</option>
            <option value="2000">2 km 四方</option>
          </select>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">地形追従</span>
        <span className="prop-row__control">
          <label className="prop-check">
            <input
              type="checkbox"
              checked={followTerrain}
              disabled={loading}
              onChange={(e) => setFollowTerrain(e.target.checked)}
            />
            Open-Meteo 標高 DEM にスナップ
          </label>
        </span>
      </div>
      <div className="prop-row">
        <span className="prop-row__label">既存道路</span>
        <span className="prop-row__control">
          <select value={mode} disabled={loading} onChange={(e) => setMode(e.target.value as 'replace' | 'merge')}>
            <option value="replace">置き換え</option>
            <option value="merge">追加</option>
          </select>
        </span>
      </div>

      <button
        type="button"
        className="btn-block btn-primary"
        disabled={loading}
        onClick={() => { void runImport(); }}
      >
        {loading ? '取得中…' : 'OSM から道路を取り込む'}
      </button>

      {project.meta.terrain?.enabled && (
        <button
          type="button"
          className="btn-block"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void useStore.getState().resnapRoadsToTerrain()
              .then(() => setMessage('道路を地形に再スナップしました。'))
              .catch((err) => setMessage(err instanceof Error ? err.message : '再スナップに失敗しました。'))
              .finally(() => setLoading(false));
          }}
        >
          道路を地形に再スナップ
        </button>
      )}

      {message && <p className="prop-hint prop-hint--status">{message}</p>}

      {osm && (
        <p className="prop-hint">
          最終 import: {osm.wayCount} 本 · {osm.sizeM} m 四方<br />
          中心 {osm.centerLat.toFixed(5)}, {osm.centerLon.toFixed(5)}
        </p>
      )}

      <p className="prop-hint prop-osm-attrib">
        ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>
        {' '}contributors (ODbL)
      </p>
    </PropPanel>
  );
}
