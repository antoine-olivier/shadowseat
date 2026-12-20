import {
  BUILTIN_CORRIDORS,
  parseCustomCorridorText,
  type Corridor,
} from './corridors';
import {
  exportCorridorToGpx,
  importCorridorFile,
  SAMPLE_GPX_CONTENT,
  SAMPLE_GPX_NAME,
} from './importers';
import {
  FACE_DESCS_FR,
  formatSeasonVerdict,
  formatSegmentSide,
  formatVerdict,
  normalizeLang,
  STATIC_STRINGS,
  type I18nKey,
  type Lang,
} from './i18n';
import { ShadowSeatBridge } from './evenBridge';
import {
  analyzeCorridor,
  compassLabel,
  computeSeasonalMatrix,
  dateFromCorridorLocalTime,
  formatCorridorTimezone,
  formatLocalHHMM,
  formatLocalISO,
  type CorridorAnalysis,
  type Direction,
  type PreferenceMode,
  type SeatFacing,
} from './exposure';
import { renderHudTiles } from './hudStyles';
import {
  buildG2Frame,
  computeGlareStats,
  DEFAULT_HUD_STYLE,
  getStyleSpec,
  greyscaleToWaveguideRgba,
  HUD_STYLES,
  totalStyleBytes,
  type HudStyleId,
} from './renderG2';

const STORAGE_CUSTOM_KEY = 'shadowseat.customCorridors.v1';
const STORAGE_STATE_KEY = 'shadowseat.state.v1';

interface PersistedState {
  corridorId: string;
  direction: Direction;
  mode: PreferenceMode;
  facing: SeatFacing;
  hudStyle: HudStyleId;
  lang: Lang;
}

const el = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;

const hostBadge = el<HTMLSpanElement>('host-badge');
const langBtn = el<HTMLButtonElement>('btn-lang');
const styleMeta = el<HTMLSpanElement>('style-meta');
const faceButtons = el<HTMLDivElement>('face-buttons');
const faceDesc = el<HTMLParagraphElement>('face-desc');
const tileCanvases = [
  el<HTMLCanvasElement>('g2-i1'),
  el<HTMLCanvasElement>('g2-i2'),
  el<HTMLCanvasElement>('g2-i3'),
  el<HTMLCanvasElement>('g2-i4'),
];
const g2T1 = el<HTMLDivElement>('g2-t1');

const corridorSelect = el<HTMLSelectElement>('corridor-select');
const dateInput = el<HTMLInputElement>('date-input');
const timeSlider = el<HTMLInputElement>('time-slider');
const timeReadout = el<HTMLElement>('time-readout');
const tzBadge = el<HTMLSpanElement>('tz-badge');
const routeMeta = el<HTMLSpanElement>('route-meta');
const routeNote = el<HTMLParagraphElement>('route-note');
const routeSvg = el<SVGSVGElement>('route-svg');
const mAlt = el<HTMLElement>('m-alt');
const mAz = el<HTMLElement>('m-az');
const mLeft = el<HTMLElement>('m-left');
const mRight = el<HTMLElement>('m-right');
const mLeftLabel = el<HTMLSpanElement>('m-left-label');
const mRightLabel = el<HTMLSpanElement>('m-right-label');
const ariaVerdict = el<HTMLParagraphElement>('aria-verdict');
const seasonTime = el<HTMLSpanElement>('season-time');
const seasonVerdict = el<HTMLSpanElement>('season-verdict');
const seasonStrip = el<HTMLDivElement>('season-strip');
const segmentList = el<HTMLDivElement>('segment-list');
const exitModal = el<HTMLDivElement>('exit-modal');
const customMsg = el<HTMLParagraphElement>('custom-msg');
const importMsg = el<HTMLParagraphElement>('import-msg');
const importDrop = el<HTMLDivElement>('import-drop');
const importFileInput = el<HTMLInputElement>('import-file');
let lastFocusedBeforeModal: HTMLElement | null = null;

const bridge = new ShadowSeatBridge();

let customCorridors: Corridor[] = [];
let state: PersistedState = {
  corridorId: 'paris-m6',
  direction: 'outbound',
  mode: 'shade',
  facing: 'forward',
  hudStyle: DEFAULT_HUD_STYLE,
  lang: 'en',
};

function applyLanguage(): void {
  const dict = STATIC_STRINGS[state.lang];
  document.documentElement.lang = state.lang;
  document.title = dict.pageTitle;
  langBtn.textContent = state.lang === 'fr' ? 'FR | en' : 'EN | fr';
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n as I18nKey | undefined;
    if (key && key in dict) {
      node.textContent = dict[key];
    }
  });
  hostBadge.textContent = bridge.isConnected ? dict.hostConnected : dict.hostBrowser;
}

let selectedDateISO = '2026-06-21';
let selectedMinutes = 510; // 08:30

function allCorridors(): Corridor[] {
  return [...BUILTIN_CORRIDORS, ...customCorridors];
}

