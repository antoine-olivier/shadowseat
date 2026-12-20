import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BUILTIN_CORRIDORS, formatUtcOffset, parseCustomCorridorText } from './corridors.ts';
import {
  analyzeCorridor,
  computeSeasonalMatrix,
  dateFromCorridorLocalTime,
  formatCorridorTimezone,
  formatLocalHHMM,
} from './exposure.ts';
import {
  exportCorridorToGpx,
  importCorridorFile,
  parseGeoJson,
  parseGpx,
  parseGtfsStops,
  SAMPLE_GPX_CONTENT,
} from './importers.ts';
import { formatSeasonVerdict, formatVerdict, STATIC_STRINGS } from './i18n.ts';
import { buildTileHashes, computeGlareStats } from './renderG2.ts';
import { getSolarPosition, haversineKm } from './solar.ts';

const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

test('C-01: main.ts renders segmentList, seasonStrip, and faceButtons without untrusted innerHTML', () => {
  const src = fs.readFileSync(path.join(DIR, 'main.ts'), 'utf8');
  assert.equal(/row\.innerHTML\s*=/.test(src), false, 'segmentList must not use innerHTML');
  assert.equal(/cell\.innerHTML\s*=/.test(src), false, 'seasonStrip must not use innerHTML');
  assert.equal(/btn\.innerHTML\s*=/.test(src), false, 'faceButtons must not use innerHTML');
});

test('C-03: app.json declares truthful supported_languages matching implemented EN/FR UI', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'app.json'), 'utf8'));
  assert.deepEqual(manifest.supported_languages, ['en', 'fr']);
  const enKeys = Object.keys(STATIC_STRINGS.en).sort();
  const frKeys = Object.keys(STATIC_STRINGS.fr).sort();
  assert.deepEqual(enKeys, frKeys, 'EN and FR dictionaries must share 100% key parity');
  const m6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const decNoon = dateFromCorridorLocalTime(2026, 12, 21, 12, 0, m6.utcOffsetMin, m6.ianaTz);
  const a = analyzeCorridor(m6, decNoon, 'outbound', 'shade', 'forward');
  assert.match(formatVerdict('fr', a, 'shade', 'forward', 'Paris', 'Métro 6', 'A -> B', '12:00', 'CET'), /Place : /);
  assert.match(formatSeasonVerdict('fr', 2, true), /bascule/);
});

test('C-04: DST-aware IANA timezones resolve summer CEST/BST/EDT accurately', () => {
  const m6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  assert.equal(m6.ianaTz, 'Europe/Paris');
  const jun0930 = dateFromCorridorLocalTime(2026, 6, 21, 9, 30, m6.utcOffsetMin, m6.ianaTz);
  assert.equal(jun0930.toISOString(), '2026-06-21T07:30:00.000Z');
  assert.equal(formatLocalHHMM(jun0930, m6.utcOffsetMin, m6.ianaTz), '09:30');
  assert.equal(formatCorridorTimezone(m6, jun0930), 'CEST');
  const a0930 = analyzeCorridor(m6, jun0930, 'outbound', 'shade', 'forward');
  assert.equal(a0930.seatRecommendation, 'RIGHT');

  const jun2130 = dateFromCorridorLocalTime(2026, 6, 21, 21, 30, m6.utcOffsetMin, m6.ianaTz);
  const a2130 = analyzeCorridor(m6, jun2130, 'outbound', 'shade', 'forward');
  assert.notEqual(a2130.seatRecommendation, 'NIGHT');

  const dec1200 = dateFromCorridorLocalTime(2026, 12, 21, 12, 0, m6.utcOffsetMin, m6.ianaTz);
  assert.equal(dec1200.toISOString(), '2026-12-21T11:00:00.000Z');
  assert.equal(formatCorridorTimezone(m6, dec1200), 'CET');
});

