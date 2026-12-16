/**
 * Fast, allocation-light frame comparison.
 *
 * Each frame is reduced to a small grid of mean luma values. The difference
 * between two frames is the mean absolute difference of those cells, scaled to
 * 0..1. This catches real UI changes and ignores compression noise.
 */

export const SIGNATURE_GRID = 16;

function lumaAt(bgra: Uint8Array, offset: number): number {
  // Electron's NativeImage.toBitmap() returns BGRA bytes on Windows and macOS.
  // Linux uses the same byte order. Luma tolerates a swapped red/blue channel.
  const b = bgra[offset];
  const g = bgra[offset + 1];
  const r = bgra[offset + 2];
  return 0.114 * b + 0.587 * g + 0.299 * r;
}

/**
 * Build a grid x grid signature of mean luma values in the 0..255 range.
 * Four samples per cell are enough for change detection and stay fast at
 * 4K capture sizes.
 */
export function computeSignature(bgra: Uint8Array, width: number, height: number, grid = SIGNATURE_GRID): Float32Array {
  const cells = grid * grid;
  const sig = new Float32Array(cells);
  if (width <= 0 || height <= 0 || bgra.length < 4) return sig;
  const maxOffset = bgra.length - 4;

  for (let gy = 0; gy < grid; gy++) {
    const y0 = Math.floor((gy * height) / grid);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / grid));
    for (let gx = 0; gx < grid; gx++) {
      const x0 = Math.floor((gx * width) / grid);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / grid));
      const sx = [0.25, 0.75].map((f) => Math.min(width - 1, Math.floor(x0 + (x1 - x0) * f)));
      const sy = [0.25, 0.75].map((f) => Math.min(height - 1, Math.floor(y0 + (y1 - y0) * f)));
      let sum = 0;
      let n = 0;
      for (const yy of sy) {
        for (const xx of sx) {
          const offset = Math.min(maxOffset, (yy * width + xx) * 4);
          sum += lumaAt(bgra, offset);
          n += 1;
        }
      }
      sig[gy * grid + gx] = n ? sum / n : 0;
    }
  }
  return sig;
}

/** Mean absolute luma difference between two signatures, scaled to 0..1. */
export function frameDifference(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
  return sum / n / 255;
}

/** Fraction of cells that changed by at least `cellDelta` luma levels (0..1). */
export function changedCellFraction(a: Float32Array, b: Float32Array, cellDelta = 10): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let changed = 0;
  for (let i = 0; i < n; i++) if (Math.abs(a[i] - b[i]) >= cellDelta) changed += 1;
  return changed / n;
}