function activeCorridor(): Corridor {
  const list = allCorridors();
  return list.find((c) => c.id === state.corridorId) ?? list[0];
}

function selectedDepartureDate(): Date {
  const c = activeCorridor();
  const [y, m, d] = selectedDateISO.split('-').map(Number);
  const hh = Math.floor(selectedMinutes / 60);
  const mm = selectedMinutes % 60;
  return dateFromCorridorLocalTime(y || 2026, m || 6, d || 21, hh, mm, c.utcOffsetMin, c.ianaTz);
}

function sanitizeStoredCorridors(raw: unknown): Corridor[] {
  if (!Array.isArray(raw)) return [];
  const valid: Corridor[] = [];
  const seenIds = new Set(BUILTIN_CORRIDORS.map((c) => c.id));
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (typeof c.id !== 'string' || !c.id.trim() || seenIds.has(c.id)) continue;
    if (typeof c.line !== 'string' || !c.line.trim()) continue;
    if (typeof c.shortLabel !== 'string' || !c.shortLabel.trim()) continue;
    if (typeof c.utcOffsetMin !== 'number' || !Number.isFinite(c.utcOffsetMin) || c.utcOffsetMin < -720 || c.utcOffsetMin > 840) continue;
    if (!Array.isArray(c.waypoints) || c.waypoints.length < 2 || c.waypoints.length > 96) continue;
    const waypoints = [];
    let ok = true;
    for (const wpRaw of c.waypoints) {
      if (!wpRaw || typeof wpRaw !== 'object') {
        ok = false;
        break;
      }
      const w = wpRaw as Record<string, unknown>;
      if (
        typeof w.name !== 'string' ||
        typeof w.lat !== 'number' || !Number.isFinite(w.lat) || w.lat < -89.9 || w.lat > 89.9 ||
        typeof w.lon !== 'number' || !Number.isFinite(w.lon) || w.lon < -180 || w.lon > 180 ||
        typeof w.minutesFromPrev !== 'number' || !Number.isFinite(w.minutesFromPrev) || w.minutesFromPrev < 0 || w.minutesFromPrev > 240
      ) {
        ok = false;
        break;
      }
      waypoints.push({
        name: w.name.slice(0, 24),
        lat: w.lat,
        lon: w.lon,
        minutesFromPrev: w.minutesFromPrev,
        tunnelFromPrev: Boolean(w.tunnelFromPrev),
      });
    }
    if (!ok) continue;
    seenIds.add(c.id);
    valid.push({
      id: c.id.slice(0, 64),
      city: typeof c.city === 'string' && c.city.trim() ? c.city.slice(0, 24) : 'Custom',
      group: 'Imported / Custom',
      line: c.line.slice(0, 24),
      shortLabel: c.shortLabel.slice(0, 10),
      outboundLabel: typeof c.outboundLabel === 'string' ? c.outboundLabel.slice(0, 60) : `${waypoints[0].name} -> ${waypoints[waypoints.length - 1].name}`,
      returnLabel: typeof c.returnLabel === 'string' ? c.returnLabel.slice(0, 60) : `${waypoints[waypoints.length - 1].name} -> ${waypoints[0].name}`,
      utcOffsetMin: Math.round(c.utcOffsetMin),
      ianaTz: typeof c.ianaTz === 'string' ? c.ianaTz : undefined,
      timezoneLabel: typeof c.timezoneLabel === 'string' ? c.timezoneLabel.slice(0, 16) : `UTC${c.utcOffsetMin >= 0 ? '+' : ''}${Math.round(c.utcOffsetMin / 60)}`,
      note: typeof c.note === 'string' ? c.note.slice(0, 200) : 'Saved offline corridor.',
      waypoints,
    });
  }
  return valid;
}

function readUtcOffsetInput(): { ok: true; value: number } | { ok: false; error: string } {
  const raw = el<HTMLInputElement>('custom-offset').value.trim();
  if (raw === '') return { ok: false, error: 'Enter a UTC offset in minutes (e.g. 0 for UTC, 60 for CET).' };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < -720 || n > 840) {
    return { ok: false, error: 'UTC offset must be between -720 and +840 minutes.' };
  }
  return { ok: true, value: Math.round(n) };
}

function setTextWithColor(node: HTMLElement, text: string, colorLevel: number): void {
  node.textContent = text;
  node.classList.remove('tc-0', 'tc-1', 'tc-2', 'tc-3', 'tc-4');
  node.classList.add(`tc-${Math.max(0, Math.min(4, Math.round(colorLevel)))}`);
}

