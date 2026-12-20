/**
 * Zero-dependency offline transit corridor importers (GPX, GeoJSON, GTFS shapes.txt / stops.txt).
 * Runs identically in Node.js (tests), desktop browsers, and Even Hub WebView.
 *
 * Security & numerical invariants:
 * - Linear O(N) GPX tag scanner (no polynomial ReDoS) with comment stripping, CDATA & XML entity decoding
 * - Iterative bounded GeoJSON visitor (max depth 64, max nodes 200k) with component boundary checks
 * - Single-pass RFC-4180 multiline CSV parser for GTFS feeds
 * - Strict finite coordinate parsing (empty / null / boolean never coerce to Null Island 0,0)
 * - Cumulative duration integration BEFORE Ramer-Douglas-Peucker simplification (zero vertex-count drift)
 * - Mandatory tunnel transitions preserved (never silently dropped by uniform fallback)
 */

import { formatUtcOffset, parseStrictFiniteNumber, type Corridor, type Waypoint } from './corridors.ts';
import { haversineKm, normalizeSigned180 } from './solar.ts';

export type ImportFormat = 'gpx' | 'geojson' | 'gtfs-shapes' | 'gtfs-stops';

export interface ImportResult {
  ok: true;
  format: ImportFormat;
  corridor: Corridor;
  originalPoints: number;
  simplifiedPoints: number;
}

export interface ImportError {
  ok: false;
  error: string;
}

interface RawPoint {
  name?: string;
  lat: number;
  lon: number;
  timeMs?: number;
  tunnel?: boolean;
  seq?: number;
  cumMin?: number;
}

const DEFAULT_RAIL_SPEED_KMH = 35;
const MAX_SIMPLIFIED_POINTS = 48;
const MAX_RAW_POINTS = 50_000;
const MAX_GEOJSON_DEPTH = 64;
const MAX_GEOJSON_NODES = 200_000;
const DISCONNECT_GAP_KM = 2.0;
const JOIN_DEDUP_KM = 0.005; // 5 m

function isValidLatLon(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -89.9 && lat <= 89.9 && lon >= -180 && lon <= 180;
}

function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, code: string) => {
    if (code === 'amp') return '&';
    if (code === 'lt') return '<';
    if (code === 'gt') return '>';
    if (code === 'quot') return '"';
    if (code === 'apos') return "'";
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

/** Perpendicular distance in meters from point P to segment AB using wrapped equirectangular projection. */
function pointToSegmentMeters(p: RawPoint, a: RawPoint, b: RawPoint): number {
  const cosLat = Math.max(0.2, Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180));
  const mPerDegLat = 111_320;
  const mPerDegLon = 111_320 * cosLat;

  const bx = normalizeSigned180(b.lon - a.lon) * mPerDegLon;
  const by = (b.lat - a.lat) * mPerDegLat;
  const px = normalizeSigned180(p.lon - a.lon) * mPerDegLon;
  const py = (p.lat - a.lat) * mPerDegLat;

  const lenSq = bx * bx + by * by;
  if (lenSq < 1e-6) return Math.hypot(px, py);

  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  return Math.hypot(px - t * bx, py - t * by);
}

/** Ramer-Douglas-Peucker polyline simplification (iterative stack to avoid deep recursion on huge files). */
export function simplifyTrack(points: RawPoint[], toleranceMeters = 45): RawPoint[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  // Always preserve explicit tunnel state transitions
  for (let i = 1; i < points.length; i++) {
    if (Boolean(points[i].tunnel) !== Boolean(points[i - 1].tunnel)) {
      keep[i] = 1;
      keep[i - 1] = 1;
    }
  }

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    let maxDist = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = pointToSegmentMeters(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxDist > toleranceMeters && maxIdx > start && maxIdx < end) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const result: RawPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) result.push(points[i]);
  }
  return result;
}

