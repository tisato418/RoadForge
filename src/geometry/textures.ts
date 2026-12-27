import * as THREE from 'three';

/**
 * 手続き生成のリアル調テクスチャ。
 * UV は「メートル単位」で張られている前提で、texture.repeat = 1/worldSize として
 * worldSize (m) ごとにパターンが繰り返されるようにしている。
 * Node 環境（テスト実行時）では DOM がないため null を返し、単色マテリアルにフォールバックする。
 */
function canvasTexture(
  sizePx: number,
  worldSize: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = sizePx;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, sizePx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(1 / worldSize, 1 / worldSize);
  tex.anisotropy = 8;
  return tex;
}

function speckle(
  ctx: CanvasRenderingContext2D,
  size: number,
  count: number,
  colorFn: () => string,
  maxR = 1.6,
) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colorFn();
    const r = 0.5 + Math.random() * maxR;
    ctx.fillRect(Math.random() * size, Math.random() * size, r, r);
  }
}

/** アスファルト: 骨材の粒、補修跡・シミのむら（2m パターン） */
export const asphaltTexture = canvasTexture(512, 2, (ctx, s) => {
  ctx.fillStyle = '#3c3c41';
  ctx.fillRect(0, 0, s, s);
  // 大きめの明暗むら（轍・補修・油染み）
  for (let i = 0; i < 14; i++) {
    const g = 45 + Math.random() * 30;
    ctx.fillStyle = `rgba(${g},${g},${g + 4},${0.05 + Math.random() * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(
      Math.random() * s, Math.random() * s,
      s * (0.1 + Math.random() * 0.3), s * (0.06 + Math.random() * 0.2),
      Math.random() * Math.PI, 0, Math.PI * 2,
    );
    ctx.fill();
  }
  // 骨材の粒
  speckle(ctx, s, 9000, () => {
    const g = 40 + Math.floor(Math.random() * 60);
    return `rgba(${g},${g},${g + 5},${0.25 + Math.random() * 0.3})`;
  }, 1.4);
  // 明るいハイライト粒
  speckle(ctx, s, 900, () => `rgba(150,150,155,${0.12 + Math.random() * 0.15})`, 1.0);
});

/** 歩道: 60cm 角のコンクリート平板＋目地（1.2m パターン = 2×2 枚） */
export const sidewalkTexture = canvasTexture(512, 1.2, (ctx, s) => {
  const tile = s / 2;
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const g = 150 + Math.floor(Math.random() * 14) - 7;
      ctx.fillStyle = `rgb(${g},${g - 3},${g - 12})`;
      ctx.fillRect(tx * tile, ty * tile, tile, tile);
    }
  }
  speckle(ctx, s, 6000, () => {
    const g = 110 + Math.floor(Math.random() * 80);
    return `rgba(${g},${g - 3},${g - 12},${0.18 + Math.random() * 0.2})`;
  }, 1.2);
  // 目地
  ctx.strokeStyle = 'rgba(95,92,84,0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(s, 0);
  ctx.moveTo(0, tile); ctx.lineTo(s, tile);
  ctx.moveTo(0, 0); ctx.lineTo(0, s);
  ctx.moveTo(tile, 0); ctx.lineTo(tile, s);
  ctx.stroke();
  // 目地の影
  ctx.strokeStyle = 'rgba(60,58,52,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 2); ctx.lineTo(s, 2);
  ctx.moveTo(0, tile + 2); ctx.lineTo(s, tile + 2);
  ctx.stroke();
});

/** 縁石: コンクリートの肌（0.6m パターン） */
export const curbTexture = canvasTexture(256, 0.6, (ctx, s) => {
  ctx.fillStyle = '#b4b1a7';
  ctx.fillRect(0, 0, s, s);
  speckle(ctx, s, 2500, () => {
    const g = 140 + Math.floor(Math.random() * 60);
    return `rgba(${g},${g - 2},${g - 10},${0.2 + Math.random() * 0.2})`;
  }, 1.2);
});

/** 白線: わずかな掠れ（0.5m パターン） */
export const markingTexture = canvasTexture(256, 0.5, (ctx, s) => {
  ctx.fillStyle = '#eceade';
  ctx.fillRect(0, 0, s, s);
  speckle(ctx, s, 1800, () => `rgba(120,120,118,${0.06 + Math.random() * 0.14})`, 1.6);
});

/** 地面（草地まじりの土、6m パターン）。ビューポート専用 */
export function makeGroundTexture(planeSize: number): THREE.CanvasTexture | null {
  const tex = canvasTexture(512, 6, (ctx, s) => {
    ctx.fillStyle = '#4d5648';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 10; i++) {
      const g = 70 + Math.random() * 25;
      ctx.fillStyle = `rgba(${g - 10},${g},${g - 25},0.1)`;
      ctx.beginPath();
      ctx.ellipse(
        Math.random() * s, Math.random() * s,
        s * (0.1 + Math.random() * 0.25), s * (0.1 + Math.random() * 0.25),
        Math.random() * Math.PI, 0, Math.PI * 2,
      );
      ctx.fill();
    }
    speckle(ctx, s, 7000, () => {
      const g = 60 + Math.floor(Math.random() * 50);
      return `rgba(${g - 8},${g},${g - 22},${0.25 + Math.random() * 0.25})`;
    }, 1.6);
  });
  // 地面ジオメトリの UV は 0..1 のため、板全体で planeSize/worldSize 回繰り返す
  if (tex) tex.repeat.set(planeSize / 6, planeSize / 6);
  return tex;
}
