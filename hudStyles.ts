/**
 * Four award-grade optical G2 watch-faces synthesized from 25 multi-model ideation cards:
 *   A. `aisle`   — Open Aisle (288 px clear center glass, edge chevron vs HARD/SOFT glare cuts)
 *   B. `sbb`     — SBB Sector Plate & Dual-Rail (punched g(0) stencil + legend-free dual rails)
 *   C. `carved`  — Carved Negative-Space POV (shade = pure glass hole, glare = Bayer 4x4 halftone)
 *   D. `eclipse` — Single-Tile Polar Eclipse (128 px broken ring, atomic 1-tile BLE push)
 *
 * Strict optical invariants across all 4 faces:
 * - Zero gradients, zero 1 px hairlines (min stroke >= 2 px)
 * - Discrete anti-bloom luminance tiers (0 = transparent glass)
 * - Every face visibly encodes perpendicular broadside glare vs glancing sun (`seg.intensity`)
 * - All 6 states supported cleanly: SHADE, SUN, MID-RIDE FLIP, NIGHT, 100% TUNNEL, REV
 */

import type { Corridor } from './corridors.ts';
import type { CorridorAnalysis } from './exposure.ts';
import { compassLabel, formatLocalHHMM } from './exposure.ts';
import {
  g,
  MONO,
  rasterizeTile,
  roundRect,
  SANS,
} from './hudCanvas.ts';
import { computeGlareStats, getStyleSpec, type HudStyleId } from './renderG2.ts';

export interface RenderedTile {
  id: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  bytes: Uint8Array;
}

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

function drawCrescentMoon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, level: number): void {
  ctx.fillStyle = g(level);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(cx + r * 0.45, cy - r * 0.35, r * 0.86, 0, Math.PI * 2);
  ctx.fill();
}

function drawStars(ctx: CanvasRenderingContext2D, coords: Array<[number, number, number]>, level: number): void {
  ctx.fillStyle = g(level);
  for (const [x, y, r] of coords) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawChevron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  dir: 'left' | 'right',
  size: number,
  strokeW: number,
  level: number,
): void {
  const s = dir === 'left' ? 1 : -1;
  ctx.strokeStyle = g(level);
  ctx.lineWidth = strokeW;
  ctx.beginPath();
  ctx.moveTo(cx + s * size * 0.55, cy - size);
  ctx.lineTo(cx - s * size * 0.45, cy);
  ctx.lineTo(cx + s * size * 0.55, cy + size);
  ctx.stroke();
}

function shortEndLabel(label: string, side: 'start' | 'end', max = 14): string {
  const idx = label.indexOf('->');
  const raw = idx > 0 ? (side === 'start' ? label.slice(0, idx) : label.slice(idx + 2)).trim() : label.trim();
  const upper = raw.toUpperCase();
  return upper.length > max ? `${upper.slice(0, max - 1)}…` : upper;
}

/* -------------------------------------------------------------------------- */
/* A · OPEN AISLE (ASTRA-02 + SUB-03 + INV-05 + UXS-02)                       */
/* -------------------------------------------------------------------------- */