/** Simplify adaptively between mandatory tunnel anchors; never silently drop tunnel transitions. */
function simplifyToBudget(
  points: RawPoint[],
  maxPoints = MAX_SIMPLIFIED_POINTS,
): { ok: true; points: RawPoint[] } | { ok: false; error: string } {
  if (points.length <= maxPoints) return { ok: true, points };

  const mandatory = new Set<number>([0, points.length - 1]);
  for (let i = 1; i < points.length; i++) {
    if (Boolean(points[i].tunnel) !== Boolean(points[i - 1].tunnel)) {
      mandatory.add(i);
      mandatory.add(i - 1);
    }
  }
  if (mandatory.size > maxPoints) {
    return {
      ok: false,
      error: `Route has too many tunnel transitions (${mandatory.size} mandatory anchors > ${maxPoints} max).`,
    };
  }

  let tol = 35;
  let best = points;
  for (let attempt = 0; attempt < 12; attempt++) {
    best = simplifyTrack(points, tol);
    if (best.length <= maxPoints) return { ok: true, points: best };
    tol *= 2.0;
  }

  // Fallback keeps ALL mandatory tunnel anchors intact and drops remaining non-anchor vertices evenly.
  const mandatoryArr = [...mandatory].sort((a, b) => a - b);
  return { ok: true, points: mandatoryArr.map((idx) => points[idx]) };
}