test('C-05: backward facing (REV) propagates consistently to seasonal matrix and firstFlip.toSide', () => {
  const m6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const decNoon = dateFromCorridorLocalTime(2026, 12, 15, 12, 0, m6.utcOffsetMin, m6.ianaTz);
  const fwd = analyzeCorridor(m6, decNoon, 'outbound', 'shade', 'forward');
  const back = analyzeCorridor(m6, decNoon, 'outbound', 'shade', 'backward');
  const calFwd = computeSeasonalMatrix(m6, 12, 0, 2026, 'outbound', 'shade', 'forward')[11];
  const calBack = computeSeasonalMatrix(m6, 12, 0, 2026, 'outbound', 'shade', 'backward')[11];
  assert.equal(calFwd.recommendation, fwd.seatRecommendation);
  assert.equal(calBack.recommendation, back.seatRecommendation);
  assert.notEqual(calFwd.recommendation, calBack.recommendation);

  const cfe = BUILTIN_CORRIDORS.find((c) => c.id === 'clermont-ta');
  const octNoon = dateFromCorridorLocalTime(2026, 10, 15, 13, 0, cfe.utcOffsetMin, cfe.ianaTz);
  const cFwd = analyzeCorridor(cfe, octNoon, 'outbound', 'shade', 'forward');
  const cBack = analyzeCorridor(cfe, octNoon, 'outbound', 'shade', 'backward');
  assert.ok(cFwd.firstFlip && cBack.firstFlip);
  assert.notEqual(cFwd.firstFlip.toSide, cBack.firstFlip.toSide);
});

test('C-09: buildTileHashes invalidates Carved tile 1 (clock & route) and SBB tile 1 (night altitude)', () => {
  const m6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const cfe = BUILTIN_CORRIDORS.find((c) => c.id === 'clermont-ta');
  const lyo = BUILTIN_CORRIDORS.find((c) => c.id === 'lyon-t1');
  const a1005 = analyzeCorridor(m6, dateFromCorridorLocalTime(2026, 6, 21, 10, 5, 60, m6.ianaTz), 'outbound', 'shade', 'forward');
  const a1010 = analyzeCorridor(m6, dateFromCorridorLocalTime(2026, 6, 21, 10, 10, 60, m6.ianaTz), 'outbound', 'shade', 'forward');
  assert.notEqual(buildTileHashes('carved', m6, a1005)[1], buildTileHashes('carved', m6, a1010)[1]);

  const n1 = analyzeCorridor(cfe, dateFromCorridorLocalTime(2026, 12, 21, 1, 0, 60, cfe.ianaTz), 'outbound', 'shade', 'forward');
  const n2 = analyzeCorridor(cfe, dateFromCorridorLocalTime(2026, 12, 21, 7, 0, 60, cfe.ianaTz), 'outbound', 'shade', 'forward');
  const ln1 = analyzeCorridor(lyo, dateFromCorridorLocalTime(2026, 12, 21, 1, 0, 60, lyo.ianaTz), 'outbound', 'shade', 'forward');
  assert.notEqual(buildTileHashes('carved', cfe, n1)[1], buildTileHashes('carved', lyo, ln1)[1]);
  assert.notEqual(buildTileHashes('sbb', cfe, n1)[1], buildTileHashes('sbb', cfe, n2)[1]);
});

test('C-11: GPX parser is linear O(N) on 10,000 unclosed tags and handles comments/CDATA/entities/data-lat', () => {
  const unclosed = '<gpx>' + '<trkpt lat="48.8" lon="2.3">'.repeat(10_000) + '</gpx>';
  const t0 = performance.now();
  const bad = parseGpx(unclosed);
  const elapsed = performance.now() - t0;
  assert.equal(bad.ok, false);
  assert.ok(elapsed < 200, `expected linear < 200ms, got ${elapsed.toFixed(1)}ms`);

  const tricky = `<gpx><trk><!-- <trkpt lat="0" lon="0"><name>Commented</name></trkpt> --><trkseg><trkpt data-lat="0" lat="48.85" lon="2.3"><name><![CDATA[A & B]]></name></trkpt><trkpt lat="48.86" lon="2.35"><name>C &amp; D</name></trkpt></trkseg></trk></gpx>`;
  const res = parseGpx(tricky, 'My Line');
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.corridor.line, 'My Line');
  assert.equal(res.corridor.waypoints.length, 2);
  assert.equal(res.corridor.waypoints[0].lat, 48.85);
  assert.equal(res.corridor.waypoints[0].name, 'A & B');
  assert.equal(res.corridor.waypoints[1].name, 'C & D');
});