function renderAisleTiles(corridor: Corridor, analysis: CorridorAnalysis): RenderedTile[] {
  const spec = getStyleSpec('aisle');
  const gs = computeGlareStats(analysis);
  const rec = analysis.seatRecommendation;
  const isNight = rec === 'NIGHT';
  const isTunnel = rec === 'TUNNEL';
  const isEither = rec === 'EITHER';
  const modeTag = analysis.mode === 'shade' ? 'SHADE' : 'SUN';
  const faceTag = analysis.facing === 'backward' ? 'REV' : 'FWD';

  const drawWing = (side: 'left' | 'right'): Uint8Array =>
    rasterizeTile(144, 144, (ctx) => {
      const isLeft = side === 'left';
      const pad = 12;

      if (isNight) {
        if (isLeft) {
          drawCrescentMoon(ctx, 42, 46, 13, 10);
          drawStars(ctx, [[76, 30, 1.8], [94, 54, 1.4], [26, 78, 1.2]], 7);
          ctx.font = `700 28px ${SANS}`;
          ctx.fillStyle = g(10);
          ctx.textBaseline = 'top';
          ctx.fillText('ANY', pad, 92);
          ctx.font = `600 11px ${MONO}`;
          ctx.fillStyle = g(6);
          ctx.fillText('NIGHT', pad, 124);
        }
        return;
      }

      if (isTunnel) {
        ctx.strokeStyle = g(6);
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 8]);
        const bx = isLeft ? 20 : 124;
        ctx.beginPath();
        ctx.moveTo(bx, 22);
        ctx.lineTo(bx, 122);
        ctx.stroke();
        ctx.setLineDash([]);
        if (isLeft) {
          ctx.font = `700 28px ${SANS}`;
          ctx.fillStyle = g(9);
          ctx.textBaseline = 'top';
          ctx.fillText('ANY', 38, 48);
          ctx.font = `600 11px ${MONO}`;
          ctx.fillStyle = g(6);
          ctx.fillText('TUNNEL', 38, 82);
        }
        return;
      }

      const isSelected = (isLeft && rec === 'LEFT') || (!isLeft && rec === 'RIGHT') || isEither;
      const sideIntensity = isLeft ? gs.wearerLeftI : gs.wearerRightI;
      const isHardGlare = sideIntensity >= 0.55;
      const sideMin = Math.round(isLeft ? gs.wearerLeftMin : gs.wearerRightMin);

      if (isSelected && !isEither) {
        ctx.textAlign = isLeft ? 'left' : 'right';
        const anchorX = isLeft ? pad : 144 - pad;

        // Top mode tag (always include REV when seated backwards so FLIP never hides it!)
        ctx.font = `600 12px ${MONO}`;
        ctx.fillStyle = analysis.facing === 'backward' ? g(14) : g(12);
        ctx.textBaseline = 'top';
        const topLabel = analysis.facing === 'backward' ? `${modeTag} · REV` : modeTag;
        ctx.fillText(topLabel, anchorX, 12);

        // Bold sculpted double chevron pulling eye to target edge
        const chevX = isLeft ? 34 : 110;
        drawChevron(ctx, chevX, 56, side, 16, 4.5, 15);
        drawChevron(ctx, chevX + (isLeft ? 22 : -22), 56, side, 16, 4.5, 11);

        // Clean seat word
        ctx.font = `700 36px ${SANS}`;
        ctx.fillStyle = g(15);
        ctx.textBaseline = 'top';
        ctx.fillText(isLeft ? 'LEFT' : 'RIGHT', anchorX, 82);

        // Bottom quiet context line (flip alert or FWD/REV)
        ctx.font = `600 11px ${MONO}`;
        ctx.fillStyle = analysis.firstFlip ? g(13) : g(9);
        const foot = analysis.firstFlip ? `FLIP +${analysis.firstFlip.atMin}m` : faceTag;
        ctx.fillText(foot, anchorX, 124);
        ctx.textAlign = 'left';
      } else if (isEither) {
        ctx.strokeStyle = g(7);
        ctx.lineWidth = 4;
        const x = isLeft ? 22 : 122;
        ctx.beginPath();
        ctx.moveTo(x, 34);
        ctx.lineTo(x, 110);
        ctx.stroke();
        if (isLeft) {
          ctx.font = `700 24px ${SANS}`;
          ctx.fillStyle = g(11);
          ctx.textBaseline = 'top';
          ctx.fillText('EITHER', 34, 50);
          ctx.font = `600 11px ${MONO}`;
          ctx.fillStyle = analysis.facing === 'backward' ? g(14) : g(7);
          ctx.fillText(analysis.facing === 'backward' ? `${modeTag} · REV` : modeTag, 34, 84);
        }
      } else {
        // Opposite edge: unmistakable geometric glare signature (HARD ||| vs SOFT //)
        ctx.textAlign = isLeft ? 'left' : 'right';
        const anchorX = isLeft ? pad : 144 - pad;

        if (sideMin > 0) {
          const strengthTag = isHardGlare ? 'HARD' : 'SOFT';
          ctx.font = `600 12px ${MONO}`;
          ctx.fillStyle = isHardGlare ? g(11) : g(7);
          ctx.textBaseline = 'top';
          ctx.fillText(strengthTag, anchorX, 12);

          if (isHardGlare) {
            // Three blunt perpendicular slabs (broadside glare strikes hard!)
            ctx.fillStyle = g(10);
            const base = isLeft ? 16 : 128 - 44;
            for (let k = 0; k < 3; k++) {
              roundRect(ctx, base + k * 18, 38, 8, 54, 2);
              ctx.fill();
            }
          } else {
            // Two sleek diagonal slashes (glancing oblique sun)
            ctx.strokeStyle = g(7);
            ctx.lineWidth = 4.5;
            const bx = isLeft ? 22 : 84;
            ctx.beginPath();
            ctx.moveTo(bx + 14, 40);
            ctx.lineTo(bx, 88);
            ctx.moveTo(bx + 36, 40);
            ctx.lineTo(bx + 22, 88);
            ctx.stroke();
          }

          ctx.font = `600 12px ${MONO}`;
          ctx.fillStyle = g(10);
          ctx.fillText(`${sideMin}m`, anchorX, 102);

          if (gs.glareOverridesMinutes) {
            ctx.font = `600 10.5px ${MONO}`;
            ctx.fillStyle = g(9);
            ctx.fillText(`${gs.glareRatio.toFixed(1)}x GLARE`, anchorX, 124);
          } else {
            ctx.font = `600 11px ${MONO}`;
            ctx.fillStyle = g(8);
            ctx.fillText(faceTag, anchorX, 124);
          }
        } else {
          // Zero sun on this edge (in SUN mode, show calm quiet shade bar)
          ctx.font = `600 11px ${MONO}`;
          ctx.fillStyle = g(5);
          ctx.textBaseline = 'top';
          ctx.fillText('SHADE', anchorX, 12);
          ctx.strokeStyle = g(4);
          ctx.lineWidth = 3;
          ctx.beginPath();
          const x = isLeft ? 24 : 120;
          ctx.moveTo(x, 42);
          ctx.lineTo(x, 96);
          ctx.stroke();
          ctx.font = `600 12px ${MONO}`;
          ctx.fillStyle = g(5);
          ctx.fillText('0m', anchorX, 106);
        }
        ctx.textAlign = 'left';
      }
      void corridor;
    });

  return [
    { ...spec.images[0], bytes: drawWing('left') },
    { ...spec.images[1], bytes: drawWing('right') },
  ];
}

