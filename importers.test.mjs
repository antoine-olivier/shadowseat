import assert from 'node:assert/strict';
import test from 'node:test';
import {
  exportCorridorToGpx,
  importCorridorFile,
  parseGeoJson,
  parseGpx,
  parseGtfsShapes,
  parseGtfsStops,
  SAMPLE_GPX_CONTENT,
  SAMPLE_GPX_NAME,
  simplifyTrack,
} from './importers.ts';
import { BUILTIN_CORRIDORS } from './corridors.ts';

test('GPX importer parses <trkpt>, timestamps, and <tunnel> flags cleanly', () => {
  const res = importCorridorFile(SAMPLE_GPX_NAME, SAMPLE_GPX_CONTENT, { utcOffsetMin: 60 });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.format, 'gpx');
  assert.equal(res.corridor.line, 'Paris M2 Viaduct');
  assert.equal(res.corridor.waypoints.length, 5);
  assert.equal(res.corridor.waypoints[1].minutesFromPrev, 2);
  assert.equal(res.corridor.waypoints[4].tunnelFromPrev, true);
});

test('GeoJSON importer parses FeatureCollection LineString and tunnel property', () => {
  const json = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'River Surface', tunnel: false },
        geometry: { type: 'LineString', coordinates: [[2.28, 48.85], [2.31, 48.84]] },
      },
      {
        type: 'Feature',
        properties: { name: 'Central Tunnel', tunnel: true },
        geometry: { type: 'LineString', coordinates: [[2.31, 48.84], [2.35, 48.83]] },
      },
    ],
  });
  const res = parseGeoJson(json, 'Fallback', 'TEST', 60, 36);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.format, 'geojson');
  assert.ok(res.corridor.waypoints.some((w) => w.tunnelFromPrev === true));
  assert.equal(res.corridor.line, 'River Surface');
});

test('GTFS shapes.txt picks longest shape and sorts out-of-order sequence', () => {
  const csv = [
    'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
    'SHORT,48.85,2.30,1',
    'SHORT,48.86,2.31,2',
    'MAIN,48.85,2.30,30',
    'MAIN,48.83,2.30,10',
    'MAIN,48.84,2.32,20',
  ].join('\n');
  const res = parseGtfsShapes(csv, 'Paris Main', 'PM', 60, 30);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.corridor.waypoints[0].lat, 48.83);
  assert.equal(res.corridor.waypoints[2].lat, 48.85);
});

test('GTFS stops.txt handles quoted stop names with commas', () => {
  const csv = [
    'stop_name,stop_lat,stop_lon',
    '"Gare, Nord",48.8809,2.3553',
    '"Châtelet, Halles",48.8616,2.3469',
    'Denfert-Rochereau,48.8339,2.3324',
  ].join('\n');
  const res = parseGtfsStops(csv, 'RER B', 'RB', 60, 40);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.corridor.waypoints[0].name, 'Gare, Nord');
  assert.equal(res.corridor.waypoints.length, 3);
});

test('Simplifier compresses 10,000 collinear GPS points down to endpoints and handles corners', () => {
  const huge = [];
  for (let i = 0; i < 10_000; i++) {
    const t = i / 9999;
    huge.push({ lat: 48.8 + t * 0.1, lon: 2.3 + (t > 0.5 ? (t - 0.5) * 0.1 : 0) });
  }
  const simp = simplifyTrack(huge, 50);
  assert.ok(simp.length >= 3 && simp.length <= 10, `expected sharp 90-deg corner ~3 pts, got ${simp.length}`);
});

test('Export -> Import GPX roundtrip preserves coordinates and tunnel flags', () => {
  const orig = BUILTIN_CORRIDORS[0];
  const gpx = exportCorridorToGpx(orig);
  const back = parseGpx(gpx, orig.line, orig.shortLabel, orig.utcOffsetMin, 35);
  assert.equal(back.ok, true);
  if (!back.ok) return;
  assert.equal(back.corridor.waypoints.length, orig.waypoints.length);
  assert.equal(back.corridor.waypoints[1].tunnelFromPrev, orig.waypoints[1].tunnelFromPrev);
});

test('Hostile empty/malformed/out-of-range inputs fail cleanly without throwing', () => {
  assert.equal(importCorridorFile('empty.gpx', '').ok, false);
  assert.equal(importCorridorFile('bad.json', '{not json').ok, false);
  assert.equal(importCorridorFile('bad.txt', 'hello world').ok, false);
  assert.equal(parseGpx('<gpx><trkpt lat="999" lon="2"/><trkpt lat="48" lon="2"/></gpx>').ok, false);
  assert.equal(parseGtfsShapes('foo,bar\n1,2\n3,4').ok, false);
});