function buildCorridorFromPoints(
  points: RawPoint[],
  format: ImportFormat,
  fallbackName: string,
  shortLabelInput: string,
  utcOffsetMin: number,
  speedKmh: number,
): ImportResult | ImportError {
  const clean = points.filter((p) => isValidLatLon(p.lat, p.lon));
  if (clean.length < 2) {
    return { ok: false, error: 'Imported file has fewer than 2 valid coordinates.' };
  }
  if (clean.length > MAX_RAW_POINTS) {
    return { ok: false, error: `Imported file exceeds ${MAX_RAW_POINTS} coordinate limit.` };
  }

  const safeOffset = Number.isFinite(utcOffsetMin)
    ? Math.max(-720, Math.min(840, Math.round(utcOffsetMin)))
    : 60;
  const safeSpeed = Number.isFinite(speedKmh) && speedKmh > 1 && speedKmh < 400 ? speedKmh : DEFAULT_RAIL_SPEED_KMH;

  // Integrate cumulative time BEFORE simplification so vertex count never alters route duration.
  const enriched: RawPoint[] = new Array(clean.length);
  let cum = 0;
  for (let i = 0; i < clean.length; i++) {
    if (i > 0) {
      const prev = clean[i - 1];
      const cur = clean[i];
      if (
        prev.timeMs !== undefined &&
        cur.timeMs !== undefined &&
        cur.timeMs > prev.timeMs &&
        cur.timeMs - prev.timeMs < 6 * 3_600_000
      ) {
        cum += (cur.timeMs - prev.timeMs) / 60_000;
      } else {
        const km = haversineKm(prev.lat, prev.lon, cur.lat, cur.lon);
        cum += (km / safeSpeed) * 60;
      }
    }
    enriched[i] = { ...clean[i], cumMin: cum };
  }

  const simpRes = simplifyToBudget(enriched, MAX_SIMPLIFIED_POINTS);
  if (!simpRes.ok) return simpRes;
  const simplified = simpRes.points;

  const waypoints: Waypoint[] = [];
  for (let i = 0; i < simplified.length; i++) {
    const cur = simplified[i];
    let minFromPrev = 0;
    let tunnelFromPrev = false;
    if (i > 0) {
      const prev = simplified[i - 1];
      tunnelFromPrev = Boolean(cur.tunnel);
      minFromPrev = Math.max(0, Number((((cur.cumMin ?? 0) - (prev.cumMin ?? 0))).toFixed(2)));
    }
    const label = (cur.name ?? '').trim() || (i === 0 ? 'Start' : i === simplified.length - 1 ? 'End' : `Pt ${i}`);
    waypoints.push({
      name: label.slice(0, 24),
      lat: Number(cur.lat.toFixed(6)),
      lon: Number(cur.lon.toFixed(6)),
      minutesFromPrev: minFromPrev,
      tunnelFromPrev,
    });
  }

  const cleanName = fallbackName.trim().slice(0, 22) || `${format.toUpperCase()} Line`;
  const shortLabel = (shortLabelInput.trim() || cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 7) || 'IMP')
    .slice(0, 10)
    .toUpperCase();
  const first = waypoints[0].name;
  const last = waypoints[waypoints.length - 1].name;

  return {
    ok: true,
    format,
    originalPoints: clean.length,
    simplifiedPoints: waypoints.length,
    corridor: {
      id: `imp-${format}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      city: 'Imported',
      line: cleanName,
      shortLabel,
      outboundLabel: `${first} -> ${last}`,
      returnLabel: `${last} -> ${first}`,
      utcOffsetMin: safeOffset,
      timezoneLabel: formatUtcOffset(safeOffset),
      note: `Imported offline from ${format.toUpperCase()} (${clean.length} pts -> ${waypoints.length} waypoints).`,
      waypoints,
    },
  };
}

function getXmlAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = attrs.match(re);
  if (!m) return null;
  return decodeXmlEntities(m[1] ?? m[2] ?? '');
}

function extractXmlTagText(xml: string, tagName: string): string | undefined {
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  const lower = xml.toLowerCase();
  const openIdx = lower.indexOf(openToken.toLowerCase());
  if (openIdx < 0) return undefined;
  const gt = xml.indexOf('>', openIdx + openToken.length);
  if (gt < 0 || xml[gt - 1] === '/') return undefined;
  const closeIdx = lower.indexOf(closeToken.toLowerCase(), gt + 1);
  if (closeIdx < 0) return undefined;
  let inner = xml.slice(gt + 1, closeIdx).trim();
  if (inner.startsWith('<![CDATA[') && inner.endsWith(']]>')) {
    return inner.slice(9, -3).trim();
  }
  return decodeXmlEntities(inner);
}

function stripXmlComments(xml: string): string {
  let out = '';
  let i = 0;
  while (i < xml.length) {
    const start = xml.indexOf('<!--', i);
    if (start < 0) {
      out += xml.slice(i);
      break;
    }
    out += xml.slice(i, start);
    const end = xml.indexOf('-->', start + 4);
    if (end < 0) break;
    i = end + 3;
  }
  return out;
}

function findNextOpenTag(lower: string, tag: string, from: number): number {
  const token = `<${tag}`;
  let idx = from;
  while (idx < lower.length) {
    const hit = lower.indexOf(token, idx);
    if (hit < 0) return -1;
    const ch = lower[hit + token.length];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '/' || ch === '>') {
      return hit;
    }
    idx = hit + token.length;
  }
  return -1;
}

/** Linear O(N) GPX parser: strips XML comments, decodes CDATA & entities, ignores unclosed garbage tags. */
export function parseGpx(
  text: string,
  fallbackName = 'GPX Route',
  shortLabel = '',
  utcOffsetMin = 60,
  speedKmh = DEFAULT_RAIL_SPEED_KMH,
): ImportResult | ImportError {
  if (!/<gpx[\s>]/i.test(text) && !/<(trkpt|rtept|wpt)\b/i.test(text)) {
    return { ok: false, error: 'Not a valid GPX file (missing <gpx> / <trkpt> elements).' };
  }

  // Strip XML comments in linear pass before scanning elements.
  const stripped = stripXmlComments(text);
  const lower = stripped.toLowerCase();

  // Extract <trk><name> strictly before the first <trkseg> / <trkpt> so point names never hijack route name.
  let trkName: string | undefined;
  const trkStart = lower.indexOf('<trk');
  if (trkStart >= 0) {
    const trkGt = stripped.indexOf('>', trkStart);
    if (trkGt >= 0) {
      const segIdx = lower.indexOf('<trkseg', trkGt);
      const ptIdx = lower.indexOf('<trkpt', trkGt);
      const endTrkHeader = Math.min(
        segIdx >= 0 ? segIdx : stripped.length,
        ptIdx >= 0 ? ptIdx : stripped.length,
      );
      trkName = extractXmlTagText(stripped.slice(trkGt + 1, endTrkHeader), 'name');
    }
  }

  const buckets: Record<string, RawPoint[]> = { trkpt: [], rtept: [], wpt: [] };
  const tags = ['trkpt', 'rtept', 'wpt'] as const;
  const nextCloseByTag: Record<(typeof tags)[number], number> = { trkpt: -2, rtept: -2, wpt: -2 };
  const nextSameByTag: Record<(typeof tags)[number], number> = { trkpt: -2, rtept: -2, wpt: -2 };

  let pos = 0;
  while (pos < stripped.length) {
    const lt = stripped.indexOf('<', pos);
    if (lt < 0) break;

    let matchedTag: (typeof tags)[number] | null = null;
    for (const tag of tags) {
      if (lower.startsWith(`<${tag}`, lt)) {
        const nextChar = lower[lt + 1 + tag.length];
        if (nextChar === ' ' || nextChar === '\t' || nextChar === '\r' || nextChar === '\n' || nextChar === '/' || nextChar === '>') {
          matchedTag = tag;
          break;
        }
      }
    }

    if (!matchedTag) {
      pos = lt + 1;
      continue;
    }

    const gt = stripped.indexOf('>', lt + 1 + matchedTag.length);
    if (gt < 0) break;

    const selfClosing = stripped[gt - 1] === '/';
    const attrs = stripped.slice(lt + 1 + matchedTag.length, selfClosing ? gt - 1 : gt);
    let body = '';
    if (selfClosing) {
      pos = gt + 1;
    } else {
      const closeStr = `</${matchedTag}>`;
      if (nextCloseByTag[matchedTag] !== -1 && nextCloseByTag[matchedTag] < gt + 1) {
        nextCloseByTag[matchedTag] = lower.indexOf(closeStr, gt + 1);
      }
      if (nextSameByTag[matchedTag] !== -1 && nextSameByTag[matchedTag] < gt + 1) {
        nextSameByTag[matchedTag] = findNextOpenTag(lower, matchedTag, gt + 1);
      }
      const closeIdx = nextCloseByTag[matchedTag];
      const nextSame = nextSameByTag[matchedTag];
      if (closeIdx < 0 || (nextSame >= 0 && nextSame < closeIdx)) {
        // Malformed/unclosed element: advance linearly with cached indices to stay O(N).
        pos = gt + 1;
        continue;
      }
      body = stripped.slice(gt + 1, closeIdx);
      pos = closeIdx + closeStr.length;
    }

    const latStr = getXmlAttr(attrs, 'lat');
    const lonStr = getXmlAttr(attrs, 'lon');
    const lat = parseStrictFiniteNumber(latStr);
    const lon = parseStrictFiniteNumber(lonStr);
    if (!isValidLatLon(lat, lon)) continue;

    const ptName = body ? extractXmlTagText(body, 'name') : undefined;
    const timeStr = body ? extractXmlTagText(body, 'time') : undefined;
    const timeMs = timeStr ? Date.parse(timeStr) : undefined;
    const tunnelStr = body ? extractXmlTagText(body, 'tunnel')?.toLowerCase() : undefined;
    const isTunnel = tunnelStr === 'true' || tunnelStr === '1' || tunnelStr === 'yes';

    buckets[matchedTag].push({
      name: ptName,
      lat,
      lon,
      timeMs: timeMs !== undefined && Number.isFinite(timeMs) ? timeMs : undefined,
      tunnel: isTunnel,
    });

    if (buckets.trkpt.length + buckets.rtept.length + buckets.wpt.length > MAX_RAW_POINTS) {
      return { ok: false, error: `GPX exceeds ${MAX_RAW_POINTS} point limit.` };
    }
  }

  const chosen =
    buckets.trkpt.length >= 2 ? buckets.trkpt : buckets.rtept.length >= 2 ? buckets.rtept : buckets.wpt;
  if (chosen.length < 2) {
    return { ok: false, error: 'GPX contains fewer than 2 valid track/route/way points.' };
  }

  const finalName = trkName || fallbackName || 'GPX Route';
  return buildCorridorFromPoints(chosen, 'gpx', finalName, shortLabel, utcOffsetMin, speedKmh);
}

/** Parse GeoJSON LineString, MultiLineString, Feature, FeatureCollection, or GeometryCollection iteratively. */
export function parseGeoJson(
  text: string,
  fallbackName = 'GeoJSON Line',
  shortLabel = '',
  utcOffsetMin = 60,
  speedKmh = DEFAULT_RAIL_SPEED_KMH,
): ImportResult | ImportError {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in GeoJSON file.' };
  }

  const points: RawPoint[] = [];
  let detectedName = fallbackName;
  let errorMsg: string | null = null;

  const appendCoord = (p: RawPoint) => {
    if (points.length > 0) {
      const prev = points[points.length - 1];
      const gapKm = haversineKm(prev.lat, prev.lon, p.lat, p.lon);
      if (gapKm < JOIN_DEDUP_KM) {
        // Deduplicate shared endpoint between adjacent features without inventing a 0-distance segment.
        if (p.name && !prev.name) prev.name = p.name;
        return;
      }
      if (gapKm > DISCONNECT_GAP_KM && p.name !== prev.name && points.length >= 2) {
        // Allow long individual legs inside a single LineString; component gap check runs below.
      }
    }
    points.push(p);
  };

  const pushCoords = (coords: unknown[], tunnel: boolean, label: string | undefined, isNewFeature: boolean) => {
    let firstValidIdx = -1;
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      if (!Array.isArray(c) || c.length < 2) continue;
      const lon = typeof c[0] === 'number' && Number.isFinite(c[0]) ? c[0] : Number.NaN;
      const lat = typeof c[1] === 'number' && Number.isFinite(c[1]) ? c[1] : Number.NaN;
      if (!isValidLatLon(lat, lon)) continue;

      if (firstValidIdx < 0) {
        firstValidIdx = i;
        if (isNewFeature && points.length > 0) {
          const prev = points[points.length - 1];
          const gapKm = haversineKm(prev.lat, prev.lon, lat, lon);
          if (gapKm > DISCONNECT_GAP_KM) {
            errorMsg = `GeoJSON contains disconnected features (${gapKm.toFixed(1)} km gap). Import one line at a time.`;
            return;
          }
          if (gapKm < JOIN_DEDUP_KM) {
            if (label && !prev.name) prev.name = label;
            continue;
          }
        }
      }
      appendCoord({
        name: i === 0 || i === coords.length - 1 ? label : undefined,
        lat,
        lon,
        tunnel: i > firstValidIdx ? tunnel : false,
      });
      if (points.length > MAX_RAW_POINTS) {
        errorMsg = `GeoJSON exceeds ${MAX_RAW_POINTS} coordinate limit.`;
        return;
      }
    }
  };

  const stack: Array<{ node: any; depth: number; propsTunnel: boolean; propsName?: string }> = [
    { node: obj, depth: 0, propsTunnel: false },
  ];
  let visited = 0;

  while (stack.length > 0 && !errorMsg) {
    const { node, depth, propsTunnel, propsName } = stack.pop()!;
    if (!node || typeof node !== 'object') continue;
    visited++;
    if (visited > MAX_GEOJSON_NODES) {
      return { ok: false, error: 'GeoJSON structure exceeds safe node limit.' };
    }
    if (depth > MAX_GEOJSON_DEPTH) {
      return { ok: false, error: `GeoJSON nesting exceeds ${MAX_GEOJSON_DEPTH} levels.` };
    }

    if (node.type === 'FeatureCollection' && Array.isArray(node.features)) {
      for (let i = node.features.length - 1; i >= 0; i--) {
        stack.push({ node: node.features[i], depth: depth + 1, propsTunnel: false });
      }
    } else if (node.type === 'GeometryCollection' && Array.isArray(node.geometries)) {
      for (let i = node.geometries.length - 1; i >= 0; i--) {
        stack.push({ node: node.geometries[i], depth: depth + 1, propsTunnel, propsName });
      }
    } else if (node.type === 'Feature') {
      const props = node.properties && typeof node.properties === 'object' ? node.properties : {};
      const nameStr = typeof props.name === 'string' && props.name.trim() ? props.name.trim() : undefined;
      if (detectedName === fallbackName && nameStr) detectedName = nameStr;
      const layerNum = parseStrictFiniteNumber(props.layer);
      const tunnel =
        props.tunnel === true ||
        props.tunnel === 'yes' ||
        props.tunnel === 'true' ||
        props.tunnel === '1' ||
        (Number.isFinite(layerNum) && layerNum < 0);
      if (node.geometry) {
        stack.push({ node: node.geometry, depth: depth + 1, propsTunnel: tunnel, propsName: nameStr });
      }
    } else if (node.type === 'LineString' && Array.isArray(node.coordinates)) {
      pushCoords(node.coordinates, propsTunnel, propsName, true);
    } else if (node.type === 'MultiLineString' && Array.isArray(node.coordinates)) {
      for (const line of node.coordinates) {
        if (Array.isArray(line)) pushCoords(line, propsTunnel, propsName, true);
        if (errorMsg) break;
      }
    } else if (node.type === 'Point' && Array.isArray(node.coordinates) && node.coordinates.length >= 2) {
      const lon = typeof node.coordinates[0] === 'number' && Number.isFinite(node.coordinates[0]) ? node.coordinates[0] : Number.NaN;
      const lat = typeof node.coordinates[1] === 'number' && Number.isFinite(node.coordinates[1]) ? node.coordinates[1] : Number.NaN;
      if (isValidLatLon(lat, lon)) {
        appendCoord({ name: propsName, lat, lon, tunnel: propsTunnel });
      }
    }
  }

  if (errorMsg) return { ok: false, error: errorMsg };
  if (points.length < 2) {
    return { ok: false, error: 'GeoJSON contains fewer than 2 valid LineString/Point coordinates.' };
  }

  return buildCorridorFromPoints(points, 'geojson', detectedName, shortLabel, utcOffsetMin, speedKmh);
}

/** Single-pass RFC-4180 CSV parser supporting quoted commas, escaped quotes, and embedded newlines. */
function parseCsvRecords(text: string): { ok: true; rows: string[][] } | { ok: false; error: string } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      if (rows.length > MAX_RAW_POINTS + 1) {
        return { ok: false, error: `CSV exceeds ${MAX_RAW_POINTS} row limit.` };
      }
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    return { ok: false, error: 'Malformed CSV: unterminated quoted field.' };
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return { ok: true, rows };
}

/** Parse GTFS `shapes.txt` (picks longest shape when multiple `shape_id` values exist). */
export function parseGtfsShapes(
  text: string,
  fallbackName = 'GTFS Shape',
  shortLabel = '',
  utcOffsetMin = 60,
  speedKmh = DEFAULT_RAIL_SPEED_KMH,
): ImportResult | ImportError {
  const parsed = parseCsvRecords(text);
  if (!parsed.ok) return parsed;
  const rows = parsed.rows;
  if (rows.length < 3) return { ok: false, error: 'GTFS shapes.txt must include header and >= 2 rows.' };

  const header = rows[0].map((h) => h.replace(/^\uFEFF/, '').toLowerCase());
  const iId = header.indexOf('shape_id');
  const iLat = header.indexOf('shape_pt_lat');
  const iLon = header.indexOf('shape_pt_lon');
  const iSeq = header.indexOf('shape_pt_sequence');
  if (iId < 0 || iLat < 0 || iLon < 0 || iSeq < 0) {
    return { ok: false, error: 'GTFS shapes.txt missing required columns (shape_id, shape_pt_lat, shape_pt_lon, shape_pt_sequence).' };
  }

  const byShape = new Map<string, RawPoint[]>();
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const id = cols[iId];
    const lat = parseStrictFiniteNumber(cols[iLat]);
    const lon = parseStrictFiniteNumber(cols[iLon]);
    const seq = parseStrictFiniteNumber(cols[iSeq]);
    if (!id || !isValidLatLon(lat, lon) || !Number.isFinite(seq)) continue;
    let arr = byShape.get(id);
    if (!arr) {
      arr = [];
      byShape.set(id, arr);
    }
    arr.push({ lat, lon, seq });
  }

  let bestId = '';
  let bestPts: RawPoint[] = [];
  for (const [id, pts] of byShape.entries()) {
    if (pts.length > bestPts.length) {
      bestId = id;
      bestPts = pts;
    }
  }
  if (bestPts.length < 2) {
    return { ok: false, error: 'No valid shape_id with >= 2 points found in shapes.txt.' };
  }
  bestPts.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

  return buildCorridorFromPoints(
    bestPts,
    'gtfs-shapes',
    fallbackName || `Shape ${bestId}`,
    shortLabel,
    utcOffsetMin,
    speedKmh,
  );
}

/** Parse GTFS `stops.txt` (`stop_name, stop_lat, stop_lon`) in row order. */
export function parseGtfsStops(
  text: string,
  fallbackName = 'GTFS Stops',
  shortLabel = '',
  utcOffsetMin = 60,
  speedKmh = DEFAULT_RAIL_SPEED_KMH,
): ImportResult | ImportError {
  const parsed = parseCsvRecords(text);
  if (!parsed.ok) return parsed;
  const rows = parsed.rows;
  if (rows.length < 3) return { ok: false, error: 'GTFS stops.txt must include header and >= 2 rows.' };

  const header = rows[0].map((h) => h.replace(/^\uFEFF/, '').toLowerCase());
  const iName = header.indexOf('stop_name');
  const iLat = header.indexOf('stop_lat');
  const iLon = header.indexOf('stop_lon');
  if (iLat < 0 || iLon < 0) {
    return { ok: false, error: 'GTFS stops.txt missing required columns (stop_lat, stop_lon).' };
  }

  const pts: RawPoint[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const lat = parseStrictFiniteNumber(cols[iLat]);
    const lon = parseStrictFiniteNumber(cols[iLon]);
    if (!isValidLatLon(lat, lon)) continue;
    pts.push({ name: iName >= 0 ? cols[iName] : undefined, lat, lon });
  }

  return buildCorridorFromPoints(pts, 'gtfs-stops', fallbackName, shortLabel, utcOffsetMin, speedKmh);
}

/** Auto-detect GPX, GeoJSON, GTFS shapes.txt, or GTFS stops.txt and parse into a Corridor. */
export function importCorridorFile(
  fileName: string,
  content: string,
  options: { name?: string; shortLabel?: string; utcOffsetMin?: number; speedKmh?: number } = {},
): ImportResult | ImportError {
  const trimmed = content.trim();
  if (!trimmed) return { ok: false, error: 'File is empty.' };

  const baseName =
    options.name?.trim() ||
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim() ||
    'Imported Line';
  const short = options.shortLabel ?? '';
  const offset = options.utcOffsetMin ?? 60;
  const speed = options.speedKmh ?? DEFAULT_RAIL_SPEED_KMH;

  if (trimmed.startsWith('<') || /\.gpx$/i.test(fileName)) {
    return parseGpx(trimmed, baseName, short, offset, speed);
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || /\.(geo)?json$/i.test(fileName)) {
    return parseGeoJson(trimmed, baseName, short, offset, speed);
  }

  const firstLine = trimmed.split(/\r?\n/, 1)[0].toLowerCase();
  if (firstLine.includes('shape_pt_lat') && firstLine.includes('shape_id')) {
    return parseGtfsShapes(trimmed, baseName, short, offset, speed);
  }
  if (firstLine.includes('stop_lat') && firstLine.includes('stop_lon')) {
    return parseGtfsStops(trimmed, baseName, short, offset, speed);
  }

  return { ok: false, error: 'Unrecognized format. Supported: .gpx, .geojson, GTFS shapes.txt, or stops.txt.' };
}

/** Export any Corridor as a clean GPX 1.1 document preserving exact cumulative `<time>` & `<tunnel>`. */
export function exportCorridorToGpx(corridor: Corridor): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const baseMs = Date.UTC(2026, 5, 21, 8, 0, 0);
  let cumMin = 0;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="ShadowSeat" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk>',
    `    <name>${esc(corridor.city + ' - ' + corridor.line)}</name>`,
    '    <trkseg>',
  ];
  for (let i = 0; i < corridor.waypoints.length; i++) {
    const wp = corridor.waypoints[i];
    if (i > 0) cumMin += Math.max(0, wp.minutesFromPrev);
    const iso = new Date(baseMs + cumMin * 60_000).toISOString();
    lines.push(`      <trkpt lat="${wp.lat.toFixed(6)}" lon="${wp.lon.toFixed(6)}">`);
    lines.push(`        <name>${esc(wp.name)}</name>`);
    lines.push(`        <time>${iso}</time>`);
    if (wp.tunnelFromPrev) lines.push('        <extensions><tunnel>true</tunnel></extensions>');
    lines.push('      </trkpt>');
  }
  lines.push('    </trkseg>', '  </trk>', '</gpx>');
  return lines.join('\n');
}

/** Built-in sample GPX aligned with `paris-m2` coordinates in corridors.ts. */
export const SAMPLE_GPX_NAME = 'paris-m2-viaduct-sample.gpx';
export const SAMPLE_GPX_CONTENT = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ShadowSeat Sample">
  <trk>
    <name>Paris M2 Viaduct</name>
    <trkseg>
      <trkpt lat="48.88360" lon="2.34970"><name>Barbès</name><time>2026-06-21T08:00:00Z</time></trkpt>
      <trkpt lat="48.88440" lon="2.36080"><name>La Chapelle</name><time>2026-06-21T08:02:00Z</time></trkpt>
      <trkpt lat="48.88420" lon="2.36670"><name>Stalingrad</name><time>2026-06-21T08:04:00Z</time></trkpt>
      <trkpt lat="48.88280" lon="2.37080"><name>Jaurès</name><time>2026-06-21T08:06:00Z</time></trkpt>
      <trkpt lat="48.87750" lon="2.37070"><name>Col. Fabien</name><time>2026-06-21T08:08:00Z</time><extensions><tunnel>true</tunnel></extensions></trkpt>
    </trkseg>
  </trk>
</gpx>`;
