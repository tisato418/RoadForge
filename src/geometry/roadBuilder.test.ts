import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildRoadModel, findIntersections, planIntersectionCorners, planRoundaboutConnections } from './roadBuilder';
import { resolveBuildOptions } from './lodConfig';
import { sampleRoad } from './spline';
import { defaultProject } from '../model/presets';

describe('buildRoadModel', () => {
  it('サンプルプロジェクトから道路メッシュ一式を生成できる', () => {
    const project = defaultProject();
    const { group, nodes } = buildRoadModel(project);

    const names = group.children.map((c) => c.name);
    expect(names).toContain('asphalt');
    expect(names).toContain('sidewalk');
    expect(names).toContain('curb');
    expect(names).toContain('markingWhite');

    // 2本のサンプル道路は交差しているので交差点が検出される
    expect(nodes.length).toBeGreaterThanOrEqual(1);

    // 電柱グループ（InstancedMesh）
    const poles = group.children.find((c) => c.name.startsWith('poles_'));
    expect(poles).toBeDefined();
    expect(poles!.name).toBe('poles_tepco');
    const instanced = poles!.children.filter((c) => (c as THREE.InstancedMesh).isInstancedMesh);
    expect(instanced.length).toBeGreaterThan(0);
    expect((instanced[0] as THREE.InstancedMesh).count).toBeGreaterThan(0);
  });

  it('Edit LOD では標示と建物を省略する', () => {
    const project = defaultProject();
    const { group: full } = buildRoadModel(project, resolveBuildOptions('near'));
    const { group: edit } = buildRoadModel(project, resolveBuildOptions('edit'));
    expect(full.children.find((c) => c.name === 'markingWhite')).toBeDefined();
    expect(edit.children.find((c) => c.name === 'markingWhite')).toBeUndefined();
    expect(full.children.find((c) => c.name === 'buildings')).toBeDefined();
    expect(edit.children.find((c) => c.name === 'buildings')).toBeUndefined();
  });

  it('電柱スタイルの切替が反映される', () => {
    const project = defaultProject();
    project.poles.styleId = 'kepco';
    const { group } = buildRoadModel(project);
    const poles = group.children.find((c) => c.name.startsWith('poles_'));
    expect(poles!.name).toBe('poles_kepco');
  });

  it('メッシュのジオメトリが有効（NaN なし・面あり）', () => {
    const project = defaultProject();
    const { group } = buildRoadModel(project);
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      expect(pos.count).toBeGreaterThan(0);
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
    });
  });

  it('坂道の標高がメッシュに反映される', () => {
    const project = defaultProject();
    project.roads = [{
      id: 'r1', name: 'slope', profileId: 'urban2',
      points: [
        { x: 0, z: 0, elev: 0 },
        { x: 50, z: 0, elev: 5 },
      ],
    }];
    const { group } = buildRoadModel(project);
    const asphalt = group.children.find((c) => c.name === 'asphalt') as THREE.Mesh;
    const pos = asphalt.geometry.getAttribute('position');
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) maxY = Math.max(maxY, pos.getY(i));
    expect(maxY).toBeGreaterThan(4);
  });

  it('交差点の角まで歩道が残る（丸ごと消えない）', () => {
    const project = defaultProject();
    project.intersections = [];
    // urban2（歩道つき）同士の十字路
    project.roads = [
      {
        id: 'a', name: 'a', profileId: 'urban2',
        points: [{ x: -60, z: 0, elev: 0 }, { x: 60, z: 0, elev: 0 }],
      },
      {
        id: 'b', name: 'b', profileId: 'urban2',
        points: [{ x: 0, z: -60, elev: 0 }, { x: 0, z: 60, elev: 0 }],
      },
    ];
    const { group, nodes } = buildRoadModel(project);
    expect(nodes.length).toBe(1);
    const node = nodes[0];
    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');
    // 交差点の角のすぐ近く（円+1m 以内）まで歩道の頂点が存在すること
    // （修正前は中心線基準のカットで円+数 m にわたり歩道が丸ごと消えていた）
    let cornerVerts = 0;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - node.center.x, pos.getZ(i) - node.center.z);
      if (d < node.radius + 1.0) cornerVerts++;
    }
    expect(cornerVerts).toBeGreaterThan(0);
    const quadrants = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - node.center.x;
      const dz = pos.getZ(i) - node.center.z;
      if (Math.abs(dx) > 3.5 && Math.abs(dz) > 3.5 && Math.hypot(dx, dz) < node.radius + 3) {
        quadrants.add(`${Math.sign(dx)},${Math.sign(dz)}`);
      }
    }
    expect(quadrants.size).toBe(4);
    // ただし相手道路の車道上（交差点中心付近）には歩道がないこと
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i) - node.center.x, pos.getZ(i) - node.center.z);
      expect(d).toBeGreaterThan(3.0);
    }
    // 角パッチが直線エッジで、歩道外縁同士の交点 (±6.15, ±6.15) にぴったり届くこと
    // （urban2 の全体半幅 = 3.5 + 0.15 + 2.5 = 6.15）
    const outerCorners = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(Math.abs(x) - 6.15) < 1e-3 && Math.abs(Math.abs(z) - 6.15) < 1e-3) {
        outerCorners.add(`${Math.sign(x)},${Math.sign(z)}`);
      }
    }
    expect(outerCorners.size).toBe(4);
  });

  it('交差点の歩道は角パッチと帯が段差なく同一高さで繋がる', () => {
    const project = defaultProject();
    project.intersections = [];
    project.roads = [
      {
        id: 'a', name: 'a', profileId: 'urban2',
        points: [{ x: -60, z: 0, elev: 0 }, { x: 60, z: 0, elev: 0 }],
      },
      {
        id: 'b', name: 'b', profileId: 'urban2',
        points: [{ x: 0, z: -60, elev: 0 }, { x: 0, z: 60, elev: 0 }],
      },
    ];
    const { group } = buildRoadModel(project);
    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');

    // 歩道の上面（壁の下端 y=0 を除く）はすべて縁石高 0.15m ちょうど。
    // 修正前は角パッチだけ +4mm 浮いていて段差が見えていた
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0.01) expect(y).toBeCloseTo(0.15, 3);
    }

    // 帯の切断端が角パッチの縁の直線 (|x| = 6.15) にぴったり乗ること。
    // 道路 a の歩道帯（z 方向オフセット 3.5〜6.15）の端の内外両隅が存在する
    const onBoundary = { inner: 0, outer: 0 };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(Math.abs(x) - 6.15) > 1e-3) continue;
      if (Math.abs(Math.abs(z) - 3.65) < 1e-3) onBoundary.inner++;
      if (Math.abs(Math.abs(z) - 6.15) < 1e-3) onBoundary.outer++;
    }
    expect(onBoundary.inner).toBeGreaterThanOrEqual(4);
    expect(onBoundary.outer).toBeGreaterThanOrEqual(4);
  });

  it('T字路でも歩道が段差なく張られ、突き当たりの反対側の歩道は連続する', () => {
    const project = defaultProject();
    project.intersections = [];
    project.roads = [
      {
        id: 'main', name: 'main', profileId: 'urban2',
        points: [{ x: -60, z: 0, elev: 0 }, { x: 60, z: 0, elev: 0 }],
      },
      {
        id: 'stub', name: 'stub', profileId: 'urban2',
        points: [{ x: 0, z: 60, elev: 0 }, { x: 0, z: 1, elev: 0 }],
      },
    ];
    const { group, nodes } = buildRoadModel(project);
    expect(nodes.length).toBe(1);
    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');

    // 上面はすべて縁石高で揃う（角パッチの浮きがない）
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0.01) expect(y).toBeCloseTo(0.15, 3);
    }
    // 突き当たり側（z > 0）の 2 つの角に歩道がある
    let corners = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(Math.abs(x) - 6.15) < 1e-3 && Math.abs(z - 6.15) < 1e-3) corners++;
    }
    expect(corners).toBeGreaterThanOrEqual(2);
    // 反対側（z < 0）の歩道帯は交差点付近でも連続している
    let farSide = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (Math.abs(x) < 1 && z < -3.6 && z > -6.2) farSide++;
    }
    expect(farSide).toBeGreaterThan(0);
  });

  it('曲線・高低差のある交差でも帯端が角パッチ頂点に隙間なく乗る', () => {
    const project = defaultProject();
    // デフォルトに近い曲線＋坂。両方に歩道を付けて角パッチが生成されるようにする
    project.roads = [
      {
        id: 'a', name: 'a', profileId: 'urban2',
        points: [
          { x: -60, z: 0, elev: 0 },
          { x: -15, z: 2, elev: 0 },
          { x: 30, z: -6, elev: 1.5 },
          { x: 70, z: -20, elev: 3 },
        ],
      },
      {
        id: 'b', name: 'b', profileId: 'urban2',
        points: [
          { x: 0, z: -45, elev: 0.5 },
          { x: 2, z: 0, elev: 0.2 },
          { x: -4, z: 45, elev: 0 },
        ],
      },
    ];
    const { group, nodes } = buildRoadModel(project);
    expect(nodes.length).toBeGreaterThanOrEqual(1);
    const node = nodes[0];
    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const curb = group.children.find((c) => c.name === 'curb') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');
    const curbPos = curb.geometry.getAttribute('position');

    // 角パッチ外隅と帯終端が同一座標（XYZとも1mm以内）を共有していること。
    // 曲線・高低差でも snapBoundarySample により隙間・段差が出ない。
    const keys = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - node.center.x;
      const dz = pos.getZ(i) - node.center.z;
      if (Math.hypot(dx, dz) > node.radius + 10 || Math.abs(dx) < 3 || Math.abs(dz) < 3) continue;
      // 上面だけ（縁石壁下端を除外）
      if (pos.getY(i) < node.center.y + 0.05) continue;
      const key = [
        pos.getX(i).toFixed(3),
        pos.getY(i).toFixed(3),
        pos.getZ(i).toFixed(3),
      ].join(',');
      keys.set(key, (keys.get(key) ?? 0) + 1);
    }
    const shared = [...keys.values()].filter((n) => n >= 2);
    expect(shared.length).toBeGreaterThan(0);
    expect(curbPos.count).toBeGreaterThan(0);
  });

  it('斜め交差でも歩道メッシュが破綻しない（NaN なし・角が存在）', () => {
    const project = defaultProject();
    project.roads = [
      {
        id: 'a', name: 'a', profileId: 'urban2',
        points: [{ x: -60, z: 0, elev: 0 }, { x: 60, z: 0, elev: 0 }],
      },
      {
        id: 'b', name: 'b', profileId: 'urban2',
        // 約60度の斜め交差
        points: [{ x: -30, z: -52, elev: 0 }, { x: 30, z: 52, elev: 0 }],
      },
    ];
    const { group, nodes } = buildRoadModel(project);
    expect(nodes.length).toBe(1);
    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');
    let nearNode = 0;
    for (let i = 0; i < pos.count; i++) {
      expect(Number.isFinite(pos.getX(i))).toBe(true);
      expect(Number.isFinite(pos.getY(i))).toBe(true);
      expect(Number.isFinite(pos.getZ(i))).toBe(true);
      const d = Math.hypot(pos.getX(i), pos.getZ(i));
      if (d < nodes[0].radius + 8) nearNode++;
    }
    expect(nearNode).toBeGreaterThan(0);
  });

  it('デフォルトプロジェクトの曲線交差でも帯端が角パッチ辺にスナップされる', () => {
    const project = defaultProject();
    project.intersections = [];
    const { group, nodes } = buildRoadModel(project);
    expect(nodes.length).toBeGreaterThanOrEqual(1);

    const sampled = new Map(project.roads.map((r) => [r.id, sampleRoad(r.points, 1)]));
    const pavementSamples = project.roads.flatMap((road) => {
      const ss = sampled.get(road.id)!;
      const prof = project.profiles.find((p) => p.id === road.profileId)!;
      const half = (prof.laneCount * prof.laneWidth) / 2 + prof.shoulderWidth;
      const totalHalf = prof.sidewalkWidth > 0 ? half + 0.15 + prof.sidewalkWidth : half;
      return ss.filter((_, i) => i % 2 === 0).map((s) => ({
        x: s.pos.x, z: s.pos.z, half, totalHalf, roadId: road.id,
      }));
    });
    const plan = planIntersectionCorners(project, sampled, nodes, pavementSamples);
    expect(plan.patches.length).toBeGreaterThan(0);
    expect(plan.events.length).toBeGreaterThan(0);

    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const curb = group.children.find((c) => c.name === 'curb') as THREE.Mesh;
    const hasNear = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, x: number, z: number) => {
      for (let i = 0; i < attr.count; i++) {
        if (Math.hypot(attr.getX(i) - x, attr.getZ(i) - z) < 0.02) return true;
      }
      return false;
    };
    for (const ev of plan.events) {
      const inner = hasNear(sidewalk.geometry.getAttribute('position'), ev.endInner[0], ev.endInner[1])
        || hasNear(curb.geometry.getAttribute('position'), ev.endInner[0], ev.endInner[1]);
      const outer = hasNear(sidewalk.geometry.getAttribute('position'), ev.endOuter[0], ev.endOuter[1])
        || hasNear(curb.geometry.getAttribute('position'), ev.endOuter[0], ev.endOuter[1]);
      expect(inner && outer).toBe(true);
    }
  });

  it('道路沿いに建物が生成され、シードで再現できる', () => {
    const project = defaultProject();
    const { group } = buildRoadModel(project);
    const buildings = group.children.find((c) => c.name === 'buildings');
    expect(buildings).toBeDefined();
    expect(buildings!.children.length).toBeGreaterThan(0);
    // 同じシードなら同じ配置
    const { group: group2 } = buildRoadModel(project);
    const b2 = group2.children.find((c) => c.name === 'buildings')!;
    expect(b2.children.length).toBe(buildings!.children.length);
    expect(b2.children[0].position.x).toBeCloseTo(buildings!.children[0].position.x);
    // シードを変えると配置が変わる
    project.buildings.seed = 999;
    const { group: group3 } = buildRoadModel(project);
    const b3 = group3.children.find((c) => c.name === 'buildings')!;
    const same =
      b3.children.length === buildings!.children.length &&
      b3.children.every((c, i) => c.position.distanceTo(buildings!.children[i].position) < 0.01);
    expect(same).toBe(false);
  });

  it('画風によって建物のシェーディングが切り替わる', () => {
    const project = defaultProject();
    project.style = 'bluearchive';
    const { group } = buildRoadModel(project);
    const buildings = group.children.find((c) => c.name === 'buildings')!;
    const first = buildings.children[0] as THREE.Mesh;
    const mat = (Array.isArray(first.material) ? first.material[0] : first.material) as THREE.Material;
    expect(mat.type).toBe('MeshToonMaterial');

    project.style = 'night';
    const { group: g2 } = buildRoadModel(project);
    const b2 = g2.children.find((c) => c.name === 'buildings')!;
    const m2 = ((b2.children[0] as THREE.Mesh).material as THREE.Material[])[0];
    expect(m2.type).toBe('MeshBasicMaterial');
  });

  it('画風が道路にも効く（ブルアカ風はトゥーン＋明るい色調、標準は変化なし）', () => {
    const project = defaultProject();
    project.style = 'bluearchive';
    const { group } = buildRoadModel(project);
    const asphalt = group.children.find((c) => c.name === 'asphalt') as THREE.Mesh;
    const mat = asphalt.material as THREE.MeshToonMaterial;
    expect(mat.type).toBe('MeshToonMaterial');
    // roadTint で青みに持ち上げられている（B > R、全体が乗算 1 超）
    expect(mat.color.b).toBeGreaterThan(mat.color.r);

    project.style = 'standard';
    const { group: g2 } = buildRoadModel(project);
    const asphalt2 = g2.children.find((c) => c.name === 'asphalt') as THREE.Mesh;
    expect((asphalt2.material as THREE.Material).type).toBe('MeshStandardMaterial');
  });

  it('建物が道路の舗装に重ならない', () => {
    const project = defaultProject();
    const { group, nodes } = buildRoadModel(project);
    void nodes;
    const buildings = group.children.find((c) => c.name === 'buildings')!;
    // 各建物の中心が、全道路の中心線サンプルから舗装半幅+1m 以上離れていること
    const pavement: { x: number; z: number; half: number }[] = [];
    for (const road of project.roads) {
      const ss = sampleRoad(road.points, 2);
      const prof = project.profiles.find((p) => p.id === road.profileId)!;
      const half = (prof.laneCount * prof.laneWidth) / 2 + prof.shoulderWidth;
      for (const s of ss) pavement.push({ x: s.pos.x, z: s.pos.z, half });
    }
    for (const b of buildings.children) {
      for (const p of pavement) {
        const d = Math.hypot(b.position.x - p.x, b.position.z - p.z);
        expect(d).toBeGreaterThan(p.half);
      }
    }
  });

  it('T字路（端点接続）も交差点として検出される', () => {
    const project = defaultProject();
    project.roads = [
      {
        id: 'a', name: 'a', profileId: 'urban2',
        points: [{ x: -50, z: 0, elev: 0 }, { x: 50, z: 0, elev: 0 }],
      },
      {
        id: 'b', name: 'b', profileId: 'residential',
        points: [{ x: 0, z: 40, elev: 0 }, { x: 0, z: 1, elev: 0 }],
      },
    ];
    const sampled = new Map(
      project.roads.map((r) => [r.id, sampleRoad(r.points, 1)]),
    );
    const nodes = findIntersections(project, sampled);
    expect(nodes.length).toBe(1);
  });

  it('ラウンドアバウトは中央島を車道で塞がず環道と外周歩道を生成する', () => {
    const project = defaultProject();
    project.roads = [
      {
        id: 'east-west', name: 'east-west', profileId: 'urban2',
        points: [{ x: -60, z: 0, elev: 0 }, { x: 60, z: 0, elev: 0 }],
      },
      {
        id: 'north-south', name: 'north-south', profileId: 'urban2',
        points: [{ x: 0, z: -60, elev: 0 }, { x: 0, z: 60, elev: 0 }],
      },
    ];
    project.intersections = [{
      id: 'roundabout-1',
      x: 0,
      z: 0,
      kind: 'roundabout',
      islandRadius: 6,
      ringWidth: 5,
    }];

    const { group, nodes } = buildRoadModel(project);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].id).toBe('roundabout-1');
    expect(nodes[0].kind).toBe('roundabout');
    expect(nodes[0].radius).toBe(11);

    const asphalt = group.children.find((child) => child.name === 'asphalt') as THREE.Mesh;
    const asphaltPos = asphalt.geometry.getAttribute('position');
    let innerRingVertices = 0;
    let outerRingVertices = 0;
    for (let i = 0; i < asphaltPos.count; i++) {
      const distance = Math.hypot(asphaltPos.getX(i), asphaltPos.getZ(i));
      expect(distance).toBeGreaterThanOrEqual(6 - 1e-4);
      if (Math.abs(distance - 6) < 0.01) innerRingVertices++;
      if (Math.abs(distance - 11) < 0.01) outerRingVertices++;
    }
    expect(innerRingVertices).toBeGreaterThan(0);
    expect(outerRingVertices).toBeGreaterThan(0);

    const sidewalk = group.children.find((child) => child.name === 'sidewalk') as THREE.Mesh;
    const sidewalkPos = sidewalk.geometry.getAttribute('position');
    let islandVertices = 0;
    let outerVertices = 0;
    for (let i = 0; i < sidewalkPos.count; i++) {
      const distance = Math.hypot(sidewalkPos.getX(i), sidewalkPos.getZ(i));
      if (distance < 6.01) islandVertices++;
      if (distance > 11) outerVertices++;
    }
    expect(islandVertices).toBeGreaterThan(0);
    expect(outerVertices).toBeGreaterThan(0);
  });

  it('ラウンドアバウトの進入路歩道が外周リングへ接続パッチを生成する', () => {
    const project = defaultProject();
    project.roads = [
      {
        id: 'east-west', name: 'east-west', profileId: 'urban2',
        points: [{ x: -60, z: 0, elev: 0 }, { x: 60, z: 0, elev: 0 }],
      },
      {
        id: 'north-south', name: 'north-south', profileId: 'urban2',
        points: [{ x: 0, z: -60, elev: 0 }, { x: 0, z: 60, elev: 0 }],
      },
    ];
    project.intersections = [{
      id: 'roundabout-1', x: 0, z: 0, kind: 'roundabout', islandRadius: 6, ringWidth: 5,
    }];
    const sampled = new Map(project.roads.map((r) => [r.id, sampleRoad(r.points, 1)]));
    const nodes = findIntersections(project, sampled);
    const sw = (n: typeof nodes[0]) => Math.max(2.5, ...n.roadIds.map((id) => {
      const prof = project.profiles.find((p) => p.id === project.roads.find((r) => r.id === id)!.profileId)!;
      return prof.sidewalkWidth;
    }));
    const plan = planRoundaboutConnections(project, sampled, nodes, sw);
    expect(plan.patches.length).toBeGreaterThan(0);
    expect(plan.events.length).toBeGreaterThan(0);

    const { group } = buildRoadModel(project);
    const sidewalk = group.children.find((c) => c.name === 'sidewalk') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');
    const outerR = nodes[0].radius + 0.15 + 2.5;
    let onRing = 0;
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i), pos.getZ(i));
      if (Math.abs(d - outerR) < 0.15) onRing++;
    }
    expect(onRing).toBeGreaterThan(0);
  });

  it('デフォルトプロジェクトはラウンドアバウトとして構築される', () => {
    const project = defaultProject();
    const { nodes } = buildRoadModel(project);
    expect(nodes.some((n) => n.kind === 'roundabout')).toBe(true);
  });

  it('歩道幅オーバーライドがメッシュに反映される', () => {
    const project = defaultProject();
    const road = project.roads[0];
    road.edgeOverrides = [{ side: 'left', sidewalkWidth: 5, points: [] }];
    const { group } = buildRoadModel(project);
    const sidewalk = group.children.find((child) => child.name === 'sidewalk') as THREE.Mesh;
    const pos = sidewalk.geometry.getAttribute('position');
    let maxAbsX = 0;
    for (let i = 0; i < pos.count; i++) {
      maxAbsX = Math.max(maxAbsX, Math.abs(pos.getX(i)));
    }
    expect(maxAbsX).toBeGreaterThan(10);
  });
});
