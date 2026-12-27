import { describe, expect, it } from 'vitest';
import { bilinearWorld, defaultReferenceCorners } from './referenceLayer';

describe('referenceLayer', () => {
  it('defaultReferenceCorners returns 4 corners with correct UV', () => {
    const corners = defaultReferenceCorners(800, 600, 0, 0, 20);
    expect(corners).toHaveLength(4);
    expect(corners[0]).toMatchObject({ imgU: 0, imgV: 0 });
    expect(corners[2]).toMatchObject({ imgU: 1, imgV: 1 });
  });

  it('bilinearWorld returns corner positions at uv extremes', () => {
    const corners = defaultReferenceCorners(100, 100, 5, -3, 10);
    expect(bilinearWorld(corners, 0, 0)).toMatchObject({
      x: corners[0].worldX,
      z: corners[0].worldZ,
    });
    expect(bilinearWorld(corners, 1, 1)).toMatchObject({
      x: corners[2].worldX,
      z: corners[2].worldZ,
    });
  });
});