function populateCorridorSelect(): void {
  const list = allCorridors();
  corridorSelect.innerHTML = '';
  const groups = new Map<string, Corridor[]>();
  for (const c of list) {
    const label = c.group ?? 'Imported / Custom';
    const arr = groups.get(label) ?? [];
    arr.push(c);
    groups.set(label, arr);
  }
  for (const [label, items] of groups.entries()) {
    const og = document.createElement('optgroup');
    og.label = label;
    for (const c of items) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.city} — ${c.line} (${c.shortLabel})`;
      og.appendChild(opt);
    }
    corridorSelect.appendChild(og);
  }
  corridorSelect.value = activeCorridor().id;
}

function renderRouteSvg(corridor: Corridor, analysis: CorridorAnalysis): void {
  const w = 560;
  const h = 210;
  const pad = 28;
  // Unwrap longitudes sequentially across the antimeridian (±180°) before bounding-box projection.
  const unwrappedLons: number[] = [];
  for (let i = 0; i < corridor.waypoints.length; i++) {
    const lon = corridor.waypoints[i].lon;
    if (i === 0) {
      unwrappedLons.push(lon);
    } else {
      let delta = lon - unwrappedLons[i - 1];
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;
      unwrappedLons.push(unwrappedLons[i - 1] + delta);
    }
  }
  const unwrapLon = (lon: number, ref: number) => {
    let delta = lon - ref;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    return ref + delta;
  };
  const refLon = unwrappedLons[0] ?? 0;
  const lats = corridor.waypoints.map((p) => p.lat);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...unwrappedLons);
  const maxLon = Math.max(...unwrappedLons);

  const avgLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const cosLat = Math.max(0.2, Math.cos(avgLatRad));
  const spanX = Math.max(0.005, (maxLon - minLon) * cosLat);
  const spanY = Math.max(0.005, maxLat - minLat);
  const scale = Math.min((w - pad * 2 - 90) / spanX, (h - pad * 2) / spanY);
  const offX = pad + (w - pad * 2 - 90 - spanX * scale) / 2;
  const offY = pad + (h - pad * 2 - spanY * scale) / 2;

  const project = (lat: number, lon: number) => ({
    x: offX + (unwrapLon(lon, refLon) - minLon) * cosLat * scale,
    y: offY + (maxLat - lat) * scale,
  });

  const parts: string[] = [];

  // Compass rose top-right
  const cx = w - 48;
  const cy = 54;
  parts.push(`<circle cx="${cx}" cy="${cy}" r="28" fill="#0d130f" stroke="#28362c" stroke-width="1"/>`);
  parts.push(`<text x="${cx}" y="${cy - 33}" text-anchor="middle" fill="#8ca393" font-size="9" font-family="monospace">N</text>`);

  if (analysis.midAltitudeDeg > 0) {
    const azRad = ((analysis.midAzimuthDeg - 90) * Math.PI) / 180;
    const sx = cx + Math.cos(azRad) * 24;
    const sy = cy + Math.sin(azRad) * 24;
    const ex = cx - Math.cos(azRad) * 10;
    const ey = cy - Math.sin(azRad) * 10;
    parts.push(`<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="#5cff7e" stroke-width="2" />`);
    parts.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.5" fill="#5cff7e" />`);
    parts.push(`<text x="${cx}" y="${cy + 42}" text-anchor="middle" fill="#5cff7e" font-size="9" font-family="monospace">${compassLabel(analysis.midAzimuthDeg)} ${Math.round(analysis.midAltitudeDeg)}°</text>`);
  } else {
    parts.push(`<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#93a7b5" font-size="9" font-family="monospace">NIGHT</text>`);
  }

  const segs2d: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (const seg of analysis.segments) {
    const p1 = project(seg.fromLat, seg.fromLon);
    const p2 = project(seg.toLat, seg.toLon);
    segs2d.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    let color = '#55655b';
    let dash = '';
    if (seg.tunnel) {
      color = '#445249';
      dash = 'stroke-dasharray="5 5"';
    } else if (seg.hitSide === 'left') {
      color = '#5cff7e';
    } else if (seg.hitSide === 'right') {
      color = '#ffd388';
    } else if (seg.hitSide === 'night') {
      color = '#556878';
    }
    parts.push(
      `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${color}" stroke-width="${seg.tunnel ? 2.5 : 4}" stroke-linecap="round" ${dash} />`,
    );
  }

  const pts = analysis.segments.length
    ? [
        { name: analysis.segments[0].from, lat: analysis.segments[0].fromLat, lon: analysis.segments[0].fromLon },
        ...analysis.segments.map((s) => ({ name: s.to, lat: s.toLat, lon: s.toLon })),
      ]
    : [];

  const escSvg = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  interface LabelBox { x1: number; y1: number; x2: number; y2: number }
  const placedBoxes: LabelBox[] = [];
  const compassBox: LabelBox = { x1: cx - 36, y1: cy - 42, x2: cx + 36, y2: cy + 46 };

  const segDistToPoint = (px: number, py: number, s: { x1: number; y1: number; x2: number; y2: number }) => {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / lenSq)) : 0;
    return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
  };

  const boxesOverlap = (a: LabelBox, b: LabelBox, margin = 3) =>
    a.x1 - margin < b.x2 && a.x2 + margin > b.x1 && a.y1 - margin < b.y2 && a.y2 + margin > b.y1;

  const scoreBox = (box: LabelBox): number => {
    let penalty = 0;
    if (box.x1 < 6 || box.x2 > w - 6 || box.y1 < 6 || box.y2 > h - 6) penalty += 2000;
    if (boxesOverlap(box, compassBox, 4)) penalty += 1500;
    for (const prev of placedBoxes) {
      if (boxesOverlap(box, prev, 4)) penalty += 1500;
    }
    // Sample 7 points along the label baseline/box against all polyline segments
    for (const s of segs2d) {
      for (let k = 0; k <= 6; k++) {
        const sx = box.x1 + ((box.x2 - box.x1) * k) / 6;
        const sy = (box.y1 + box.y2) / 2;
        const d = segDistToPoint(sx, sy, s);
        if (d < 6.5) penalty += 400 + (6.5 - d) * 60;
        else if (d < 12) penalty += (12 - d) * 18;
      }
    }
    return penalty;
  };

  const centroidY = pts.length ? pts.reduce((acc, q) => acc + project(q.lat, q.lon).y, 0) / pts.length : h / 2;

  for (let i = 0; i < pts.length; i++) {
    const p = project(pts[i].lat, pts[i].lon);
    const isEnd = i === 0 || i === pts.length - 1;
    parts.push(
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isEnd ? 4.5 : 3}" fill="${isEnd ? '#ecf4ee' : '#101512'}" stroke="#5cff7e" stroke-width="1.5" />`,
    );
    if (isEnd || i === Math.floor(pts.length / 2)) {
      const estW = Math.max(24, pts[i].name.length * 6.1);
      const estH = 11;
      const candidates: Array<{ x: number; y: number; anchor: 'start' | 'middle' | 'end'; box: LabelBox; bias: number }> = [
        // Below variations
        { x: p.x, y: p.y + 18, anchor: 'start', box: { x1: p.x, y1: p.y + 8, x2: p.x + estW, y2: p.y + 8 + estH }, bias: p.y >= centroidY ? 0 : 8 },
        { x: p.x, y: p.y + 18, anchor: 'middle', box: { x1: p.x - estW / 2, y1: p.y + 8, x2: p.x + estW / 2, y2: p.y + 8 + estH }, bias: p.y >= centroidY ? 1 : 9 },
        { x: p.x, y: p.y + 18, anchor: 'end', box: { x1: p.x - estW, y1: p.y + 8, x2: p.x, y2: p.y + 8 + estH }, bias: p.y >= centroidY ? 2 : 10 },
        // Above variations
        { x: p.x, y: p.y - 11, anchor: 'start', box: { x1: p.x, y1: p.y - 11 - estH, x2: p.x + estW, y2: p.y - 11 }, bias: p.y < centroidY ? 0 : 8 },
        { x: p.x, y: p.y - 11, anchor: 'middle', box: { x1: p.x - estW / 2, y1: p.y - 11 - estH, x2: p.x + estW / 2, y2: p.y - 11 }, bias: p.y < centroidY ? 1 : 9 },
        { x: p.x, y: p.y - 11, anchor: 'end', box: { x1: p.x - estW, y1: p.y - 11 - estH, x2: p.x, y2: p.y - 11 }, bias: p.y < centroidY ? 2 : 10 },
        // Side variations
        { x: p.x + 10, y: p.y + 3, anchor: 'start', box: { x1: p.x + 10, y1: p.y - 7, x2: p.x + 10 + estW, y2: p.y + 4 }, bias: 5 },
        { x: p.x - 10, y: p.y + 3, anchor: 'end', box: { x1: p.x - 10 - estW, y1: p.y - 7, x2: p.x - 10, y2: p.y + 4 }, bias: 5 },
      ];

      let best = candidates[0];
      let bestScore = Number.POSITIVE_INFINITY;
      for (const c of candidates) {
        const s = scoreBox(c.box) + c.bias;
        if (s < bestScore) {
          bestScore = s;
          best = c;
        }
      }
      placedBoxes.push(best.box);
      const safeX = Math.max(8, Math.min(w - 8, best.x));
      const safeY = Math.max(14, Math.min(h - 8, best.y));
      parts.push(
        `<text x="${safeX.toFixed(1)}" y="${safeY.toFixed(1)}" text-anchor="${best.anchor}" fill="#cfe0d4" font-size="10" font-family="monospace" paint-order="stroke" stroke="#060a07" stroke-width="3" stroke-linejoin="round">${escSvg(pts[i].name)}</text>`,
      );
    }
  }

  routeSvg.innerHTML = parts.join('');
}

