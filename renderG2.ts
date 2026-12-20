/**
 * Shared Even Hub G2 576x288 layout geometry + 4 optical HUD watch-faces.
 * Pure data module — safe in Node.js tests without DOM.
 *
 * SDK 0.0.16 verified limits:
 * - Logical canvas: 576 x 288 px
 * - Max 4 image containers (each 20..288 px wide x 20..144 px high) + max 8 text/other containers
 * - 4-bit (16 levels) monochrome green waveguide (0 = pure transparent black glass)
 */

import type { Corridor } from './corridors.ts';
import { formatLocalHHMM, type CorridorAnalysis } from './exposure.ts';

export const G2_WIDTH = 576;
export const G2_HEIGHT = 288;

export type HudStyleId = 'eclipse' | 'sbb' | 'aisle' | 'carved';

export interface ContainerRect {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CaptureSpec extends ContainerRect {
  visibleHint: boolean;
  textColor: number;
  content: string;
}

export interface HudStyleSpec {
  id: HudStyleId;
  label: string;
  shortTag: string;
  summary: string;
  estFlipMs: string;
  images: ContainerRect[];
  capture: CaptureSpec;
}

export const HUD_STYLES: HudStyleSpec[] = [
  {
    id: 'eclipse',
    label: 'Eclipse',
    shortTag: '1-Tile',
    summary: 'Single astronomical broken ring · atomic 1-tile BLE push (75% clear glass)',
    estFlipMs: '~110 ms',
    images: [{ id: 1, name: 'eclipse_dial', x: 144, y: 72, w: 288, h: 144 }],
    capture: { id: 5, name: 'capture', x: 552, y: 266, w: 20, h: 20, visibleHint: false, textColor: 0, content: '' },
  },
  {
    id: 'sbb',
    label: 'SBB Dual-Rail',
    shortTag: 'Swiss',
    summary: 'Punched stencil L/R plate + legend-free dual glare rails (1-tile mode flip)',
    estFlipMs: '~44 ms mode',
    images: [
      { id: 1, name: 'sbb_sector', x: 20, y: 24, w: 216, h: 136 },
      { id: 2, name: 'sbb_flap', x: 268, y: 24, w: 288, h: 136 },
      { id: 3, name: 'sbb_rail_l', x: 20, y: 180, w: 268, h: 64 },
      { id: 4, name: 'sbb_rail_r', x: 288, y: 180, w: 268, h: 64 },
    ],
    capture: { id: 5, name: 'capture', x: 0, y: 266, w: 576, h: 20, visibleHint: false, textColor: 0, content: '' },
  },
  {
    id: 'aisle',
    label: 'Open Aisle',
    shortTag: 'Wings',
    summary: '288 px clear center glass · edge chevron vs broadside/glancing glare bars',
    estFlipMs: '~170 ms',
    images: [
      { id: 1, name: 'wing_left', x: 0, y: 72, w: 144, h: 144 },
      { id: 2, name: 'wing_right', x: 432, y: 72, w: 144, h: 144 },
    ],
    capture: { id: 5, name: 'capture', x: 278, y: 266, w: 20, h: 20, visibleHint: false, textColor: 0, content: '' },
  },
  {
    id: 'carved',
    label: 'Carved POV',
    shortTag: 'Bayer',
    summary: '1st-person seated bay · shade = clear glass, glare = Bayer 4x4 halftone',
    estFlipMs: '~170 ms mode',
    images: [
      { id: 1, name: 'bay_left', x: 0, y: 44, w: 288, h: 144 },
      { id: 2, name: 'bay_right', x: 288, y: 44, w: 288, h: 144 },
      { id: 3, name: 'area_left', x: 0, y: 198, w: 288, h: 56 },
      { id: 4, name: 'area_right', x: 288, y: 198, w: 288, h: 56 },
    ],
    capture: { id: 5, name: 'capture', x: 0, y: 266, w: 576, h: 20, visibleHint: false, textColor: 0, content: '' },
  },
];

export const DEFAULT_HUD_STYLE: HudStyleId = 'eclipse';

export function getStyleSpec(style: HudStyleId): HudStyleSpec {
  return HUD_STYLES.find((s) => s.id === style) ?? HUD_STYLES[0];
}

export function totalStyleBytes(style: HudStyleId): number {
  return getStyleSpec(style).images.reduce((sum, r) => sum + r.w * r.h, 0);
}

export interface GlareStats {
  glareRatio: number;
  glareOverridesMinutes: boolean;
  meanLeftI: number;
  meanRightI: number;
  leftHitSide: 'LEFT' | 'RIGHT' | 'NONE';
  wearerLeftI: number;
  wearerRightI: number;
  wearerLeftMin: number;
  wearerRightMin: number;
}

export function computeGlareStats(analysis: CorridorAnalysis): GlareStats {
  const rawMaxW = Math.max(analysis.leftWeighted, analysis.rightWeighted);
  const rawMinW = Math.min(analysis.leftWeighted, analysis.rightWeighted);
  const glareRatio =
    rawMaxW <= 0.001
      ? 1
      : rawMinW > 0.05
        ? Math.min(9.9, Math.max(1, rawMaxW / rawMinW))
        : 9.9;
  const exactLeftMin = analysis.leftSunMinExact ?? analysis.leftSunMin;
  const exactRightMin = analysis.rightSunMinExact ?? analysis.rightSunMin;
  const meanLeftI = exactLeftMin > 0 ? Math.min(1, analysis.leftWeighted / exactLeftMin) : 0;
  const meanRightI = exactRightMin > 0 ? Math.min(1, analysis.rightWeighted / exactRightMin) : 0;
  const glareOverridesMinutes =
    (analysis.travelRecommendation === 'LEFT' && analysis.mode === 'shade' && exactLeftMin > exactRightMin) ||
    (analysis.travelRecommendation === 'RIGHT' && analysis.mode === 'shade' && exactRightMin > exactLeftMin) ||
    (analysis.travelRecommendation === 'LEFT' && analysis.mode === 'sun' && exactLeftMin < exactRightMin) ||
    (analysis.travelRecommendation === 'RIGHT' && analysis.mode === 'sun' && exactRightMin < exactLeftMin);

  const flip = analysis.facing === 'backward';
  return {
    glareRatio,
    glareOverridesMinutes,
    meanLeftI,
    meanRightI,
    leftHitSide: analysis.sunnySide,
    wearerLeftI: flip ? meanRightI : meanLeftI,
    wearerRightI: flip ? meanLeftI : meanRightI,
    wearerLeftMin: flip ? analysis.rightSunMin : analysis.leftSunMin,
    wearerRightMin: flip ? analysis.leftSunMin : analysis.rightSunMin,
  };
}

/**
 * Per-tile dirty keys: allows Even Hub bridge to push ONLY modified tiles
 * (e.g. 1 tile on SBB mode toggle, 1 tile on Eclipse!).
 */
export function buildTileHashes(
  style: HudStyleId,
  corridor: Corridor,
  analysis: CorridorAnalysis,
): Record<number, string> {
  const hhmm = formatLocalHHMM(analysis.departureTime, corridor.utcOffsetMin, corridor.ianaTz);
  const altKey = Math.round(analysis.midAltitudeDeg);
  const baseRoute = `${corridor.id}|${corridor.shortLabel}|${analysis.direction}|${hhmm}|${Math.round(analysis.departureTime.getTime() / 60000)}|${Math.round(analysis.midAzimuthDeg / 5)}|${altKey}`;
  const segSig = `${analysis.totalMin}|${analysis.leftSunMin}|${analysis.rightSunMin}|${analysis.tunnelMin}|${Math.round(analysis.leftWeighted * 10)}|${Math.round(analysis.rightWeighted * 10)}`;
  const flipKey = `${analysis.firstFlip?.atMin ?? -1}:${analysis.firstFlip?.toSide ?? ''}`;
  const dec = `${analysis.mode}|${analysis.facing}|${analysis.seatRecommendation}|${flipKey}`;

  if (style === 'eclipse') {
    return { 1: `ecl|${baseRoute}|${segSig}|${dec}` };
  }
  if (style === 'sbb') {
    return {
      1: `sbb1|${dec}|${segSig}|${altKey}|${analysis.totalMin}`,
      2: `sbb2|${baseRoute}|${segSig}|${analysis.facing}`,
      3: `sbb3|${baseRoute}|${segSig}|${analysis.facing}|${flipKey}`,
      4: `sbb4|${baseRoute}|${segSig}|${analysis.facing}|${flipKey}`,
    };
  }
  if (style === 'carved') {
    return {
      1: `carv1|${corridor.shortLabel}|${hhmm}|${dec}|${segSig}`,
      2: `carv2|${dec}|${segSig}`,
      3: `carv3|${baseRoute}|${segSig}|${analysis.facing}|${flipKey}`,
      4: `carv4|${baseRoute}|${segSig}|${analysis.facing}|${flipKey}`,
    };
  }
  const k = `aisle|${baseRoute}|${segSig}|${dec}`;
  return { 1: k, 2: k };
}

export interface G2FrameState {
  imageKey: string;
  hint: { text: string; textColor: number };
}

export function buildG2Frame(
  corridor: Corridor,
  analysis: CorridorAnalysis,
  _sourceMode: 'split' | 'single',
  style: HudStyleId = DEFAULT_HUD_STYLE,
): G2FrameState {
  const spec = getStyleSpec(style);
  return {
    imageKey: `${style}|${corridor.id}|${analysis.direction}|${analysis.mode}|${analysis.facing}|${analysis.seatRecommendation}|${analysis.leftSunMin}|${analysis.rightSunMin}|${Math.round(analysis.midAzimuthDeg / 5)}`,
    hint: { text: spec.capture.content, textColor: spec.capture.textColor },
  };
}

/** Convert flat 16-level greyscale buffer into tinted waveguide phosphor RGBA for browser preview. */
export function greyscaleToWaveguideRgba(grey: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(new ArrayBuffer(grey.length * 4));
  for (let i = 0; i < grey.length; i++) {
    const t = grey[i] / 255;
    const base = i * 4;
    if (t <= 0.01) {
      rgba[base] = 5;
      rgba[base + 1] = 10;
      rgba[base + 2] = 6;
      rgba[base + 3] = 255;
    } else {
      rgba[base] = Math.round(6 + t * 86);
      rgba[base + 1] = Math.round(14 + t * 241);
      rgba[base + 2] = Math.round(8 + t * 124);
      rgba[base + 3] = 255;
    }
  }
  return rgba;
}
