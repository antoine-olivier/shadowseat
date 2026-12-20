/**
 * Computes geometric sun exposure per segment along a corridor, choosing the optimal
 * window seat side (travel-relative or seat-relative when sitting backwards).
 */

import type { Corridor, Waypoint } from './corridors';
import { forwardBearingDeg, getSolarPosition, haversineKm, normalizeSigned180 } from './solar.ts';

export type Direction = 'outbound' | 'return';
export type PreferenceMode = 'shade' | 'sun';
export type SeatFacing = 'forward' | 'backward';
export type SunSide = 'left' | 'right' | 'center' | 'overhead' | 'night' | 'tunnel';

export interface SegmentExposure {
  index: number;
  from: string;
  to: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  bearingDeg: number;
  distanceKm: number;
  durationMin: number;
  startOffsetMin: number;
  tunnel: boolean;
  sunAltitudeDeg: number;
  sunAzimuthDeg: number;
  relativeAngleDeg: number;
  hitSide: SunSide;
  intensity: number;
}

export interface CorridorAnalysis {
  corridorId: string;
  direction: Direction;
  mode: PreferenceMode;
  facing: SeatFacing;
  departureTime: Date;
  totalMin: number;
  tunnelMin: number;
  leftSunMin: number;
  rightSunMin: number;
  totalMinExact?: number;
  tunnelMinExact?: number;
  leftSunMinExact?: number;
  rightSunMinExact?: number;
  leftWeighted: number;
  rightWeighted: number;
  midAltitudeDeg: number;
  midAzimuthDeg: number;
  travelRecommendation: 'LEFT' | 'RIGHT' | 'EITHER' | 'NIGHT' | 'TUNNEL';
  seatRecommendation: 'LEFT' | 'RIGHT' | 'EITHER' | 'NIGHT' | 'TUNNEL';
  sunnySide: 'LEFT' | 'RIGHT' | 'NONE';
  firstFlip: { atMin: number; station: string; toSide: 'LEFT' | 'RIGHT'; trainToSide?: 'LEFT' | 'RIGHT' } | null;
  segments: SegmentExposure[];
  exposureRibbon: string;
  invalidInput?: boolean;
}

const tzFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getTzFormatter(ianaTz: string): Intl.DateTimeFormat | null {
  if (tzFormatterCache.has(ianaTz)) return tzFormatterCache.get(ianaTz)!;
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaTz,
      timeZoneName: 'shortOffset',
    });
    tzFormatterCache.set(ianaTz, fmt);
    return fmt;
  } catch {
    return null;
  }
}

/** Resolve exact UTC offset in minutes for a UTC instant (offline Intl tzdb, fallback to fixed offset). */
export function resolveUtcOffsetMin(
  utcDate: Date,
  fallbackOffsetMin: number,
  ianaTz?: string,
): number {
  const safeFallback = Number.isFinite(fallbackOffsetMin) ? fallbackOffsetMin : 0;
  if (!ianaTz || !Number.isFinite(utcDate.getTime())) return safeFallback;
  const fmt = getTzFormatter(ianaTz);
  if (!fmt) return safeFallback;
  const part = fmt.formatToParts(utcDate).find((p) => p.type === 'timeZoneName')?.value ?? '';
  if (part === 'GMT' || part === 'UTC') return 0;
  const m = part.match(/^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/);
  if (!m) return safeFallback;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? '0'));
}

const IANA_ABBR_BY_OFFSET: Record<string, Record<number, string>> = {
  'Europe/Paris': { 60: 'CET', 120: 'CEST' },
  'Europe/London': { 0: 'GMT', 60: 'BST' },
  'America/New_York': { [-300]: 'EST', [-240]: 'EDT' },
  'Asia/Tokyo': { 540: 'JST' },
};

