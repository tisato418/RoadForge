import type { ReferenceCorner, ReferenceLayer } from '../model/types';

/** 画像 UV の順序: 左上 → 右上 → 右下 → 左下 */
export const REFERENCE_UV_ORDER: readonly { imgU: number; imgV: number }[] = [
  { imgU: 0, imgV: 0 },
  { imgU: 1, imgV: 0 },
  { imgU: 1, imgV: 1 },
  { imgU: 0, imgV: 1 },
];

/** 読み込み直後の初期配置（平面図上の矩形、パース調整は四隅ドラッグ） */
export function defaultReferenceCorners(
  imageWidth: number,
  imageHeight: number,
  centerX = 0,
  centerZ = 0,
  spanM = 40,
): ReferenceCorner[] {
  const aspect = imageWidth / Math.max(1, imageHeight);
  const w = aspect >= 1 ? spanM : spanM * aspect;
  const h = aspect >= 1 ? spanM / aspect : spanM;
  const halfW = w / 2;
  const halfH = h / 2;
  const worlds = [
    { worldX: centerX - halfW, worldZ: centerZ - halfH },
    { worldX: centerX + halfW, worldZ: centerZ - halfH },
    { worldX: centerX + halfW, worldZ: centerZ + halfH },
    { worldX: centerX - halfW, worldZ: centerZ + halfH },
  ];
  return REFERENCE_UV_ORDER.map((uv, i) => ({ ...uv, ...worlds[i] }));
}

export function emptyReferenceLayer(
  dataUrl: string,
  imageWidth: number,
  imageHeight: number,
): ReferenceLayer {
  return {
    enabled: true,
    opacity: 0.55,
    imageDataUrl: dataUrl,
    imageWidth,
    imageHeight,
    corners: defaultReferenceCorners(imageWidth, imageHeight),
  };
}

/** 四隅の UV からワールド XZ を双線形補間 */
export function bilinearWorld(corners: ReferenceCorner[], u: number, v: number): { x: number; z: number } {
  const c0 = corners[0];
  const c1 = corners[1];
  const c2 = corners[2];
  const c3 = corners[3];
  const x =
    (1 - u) * (1 - v) * c0.worldX
    + u * (1 - v) * c1.worldX
    + u * v * c2.worldX
    + (1 - u) * v * c3.worldX;
  const z =
    (1 - u) * (1 - v) * c0.worldZ
    + u * (1 - v) * c1.worldZ
    + u * v * c2.worldZ
    + (1 - u) * v * c3.worldZ;
  return { x, z };
}

export interface PlanView {
  cx: number;
  cz: number;
  ppm: number;
}

export function worldToScreen(
  x: number,
  z: number,
  view: PlanView,
  canvasW: number,
  canvasH: number,
): { sx: number; sy: number } {
  const viewW = canvasW / view.ppm;
  const viewH = canvasH / view.ppm;
  const viewX = view.cx - viewW / 2;
  const viewZ = view.cz - viewH / 2;
  return {
    sx: ((x - viewX) / viewW) * canvasW,
    sy: ((z - viewZ) / viewH) * canvasH,
  };
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  imgW: number,
  imgH: number,
  x0: number, y0: number,
  x1: number, y1: number,
  x2: number, y2: number,
  u0: number, v0: number,
  u1: number, v1: number,
  u2: number, v2: number,
) {
  const su0 = u0 * imgW;
  const sv0 = v0 * imgH;
  const su1 = u1 * imgW;
  const sv1 = v1 * imgH;
  const su2 = u2 * imgW;
  const sv2 = v2 * imgH;
  const denom = (su1 - su0) * (sv2 - sv0) - (su2 - su0) * (sv1 - sv0);
  if (Math.abs(denom) < 1e-8) return;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.clip();

  const a = ((x1 - x0) * (sv2 - sv0) - (x2 - x0) * (sv1 - sv0)) / denom;
  const b = ((x2 - x0) * (su1 - su0) - (x1 - x0) * (su2 - su0)) / denom;
  const c = x0 - a * su0 - b * sv0;
  const d = ((y1 - y0) * (sv2 - sv0) - (y2 - y0) * (sv1 - sv0)) / denom;
  const e = ((y2 - y0) * (su1 - su0) - (y1 - y0) * (su2 - su0)) / denom;
  const f = y0 - d * su0 - e * sv0;
  ctx.setTransform(a, d, b, e, c, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/** 参照画像を平面図ワールド座標の四隅に合わせて描画（パース＝台形変形） */
export function drawReferenceOnCanvas(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  layer: ReferenceLayer,
  view: PlanView,
  canvasW: number,
  canvasH: number,
) {
  if (!layer.enabled || canvasW < 1 || canvasH < 1) return;
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.globalAlpha = layer.opacity;
  const grid = 24;
  const { corners, imageWidth, imageHeight } = layer;
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const u0 = i / grid;
      const u1 = (i + 1) / grid;
      const v0 = j / grid;
      const v1 = (j + 1) / grid;
      const w00 = bilinearWorld(corners, u0, v0);
      const w10 = bilinearWorld(corners, u1, v0);
      const w11 = bilinearWorld(corners, u1, v1);
      const w01 = bilinearWorld(corners, u0, v1);
      const p00 = worldToScreen(w00.x, w00.z, view, canvasW, canvasH);
      const p10 = worldToScreen(w10.x, w10.z, view, canvasW, canvasH);
      const p11 = worldToScreen(w11.x, w11.z, view, canvasW, canvasH);
      const p01 = worldToScreen(w01.x, w01.z, view, canvasW, canvasH);
      drawTexturedTriangle(ctx, img, imageWidth, imageHeight,
        p00.sx, p00.sy, p10.sx, p10.sy, p11.sx, p11.sy, u0, v0, u1, v0, u1, v1);
      drawTexturedTriangle(ctx, img, imageWidth, imageHeight,
        p00.sx, p00.sy, p11.sx, p11.sy, p01.sx, p01.sy, u0, v0, u1, v1, u0, v1);
    }
  }
  ctx.globalAlpha = 1;
}
