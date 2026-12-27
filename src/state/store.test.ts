import { beforeEach, describe, expect, it } from 'vitest';
import { defaultProject } from '../model/presets';
import { normalizeProject, useStore } from './store';

describe('project store', () => {
  beforeEach(() => {
    const project = defaultProject();
    project.intersections = [];
    project.roads = [{
      id: 'road',
      name: 'road',
      profileId: 'urban2',
      points: [
        { x: 0, z: 0, elev: 0 },
        { x: 10, z: 0, elev: 2 },
      ],
    }];
    useStore.setState({
      project,
      selection: { roadId: null, pointIndex: null, intersectionId: null, edgeSide: null, edgePointIndex: null, cornerKey: null, refCornerIndex: null },
      history: [JSON.stringify(project)],
      historyIndex: 0,
    });
  });

  it('旧Project JSONに交差点設定を補完する', () => {
    const legacy = defaultProject() as Partial<ReturnType<typeof defaultProject>>;
    delete legacy.intersections;
    const normalized = normalizeProject(legacy as ReturnType<typeof defaultProject>);
    expect(normalized.intersections).toEqual([]);
  });

  it('制御点挿入をUndo/Redoできる', () => {
    useStore.getState().insertPoint('road', 0, { x: 5, z: 0, elev: 1 });
    expect(useStore.getState().project.roads[0].points).toHaveLength(3);
    expect(useStore.getState().selection.pointIndex).toBe(1);

    useStore.getState().undo();
    expect(useStore.getState().project.roads[0].points).toHaveLength(2);

    useStore.getState().redo();
    expect(useStore.getState().project.roads[0].points[1]).toEqual({ x: 5, z: 0, elev: 1 });
  });

  it('交差点設定の追加と編集を履歴に積む', () => {
    const node = { id: 'intersection-a', x: 2, z: 3 };
    useStore.getState().setIntersection(node, {
      kind: 'roundabout',
      islandRadius: 7,
      ringWidth: 4,
    });
    expect(useStore.getState().project.intersections[0]).toMatchObject({
      ...node,
      kind: 'roundabout',
      islandRadius: 7,
      ringWidth: 4,
    });

    useStore.getState().undo();
    expect(useStore.getState().project.intersections).toEqual([]);
  });
});
