import type { Project } from '../model/types';
import { getProfile } from '../model/presets';
import { profileTotalHalf } from '../model/types';
import { sampleRoad } from '../geometry/spline';

function download(data: BlobPart, filename: string, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function safeName(project: Project) {
  return (project.meta.name || 'roadforge').replace(/[\\/:*?"<>|]/g, '_');
}

/** トップダウン SVG（道路中心線＋歩道外縁） */
export function exportSVG(project: Project) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const paths: string[] = [];
  for (const road of project.roads) {
    if (road.points.length < 2) continue;
    const samples = sampleRoad(road.points, 2);
    const prof = getProfile(project, road.profileId);
    const half = profileTotalHalf(prof);

    const center = samples.map((s) => {
      minX = Math.min(minX, s.pos.x); maxX = Math.max(maxX, s.pos.x);
      minZ = Math.min(minZ, s.pos.z); maxZ = Math.max(maxZ, s.pos.z);
      return `${s.pos.x},${s.pos.z}`;
    }).join(' L');
    paths.push(`<path d="M ${center}" fill="none" stroke="#333" stroke-width="0.3" />`);

    if (prof.sidewalkWidth > 0) {
      for (const side of [1, -1]) {
        const edge = samples.map((s) => {
          const x = s.pos.x + s.left.x * half * side;
          const z = s.pos.z + s.left.z * half * side;
          return `${x},${z}`;
        }).join(' L');
        paths.push(`<path d="M ${edge}" fill="none" stroke="#888" stroke-width="0.15" stroke-dasharray="1 0.5" />`);
      }
    }
  }

  const pad = 10;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const w = maxX - minX;
  const h = maxZ - minZ;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minZ} ${w} ${h}" width="${w * 10}" height="${h * 10}">
  <rect x="${minX}" y="${minZ}" width="${w}" height="${h}" fill="#fafafa"/>
  ${paths.join('\n  ')}
</svg>`;

  download(svg, `${safeName(project)}.svg`, 'image/svg+xml');
}