export function formatCorridorTimezone(corridor: Corridor, utcDate: Date): string {
  if (corridor.ianaTz && Number.isFinite(utcDate.getTime())) {
    const offsetMin = resolveUtcOffsetMin(utcDate, corridor.utcOffsetMin, corridor.ianaTz);
    const mapped = IANA_ABBR_BY_OFFSET[corridor.ianaTz]?.[offsetMin];
    if (mapped) return mapped;
    try {
      const name = new Intl.DateTimeFormat('en-US', {
        timeZone: corridor.ianaTz,
        timeZoneName: 'short',
      })
        .formatToParts(utcDate)
        .find((p) => p.type === 'timeZoneName')?.value;
      if (name) return name;
    } catch {
      // Fallback below
    }
  }
  return corridor.timezoneLabel;
}

function interpolateLon(lonA: number, lonB: number, frac: number): number {
  const delta = normalizeSigned180(lonB - lonA);
  return normalizeSigned180(lonA + delta * frac);
}

export interface SeasonalSample {
  monthIndex: number;
  monthLabel: string;
  recommendation: CorridorAnalysis['travelRecommendation'];
  leftSunMin: number;
  rightSunMin: number;
  midAltitudeDeg: number;
}

const HEAD_ON_DEADBAND_DEG = 15;
const OVERHEAD_ALTITUDE_DEG = 65;

function orderedWaypoints(corridor: Corridor, direction: Direction): Waypoint[] {
  if (direction === 'outbound') return corridor.waypoints;
  const src = corridor.waypoints;
  const rev: Waypoint[] = [];
  for (let i = src.length - 1; i >= 0; i--) {
    const nextOrig = src[i + 1];
    rev.push({
      name: src[i].name,
      lat: src[i].lat,
      lon: src[i].lon,
      minutesFromPrev: i === src.length - 1 ? 0 : nextOrig.minutesFromPrev,
      tunnelFromPrev: i === src.length - 1 ? false : nextOrig.tunnelFromPrev,
    });
  }
  return rev;
}