test('C-12, C-13, C-14, C-18, C-20: strict coords, cumulative duration, disconnected rejection, depth guard, multiline CSV', () => {
  // Blank/null coordinates never become Null Island (0, 0)
  const gtfsBlank = parseGtfsStops('stop_name,stop_lat,stop_lon\nParent,,\nA,48.88,2.35\nB,48.86,2.34');
  assert.equal(gtfsBlank.ok, true);
  if (gtfsBlank.ok) assert.equal(gtfsBlank.corridor.waypoints.length, 2);

  const geoNull = parseGeoJson(JSON.stringify({ type: 'LineString', coordinates: [[null, null], [2.3, 48.85]] }));
  assert.equal(geoNull.ok, false);

  const manualBlank = parseCustomCorridorText('T', 'T', 'A, , , 0\nB, 48.85, 2.35, 5');
  assert.equal(manualBlank.ok, false);

  // Vertex-count invariance: 48 vs 49 collinear points yield same ~1.9 min duration
  const mkLine = (n) => JSON.stringify({ type: 'LineString', coordinates: Array.from({ length: n }, (_, i) => [0, (0.01 * i) / (n - 1)]) });
  const r48 = parseGeoJson(mkLine(48));
  const r49 = parseGeoJson(mkLine(49));
  assert.equal(r48.ok && r49.ok, true);
  if (r48.ok && r49.ok) {
    const a48 = analyzeCorridor(r48.corridor, new Date('2026-06-21T12:00:00Z'), 'outbound', 'shade', 'forward');
    const a49 = analyzeCorridor(r49.corridor, new Date('2026-06-21T12:00:00Z'), 'outbound', 'shade', 'forward');
    assert.ok(Math.abs((a48.totalMinExact ?? a48.totalMin) - (a49.totalMinExact ?? a49.totalMin)) < 0.1);
    assert.ok((a48.totalMinExact ?? 99) < 3);
  }

  // Disconnected GeoJSON features rejected instead of inserting a 16,677 min teleport
  const disc = parseGeoJson(JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { name: 'P' }, geometry: { type: 'LineString', coordinates: [[2.3, 48.8], [2.31, 48.8]] } },
      { type: 'Feature', properties: { name: 'T' }, geometry: { type: 'LineString', coordinates: [[139.7, 35.6], [139.71, 35.6]] } },
    ],
  }));
  assert.equal(disc.ok, false);

  // Adjacent GeoJSON features deduplicate shared endpoint with zero phantom surface leg
  const adj = parseGeoJson(JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { name: 'T1', tunnel: true }, geometry: { type: 'LineString', coordinates: [[2.28, 48.85], [2.31, 48.84]] } },
      { type: 'Feature', properties: { name: 'T2', tunnel: true }, geometry: { type: 'LineString', coordinates: [[2.31, 48.84], [2.35, 48.83]] } },
    ],
  }));
  assert.equal(adj.ok, true);
  if (adj.ok) {
    assert.equal(adj.corridor.waypoints.length, 3);
    assert.equal(adj.corridor.waypoints[1].tunnelFromPrev, true);
    assert.equal(adj.corridor.waypoints[2].tunnelFromPrev, true);
  }

  // Deeply nested GeoJSON rejected cleanly without RangeError
  const deepStr =
    '{"type":"FeatureCollection","features":['.repeat(6000) +
    '{"type":"Point","coordinates":[2.3,48.85]}' +
    ']}'.repeat(6000);
  const deepRes = parseGeoJson(deepStr);
  assert.equal(deepRes.ok, false);

  // Multiline quoted CSV field parses cleanly
  const multiCsv = parseGtfsStops('stop_name,stop_desc,stop_lat,stop_lon\n"Gare","L4\nL5",48.88,2.35\n"B","ok",48.86,2.34');
  assert.equal(multiCsv.ok, true);
  if (multiCsv.ok) assert.equal(multiCsv.corridor.waypoints.length, 2);
});

