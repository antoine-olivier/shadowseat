import assert from 'node:assert/strict';
import test from 'node:test';
import {
  forwardBearingDeg,
  getSolarPosition,
  haversineKm,
  normalizeSigned180,
} from './solar.ts';
import { BUILTIN_CORRIDORS, parseCustomCorridorText } from './corridors.ts';
import {
  analyzeCorridor,
  computeSeasonalMatrix,
  dateFromCorridorLocalTime,
} from './exposure.ts';
import {
  buildG2Frame,
  buildTileHashes,
  computeGlareStats,
  DEFAULT_HUD_STYLE,
  G2_HEIGHT,
  G2_WIDTH,
  greyscaleToWaveguideRgba,
  HUD_STYLES,
} from './renderG2.ts';

test('NOAA solar position matches equinox solar noon in Paris (~41.1 deg alt, ~180 deg az)', () => {
  // 2026-03-20 11:58 UTC is very close to solar noon in Paris (lon ~2.35 E, EoT ~ -7.5 min)
  const d = new Date('2026-03-20T11:58:00Z');
  const pos = getSolarPosition(d, 48.8566, 2.3522);
  assert.ok(Math.abs(pos.altitudeDeg - 41.2) < 0.8, `expected ~41.2 deg, got ${pos.altitudeDeg}`);
  assert.ok(Math.abs(pos.azimuthDeg - 180) < 3, `expected ~180 deg south, got ${pos.azimuthDeg}`);
});

test('Summer solstice noon Paris altitude > 63 deg and winter solstice noon < 19 deg', () => {
  const summer = getSolarPosition(new Date('2026-06-21T11:52:00Z'), 48.8566, 2.3522);
  const winter = getSolarPosition(new Date('2026-12-21T11:49:00Z'), 48.8566, 2.3522);
  assert.ok(summer.altitudeDeg > 63.5 && summer.altitudeDeg < 66, `summer=${summer.altitudeDeg}`);
  assert.ok(winter.altitudeDeg > 16.5 && winter.altitudeDeg < 19.5, `winter=${winter.altitudeDeg}`);
});

test('Sunrise/sunset azimuth flips East -> West in Northern Hemisphere', () => {
  const morning = getSolarPosition(new Date('2026-06-21T06:00:00Z'), 48.8566, 2.3522);
  const evening = getSolarPosition(new Date('2026-06-21T18:00:00Z'), 48.8566, 2.3522);
  assert.ok(morning.azimuthDeg > 50 && morning.azimuthDeg < 120, `morning az=${morning.azimuthDeg}`);
  assert.ok(evening.azimuthDeg > 240 && evening.azimuthDeg < 310, `evening az=${evening.azimuthDeg}`);
});

test('Southern Hemisphere solar noon points North (~0 / 360 deg)', () => {
  // Sydney 2026-06-21 solar noon ~01:57 UTC (lon 151.21 E)
  const pos = getSolarPosition(new Date('2026-06-21T01:57:00Z'), -33.8688, 151.2093);
  assert.ok(pos.altitudeDeg > 31 && pos.altitudeDeg < 35, `sydney alt=${pos.altitudeDeg}`);
  assert.ok(pos.azimuthDeg < 10 || pos.azimuthDeg > 350, `sydney az=${pos.azimuthDeg}`);
});

test('forwardBearingDeg and haversineKm sanity checks', () => {
  const east = forwardBearingDeg(0, 0, 0, 1);
  assert.ok(Math.abs(east - 90) < 0.05);
  const south = forwardBearingDeg(48.87, 2.3, 48.85, 2.3);
  assert.ok(Math.abs(south - 180) < 0.05);
  const d = haversineKm(48.8566, 2.3522, 51.5074, -0.1278); // Paris -> London ~343 km
  assert.ok(d > 335 && d < 352, `paris-london=${d}`);
  assert.equal(normalizeSigned180(350), -10);
});

test('Morning westbound train gets East/SE sun on LEFT; eastbound gets sun on RIGHT -> SIT LEFT', () => {
  const nyc7 = BUILTIN_CORRIDORS.find((c) => c.id === 'nyc-7');
  const summerMorning = dateFromCorridorLocalTime(2026, 6, 21, 9, 30, nyc7.utcOffsetMin);
  const eastbound = analyzeCorridor(nyc7, summerMorning, 'outbound', 'shade', 'forward');
  const westbound = analyzeCorridor(nyc7, summerMorning, 'return', 'shade', 'forward');
  assert.equal(eastbound.sunnySide, 'RIGHT');
  assert.equal(eastbound.seatRecommendation, 'LEFT');
  assert.equal(westbound.sunnySide, 'LEFT');
  assert.equal(westbound.seatRecommendation, 'RIGHT');
  // Tunnels under Manhattan & East River excluded (7 + 9 = 16 min)
  assert.equal(eastbound.tunnelMin, 16);
});