export function analyzeCorridor(
  corridor: Corridor,
  departureTime: Date,
  direction: Direction,
  mode: PreferenceMode,
  facing: SeatFacing,
): CorridorAnalysis {
  const pts = orderedWaypoints(corridor, direction);
  if (!Number.isFinite(departureTime.getTime()) || pts.length < 2) {
    return {
      corridorId: corridor.id,
      direction,
      mode,
      facing,
      departureTime: Number.isFinite(departureTime.getTime()) ? departureTime : new Date(0),
      totalMin: 0,
      tunnelMin: 0,
      leftSunMin: 0,
      rightSunMin: 0,
      totalMinExact: 0,
      tunnelMinExact: 0,
      leftSunMinExact: 0,
      rightSunMinExact: 0,
      leftWeighted: 0,
      rightWeighted: 0,
      midAltitudeDeg: 0,
      midAzimuthDeg: 0,
      travelRecommendation: 'EITHER',
      seatRecommendation: 'EITHER',
      sunnySide: 'NONE',
      firstFlip: null,
      segments: [],
      exposureRibbon: '............',
      invalidInput: true,
    };
  }

  const segments: SegmentExposure[] = [];

  let elapsedMin = 0;
  let tunnelMin = 0;
  let leftSunMin = 0;
  let rightSunMin = 0;
  let leftWeighted = 0;
  let rightWeighted = 0;
  let firstFlip: CorridorAnalysis['firstFlip'] = null;
  let prevSunSide: 'left' | 'right' | null = null;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const rawDur = Number.isFinite(b.minutesFromPrev) ? Math.max(0, b.minutesFromPrev) : 0;
    const durationMin = rawDur;
    const distanceKm = haversineKm(a.lat, a.lon, b.lat, b.lon);
    const isStationary = distanceKm < 0.001;
    const bearingDeg = isStationary ? 0 : forwardBearingDeg(a.lat, a.lon, b.lat, b.lon);

    const midTime = new Date(departureTime.getTime() + (elapsedMin + durationMin / 2) * 60_000);
    const midLat = (a.lat + b.lat) / 2;
    const midLon = interpolateLon(a.lon, b.lon, 0.5);
    const midSolar = getSolarPosition(midTime, midLat, midLon);
    const midRelDeg = normalizeSigned180(midSolar.azimuthDeg - bearingDeg);

    let hitSide: SunSide;
    let intensity = 0;

    if (b.tunnelFromPrev) {
      hitSide = 'tunnel';
      tunnelMin += durationMin;
    } else if (isStationary) {
      hitSide = 'center';
    } else if (durationMin <= 0) {
      hitSide = midSolar.altitudeDeg <= 0 ? 'night' : 'center';
    } else {
      // Sub-step integration (<= 10 min steps) prevents long segments from missing sunrise/sunset or flips.
      const steps = Math.max(1, Math.min(48, Math.ceil(durationMin / 10)));
      const subDur = durationMin / steps;
      let segLeftMin = 0;
      let segRightMin = 0;
      let segLeftW = 0;
      let segRightW = 0;
      let segNightMin = 0;
      let segOverMin = 0;
      let segCenterMin = 0;

      for (let k = 0; k < steps; k++) {
        const f = (k + 0.5) / steps;
        const subOffset = elapsedMin + f * durationMin;
        const subTime = new Date(departureTime.getTime() + subOffset * 60_000);
        const subLat = a.lat + (b.lat - a.lat) * f;
        const subLon = interpolateLon(a.lon, b.lon, f);
        const subSolar = getSolarPosition(subTime, subLat, subLon);
        const subRel = normalizeSigned180(subSolar.azimuthDeg - bearingDeg);

        if (subSolar.altitudeDeg <= 0) {
          segNightMin += subDur;
        } else if (subSolar.altitudeDeg >= OVERHEAD_ALTITUDE_DEG) {
          segOverMin += subDur;
        } else {
          const absRel = Math.abs(subRel);
          if (absRel < HEAD_ON_DEADBAND_DEG || absRel > 180 - HEAD_ON_DEADBAND_DEG) {
            segCenterMin += subDur;
          } else {
            const radAlt = (subSolar.altitudeDeg * Math.PI) / 180;
            const radRel = (absRel * Math.PI) / 180;
            const subI = Math.max(0.05, Math.min(1, Math.cos(radAlt) * Math.sin(radRel)));
            if (subRel > 0) {
              segRightMin += subDur;
              segRightW += subDur * subI;
              rightSunMin += subDur;
              rightWeighted += subDur * subI;
              if (!firstFlip && prevSunSide === 'left') {
                const trainToSide: 'LEFT' | 'RIGHT' = 'RIGHT';
                firstFlip = {
                  atMin: Math.round(elapsedMin + k * subDur),
                  station: k === 0 ? a.name : `${a.name}→${b.name}`,
                  trainToSide,
                  toSide: facing === 'backward' ? 'LEFT' : trainToSide,
                };
              }
              prevSunSide = 'right';
            } else {
              segLeftMin += subDur;
              segLeftW += subDur * subI;
              leftSunMin += subDur;
              leftWeighted += subDur * subI;
              if (!firstFlip && prevSunSide === 'right') {
                const trainToSide: 'LEFT' | 'RIGHT' = 'LEFT';
                firstFlip = {
                  atMin: Math.round(elapsedMin + k * subDur),
                  station: k === 0 ? a.name : `${a.name}→${b.name}`,
                  trainToSide,
                  toSide: facing === 'backward' ? 'RIGHT' : trainToSide,
                };
              }
              prevSunSide = 'left';
            }
          }
        }
      }

      if (segLeftW > 0 || segRightW > 0) {
        if (segRightW >= segLeftW) {
          hitSide = 'right';
          intensity = segRightMin > 0 ? Math.min(1, segRightW / segRightMin) : 0;
        } else {
          hitSide = 'left';
          intensity = segLeftMin > 0 ? Math.min(1, segLeftW / segLeftMin) : 0;
        }
      } else if (segNightMin >= segOverMin && segNightMin >= segCenterMin) {
        hitSide = 'night';
      } else if (segOverMin >= segCenterMin) {
        hitSide = 'overhead';
      } else {
        hitSide = 'center';
      }
    }

    segments.push({
      index: i - 1,
      from: a.name,
      to: b.name,
      fromLat: a.lat,
      fromLon: a.lon,
      toLat: b.lat,
      toLon: b.lon,
      bearingDeg,
      distanceKm,
      durationMin,
      startOffsetMin: elapsedMin,
      tunnel: b.tunnelFromPrev,
      sunAltitudeDeg: midSolar.altitudeDeg,
      sunAzimuthDeg: midSolar.azimuthDeg,
      relativeAngleDeg: midRelDeg,
      hitSide,
      intensity,
    });

    elapsedMin += durationMin;
  }

  // Exact spatial + temporal midpoint interpolation at elapsedMin / 2
  const halfTime = elapsedMin / 2;
  const midTripTime = new Date(departureTime.getTime() + halfTime * 60_000);
  let midTripLat = (pts[0].lat + pts[pts.length - 1].lat) / 2;
  let midTripLon = interpolateLon(pts[0].lon, pts[pts.length - 1].lon, 0.5);
  for (const s of segments) {
    if (halfTime >= s.startOffsetMin && halfTime <= s.startOffsetMin + s.durationMin) {
      const f = s.durationMin > 0 ? (halfTime - s.startOffsetMin) / s.durationMin : 0.5;
      midTripLat = s.fromLat + (s.toLat - s.fromLat) * f;
      midTripLon = interpolateLon(s.fromLon, s.toLon, f);
      break;
    }
  }
  const midSolar = getSolarPosition(midTripTime, midTripLat, midTripLon);

  const surfaceMin = elapsedMin - tunnelMin;
  let sunnySide: CorridorAnalysis['sunnySide'] = 'NONE';
  let travelRecommendation: CorridorAnalysis['travelRecommendation'];

  const totalW = leftWeighted + rightWeighted;
  const totalSunMin = leftSunMin + rightSunMin;
  const wTol = Math.max(0.25, totalW * 0.02);
  const mTol = Math.max(1, totalSunMin * 0.02);

  if (surfaceMin <= 0.01) {
    travelRecommendation = 'TUNNEL';
  } else if (segments.every((s) => s.tunnel || s.hitSide === 'night')) {
    travelRecommendation = 'NIGHT';
  } else if (Math.abs(rightWeighted - leftWeighted) < wTol && Math.abs(rightSunMin - leftSunMin) < mTol) {
    travelRecommendation = 'EITHER';
  } else if (rightWeighted > leftWeighted || (rightWeighted === leftWeighted && rightSunMin > leftSunMin)) {
    sunnySide = 'RIGHT';
    travelRecommendation = mode === 'shade' ? 'LEFT' : 'RIGHT';
  } else if (leftWeighted > rightWeighted || (rightWeighted === leftWeighted && leftSunMin > rightSunMin)) {
    sunnySide = 'LEFT';
    travelRecommendation = mode === 'shade' ? 'RIGHT' : 'LEFT';
  } else {
    travelRecommendation = 'EITHER';
  }

  let seatRecommendation = travelRecommendation;
  if (facing === 'backward') {
    if (travelRecommendation === 'LEFT') seatRecommendation = 'RIGHT';
    else if (travelRecommendation === 'RIGHT') seatRecommendation = 'LEFT';
  }

  const slots = 12;
  let ribbon = '';
  for (let i = 0; i < slots; i++) {
    const t = ((i + 0.5) / slots) * elapsedMin;
    const seg =
      segments.find((s) => t >= s.startOffsetMin && t <= s.startOffsetMin + s.durationMin) ??
      segments[segments.length - 1];
    if (!seg || seg.tunnel) ribbon += '=';
    else if (seg.hitSide === 'left') ribbon += 'L';
    else if (seg.hitSide === 'right') ribbon += 'R';
    else if (seg.hitSide === 'night') ribbon += '.';
    else ribbon += '+';
  }

  return {
    corridorId: corridor.id,
    direction,
    mode,
    facing,
    departureTime,
    totalMin: Math.round(elapsedMin),
    tunnelMin: Math.round(tunnelMin),
    leftSunMin: Math.round(leftSunMin),
    rightSunMin: Math.round(rightSunMin),
    totalMinExact: elapsedMin,
    tunnelMinExact: tunnelMin,
    leftSunMinExact: leftSunMin,
    rightSunMinExact: rightSunMin,
    leftWeighted,
    rightWeighted,
    midAltitudeDeg: midSolar.altitudeDeg,
    midAzimuthDeg: midSolar.azimuthDeg,
    travelRecommendation,
    seatRecommendation,
    sunnySide,
    firstFlip,
    segments,
    exposureRibbon: ribbon,
  };
}

