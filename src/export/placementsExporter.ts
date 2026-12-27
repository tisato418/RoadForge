import type { Project } from '../model/types';
import type { PlacementPoint } from '../geometry/placements';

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

export function exportPlacementsJSON(project: Project, placements: PlacementPoint[]) {
  const payload = {
    schema: 'roadforge-placements',
    version: 1,
    project: project.meta.name,
    points: placements,
  };
  download(JSON.stringify(payload, null, 2), `${safeName(project)}.placements.json`, 'application/json');
}

/** 最小 USD ASCII（プリム階層＋カメラ） */
export function exportUSD(project: Project, meshSummary: { name: string; vertexCount: number }[]) {
  const name = safeName(project);
  const lines: string[] = [
    '#usda 1.0',
    '(',
    '    defaultPrim = "RoadForge"',
    '    upAxis = "Y"',
    '    metersPerUnit = 1',
    ')',
    '',
    'def Xform "RoadForge"',
    '{',
  ];

  for (const mesh of meshSummary) {
    const prim = mesh.name.replace(/[^a-zA-Z0-9_]/g, '_');
    lines.push(`    def Mesh "${prim}"`);
    lines.push('    {');
    lines.push(`        custom string roadforgeRole = "${mesh.name}"`);
    lines.push(`        int roadforgeVertexCount = ${mesh.vertexCount}`);
    lines.push('        uniform token purpose = "default"');
    lines.push('    }');
  }

  for (const cam of project.cameras) {
    lines.push(`    def Camera "cam_${cam.id.replace(/[^a-zA-Z0-9_]/g, '_')}"`);
    lines.push('    {');
    lines.push(`        double3 xformOp:translate = (${cam.position.join(', ')})`);
    lines.push(`        float focalLength = ${cam.focalLength}`);
    lines.push('    }');
  }

  lines.push('}');
  download(lines.join('\n'), `${name}.usda`, 'model/vnd.usda+ascii');
}