test('Backward seat flips recommendation and sun/shade toggle flips preference', () => {
  const parisM6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const midday = dateFromCorridorLocalTime(2026, 6, 21, 13, 30, parisM6.utcOffsetMin);
  const shadeFwd = analyzeCorridor(parisM6, midday, 'outbound', 'shade', 'forward');
  const shadeBack = analyzeCorridor(parisM6, midday, 'outbound', 'shade', 'backward');
  const sunFwd = analyzeCorridor(parisM6, midday, 'outbound', 'sun', 'forward');
  assert.ok(shadeFwd.seatRecommendation === 'LEFT' || shadeFwd.seatRecommendation === 'RIGHT');
  assert.notEqual(shadeFwd.seatRecommendation, shadeBack.seatRecommendation);
  assert.notEqual(shadeFwd.seatRecommendation, sunFwd.seatRecommendation);
});

test('Night ride reports NIGHT cleanly with zero sun minutes', () => {
  const parisM6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const night = dateFromCorridorLocalTime(2026, 12, 21, 2, 0, parisM6.utcOffsetMin);
  const a = analyzeCorridor(parisM6, night, 'outbound', 'shade', 'forward');
  assert.equal(a.seatRecommendation, 'NIGHT');
  assert.equal(a.leftSunMin, 0);
  assert.equal(a.rightSunMin, 0);
});

test('Curved Clermont Tram A detects mid-ride sun flip when sun is due South', () => {
  const cfe = BUILTIN_CORRIDORS.find((c) => c.id === 'clermont-ta');
  const noon = dateFromCorridorLocalTime(2026, 10, 15, 13, 0, cfe.utcOffsetMin);
  const a = analyzeCorridor(cfe, noon, 'outbound', 'shade', 'forward');
  assert.ok(a.firstFlip !== null, 'expected sun to cross sides around Place de Jaude');
  assert.equal(a.tunnelMin, 0);
});

test('Seasonal matrix returns 12 valid months', () => {
  const parisM6 = BUILTIN_CORRIDORS.find((c) => c.id === 'paris-m6');
  const mat = computeSeasonalMatrix(parisM6, 7, 30, 2026, 'outbound', 'shade');
  assert.equal(mat.length, 12);
  assert.equal(mat[11].recommendation, 'NIGHT'); // 07:30–08:06 CET in Dec is strictly before Paris sunrise (~08:36)
  assert.ok(mat[5].recommendation === 'LEFT' || mat[5].recommendation === 'RIGHT');
});

test('Custom corridor parser validates hostile and valid inputs', () => {
  assert.equal(parseCustomCorridorText('Empty', 'E', '').ok, false);
  assert.equal(parseCustomCorridorText('BadLat', 'B', 'A, 999, 2\nB, 48, 2').ok, false);
  const good = parseCustomCorridorText(
    'My Line',
    'ML',
    'Start, 48.85, 2.30, 0, surface\nEnd, 48.85, 2.40, 12, tunnel',
    60,
  );
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.corridor.waypoints.length, 2);
    assert.equal(good.corridor.waypoints[1].tunnelFromPrev, true);
  }
});

test('Default Eclipse layout & waveguide phosphor tint sanity check', () => {
  assert.equal(DEFAULT_HUD_STYLE, 'eclipse');
  assert.equal(HUD_STYLES[0].id, 'eclipse');

  const parisM6 = BUILTIN_CORRIDORS[0];
  const midday = dateFromCorridorLocalTime(2026, 6, 21, 14, 0, parisM6.utcOffsetMin);
  const analysis = analyzeCorridor(parisM6, midday, 'outbound', 'shade', 'forward');
  const frame = buildG2Frame(parisM6, analysis, 'split', 'eclipse');
  assert.equal(frame.hint.text, '');
  assert.equal(frame.hint.textColor, 0);

  const sampleRgba = greyscaleToWaveguideRgba(new Uint8Array([0, 17 * 8, 255]));
  assert.equal(sampleRgba.length, 12);
  assert.ok(sampleRgba[5] > 100 && sampleRgba[9] > sampleRgba[5]);
});

