import { describe, expect, it } from 'vitest';
import {
  angularDeltaRad,
  angularTierAt,
  combineLodTiers,
  defaultAngularLod,
  effectiveTierAt,
  resolveAngularCenterRad,
} from './angularLod';
import { degToRad } from './proceduralNetwork';

describe('angularLod', () => {
  const cfg = { ...defaultAngularLod(), enabled: true, originX: 0, originZ: 0, centerDeg: 90, nearSpreadDeg: 90, midSpreadDeg: 180 };

  it('angularTierAt assigns near/mid/far by angle', () => {
    const center = degToRad(90);
    expect(angularTierAt(0, 50, cfg, center)).toBe('near');
    expect(angularTierAt(50, 0, cfg, center)).toBe('mid');
    expect(angularTierAt(0, -50, cfg, center)).toBe('far');
  });

  it('resolveAngularCenterRad follows camera target in camera mode', () => {
    const cam = { ...cfg, originMode: 'camera' as const, originX: 0, originZ: 0 };
    const rad = resolveAngularCenterRad(cam, 100, 0);
    expect(rad).toBeCloseTo(0, 5);
  });

  it('effectiveTierAt uses angular tier when enabled regardless of base far', () => {
    const center = degToRad(90);
    expect(effectiveTierAt(0, 50, 'far', cfg, center)).toBe('near');
    expect(effectiveTierAt(0, -50, 'near', cfg, center)).toBe('far');
  });

  it('combineLodTiers picks lower detail', () => {
    expect(combineLodTiers('near', 'far')).toBe('far');
    expect(combineLodTiers('far', 'near')).toBe('far');
  });

  it('angularDeltaRad wraps correctly', () => {
    expect(angularDeltaRad(0, Math.PI)).toBeCloseTo(Math.PI, 5);
    expect(angularDeltaRad(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(0.2, 5);
  });
});