test('C-15, C-16, C-19, C-21, C-22, C-26: antimeridian, sub-stepping, GPX roundtrip timing, glareStats, invalid Date, polar az, M2 alignment', () => {
  // Antimeridian crossing stays in daylight at local noon
  const fiji = {
    id: 'fiji', city: 'Fiji', line: 'Cross', shortLabel: 'FJ',
    outboundLabel: 'W -> E', returnLabel: 'E -> W', utcOffsetMin: 720, timezoneLabel: 'UTC+12', note: '',
    waypoints: [
      { name: 'W', lat: -16.5, lon: 179.9, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'E', lat: -16.5, lon: -179.9, minutesFromPrev: 30, tunnelFromPrev: false },
    ],
  };
  const fA = analyzeCorridor(fiji, dateFromCorridorLocalTime(2026, 6, 21, 12, 0, 720), 'outbound', 'shade', 'forward');
  assert.ok(fA.segments[0].sunAltitudeDeg > 45, `expected Fiji noon > 45 deg, got ${fA.segments[0].sunAltitudeDeg}`);
  assert.notEqual(fA.seatRecommendation, 'NIGHT');

  // 240-min segment crossing sunrise is NOT classified as NIGHT
  const longCor = {
    id: 'long', city: 'L', line: 'L', shortLabel: 'L',
    outboundLabel: 'A -> B', returnLabel: 'B -> A', utcOffsetMin: 0, timezoneLabel: 'UTC', note: '',
    waypoints: [
      { name: 'A', lat: 45, lon: 0, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'B', lat: 46, lon: 0, minutesFromPrev: 240, tunnelFromPrev: false },
    ],
  };
  const longA = analyzeCorridor(longCor, new Date('2026-03-20T04:00:00Z'), 'outbound', 'shade', 'forward');
  assert.notEqual(longA.seatRecommendation, 'NIGHT');
  assert.ok(longA.rightSunMin > 60);

  // GPX export -> import preserves total duration exactly
  const m6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const gpx = exportCorridorToGpx(m6);
  const back = parseGpx(gpx, m6.line, m6.shortLabel, m6.utcOffsetMin);
  assert.equal(back.ok, true);
  if (back.ok) {
    const origA = analyzeCorridor(m6, new Date('2026-06-21T12:00:00Z'), 'outbound', 'shade', 'forward');
    const backA = analyzeCorridor(back.corridor, new Date('2026-06-21T12:00:00Z'), 'outbound', 'shade', 'forward');
    assert.equal(backA.totalMin, origA.totalMin);
    assert.equal(backA.tunnelMin, origA.tunnelMin);
  }

  // Night glareRatio is 1 (not 9.9), mean intensity never exceeds 1.0
  const nightA = analyzeCorridor(m6, dateFromCorridorLocalTime(2026, 12, 21, 2, 0, 60, m6.ianaTz), 'outbound', 'shade', 'forward');
  assert.equal(computeGlareStats(nightA).glareRatio, 1);
  const shortA = analyzeCorridor({
    id: 's', city: 'S', line: 'S', shortLabel: 'S', outboundLabel: 'A->B', returnLabel: 'B->A',
    utcOffsetMin: 0, timezoneLabel: 'UTC', note: '',
    waypoints: [
      { name: 'A', lat: 0, lon: 0, minutesFromPrev: 0, tunnelFromPrev: false },
      { name: 'B', lat: 0.01, lon: 0, minutesFromPrev: 1.4, tunnelFromPrev: false },
    ],
  }, new Date('2026-03-20T06:20:00Z'), 'outbound', 'shade', 'forward');
  assert.ok(computeGlareStats(shortA).meanRightI <= 1.0);

  // Invalid date returns explicit invalidInput flag instead of NaN RIGHT
  const badA = analyzeCorridor(m6, new Date('invalid'), 'outbound', 'shade', 'forward');
  assert.equal(badA.invalidInput, true);
  assert.equal(badA.seatRecommendation, 'EITHER');
  assert.equal(formatUtcOffset(Number.NaN), 'UTC+0');

  // Near-pole azimuth stays smooth (~89.6 deg, not discontinuous 180 deg)
  const pAz = getSolarPosition(new Date('2026-06-21T06:00:00Z'), 89.99999, 0).azimuthDeg;
  assert.ok(pAz > 80 && pAz < 100, `expected near-90 polar az, got ${pAz}`);

  // SAMPLE_GPX aligns with built-in paris-m2 coordinates (< 1 m separation)
  const m2 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m2');
  const m2s = importCorridorFile('sample.gpx', SAMPLE_GPX_CONTENT);
  assert.equal(m2s.ok, true);
  if (m2s.ok) {
    for (let i = 0; i < m2.waypoints.length; i++) {
      assert.ok(haversineKm(m2.waypoints[i].lat, m2.waypoints[i].lon, m2s.corridor.waypoints[i].lat, m2s.corridor.waypoints[i].lon) < 0.001);
    }
  }
});