function renderAll(): void {
  const corridor = activeCorridor();
  const depDate = selectedDepartureDate();
  const analysis = analyzeCorridor(corridor, depDate, state.direction, state.mode, state.facing);
  const frame = buildG2Frame(corridor, analysis, bridge.sourceMode, state.hudStyle);
  const spec = getStyleSpec(state.hudStyle);

  // 1. Update browser 576x288 G2 waveguide preview matching exact active watch-face geometry
  const rendered = renderHudTiles(state.hudStyle, corridor, analysis);
  for (let i = 0; i < tileCanvases.length; i++) {
    const canvas = tileCanvases[i];
    const tile = rendered[i];
    if (!tile) {
      canvas.style.display = 'none';
      continue;
    }
    canvas.style.display = 'block';
    canvas.style.left = `${tile.x}px`;
    canvas.style.top = `${tile.y}px`;
    canvas.style.width = `${tile.w}px`;
    canvas.style.height = `${tile.h}px`;
    if (canvas.width !== tile.w) canvas.width = tile.w;
    if (canvas.height !== tile.h) canvas.height = tile.h;
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(new ImageData(greyscaleToWaveguideRgba(tile.bytes), tile.w, tile.h), 0, 0);
  }

  g2T1.style.left = `${spec.capture.x}px`;
  g2T1.style.top = `${spec.capture.y}px`;
  g2T1.style.width = `${spec.capture.w}px`;
  g2T1.style.height = `${spec.capture.h}px`;
  g2T1.style.display = spec.capture.visibleHint ? 'flex' : 'none';
  setTextWithColor(g2T1, frame.hint.text, frame.hint.textColor);

  const dict = STATIC_STRINGS[state.lang];
  const gs = computeGlareStats(analysis);
  const kb = (totalStyleBytes(state.hudStyle) / 1024).toFixed(1);
  styleMeta.textContent =
    state.lang === 'fr'
      ? `${spec.images.length} tuile${spec.images.length > 1 ? 's' : ''} · ${kb} Ko · ${spec.estFlipMs}`
      : `${spec.images.length} tile${spec.images.length > 1 ? 's' : ''} · ${kb} KB · ${spec.estFlipMs}`;
  faceDesc.textContent =
    state.lang === 'fr' ? `${spec.label} — ${FACE_DESCS_FR[state.hudStyle]}` : `${spec.label} — ${spec.summary}`;
  for (const btn of Array.from(faceButtons.querySelectorAll<HTMLButtonElement>('.face-btn'))) {
    const active = btn.dataset.style === state.hudStyle;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  el('btn-r1-flip').setAttribute('aria-pressed', String(state.direction === 'return'));
  el('btn-tr-mode').setAttribute('aria-pressed', String(state.mode === 'sun'));
  el('btn-tl-facing').setAttribute('aria-pressed', String(state.facing === 'backward'));

  // 2. Telemetry & controls (DST-aware clock + wearer-relative exposure matching HUD)
  const hhmm = formatLocalHHMM(depDate, corridor.utcOffsetMin, corridor.ianaTz);
  const tzTag = formatCorridorTimezone(corridor, depDate);
  const dirLabel = state.direction === 'outbound' ? corridor.outboundLabel : corridor.returnLabel;
  timeReadout.textContent = hhmm;
  seasonTime.textContent = hhmm;
  tzBadge.textContent = `${corridor.city} (${tzTag})`;
  routeMeta.textContent = `${analysis.totalMin} min · ${analysis.tunnelMin} min tunnel`;
  routeNote.textContent = corridor.note;

  ariaVerdict.textContent = formatVerdict(
    state.lang,
    analysis,
    state.mode,
    state.facing,
    corridor.city,
    corridor.line,
    dirLabel,
    hhmm,
    tzTag,
  );

  mAlt.textContent = `${analysis.midAltitudeDeg.toFixed(1)}°`;
  mAz.textContent = `${Math.round(analysis.midAzimuthDeg)}° ${compassLabel(analysis.midAzimuthDeg)}`;
  mLeftLabel.textContent = state.facing === 'backward' ? dict.leftSunRevLabel : dict.leftSunLabel;
  mRightLabel.textContent = state.facing === 'backward' ? dict.rightSunRevLabel : dict.rightSunLabel;
  mLeft.textContent = `${gs.wearerLeftMin} min`;
  mRight.textContent = `${gs.wearerRightMin} min`;

  // 3. Route schematic SVG
  renderRouteSvg(corridor, analysis);

  // 4. Seasonal flip calendar (respects active facing + DST + cyclic decisive flip counting)
  const year = Number(selectedDateISO.split('-')[0]) || 2026;
  const activeMonth = (Number(selectedDateISO.split('-')[1]) || 6) - 1;
  const hh = Math.floor(selectedMinutes / 60);
  const mm = selectedMinutes % 60;
  const seasonal = computeSeasonalMatrix(corridor, hh, mm, year, state.direction, state.mode, state.facing);
  const decisive = seasonal.filter((s) => s.recommendation === 'LEFT' || s.recommendation === 'RIGHT');
  let flipMonths = 0;
  for (let i = 0; i < decisive.length; i++) {
    const cur = decisive[i].recommendation;
    const prev = decisive[(i - 1 + decisive.length) % decisive.length].recommendation;
    if (decisive.length > 1 && cur !== prev) flipMonths++;
  }
  seasonVerdict.textContent = formatSeasonVerdict(state.lang, flipMonths, decisive.length > 0);

  seasonStrip.replaceChildren();
  for (const s of seasonal) {
    const cell = document.createElement('div');
    const cls =
      s.recommendation === 'LEFT'
        ? 'sc-left'
        : s.recommendation === 'RIGHT'
          ? 'sc-right'
          : s.recommendation === 'NIGHT'
            ? 'sc-night'
            : 'sc-either';
    cell.className = `season-cell ${cls}${s.monthIndex === activeMonth ? ' active' : ''}`;
    const shortRec =
      s.recommendation === 'LEFT'
        ? state.lang === 'fr'
          ? 'G'
          : 'L'
        : s.recommendation === 'RIGHT'
          ? state.lang === 'fr'
            ? 'D'
            : 'R'
          : s.recommendation === 'NIGHT'
            ? 'N'
            : '–';
    const lbl = document.createElement('span');
    lbl.textContent = s.monthLabel;
    const val = document.createElement('strong');
    val.textContent = shortRec;
    cell.replaceChildren(lbl, val);
    cell.title = `${s.monthLabel} (15th): ${s.recommendation} (L ${s.leftSunMin}m / R ${s.rightSunMin}m)`;
    seasonStrip.appendChild(cell);
  }

  // 5. Segment list (strict textContent nodes — zero innerHTML XSS vector)
  segmentList.replaceChildren();
  for (const seg of analysis.segments) {
    const row = document.createElement('div');
    row.className = 'seg-row';
    const rel = Math.abs(Math.round(seg.relativeAngleDeg));
    const sideAngle = rel > 90 ? 180 - rel : rel;
    const label = formatSegmentSide(state.lang, seg.hitSide, seg.tunnel, sideAngle);
    const sRoute = document.createElement('span');
    sRoute.textContent = `${seg.from} → ${seg.to}`;
    const sMeta = document.createElement('span');
    sMeta.textContent = `${Math.round(seg.bearingDeg)}° · ${Number(seg.durationMin.toFixed(1))}m`;
    const sSide = document.createElement('span');
    sSide.className = `seg-side-${seg.hitSide}`;
    sSide.textContent = label;
    row.replaceChildren(sRoute, sMeta, sSide);
    segmentList.appendChild(row);
  }

  // 6. Push to live Even Hub glasses if connected (rebuilds container page on watch-face switch)
  void bridge.render(corridor, analysis, state.hudStyle);
}

function persistState(): void {
  void bridge.saveStorage(STORAGE_STATE_KEY, JSON.stringify(state));
}

function cycleCorridor(delta: number): void {
  const list = allCorridors();
  const idx = list.findIndex((c) => c.id === activeCorridor().id);
  const next = (idx + delta + list.length) % list.length;
  state.corridorId = list[next].id;
  corridorSelect.value = state.corridorId;
  persistState();
  renderAll();
}

const closeExitModal = () => {
  exitModal.hidden = true;
  lastFocusedBeforeModal?.focus();
  lastFocusedBeforeModal = null;
};

const actions = {
  onFlipDirection: () => {
    state.direction = state.direction === 'outbound' ? 'return' : 'outbound';
    persistState();
    renderAll();
  },
  onToggleMode: () => {
    state.mode = state.mode === 'shade' ? 'sun' : 'shade';
    persistState();
    renderAll();
  },
  onToggleFacing: () => {
    state.facing = state.facing === 'forward' ? 'backward' : 'forward';
    persistState();
    renderAll();
  },
  onCycleCorridor: cycleCorridor,
  onExitRequested: () => {
    if (bridge.isConnected) return; // Native host displays system exit dialog via shutDownPageContainer(1).
    lastFocusedBeforeModal = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    exitModal.hidden = false;
    el<HTMLButtonElement>('btn-exit-stay').focus();
  },
};

function bindEvents(): void {
  langBtn.addEventListener('click', () => {
    state.lang = state.lang === 'fr' ? 'en' : 'fr';
    applyLanguage();
    persistState();
    renderAll();
  });
  el('btn-r1-flip').addEventListener('click', actions.onFlipDirection);
  el('btn-tr-mode').addEventListener('click', actions.onToggleMode);
  el('btn-tl-facing').addEventListener('click', actions.onToggleFacing);
  el('btn-r1-prev').addEventListener('click', () => cycleCorridor(-1));
  el('btn-r1-next').addEventListener('click', () => cycleCorridor(1));
  el('btn-exit').addEventListener('click', () => {
    if (bridge.isConnected) {
      void bridge.shutdown();
      hostBadge.textContent = STATIC_STRINGS[state.lang].hostExitReq;
    } else {
      actions.onExitRequested();
    }
  });

  el('btn-exit-stay').addEventListener('click', closeExitModal);
  el('btn-exit-close').addEventListener('click', () => {
    closeExitModal();
    if (bridge.isConnected) {
      void bridge.shutdown();
      hostBadge.textContent = STATIC_STRINGS[state.lang].hostExitReq;
    } else {
      hostBadge.textContent = STATIC_STRINGS[state.lang].hostExitSim;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !exitModal.hidden) closeExitModal();
  });

  el('btn-choose-file').addEventListener('click', () => importFileInput.click());

  corridorSelect.addEventListener('change', () => {
    state.corridorId = corridorSelect.value;
    persistState();
    renderAll();
  });

  dateInput.addEventListener('change', () => {
    if (dateInput.value) {
      selectedDateISO = dateInput.value;
      renderAll();
    } else {
      dateInput.value = selectedDateISO;
    }
  });

  timeSlider.addEventListener('input', () => {
    selectedMinutes = Number(timeSlider.value);
    renderAll();
  });

  el('btn-now').addEventListener('click', () => {
    const now = new Date();
    const c = activeCorridor();
    selectedDateISO = formatLocalISO(now, c.utcOffsetMin, c.ianaTz);
    const hhmm = formatLocalHHMM(now, c.utcOffsetMin, c.ianaTz);
    const [hh, mm] = hhmm.split(':').map(Number);
    selectedMinutes = hh * 60 + Math.floor(mm / 5) * 5;
    dateInput.value = selectedDateISO;
    timeSlider.value = String(selectedMinutes);
    renderAll();
  });

  document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDateISO = btn.dataset.date ?? selectedDateISO;
      selectedMinutes = Number(btn.dataset.min ?? selectedMinutes);
      dateInput.value = selectedDateISO;
      timeSlider.value = String(selectedMinutes);
      renderAll();
    });
  });

  const handleImportedPayload = async (fileName: string, content: string) => {
    const offsetRes = readUtcOffsetInput();
    if (!offsetRes.ok) {
      importMsg.textContent = offsetRes.error;
      importMsg.style.color = '#e2786a';
      return;
    }
    try {
      const res = importCorridorFile(fileName, content, { utcOffsetMin: offsetRes.value });
      if (!res.ok) {
        importMsg.textContent = res.error;
        importMsg.style.color = '#e2786a';
        return;
      }
      customCorridors.push(res.corridor);
      const saved = await bridge.saveStorage(STORAGE_CUSTOM_KEY, JSON.stringify(customCorridors));
      state.corridorId = res.corridor.id;
      state.direction = 'outbound';
      persistState();
      populateCorridorSelect();
      importMsg.textContent = saved
        ? `Loaded "${res.corridor.line}" (${res.format.toUpperCase()}: ${res.originalPoints} -> ${res.simplifiedPoints} pts) offline.`
        : `Loaded "${res.corridor.line}" in memory (storage unavailable/full).`;
      importMsg.style.color = saved ? '#5cff7e' : '#e5b869';
      renderAll();
    } catch (err) {
      importMsg.textContent = `Import failed: ${err instanceof Error ? err.message : 'unexpected error'}`;
      importMsg.style.color = '#e2786a';
    }
  };

  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) {
        importMsg.textContent = 'File exceeds 5 MB offline limit.';
        importMsg.style.color = '#e2786a';
        return;
      }
      const text = await file.text();
      await handleImportedPayload(file.name, text);
    } catch (err) {
      importMsg.textContent = `Could not read file: ${err instanceof Error ? err.message : 'read error'}`;
      importMsg.style.color = '#e2786a';
    } finally {
      importFileInput.value = '';
    }
  });

  importDrop.addEventListener('dragover', (e) => {
    e.preventDefault();
    importDrop.classList.add('drag-over');
  });
  importDrop.addEventListener('dragleave', () => importDrop.classList.remove('drag-over'));
  importDrop.addEventListener('drop', async (e) => {
    e.preventDefault();
    importDrop.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) {
        importMsg.textContent = 'File exceeds 5 MB offline limit.';
        importMsg.style.color = '#e2786a';
        return;
      }
      await handleImportedPayload(file.name, await file.text());
    } catch (err) {
      importMsg.textContent = `Could not read dropped file: ${err instanceof Error ? err.message : 'read error'}`;
      importMsg.style.color = '#e2786a';
    }
  });

  el('btn-sample-gpx').addEventListener('click', () => {
    void handleImportedPayload(SAMPLE_GPX_NAME, SAMPLE_GPX_CONTENT);
  });

  el('btn-export-gpx').addEventListener('click', () => {
    const c = activeCorridor();
    const gpx = exportCorridorToGpx(c);
    const blob = new Blob([gpx], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.id}.gpx`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    importMsg.textContent = `Download requested: "${c.id}.gpx" (${c.waypoints.length} pts).`;
    importMsg.style.color = '#9db0a2';
  });

  el('btn-add-corridor').addEventListener('click', async () => {
    const name = el<HTMLInputElement>('custom-name').value;
    const short = el<HTMLInputElement>('custom-short').value;
    const offsetRes = readUtcOffsetInput();
    if (!offsetRes.ok) {
      customMsg.textContent = offsetRes.error;
      customMsg.style.color = '#e2786a';
      return;
    }
    const raw = el<HTMLTextAreaElement>('custom-lines').value;
    const parsed = parseCustomCorridorText(name, short, raw, offsetRes.value);
    if (!parsed.ok) {
      customMsg.textContent = parsed.error;
      customMsg.style.color = '#e2786a';
      return;
    }
    customCorridors.push(parsed.corridor);
    const saved = await bridge.saveStorage(STORAGE_CUSTOM_KEY, JSON.stringify(customCorridors));
    state.corridorId = parsed.corridor.id;
    persistState();
    populateCorridorSelect();
    customMsg.textContent = saved
      ? `Saved "${parsed.corridor.line}" (${parsed.corridor.waypoints.length} stations) offline.`
      : `Added "${parsed.corridor.line}" in memory (storage unavailable/full).`;
    customMsg.style.color = saved ? '#5cff7e' : '#e5b869';
    renderAll();
  });

  el('btn-clear-custom').addEventListener('click', async () => {
    customCorridors = [];
    const saved = await bridge.saveStorage(STORAGE_CUSTOM_KEY, '[]');
    state.corridorId = BUILTIN_CORRIDORS[0].id;
    persistState();
    populateCorridorSelect();
    customMsg.textContent = saved ? 'Custom corridors cleared.' : 'Cleared in memory (storage write failed).';
    customMsg.style.color = saved ? '#9db0a2' : '#e5b869';
    renderAll();
  });
}

function bindWaveguideResponsiveScale(): void {
  const fit = el<HTMLDivElement>('waveguide-fit');
  const wg = el<HTMLDivElement>('waveguide');
  const update = () => {
    const avail = fit.clientWidth || 576;
    const scale = Math.min(1, avail / 576);
    wg.style.transform = scale < 1 ? `scale(${scale.toFixed(4)})` : '';
    fit.style.height = `${Math.round(288 * scale)}px`;
  };
  update();
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(update).observe(fit);
  }
  window.addEventListener('resize', update);
}

function buildFaceButtons(): void {
  faceButtons.replaceChildren();
  for (const spec of HUD_STYLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'face-btn';
    btn.dataset.style = spec.id;
    const tag = document.createElement('span');
    tag.className = 'face-tag';
    tag.textContent = spec.shortTag;
    const lbl = document.createElement('span');
    lbl.textContent = spec.label;
    btn.replaceChildren(tag, lbl);
    btn.addEventListener('click', () => {
      if (state.hudStyle === spec.id) return;
      state.hudStyle = spec.id;
      persistState();
      renderAll();
    });
    faceButtons.appendChild(btn);
  }
}

async function boot(): Promise<void> {
  // Step 1: attach native EvenAppBridge FIRST so native localStorage is readable on startup.
  const hostAttached = await bridge.attachHost();

  try {
    const rawCustom = await bridge.loadStorage(STORAGE_CUSTOM_KEY);
    if (rawCustom) {
      customCorridors = sanitizeStoredCorridors(JSON.parse(rawCustom));
    }
    const rawState = await bridge.loadStorage(STORAGE_STATE_KEY);
    if (rawState) {
      const parsed = JSON.parse(rawState) as Partial<PersistedState>;
      const validStyle = HUD_STYLES.some((s) => s.id === parsed.hudStyle) ? parsed.hudStyle! : DEFAULT_HUD_STYLE;
      state = {
        corridorId: typeof parsed.corridorId === 'string' ? parsed.corridorId : state.corridorId,
        direction: parsed.direction === 'return' ? 'return' : 'outbound',
        mode: parsed.mode === 'sun' ? 'sun' : 'shade',
        facing: parsed.facing === 'backward' ? 'backward' : 'forward',
        hudStyle: validStyle,
        lang: normalizeLang(parsed.lang),
      };
    }
  } catch {
    customCorridors = [];
  }

  // Default to active corridor's DST-aware current local time rounded to 5 min
  const now = new Date();
  const c = activeCorridor();
  selectedDateISO = formatLocalISO(now, c.utcOffsetMin, c.ianaTz);
  const hhmm = formatLocalHHMM(now, c.utcOffsetMin, c.ianaTz);
  const [hh, mm] = hhmm.split(':').map(Number);
  selectedMinutes = hh * 60 + Math.floor(mm / 5) * 5;
  dateInput.value = selectedDateISO;
  timeSlider.value = String(selectedMinutes);

  populateCorridorSelect();
  buildFaceButtons();
  applyLanguage();
  bindWaveguideResponsiveScale();
  bindEvents();
  renderAll();

  if (hostAttached) {
    // Re-read current live state (in case user interacted while mounting).
    const curCorridor = activeCorridor();
    const curAnalysis = analyzeCorridor(curCorridor, selectedDepartureDate(), state.direction, state.mode, state.facing);
    const connected = await bridge.initDisplay(curCorridor, curAnalysis, state.hudStyle, actions);
    if (connected) {
      hostBadge.textContent = STATIC_STRINGS[state.lang].hostConnected;
    }
  }
}

void boot();
