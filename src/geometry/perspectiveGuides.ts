import * as THREE from 'three';

export interface PerspectiveGuideOptions {
  /** カメラの eye 高さ (m) — 地平線の目安 */
  eyeHeight?: number;
  showHorizon?: boolean;
  showVanishingPoints?: boolean;
  /** 消失点ガイドの長さ (m) */
  rayLength?: number;
}

/** カメラから地平線・消失点ガイド用 LineSegments を構築 */
export function buildPerspectiveGuides(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  opts: PerspectiveGuideOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'perspectiveGuides';

  const eyeH = opts.eyeHeight ?? camera.position.y;
  const rayLen = opts.rayLength ?? 200;
  const horizonMat = new THREE.LineBasicMaterial({ color: 0x44aaff, transparent: true, opacity: 0.55 });
  const vpMat = new THREE.LineBasicMaterial({ color: 0xff8844, transparent: true, opacity: 0.45 });

  if (opts.showHorizon !== false) {
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) {
      fwd.normalize();
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
      const pts = new Float32Array([
        target.x - right.x * rayLen, eyeH, target.z - right.z * rayLen,
        target.x + right.x * rayLen, eyeH, target.z + right.z * rayLen,
      ]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      group.add(new THREE.Line(geo, horizonMat));
    }
  }

  if (opts.showVanishingPoints) {
    const dir = new THREE.Vector3().subVectors(target, camera.position);
    dir.y = 0;
    if (dir.lengthSq() > 1e-6) {
      dir.normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      for (const sign of [-1, 1]) {
        const vp = target.clone().addScaledVector(perp, sign * rayLen * 0.5);
        const pts = new Float32Array([
          camera.position.x, camera.position.y, camera.position.z,
          vp.x, eyeH, vp.z,
        ]);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
        group.add(new THREE.Line(geo, vpMat));
      }
    }
  }

  // アイレベル平面の枠（薄いグリッド）
  const gridMat = new THREE.LineBasicMaterial({ color: 0x6688aa, transparent: true, opacity: 0.25 });
  const gridSize = 80;
  const gridPts: number[] = [];
  for (let i = -4; i <= 4; i++) {
    const o = i * (gridSize / 4);
    gridPts.push(target.x - gridSize, eyeH, target.z + o, target.x + gridSize, eyeH, target.z + o);
    gridPts.push(target.x + o, eyeH, target.z - gridSize, target.x + o, eyeH, target.z + gridSize);
  }
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(gridPts), 3));
  group.add(new THREE.LineSegments(gridGeo, gridMat));

  return group;
}
