/**
 * Shared 2x-supersampled optical canvas primitives for Even Realities G2 waveguides.
 * Quantizes luminance strictly to 16 greyscale levels (0, 17, ..., 255; 0 = transparent glass).
 */

export const SANS = '"Segoe UI Variable", "SF Pro Display", "Inter", system-ui, -apple-system, sans-serif';
export const MONO = '"Cascadia Mono", "JetBrains Mono", ui-monospace, Consolas, monospace';

/** Shade helper: logical level 0..15 -> greyscale CSS string rgb(v,v,v). */
export function g(level: number): string {
  const v = Math.round(Math.max(0, Math.min(15, level)) * 17);
  return `rgb(${v},${v},${v})`;
}

/** Draw a rounded rectangle path. */
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Render on a 2x supersampled offscreen canvas, then downsample cleanly to a flat
 * 16-level-quantized greyscale Uint8Array (`w * h`) matching Even Hub `updateImageRawData`.
 */
export function rasterizeTile(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Uint8Array {
  const scale = 2;
  const hi = document.createElement('canvas');
  hi.width = w * scale;
  hi.height = h * scale;
  const hctx = hi.getContext('2d')!;
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, hi.width, hi.height);
  hctx.scale(scale, scale);
  hctx.lineJoin = 'round';
  hctx.lineCap = 'round';
  draw(hctx);

  const lo = document.createElement('canvas');
  lo.width = w;
  lo.height = h;
  const lctx = lo.getContext('2d')!;
  lctx.imageSmoothingEnabled = true;
  lctx.imageSmoothingQuality = 'high';
  lctx.drawImage(hi, 0, 0, w, h);

  const rgba = lctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = rgba[i * 4];
    const q = Math.round((lum / 255) * 15);
    out[i] = q <= 0 ? 0 : q * 17;
  }
  return out;
}
