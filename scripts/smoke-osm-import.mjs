import { importOsmRoads } from '../src/import/osmImport.ts';

const result = await importOsmRoads({
  centerLat: 35.681236,
  centerLon: 139.767125,
  sizeM: 500,
});

console.log(`Imported ${result.wayCount} roads (${result.skippedCount} skipped)`);
console.log('Sample:', result.roads.slice(0, 3).map((r) => `${r.name} [${r.profileId}] ${r.points.length}pts`));