const MONTH_LABELS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function computeSeasonalMatrix(
  corridor: Corridor,
  localHour: number,
  localMinute: number,
  year: number,
  direction: Direction,
  mode: PreferenceMode,
  facing: SeatFacing = 'forward',
): SeasonalSample[] {
  const out: SeasonalSample[] = [];
  for (let m = 0; m < 12; m++) {
    const dep = dateFromCorridorLocalTime(year, m + 1, 15, localHour, localMinute, corridor.utcOffsetMin, corridor.ianaTz);
    const analysis = analyzeCorridor(corridor, dep, direction, mode, facing);
    out.push({
      monthIndex: m,
      monthLabel: MONTH_LABELS[m],
      recommendation: analysis.seatRecommendation,
      leftSunMin: facing === 'backward' ? analysis.rightSunMin : analysis.leftSunMin,
      rightSunMin: facing === 'backward' ? analysis.leftSunMin : analysis.rightSunMin,
      midAltitudeDeg: analysis.midAltitudeDeg,
    });
  }
  return out;
}

export function dateFromCorridorLocalTime(
  year: number,
  month1Based: number,
  day: number,
  hour: number,
  minute: number,
  utcOffsetMin: number,
  ianaTz?: string,
): Date {
  // Prevent JavaScript Date.UTC mapping years 0..99 into 1900..1999.
  const wallMs = Date.UTC(year, month1Based - 1, day, hour, minute);
  const dt = new Date(wallMs);
  if (year >= 0 && year < 100) dt.setUTCFullYear(year);
  const baseMs = dt.getTime();
  const safeOffset = Number.isFinite(utcOffsetMin) ? utcOffsetMin : 0;
  if (!ianaTz) return new Date(baseMs - safeOffset * 60_000);

  // Two-pass fixed-point offset resolution handles DST transitions accurately offline.
  let guess = baseMs - safeOffset * 60_000;
  for (let k = 0; k < 2; k++) {
    const off = resolveUtcOffsetMin(new Date(guess), safeOffset, ianaTz);
    guess = baseMs - off * 60_000;
  }
  return new Date(guess);
}

export function formatLocalHHMM(date: Date, utcOffsetMin: number, ianaTz?: string): string {
  if (!Number.isFinite(date.getTime())) return '--:--';
  const off = resolveUtcOffsetMin(date, utcOffsetMin, ianaTz);
  const shifted = new Date(date.getTime() + off * 60_000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatLocalISO(date: Date, utcOffsetMin: number, ianaTz?: string): string {
  if (!Number.isFinite(date.getTime())) return '2026-06-21';
  const off = resolveUtcOffsetMin(date, utcOffsetMin, ianaTz);
  const shifted = new Date(date.getTime() + off * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function compassLabel(azimuthDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((azimuthDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}
