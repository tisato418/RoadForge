import { PoleStyle, Project, RoadProfile } from './types';
import { defaultAngularLod } from '../geometry/angularLod';

/** 日本の道路規格をベースにした断面プリセット */
export const PROFILE_PRESETS: RoadProfile[] = [
  {
    id: 'alley',
    name: '路地（4m・歩道なし）',
    laneCount: 1,
    laneWidth: 3.0,
    centerLine: 'none',
    laneLine: 'none',
    edgeLine: 'none',
    shoulderWidth: 0.5,
    sidewalkWidth: 0,
    curbHeight: 0,
  },
  {
    id: 'residential',
    name: '生活道路（6m・路側帯）',
    laneCount: 2,
    laneWidth: 2.7,
    centerLine: 'none',
    laneLine: 'none',
    edgeLine: 'white-solid',
    shoulderWidth: 0.75,
    sidewalkWidth: 0,
    curbHeight: 0,
  },
  {
    id: 'urban2',
    name: '2車線市街地（歩道つき）',
    laneCount: 2,
    laneWidth: 3.0,
    centerLine: 'white-dashed',
    laneLine: 'none',
    edgeLine: 'white-solid',
    shoulderWidth: 0.5,
    sidewalkWidth: 2.5,
    curbHeight: 0.15,
  },
  {
    id: 'arterial4',
    name: '4車線幹線道路',
    laneCount: 4,
    laneWidth: 3.25,
    centerLine: 'yellow-solid',
    laneLine: 'white-dashed',
    edgeLine: 'white-solid',
    shoulderWidth: 0.75,
    sidewalkWidth: 3.5,
    curbHeight: 0.15,
  },
];

/**
 * 電力会社別の電柱スタイルプリセット。
 * 実物の設計を簡略化したイラスト下絵向けの「らしさ」重視のパラメータ。
 * - 東京電力風: 水平腕金 2 段 + 変圧器 1 台のオーソドックスな関東スタイル
 * - 関西電力風: 高圧線を縦型（垂直）配列で張る関西特有のシルエット
 * - 中部電力風: 水平腕金 + 変圧器 2 台のやや重装備な構成
 * - NTT柱: 腕金・変圧器なしの背の低い通信柱
 */
export const POLE_STYLES: PoleStyle[] = [
  {
    id: 'tepco',
    name: '東京電力風（水平腕金）',
    company: '東京電力',
    height: 14,
    color: '#b3b1ac',
    arms: [
      { yFromTop: 0.5, length: 1.8 },
      { yFromTop: 1.5, length: 1.8 },
    ],
    insulatorsPerArm: 3,
    transformers: 1,
  },
  {
    id: 'kepco',
    name: '関西電力風（縦型配列）',
    company: '関西電力',
    height: 13.5,
    color: '#aaa8a2',
    arms: [
      { yFromTop: 0.4, length: 2.6, vertical: true },
      { yFromTop: 3.4, length: 1.6 },
    ],
    insulatorsPerArm: 3,
    transformers: 1,
  },
  {
    id: 'chubu',
    name: '中部電力風（変圧器2台）',
    company: '中部電力',
    height: 13,
    color: '#b8b5ae',
    arms: [
      { yFromTop: 0.5, length: 2.0 },
      { yFromTop: 1.6, length: 2.0 },
    ],
    insulatorsPerArm: 3,
    transformers: 2,
  },
  {
    id: 'ntt',
    name: 'NTT柱（通信柱）',
    company: 'NTT',
    height: 8.5,
    color: '#9e9c96',
    arms: [],
    insulatorsPerArm: 0,
    transformers: 0,
  },
];

export function getProfile(project: Project, id: string): RoadProfile {
  return project.profiles.find((p) => p.id === id) ?? project.profiles[0];
}

export function getPoleStyle(id: string): PoleStyle {
  return POLE_STYLES.find((s) => s.id === id) ?? POLE_STYLES[0];
}

export function defaultProject(): Project {
  return {
    schema: 'roadforge-project',
    version: 1,
    meta: { name: '無題の道路', unit: 'm', traffic: 'left' },
    roads: [
      {
        id: 'road_sample_1',
        name: '道路 1',
        profileId: 'urban2',
        points: [
          { x: -60, z: 0, elev: 0 },
          { x: -15, z: 2, elev: 0 },
          { x: 30, z: -6, elev: 1.5 },
          { x: 70, z: -20, elev: 3 },
        ],
      },
      {
        id: 'road_sample_2',
        name: '道路 2',
        // 交差点角の歩道接続を最初から確認できるよう歩道つき断面にする
        profileId: 'urban2',
        points: [
          { x: 0, z: -45, elev: 0.5 },
          { x: 2, z: 0, elev: 0.2 },
          { x: -4, z: 45, elev: 0 },
        ],
      },
    ],
    intersections: [{
      id: 'ix_roundabout_demo',
      x: 0,
      z: 0,
      kind: 'roundabout',
      islandRadius: 6,
      ringWidth: 6,
    }],
    profiles: structuredClone(PROFILE_PRESETS),
    poles: { enabled: true, styleId: 'tepco', interval: 30, side: 'left' },
    buildings: { enabled: true, setback: 1.5, gap: 3, seed: 1, maxFloors: 12 },
    angularLod: defaultAngularLod(),
    style: 'standard',
    cameras: [],
  };
}
