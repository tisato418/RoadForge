import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRoadModel } from './roadBuilder';
import { emptyReferenceLayer } from './referenceLayer';
import { normalizeProject } from '../state/store';
import type { Project } from '../model/types';

const fixtureDir = join(import.meta.dirname, '../../test-fixtures');
const pngPath = join(fixtureDir, 'intersection-topdown.png');
const demoPath = join(fixtureDir, 'demo-trace.roadforge.json');

describe('reference trace demo', () => {
  it('テスト用交差点 PNG から参照レイヤーを構築できる', () => {
    const buf = readFileSync(pngPath);
    const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
    const layer = emptyReferenceLayer(dataUrl, 800, 600);
    expect(layer.corners).toHaveLength(4);
    expect(layer.imageDataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('デモプロジェクト（参照＋トレース道路）で 3D メッシュを生成できる', () => {
    const project = normalizeProject(JSON.parse(readFileSync(demoPath, 'utf8')) as Project);
    expect(project.reference?.enabled).toBe(true);
    expect(project.roads).toHaveLength(2);

    const { group, nodes } = buildRoadModel(project);
    expect(nodes.length).toBeGreaterThanOrEqual(1);
    const asphalt = group.children.find((c) => c.name === 'asphalt');
    expect(asphalt).toBeDefined();
  });
});