test('All 4 watch-faces satisfy SDK 0.0.16 container bounds, zero overlap, and per-tile dirty hashing', () => {
  assert.equal(HUD_STYLES.length, 4);
  for (const style of HUD_STYLES) {
    assert.ok(style.images.length >= 1 && style.images.length <= 4, `${style.id} image count`);
    const all = [...style.images, style.capture];
    assert.ok(all.length <= 12, `${style.id} total count`);
    for (const r of style.images) {
      assert.ok(r.w >= 20 && r.w <= 288, `${style.id}.${r.name} width ${r.w}`);
      assert.ok(r.h >= 20 && r.h <= 144, `${style.id}.${r.name} height ${r.h}`);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= G2_WIDTH && r.y + r.h <= G2_HEIGHT, `${style.id}.${r.name} bounds`);
    }
    assert.ok(style.capture.x >= 0 && style.capture.y >= 0);
    assert.ok(style.capture.x + style.capture.w <= G2_WIDTH && style.capture.y + style.capture.h <= G2_HEIGHT);
    assert.ok(style.capture.textColor >= 0 && style.capture.textColor <= 4);

    // Zero overlap among all containers in the same watch-face
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        assert.equal(overlap, false, `${style.id}: ${a.name} overlaps ${b.name}`);
      }
    }
  }

  // Verify SBB mode toggle invalidates ONLY tile 1 (~44 ms flip!), while REV flips all 4 wearer-relative tiles
  const parisM6 = BUILTIN_CORRIDORS[0];
  const midday = dateFromCorridorLocalTime(2026, 6, 21, 14, 0, parisM6.utcOffsetMin);
  const aShade = analyzeCorridor(parisM6, midday, 'outbound', 'shade', 'forward');
  const aSun = analyzeCorridor(parisM6, midday, 'outbound', 'sun', 'forward');
  const aRev = analyzeCorridor(parisM6, midday, 'outbound', 'shade', 'backward');
  const hShade = buildTileHashes('sbb', parisM6, aShade);
  const hSun = buildTileHashes('sbb', parisM6, aSun);
  const hRev = buildTileHashes('sbb', parisM6, aRev);
  const changedMode = Object.keys(hShade).filter((k) => hShade[k] !== hSun[k]);
  const changedRev = Object.keys(hShade).filter((k) => hShade[k] !== hRev[k]);
  assert.deepEqual(changedMode, ['1']);
  assert.deepEqual(changedRev, ['1', '2', '3', '4']);

  // Verify London DLR glare breaks a 12m/12m tie via broadside vs glancing sun
  const dlr = BUILTIN_CORRIDORS.find((c) => c.id === 'london-dlr');
  const dlrDate = dateFromCorridorLocalTime(2026, 12, 20, 14, 35, dlr.utcOffsetMin, dlr.ianaTz);
  const dlrA = analyzeCorridor(dlr, dlrDate, 'outbound', 'shade', 'forward');
  const dlrGs = computeGlareStats(dlrA);
  assert.equal(dlrA.leftSunMin, 12);
  assert.equal(dlrA.rightSunMin, 12);
  assert.equal(dlrA.seatRecommendation, 'LEFT');
  assert.ok(dlrGs.glareRatio > 1.8);

  // Verify Paris M6 morning broadside glare genuinely overrides raw minute count (9m vs 6m)
  const m6GlareDate = dateFromCorridorLocalTime(2026, 3, 20, 8, 15, parisM6.utcOffsetMin, parisM6.ianaTz);
  const m6GlareA = analyzeCorridor(parisM6, m6GlareDate, 'outbound', 'shade', 'forward');
  const gs = computeGlareStats(m6GlareA);
  assert.ok(gs.glareOverridesMinutes, 'expected M6 broadside glare to override raw minutes');
  assert.ok(gs.glareRatio > 1.1);
});

test('All 10 built-in corridors (incl. French pack) have valid WGS84 coords and G2-safe frames', () => {
  assert.equal(BUILTIN_CORRIDORS.length, 10);
  const ids = new Set();
  for (const c of BUILTIN_CORRIDORS) {
    assert.ok(!ids.has(c.id), `duplicate corridor id ${c.id}`);
    ids.add(c.id);
    assert.ok(c.waypoints.length >= 3, `${c.id} needs >= 3 waypoints`);
    for (const wp of c.waypoints) {
      assert.ok(wp.lat >= -89.9 && wp.lat <= 89.9 && wp.lon >= -180 && wp.lon <= 180);
    }
    const midday = dateFromCorridorLocalTime(2026, 6, 21, 12, 30, c.utcOffsetMin);
    const analysis = analyzeCorridor(c, midday, 'outbound', 'shade', 'forward');
    assert.ok(analysis.totalMin > analysis.tunnelMin, `${c.id} must have surface segments`);
    const frame = buildG2Frame(c, analysis, 'split');
    assert.ok(frame.hint.text.length <= 80 && frame.imageKey.length > 0);
  }
});