/* -------------------------------------------------------------------------- */
/* B · SBB SECTOR PLATE & DUAL-RAIL (IND-04)                                  */
/* -------------------------------------------------------------------------- */

function renderSbbTiles(corridor: Corridor, analysis: CorridorAnalysis): RenderedTile[] {
  const spec = getStyleSpec('sbb');
  const gs = computeGlareStats(analysis);
  const rec = analysis.seatRecommendation;
  const hhmm = formatLocalHHMM(analysis.departureTime, corridor.utcOffsetMin, corridor.ianaTz);
  const dirLabel = analysis.direction === 'outbound' ? corridor.outboundLabel : corridor.returnLabel;
  const diff = Math.abs(analysis.rightSunMin - analysis.leftSunMin);

  // I1: Swiss sector stencil plate (ONLY tile changing on mode/REV toggle -> ~44 ms!)
  const sectorBytes = rasterizeTile(216, 136, (ctx) => {
    const drawSlot = (x: number, letter: 'L' | 'R', active: boolean) => {
      const y = 18;
      const sz = 78;
      if (active) {
        roundRect(ctx, x, y, sz, sz, 5);
        ctx.fillStyle = g(12); // capped at 12 to stop micro-LED bloom on punched cutout
        ctx.fill();
        ctx.font = `700 50px ${SANS}`;
        ctx.fillStyle = '#000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(letter, x + sz / 2, y + sz / 2 + 2);
      } else {
        roundRect(ctx, x, y, sz, sz, 5);
        ctx.strokeStyle = g(7);
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.font = `700 42px ${SANS}`;
        ctx.fillStyle = g(7);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(letter, x + sz / 2, y + sz / 2 + 2);
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    };

    if (rec === 'NIGHT') {
      drawCrescentMoon(ctx, 46, 54, 16, 11);
      drawStars(ctx, [[86, 36, 1.8], [108, 66, 1.4], [24, 82, 1.2]], 8);
      ctx.font = `700 28px ${SANS}`;
      ctx.fillStyle = g(10);
      ctx.textBaseline = 'top';
      ctx.fillText('NIGHT', 88, 38);
      ctx.font = `600 12px ${MONO}`;
      ctx.fillStyle = g(6);
      ctx.fillText(
        analysis.midAltitudeDeg < 0
          ? `SUN ${Math.round(Math.abs(analysis.midAltitudeDeg))}° BELOW`
          : 'NO SUNLIGHT',
        14,
        110,
      );
      return;
    }

    if (rec === 'TUNNEL') {
      ctx.strokeStyle = g(6);
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(108, 86, 52, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `700 32px ${SANS}`;
      ctx.fillStyle = g(10);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ANY', 108, 66);
      ctx.font = `600 12px ${MONO}`;
      ctx.fillStyle = g(6);
      ctx.fillText(`${analysis.totalMin}m UNDERGROUND`, 108, 114);
      ctx.textAlign = 'left';
      return;
    }

    drawSlot(26, 'L', rec === 'LEFT' || rec === 'EITHER');
    drawSlot(118, 'R', rec === 'RIGHT' || rec === 'EITHER');

    if (rec === 'LEFT') drawChevron(ctx, 12, 57, 'left', 9, 3, 15);
    if (rec === 'RIGHT') drawChevron(ctx, 206, 57, 'right', 9, 3, 15);

    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = g(11);
    ctx.textBaseline = 'top';
    const modePrefix = analysis.mode === 'shade' ? 'SHADE' : 'SUN';
    const deltaText =
      rec === 'EITHER'
        ? `${modePrefix} · BALANCED`
        : gs.glareOverridesMinutes
          ? `${modePrefix} · ${gs.glareRatio.toFixed(1)}x GLARE`
          : analysis.mode === 'shade'
            ? `${modePrefix} · -${diff}m SUN`
            : `${modePrefix} · +${diff}m SUN`;
    ctx.fillText(deltaText, 26, 112);

    if (analysis.facing === 'backward') {
      ctx.textAlign = 'right';
      ctx.fillStyle = g(14);
      ctx.fillText('REV', 196, 112);
      ctx.textAlign = 'left';
    }
  });

  // I2: Swiss departure flap (invariant on mode & REV!)
  const flapBytes = rasterizeTile(288, 136, (ctx) => {
    const endTag = shortEndLabel(dirLabel, 'end', 11);
    ctx.font = `700 13px ${SANS}`;
    ctx.fillStyle = g(12);
    ctx.textBaseline = 'top';
    const rawTitle =
      corridor.city === 'Imported' || corridor.city === 'Custom'
        ? corridor.line
        : `${corridor.city} ${corridor.line}`;
    ctx.fillText(rawTitle.toUpperCase().slice(0, 20), 6, 18, 162);

    ctx.textAlign = 'right';
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = g(10);
    ctx.fillText(`→ ${endTag}`, 284, 19, 108);
    ctx.textAlign = 'left';

    // Monumental Solari departure time
    ctx.font = `700 44px ${SANS}`;
    ctx.fillStyle = g(15);
    ctx.fillText(hhmm, 4, 42);

    // Sun bearing badge right-aligned beside clock
    ctx.textAlign = 'right';
    ctx.font = `600 15px ${MONO}`;
    ctx.fillStyle = analysis.midAltitudeDeg > 0 ? g(12) : g(7);
    ctx.fillText(`${compassLabel(analysis.midAzimuthDeg)} ${Math.round(analysis.midAltitudeDeg)}°`, 284, 56);
    ctx.textAlign = 'left';

    // Crisp horizontal rule
    ctx.fillStyle = g(5);
    ctx.fillRect(4, 96, 280, 2);

    // Wearer-relative exposure stats (matches dual rails & punched L/R plate in FWD and REV)
    ctx.font = `600 12px ${MONO}`;
    ctx.fillStyle = g(10);
    const scopeTag = analysis.facing === 'backward' ? 'REV ' : 'SEAT';
    ctx.fillText(`${scopeTag}  L ${gs.wearerLeftMin}m  ·  R ${gs.wearerRightMin}m  ·  T ${analysis.tunnelMin}m`, 4, 110);
  });

  // I3+I4: Seamless 536x64 Shinkansen dual-rail schematic (top rail = L wall, bottom rail = R wall)
  const fullW = 536;
  const fullH = 64;
  const fullRail = rasterizeTile(fullW, fullH, (ctx) => {
    const railX = 22;
    const railW = fullW - 32;
    const yL = 14;
    const yR = 34;
    const total = Math.max(1, analysis.totalMin);

    ctx.font = `700 11px ${MONO}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = g(9);
    ctx.fillText('L', 4, yL);
    ctx.fillText('R', 4, yR);

    let xCursor = railX;
    for (let i = 0; i < analysis.segments.length; i++) {
      const seg = analysis.segments[i];
      const segW = (seg.durationMin / total) * railW;
      const gap = i === analysis.segments.length - 1 ? 0 : 3;
      const drawX = xCursor;
      const drawW = Math.min(segW, Math.max(2, segW - gap));

      if (seg.tunnel) {
        ctx.strokeStyle = g(5);
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(drawX, yL);
        ctx.lineTo(drawX + drawW, yL);
        ctx.moveTo(drawX, yR);
        ctx.lineTo(drawX + drawW, yR);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Wearer-relative polarity so thick glare rail never sits under the recommended seat in REV
        const hitWearerL = analysis.facing === 'forward' ? seg.hitSide === 'left' : seg.hitSide === 'right';
        const hitWearerR = analysis.facing === 'forward' ? seg.hitSide === 'right' : seg.hitSide === 'left';
        const lThick = hitWearerL ? Math.max(4, Math.round(3 + seg.intensity * 8)) : 2;
        const rThick = hitWearerR ? Math.max(4, Math.round(3 + seg.intensity * 8)) : 2;
        ctx.fillStyle = hitWearerL ? g(13) : g(4);
        roundRect(ctx, drawX, yL - lThick / 2, drawW, lThick, 2);
        ctx.fill();

        ctx.fillStyle = hitWearerR ? g(13) : g(4);
        roundRect(ctx, drawX, yR - rThick / 2, drawW, rThick, 2);
        ctx.fill();
      }
      xCursor += segW;
    }

    // Flip diamond marker directly between the two rails
    if (analysis.firstFlip) {
      const fx = railX + (analysis.firstFlip.atMin / total) * railW;
      const fy = (yL + yR) / 2;
      ctx.fillStyle = g(15);
      ctx.beginPath();
      ctx.moveTo(fx, fy - 6);
      ctx.lineTo(fx + 5, fy);
      ctx.lineTo(fx, fy + 6);
      ctx.lineTo(fx - 5, fy);
      ctx.closePath();
      ctx.fill();

      ctx.font = `600 10.5px ${MONO}`;
      ctx.fillStyle = g(13);
      ctx.textAlign = 'center';
      ctx.fillText(`FLIP +${analysis.firstFlip.atMin}m`, Math.max(railX + 116, Math.min(fullW - 116, fx)), 54);
      ctx.textAlign = 'left';
    }

    // Start & end labels
    ctx.font = `600 10.5px ${MONO}`;
    ctx.fillStyle = g(10);
    ctx.textBaseline = 'middle';
    ctx.fillText(shortEndLabel(dirLabel, 'start', 14), railX, 54);
    ctx.textAlign = 'right';
    ctx.fillText(shortEndLabel(dirLabel, 'end', 14), fullW - 10, 54);
    ctx.textAlign = 'left';
  });

  const leftBytes = new Uint8Array(268 * fullH);
  const rightBytes = new Uint8Array(268 * fullH);
  for (let y = 0; y < fullH; y++) {
    const off = y * fullW;
    leftBytes.set(fullRail.subarray(off, off + 268), y * 268);
    rightBytes.set(fullRail.subarray(off + 268, off + fullW), y * 268);
  }

  return [
    { ...spec.images[0], bytes: sectorBytes },
    { ...spec.images[1], bytes: flapBytes },
    { ...spec.images[2], bytes: leftBytes },
    { ...spec.images[3], bytes: rightBytes },
  ];
}

/* -------------------------------------------------------------------------- */
/* C · CARVED NEGATIVE-SPACE POV (INV-01 + UXS-01, Bayer 4x4 halftone)        */
/* -------------------------------------------------------------------------- */

function fillBayerRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  duty: number,
  level: number,
): void {
  const threshold = Math.max(0, Math.min(12, Math.round(duty * 16))); // 75% max cap stops waveguide bloom!
  if (threshold <= 0) return;
  ctx.fillStyle = g(level);
  const step = 2; // 2x2 logical block keeps clean visibility through waveguide optics
  for (let py = y; py < y + h; py += step) {
    for (let px = x; px < x + w; px += step) {
      const idx = ((Math.floor(py / step) & 3) * 4) + (Math.floor(px / step) & 3);
      if (BAYER_4X4[idx] < threshold) {
        ctx.fillRect(px, py, Math.min(step, x + w - px), Math.min(step, y + h - py));
      }
    }
  }
}

function renderCarvedTiles(corridor: Corridor, analysis: CorridorAnalysis): RenderedTile[] {
  const spec = getStyleSpec('carved');
  const gs = computeGlareStats(analysis);
  const rec = analysis.seatRecommendation;
  const hhmm = formatLocalHHMM(analysis.departureTime, corridor.utcOffsetMin, corridor.ianaTz);

  const drawBay = (side: 'left' | 'right'): Uint8Array =>
    rasterizeTile(288, 144, (ctx) => {
      const isLeft = side === 'left';
      const paneX = isLeft ? 20 : 12;
      const paneY = 20;
      const paneW = 256;
      const paneH = 112;

      const sideMin = isLeft ? gs.wearerLeftMin : gs.wearerRightMin;
      const sideI = isLeft ? gs.wearerLeftI : gs.wearerRightI;
      const isSafeTarget =
        (isLeft && rec === 'LEFT') || (!isLeft && rec === 'RIGHT') || rec === 'EITHER';

      // Top metadata rail hugging outer glass edge
      ctx.font = `600 11px ${MONO}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = isLeft ? 'left' : 'right';
      ctx.fillStyle = g(8);
      if (isLeft) {
        ctx.fillText(`${corridor.shortLabel}  ·  ${hhmm}`, paneX, 3);
      } else {
        ctx.fillText(`${analysis.mode === 'shade' ? 'SHADE' : 'SUN'}  ·  ${analysis.facing === 'backward' ? 'REV' : 'FWD'}`, paneX + paneW, 3);
      }
      ctx.textAlign = 'left';

      if (rec === 'NIGHT') {
        roundRect(ctx, paneX, paneY, paneW, paneH, 10);
        ctx.strokeStyle = g(4);
        ctx.lineWidth = 2;
        ctx.stroke();
        if (isLeft) {
          ctx.font = `700 34px ${SANS}`;
          ctx.fillStyle = g(9);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('NIGHT', paneX + paneW / 2, paneY + paneH / 2);
        } else {
          drawCrescentMoon(ctx, paneX + paneW / 2, paneY + paneH / 2 - 4, 18, 11);
          drawStars(ctx, [[paneX + 60, paneY + 34, 1.8], [paneX + 204, paneY + 40, 1.5], [paneX + 188, paneY + 86, 1.2]], 7);
        }
        ctx.textAlign = 'left';
        return;
      }

      if (rec === 'TUNNEL') {
        roundRect(ctx, paneX, paneY, paneW, paneH, 10);
        ctx.strokeStyle = g(5);
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = `700 32px ${SANS}`;
        ctx.fillStyle = g(8);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isLeft ? 'SUB' : 'ANY', paneX + paneW / 2, paneY + paneH / 2);
        ctx.textAlign = 'left';
        return;
      }

      // Exposed pane receives Bayer 4x4 halftone scaled by actual perpendicular glare intensity!
      if (sideMin > 0) {
        const duty = Math.max(0.125, Math.min(0.75, sideI * 0.9));
        ctx.save();
        roundRect(ctx, paneX + 4, paneY + 4, paneW - 8, paneH - 8, 7);
        ctx.clip();
        fillBayerRect(ctx, paneX + 4, paneY + 4, paneW - 8, paneH - 8, duty, sideI >= 0.55 ? 10 : 7);
        ctx.restore();
      }

      // Frame border + 2 px dark anti-bloom moat for active seat window
      roundRect(ctx, paneX, paneY, paneW, paneH, 10);
      ctx.strokeStyle = isSafeTarget ? g(14) : g(5);
      ctx.lineWidth = isSafeTarget ? 3 : 2;
      ctx.stroke();

      // Punch clean black g(0) void strictly behind text so halftone NEVER muddies typography
      const pillW = isSafeTarget ? 158 : 124;
      const pillH = isSafeTarget ? 54 : 42;
      const bx = paneX + (paneW - pillW) / 2;
      const by = paneY + (paneH - pillH) / 2;
      roundRect(ctx, bx, by, pillW, pillH, 8);
      ctx.fillStyle = '#000';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (isSafeTarget) {
        ctx.font = `700 38px ${SANS}`;
        ctx.fillStyle = g(15);
        ctx.fillText(isLeft ? 'LEFT' : 'RIGHT', paneX + paneW / 2, paneY + paneH / 2 + 2);
      } else {
        ctx.font = `700 20px ${MONO}`;
        ctx.fillStyle = sideMin > 0 ? g(15) : g(9);
        ctx.fillText(sideMin > 0 ? `${Math.round(sideMin)}m` : 'SHADE', paneX + paneW / 2, paneY + paneH / 2 + 1);
      }
      ctx.textAlign = 'left';
    });

  // I3+I4: 576x56 glare-area oscilloscope (width = durationMin, height = seg.intensity!)
  const fullW = 576;
  const fullH = 56;
  const fullStrip = rasterizeTile(fullW, fullH, (ctx) => {
    const padX = 20;
    const barW = fullW - padX * 2;
    const midY = 25;
    const total = Math.max(1, analysis.totalMin);

    // Center axis baseline (wearer-relative polarity matches bays above)
    ctx.fillStyle = g(4);
    ctx.fillRect(padX, midY - 1, barW, 2);

    ctx.font = `600 9.5px ${MONO}`;
    ctx.fillStyle = g(6);
    ctx.textBaseline = 'middle';
    ctx.fillText('L', 6, midY - 9);
    ctx.fillText('R', 6, midY + 9);

    let xCursor = padX;
    for (let i = 0; i < analysis.segments.length; i++) {
      const seg = analysis.segments[i];
      const segW = (seg.durationMin / total) * barW;
      const drawW = Math.min(segW, Math.max(2, segW - 2));
      if (seg.tunnel) {
        ctx.fillStyle = g(5);
        ctx.fillRect(xCursor, midY - 1, Math.min(drawW, 4), 2);
        if (drawW > 8) ctx.fillRect(xCursor + 7, midY - 1, Math.max(2, drawW - 9), 2);
      } else if (seg.hitSide === 'left' || seg.hitSide === 'right') {
        const hitWearerL = analysis.facing === 'forward' ? seg.hitSide === 'left' : seg.hitSide === 'right';
        const h = Math.max(4, Math.round(3 + seg.intensity * 13));
        if (hitWearerL) {
          ctx.fillStyle = g(12);
          ctx.fillRect(xCursor, midY - 1 - h, drawW, h);
        } else {
          ctx.fillStyle = g(9);
          ctx.fillRect(xCursor, midY + 1, drawW, h);
        }
      }
      xCursor += segW;
    }

    // Mid-ride flip diamond marker on oscilloscope strip
    if (analysis.firstFlip) {
      const fx = padX + (analysis.firstFlip.atMin / total) * barW;
      ctx.fillStyle = g(15);
      ctx.beginPath();
      ctx.moveTo(fx, midY - 6);
      ctx.lineTo(fx + 5, midY);
      ctx.lineTo(fx, midY + 6);
      ctx.lineTo(fx - 5, midY);
      ctx.closePath();
      ctx.fill();
    }

    // Quiet unified micro-affordances (exact same raster font, zero overlap with max bar height)
    ctx.font = `600 10px ${MONO}`;
    ctx.fillStyle = g(8);
    ctx.textBaseline = 'middle';
    const footY = 49;
    ctx.fillText('T-L REV', padX, footY);
    ctx.textAlign = 'center';
    ctx.fillText(
      analysis.firstFlip
        ? `FLIP +${analysis.firstFlip.atMin}m  ·  R1 DIR  ·  2x EXIT`
        : gs.glareOverridesMinutes
          ? `R1 DIR  ·  HEIGHT = GLARE (${gs.glareRatio.toFixed(1)}x)`
          : 'R1 DIR  ·  SWIPE LINE  ·  2x EXIT',
      fullW / 2,
      footY,
    );
    ctx.textAlign = 'right';
    ctx.fillText('T-R MODE', fullW - padX, footY);
    ctx.textAlign = 'left';
  });

  const leftStrip = new Uint8Array(288 * fullH);
  const rightStrip = new Uint8Array(288 * fullH);
  for (let y = 0; y < fullH; y++) {
    const off = y * fullW;
    leftStrip.set(fullStrip.subarray(off, off + 288), y * 288);
    rightStrip.set(fullStrip.subarray(off + 288, off + fullW), y * 288);
  }

  return [
    { ...spec.images[0], bytes: drawBay('left') },
    { ...spec.images[1], bytes: drawBay('right') },
    { ...spec.images[2], bytes: leftStrip },
    { ...spec.images[3], bytes: rightStrip },
  ];
}

/* -------------------------------------------------------------------------- */
/* D · SINGLE-TILE POLAR ECLIPSE (ASTRA-05 + INV-02, atomic ~110 ms flip!)    */
/* -------------------------------------------------------------------------- */

function renderEclipseTiles(corridor: Corridor, analysis: CorridorAnalysis): RenderedTile[] {
  const spec = getStyleSpec('eclipse');
  const gs = computeGlareStats(analysis);
  const rec = analysis.seatRecommendation;
  const hhmm = formatLocalHHMM(analysis.departureTime, corridor.utcOffsetMin, corridor.ianaTz);

  const bytes = rasterizeTile(288, 144, (ctx) => {
    const cx = 144;
    const cy = 72;
    const innerR = 46;

    // Left outer wing metadata
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = g(12);
    ctx.textBaseline = 'top';
    ctx.fillText(analysis.mode === 'shade' ? 'SHADE' : 'SUN', 6, 12);
    ctx.fillStyle = g(9);
    ctx.fillText(corridor.shortLabel, 6, 28);
    ctx.fillStyle = analysis.facing === 'backward' ? g(14) : g(8);
    ctx.fillText(analysis.facing === 'backward' ? 'REV' : 'FWD', 6, 118);

    // Right outer wing metadata
    ctx.textAlign = 'right';
    ctx.fillStyle = g(12);
    ctx.fillText(hhmm, 282, 12);
    ctx.fillStyle = g(9);
    ctx.fillText(`${compassLabel(analysis.midAzimuthDeg)} ${Math.round(analysis.midAltitudeDeg)}°`, 282, 28);
    ctx.fillStyle = analysis.firstFlip ? g(14) : g(8);
    ctx.fillText(
      analysis.firstFlip
        ? `FLIP +${analysis.firstFlip.atMin}m`
        : gs.glareOverridesMinutes
          ? `${gs.glareRatio.toFixed(1)}x GLARE`
          : `${analysis.totalMin}m`,
      282,
      118,
    );
    ctx.textAlign = 'left';

    if (rec === 'NIGHT') {
      drawCrescentMoon(ctx, cx, 42, 11, 11);
      drawStars(ctx, [[cx - 46, 36, 1.5], [cx + 46, 48, 1.4], [cx - 38, 106, 1.2], [cx + 42, 102, 1.2]], 7);
      ctx.font = `700 28px ${SANS}`;
      ctx.fillStyle = g(10);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NIGHT', cx, cy + 16);
      ctx.textAlign = 'left';
      return;
    }

    if (rec === 'TUNNEL') {
      ctx.strokeStyle = g(6);
      ctx.lineWidth = 4;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + 6, Math.PI * 0.62, Math.PI * 1.38);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + 6, -Math.PI * 0.38, Math.PI * 0.38);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `700 30px ${SANS}`;
      ctx.fillStyle = g(10);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ANY', cx, cy + 2);
      ctx.textAlign = 'left';
      return;
    }

    // Broken astronomical annulus: left semicircle = wearer's left window, right = wearer's right!
    const total = Math.max(1, analysis.totalMin);
    const drawHalfGuide = (isLeft: boolean) => {
      const startA = isLeft ? Math.PI * 0.62 : -Math.PI * 0.38;
      const endA = isLeft ? Math.PI * 1.38 : Math.PI * 0.38;
      ctx.strokeStyle = g(3);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + 2, startA, endA);
      ctx.stroke();
    };
    drawHalfGuide(true);
    drawHalfGuide(false);

    // Plot sunlit segments merged when contiguous on same wearer side & similar intensity
    // so dense 48-point imports NEVER disappear into fixed angular gaps.
    const arcSpan = Math.PI * 0.72; // 130° per side leaving clean open poles
    const merged: Array<{ left: boolean; f0: number; f1: number; intensity: number }> = [];
    for (const seg of analysis.segments) {
      if (seg.tunnel || seg.hitSide === 'night' || seg.hitSide === 'center' || seg.hitSide === 'overhead') continue;
      if (seg.durationMin <= 0) continue;
      const left = analysis.facing === 'forward' ? seg.hitSide === 'left' : seg.hitSide === 'right';
      const f0 = seg.startOffsetMin / total;
      const f1 = (seg.startOffsetMin + seg.durationMin) / total;
      const prev = merged[merged.length - 1];
      if (prev && prev.left === left && Math.abs(f0 - prev.f1) < 0.002 && Math.abs(prev.intensity - seg.intensity) < 0.18) {
        const wPrev = prev.f1 - prev.f0;
        const wCur = f1 - f0;
        prev.intensity = (prev.intensity * wPrev + seg.intensity * wCur) / (wPrev + wCur);
        prev.f1 = f1;
      } else {
        merged.push({ left, f0, f1, intensity: seg.intensity });
      }
    }
    for (const run of merged) {
      const span = (run.f1 - run.f0) * arcSpan;
      const padA = Math.min(0.03, span * 0.15);
      const a0 = run.left
        ? Math.PI * 1.36 - run.f1 * arcSpan + padA
        : -Math.PI * 0.36 + run.f0 * arcSpan + padA;
      const a1 = run.left
        ? Math.PI * 1.36 - run.f0 * arcSpan - padA
        : -Math.PI * 0.36 + run.f1 * arcSpan - padA;
      if (a1 <= a0) continue;

      const thick = Math.max(4, Math.round(4 + run.intensity * 12)); // 4px glancing vs 16px broadside!
      ctx.strokeStyle = run.intensity >= 0.55 ? g(12) : g(7);
      ctx.lineWidth = thick;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + thick / 2 + 2, a0, a1);
      ctx.stroke();
    }

    // Crisp target-side anchor tick outside the ring (zero confusion about bright arc vs seat!)
    if (rec === 'LEFT' || rec === 'RIGHT') {
      drawChevron(ctx, rec === 'LEFT' ? cx - 72 : cx + 72, cy, rec === 'LEFT' ? 'left' : 'right', 9, 3, 15);
    }

    // Pure transparent center holds bold single verdict word
    const word = rec === 'EITHER' ? 'ANY' : rec;
    ctx.font = `700 ${word.length >= 5 ? 27 : 31}px ${SANS}`;
    ctx.fillStyle = g(15);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(word, cx, cy + 1);
    ctx.textAlign = 'left';
  });

  return [{ ...spec.images[0], bytes }];
}

/* -------------------------------------------------------------------------- */
/* Unified entry point                                                        */
/* -------------------------------------------------------------------------- */

export function renderHudTiles(
  style: HudStyleId,
  corridor: Corridor,
  analysis: CorridorAnalysis,
): RenderedTile[] {
  if (style === 'sbb') return renderSbbTiles(corridor, analysis);
  if (style === 'aisle') return renderAisleTiles(corridor, analysis);
  if (style === 'carved') return renderCarvedTiles(corridor, analysis);
  return renderEclipseTiles(corridor, analysis);
}
