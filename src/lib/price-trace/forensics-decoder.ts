/**
 * Pure TypeScript offline camera-robust watermark signal extractor & auto-decoder.
 *
 * Pipeline:
 *  1. Optional 4-corner Homography perspective rectification / ROI crop
 *  2. Two-pass masked O(W*H) integral box-blur high-pass per channel (`chromaB`, `lumaY`, `blueOnly`)
 *     + separable [1, 2, 1]/4 LCD moiré suppression
 *  3. Pure-TS radix-2 2D FFT spectral peak detection for scale (`pitchPx`) & rotation (`angleDeg`)
 *  4. Sub-cell phase lock + local pitch/angle polish + coherent multi-tile folding
 *  5. Soft RM(1,3) + Chase list decoding & CRC-10 validation
 */

import {
  LATTICE_GRID_SIZE,
  LATTICE_TOTAL_CELLS,
  decodeSoftLatticeGrid,
  type LatticeDecodedCandidate,
} from './lattice';

export type ForensicChannel = 'chromaB' | 'chromaRG' | 'lumaY' | 'blueOnly';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RectRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HighPassSignal {
  width: number;
  height: number;
  values: Float32Array;
}

export interface DecodeTelemetry {
  elapsedMs: number;
  channelsTried: ForensicChannel[];
  bestChannel: ForensicChannel | null;
  bestPilotSnr: number;
  detectedPitchPx: number | null;
  detectedAngleDeg: number | null;
  usedFastPath: boolean;
}

export interface ForensicsDecodeResult {
  matched: LatticeDecodedCandidate | null;
  candidates: LatticeDecodedCandidate[];
  telemetry: DecodeTelemetry;
}

function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function cropRgba(src: RgbaImage, rect: RectRegion): RgbaImage {
  const x0 = clamp(Math.round(rect.x), 0, Math.max(0, src.width - 1));
  const y0 = clamp(Math.round(rect.y), 0, Math.max(0, src.height - 1));
  const x1 = clamp(Math.round(rect.x + rect.width), x0 + 1, src.width);
  const y1 = clamp(Math.round(rect.y + rect.height), y0 + 1, src.height);
  const outW = x1 - x0;
  const outH = y1 - y0;
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < outH; y += 1) {
    const srcStart = ((y0 + y) * src.width + x0) * 4;
    const dstStart = y * outW * 4;
    out.set(src.data.subarray(srcStart, srcStart + outW * 4), dstStart);
  }
  return { width: outW, height: outH, data: out };
}

export function downscaleRgbaIfNeeded(src: RgbaImage, maxSide = 1400): RgbaImage {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxSide) return src;

  const scale = maxSide / longest;
  const dstW = Math.max(64, Math.round(src.width * scale));
  const dstH = Math.max(64, Math.round(src.height * scale));
  const dst = new Uint8ClampedArray(dstW * dstH * 4);

  const xRatio = src.width / dstW;
  const yRatio = src.height / dstH;

  for (let y = 0; y < dstH; y += 1) {
    const sy = Math.min(src.height - 1.001, (y + 0.5) * yRatio - 0.5);
    const y0 = Math.max(0, Math.floor(sy));
    const y1 = Math.min(src.height - 1, y0 + 1);
    const wy = sy - y0;

    for (let x = 0; x < dstW; x += 1) {
      const sx = Math.min(src.width - 1.001, (x + 0.5) * xRatio - 0.5);
      const x0 = Math.max(0, Math.floor(sx));
      const x1 = Math.min(src.width - 1, x0 + 1);
      const wx = sx - x0;

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const di = (y * dstW + x) * 4;

      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;

      for (let c = 0; c < 3; c += 1) {
        dst[di + c] = Math.round(
          src.data[i00 + c] * w00 +
            src.data[i10 + c] * w10 +
            src.data[i01 + c] * w01 +
            src.data[i11 + c] * w11,
        );
      }
      dst[di + 3] = 255;
    }
  }

  return { width: dstW, height: dstH, data: dst };
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const aug = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    let bestAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const cand = Math.abs(aug[r][col]);
      if (cand > bestAbs) {
        bestAbs = cand;
        pivot = r;
      }
    }
    if (bestAbs < 1e-10) {
      throw new Error('SINGULAR_HOMOGRAPHY_MATRIX');
    }
    if (pivot !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivot];
      aug[pivot] = tmp;
    }

    const div = aug[col][col];
    for (let j = col; j <= n; j += 1) aug[col][j] /= div;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j += 1) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map((row) => row[n]);
}

/**
 * Computes the 3x3 inverse homography `dst (dstWidth x dstHeight) -> srcQuad`
 * ordered as `[topLeft, topRight, bottomRight, bottomLeft]`.
 */
export function computeHomography(
  srcQuad: readonly [Point2D, Point2D, Point2D, Point2D],
  dstWidth: number,
  dstHeight: number,
): Float64Array {
  const dstPts: readonly Point2D[] = [
    { x: 0, y: 0 },
    { x: dstWidth, y: 0 },
    { x: dstWidth, y: dstHeight },
    { x: 0, y: dstHeight },
  ];

  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i += 1) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcQuad[i].x;
    const y = srcQuad[i].y;
    a.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);
    a.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }

  const h = solveLinearSystem(a, b);
  return Float64Array.from([h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]);
}

export function warpPerspectiveRgba(
  src: RgbaImage,
  srcQuad: readonly [Point2D, Point2D, Point2D, Point2D],
  dstWidth?: number,
  dstHeight?: number,
): RgbaImage {
  const topW = Math.hypot(srcQuad[1].x - srcQuad[0].x, srcQuad[1].y - srcQuad[0].y);
  const botW = Math.hypot(srcQuad[2].x - srcQuad[3].x, srcQuad[2].y - srcQuad[3].y);
  const leftH = Math.hypot(srcQuad[3].x - srcQuad[0].x, srcQuad[3].y - srcQuad[0].y);
  const rightH = Math.hypot(srcQuad[2].x - srcQuad[1].x, srcQuad[2].y - srcQuad[1].y);

  const outW = clamp(Math.round(dstWidth ?? Math.max(topW, botW)), 120, 1400);
  const outH = clamp(Math.round(dstHeight ?? Math.max(leftH, rightH)), 120, 1400);
  const H = computeHomography(srcQuad, outW, outH);
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let v = 0; v < outH; v += 1) {
    for (let u = 0; u < outW; u += 1) {
      const denom = H[6] * u + H[7] * v + H[8];
      const di = (v * outW + u) * 4;
      if (Math.abs(denom) < 1e-8) {
        out[di + 3] = 255;
        continue;
      }
      const sx = (H[0] * u + H[1] * v + H[2]) / denom;
      const sy = (H[3] * u + H[4] * v + H[5]) / denom;
      if (sx < 0 || sx >= src.width - 1 || sy < 0 || sy >= src.height - 1) {
        out[di + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const wx = sx - x0;
      const wy = sy - y0;
      const i00 = (y0 * src.width + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + src.width * 4;
      const i11 = i01 + 4;
      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;

      for (let c = 0; c < 3; c += 1) {
        out[di + c] = Math.round(
          src.data[i00 + c] * w00 +
            src.data[i10 + c] * w10 +
            src.data[i01 + c] * w01 +
            src.data[i11 + c] * w11,
        );
      }
      out[di + 3] = 255;
    }
  }

  return { width: outW, height: outH, data: out };
}

function buildIntegralTable(
  values: Float64Array,
  width: number,
  height: number,
): Float64Array {
  const stride = width + 1;
  const sat = new Float64Array((height + 1) * stride);
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const rowOff = y * width;
    const satRow = (y + 1) * stride;
    const satPrev = y * stride;
    for (let x = 0; x < width; x += 1) {
      rowSum += values[rowOff + x];
      sat[satRow + x + 1] = sat[satPrev + x + 1] + rowSum;
    }
  }
  return sat;
}

function queryIntegralMean(
  sat: Float64Array,
  stride: number,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
): { sum: number; area: number } {
  const x0 = Math.max(0, x - radius);
  const y0 = Math.max(0, y - radius);
  const x1 = Math.min(width - 1, x + radius);
  const y1 = Math.min(height - 1, y + radius);
  const sum =
    sat[(y1 + 1) * stride + (x1 + 1)] -
    sat[y0 * stride + (x1 + 1)] -
    sat[(y1 + 1) * stride + x0] +
    sat[y0 * stride + x0];
  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  return { sum, area };
}

function smooth3x3Binomial(values: Float32Array, width: number, height: number): Float32Array {
  const tmp = new Float32Array(values.length);
  const out = new Float32Array(values.length);

  for (let y = 0; y < height; y += 1) {
    const off = y * width;
    for (let x = 0; x < width; x += 1) {
      const xm = x > 0 ? values[off + x - 1] : values[off + x];
      const xp = x + 1 < width ? values[off + x + 1] : values[off + x];
      tmp[off + x] = 0.25 * xm + 0.5 * values[off + x] + 0.25 * xp;
    }
  }

  for (let y = 0; y < height; y += 1) {
    const ymOff = (y > 0 ? y - 1 : y) * width;
    const yOff = y * width;
    const ypOff = (y + 1 < height ? y + 1 : y) * width;
    for (let x = 0; x < width; x += 1) {
      out[yOff + x] = 0.25 * tmp[ymOff + x] + 0.5 * tmp[yOff + x] + 0.25 * tmp[ypOff + x];
    }
  }

  return out;
}

/**
 * Extracts a two-pass masked integral local high-pass channel so text strokes
 * and colored UI badges do not bias neighboring clean background pixels.
 */
export function extractHighPassChannel(
  rgba: RgbaImage,
  channel: ForensicChannel,
  radiusPx = 14,
  moireSmoothPasses = 0,
): HighPassSignal {
  const { width, height, data } = rgba;
  const total = width * height;
  const luma = new Float64Array(total);
  const chroma = new Float64Array(total);
  const rg = channel === 'chromaRG' ? new Float64Array(total) : null;
  const raw = new Float64Array(total);

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
    const cVal = b - 0.5 * (r + g);
    const rgVal = g - r;
    luma[i] = yVal;
    chroma[i] = cVal;
    if (rg) rg[i] = rgVal;
    raw[i] =
      channel === 'chromaB'
        ? cVal
        : channel === 'chromaRG'
          ? rgVal
          : channel === 'lumaY'
            ? yVal
            : b;
  }

  const stride = width + 1;
  const satLuma = buildIntegralTable(luma, width, height);
  const satChroma = buildIntegralTable(chroma, width, height);
  const satRg = rg ? buildIntegralTable(rg, width, height) : null;

  const rawValid = new Uint8Array(total);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const i = rowOff + x;
      const lumaBg = queryIntegralMean(satLuma, stride, width, height, x, y, radiusPx);
      const chromaBg = queryIntegralMean(satChroma, stride, width, height, x, y, radiusPx);
      let rgOk = true;
      if (rg && satRg) {
        const rgBg = queryIntegralMean(satRg, stride, width, height, x, y, radiusPx);
        rgOk = Math.abs(rg[i] - rgBg.sum / rgBg.area) <= 16;
      }
      if (
        Math.abs(luma[i] - lumaBg.sum / lumaBg.area) <= 18 &&
        Math.abs(chroma[i] - chromaBg.sum / chromaBg.area) <= 16 &&
        rgOk
      ) {
        rawValid[i] = 1;
      }
    }
  }

  // Erode invalid edges by 2px (separable 5x5 min pass) to exclude 3x3 blur halos and JPEG 4:2:0 bleed
  const erodedH = new Uint8Array(total);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const ok =
        (x < 2 || rawValid[rowOff + x - 2]) &&
        (x < 1 || rawValid[rowOff + x - 1]) &&
        rawValid[rowOff + x] &&
        (x + 1 >= width || rawValid[rowOff + x + 1]) &&
        (x + 2 >= width || rawValid[rowOff + x + 2]);
      if (ok) erodedH[rowOff + x] = 1;
    }
  }

  const maskedVals = new Float64Array(total);
  const validMask = new Float64Array(total);
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const ok =
        (y < 2 || erodedH[(y - 2) * width + x]) &&
        (y < 1 || erodedH[(y - 1) * width + x]) &&
        erodedH[rowOff + x] &&
        (y + 1 >= height || erodedH[(y + 1) * width + x]) &&
        (y + 2 >= height || erodedH[(y + 2) * width + x]);
      if (ok) {
        const i = rowOff + x;
        maskedVals[i] = raw[i];
        validMask[i] = 1;
      }
    }
  }

  const satMasked = buildIntegralTable(maskedVals, width, height);
  const satCount = buildIntegralTable(validMask, width, height);
  let hp: Float32Array = new Float32Array(total);

  for (let y = 0; y < height; y += 1) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const i = rowOff + x;
      if (validMask[i] === 0) {
        hp[i] = 0;
        continue;
      }
      const bg = queryIntegralMean(satMasked, stride, width, height, x, y, radiusPx);
      const cnt = queryIntegralMean(satCount, stride, width, height, x, y, radiusPx);
      const localMean = cnt.sum >= 8 ? bg.sum / cnt.sum : 0;
      hp[i] = clamp(raw[i] - localMean, -18, 18);
    }
  }

  for (let pass = 0; pass < moireSmoothPasses; pass += 1) {
    hp = smooth3x3Binomial(hp, width, height);
  }

  return { width, height, values: hp };
}

function fft1DInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      const ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenR = Math.cos(ang);
    const wlenI = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      for (let j = 0; j < half; j += 1) {
        const uIdx = i + j;
        const vIdx = uIdx + half;
        const uR = re[uIdx];
        const uI = im[uIdx];
        const vR = re[vIdx] * wR - im[vIdx] * wI;
        const vI = re[vIdx] * wI + im[vIdx] * wR;
        re[uIdx] = uR + vR;
        im[uIdx] = uI + vI;
        re[vIdx] = uR - vR;
        im[vIdx] = uI - vI;
        const nextWR = wR * wlenR - wI * wlenI;
        wI = wR * wlenI + wI * wlenR;
        wR = nextWR;
      }
    }
  }
}

export interface LatticeGeometryHypothesis {
  pitchPx: number;
  angleDeg: number;
  spectralScore: number;
}

/**
 * Uses a Hann-windowed radix-2 2D FFT to detect the orthogonal spatial frequency
 * peaks of the 10x10 raised-cosine grid (`pitchPx` and rotation `angleDeg`).
 */
export function estimateLatticePeriodAndAngle(
  signal: HighPassSignal,
  maxHypotheses = 4,
): LatticeGeometryHypothesis[] {
  const minDim = Math.min(signal.width, signal.height);
  const fftN = minDim >= 384 ? 512 : minDim >= 192 ? 256 : 128;

  const patchW = Math.min(fftN, signal.width);
  const patchH = Math.min(fftN, signal.height);
  const startX = Math.floor((signal.width - patchW) * 0.5);
  const startY = Math.floor((signal.height - patchH) * 0.5);

  const re = new Float64Array(fftN * fftN);
  const im = new Float64Array(fftN * fftN);

  const hannX = new Float64Array(patchW);
  const hannY = new Float64Array(patchH);
  for (let x = 0; x < patchW; x += 1) {
    hannX[x] = 0.5 * (1 - Math.cos((2 * Math.PI * x) / Math.max(1, patchW - 1)));
  }
  for (let y = 0; y < patchH; y += 1) {
    hannY[y] = 0.5 * (1 - Math.cos((2 * Math.PI * y) / Math.max(1, patchH - 1)));
  }

  for (let y = 0; y < patchH; y += 1) {
    const srcRow = (startY + y) * signal.width + startX;
    const dstRow = y * fftN;
    const wy = hannY[y];
    for (let x = 0; x < patchW; x += 1) {
      re[dstRow + x] = signal.values[srcRow + x] * wy * hannX[x];
    }
  }

  // Row FFTs
  const rowRe = new Float64Array(fftN);
  const rowIm = new Float64Array(fftN);
  for (let y = 0; y < fftN; y += 1) {
    const off = y * fftN;
    rowRe.set(re.subarray(off, off + fftN));
    rowIm.fill(0);
    fft1DInPlace(rowRe, rowIm);
    re.set(rowRe, off);
    im.set(rowIm, off);
  }

  // Column FFTs
  const colRe = new Float64Array(fftN);
  const colIm = new Float64Array(fftN);
  for (let x = 0; x < fftN; x += 1) {
    for (let y = 0; y < fftN; y += 1) {
      const idx = y * fftN + x;
      colRe[y] = re[idx];
      colIm[y] = im[idx];
    }
    fft1DInPlace(colRe, colIm);
    for (let y = 0; y < fftN; y += 1) {
      const idx = y * fftN + x;
      re[idx] = colRe[y];
      im[idx] = colIm[y];
    }
  }

  const logMag = new Float64Array(fftN * fftN);
  for (let i = 0; i < logMag.length; i += 1) {
    logMag[i] = Math.log1p(re[i] * re[i] + im[i] * im[i]);
  }

  const binMag = (kx: number, ky: number) => {
    const ix = ((kx % fftN) + fftN) % fftN;
    const iy = ((ky % fftN) + fftN) % fftN;
    return logMag[iy * fftN + ix];
  };

  const minR = fftN / 28;
  const maxR = fftN / 5.5;
  const rawCandidates: LatticeGeometryHypothesis[] = [];

  for (let kx = 1; kx <= Math.ceil(maxR); kx += 1) {
    for (let ky = -kx + 1; ky <= kx; ky += 1) {
      const r = Math.hypot(kx, ky);
      if (r < minR || r > maxR) continue;
      // Orthogonal harmonic pair: (kx, ky) and (-ky, kx)
      const score = binMag(kx, ky) + binMag(-ky, kx);
      // Local 3x3 peak check on kx, ky plane
      let isPeak = true;
      for (let dx = -1; dx <= 1 && isPeak; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          if (dx === 0 && dy === 0) continue;
          if (binMag(kx + dx, ky + dy) + binMag(-(ky + dy), kx + dx) > score) {
            isPeak = false;
            break;
          }
        }
      }
      if (!isPeak) continue;

      // Quadratic sub-bin peak refinement
      const left = binMag(kx - 1, ky) + binMag(-ky, kx - 1);
      const center = score;
      const right = binMag(kx + 1, ky) + binMag(-ky, kx + 1);
      const denomX = left - 2 * center + right;
      const subKx = Math.abs(denomX) > 1e-6 ? clamp(0.5 * (left - right) / denomX, -0.5, 0.5) : 0;

      const down = binMag(kx, ky - 1) + binMag(-(ky - 1), kx);
      const up = binMag(kx, ky + 1) + binMag(-(ky + 1), kx);
      const denomY = down - 2 * center + up;
      const subKy = Math.abs(denomY) > 1e-6 ? clamp(0.5 * (down - up) / denomY, -0.5, 0.5) : 0;

      const rfx = kx + subKx;
      const rfy = ky + subKy;
      const pitchPx = fftN / Math.hypot(rfx, rfy);
      const angleDeg = (Math.atan2(rfy, rfx) * 180) / Math.PI;
      rawCandidates.push({ pitchPx, angleDeg, spectralScore: score });
    }
  }

  rawCandidates.sort((a, b) => b.spectralScore - a.spectralScore);
  const distinct: LatticeGeometryHypothesis[] = [];
  for (const cand of rawCandidates) {
    const duplicate = distinct.some(
      (prev) =>
        Math.abs(prev.pitchPx - cand.pitchPx) < 0.35 &&
        Math.abs(prev.angleDeg - cand.angleDeg) < 1.2,
    );
    if (!duplicate) {
      distinct.push(cand);
      if (distinct.length >= maxHypotheses) break;
    }
  }

  return distinct;
}

/**
 * Coherently folds every valid high-pass pixel onto the 10x10 lattice grid,
 * applying sub-cell phase shift `(offsetU, offsetV)` in [0, 1) cells and a matched raised-cosine weight.
 */
export function foldImageToLatticeGrid(
  signal: HighPassSignal,
  pitchPx: number,
  angleDeg: number,
  offsetU = 0,
  offsetV = 0,
  stride = 1,
): { grid: Float64Array; energy: number } {
  const { width, height, values } = signal;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rad = (-angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const invPitch = 1 / pitchPx;
  const n = LATTICE_GRID_SIZE;

  const sums = new Float64Array(LATTICE_TOTAL_CELLS);
  const weights = new Float64Array(LATTICE_TOTAL_CELLS);

  for (let y = 0; y < height; y += stride) {
    const dy = y - cy;
    const rowOff = y * width;
    for (let x = 0; x < width; x += stride) {
      const val = values[rowOff + x];
      if (val === 0) continue;
      const dx = x - cx;
      const u = (dx * cosA - dy * sinA) * invPitch + offsetU;
      const v = (dx * sinA + dy * cosA) * invPitch + offsetV;

      const iu = Math.floor(u);
      const iv = Math.floor(v);
      const fracU = u - iu;
      const fracV = v - iv;

      const su = Math.sin(Math.PI * fracU);
      const sv = Math.sin(Math.PI * fracV);
      const wCell = su * su * sv * sv;
      if (wCell < 0.02) continue;

      const cellC = ((iu % n) + n) % n;
      const cellR = ((iv % n) + n) % n;
      const idx = cellR * n + cellC;
      sums[idx] += val * wCell;
      weights[idx] += wCell;
    }
  }

  const grid = new Float64Array(LATTICE_TOTAL_CELLS);
  let mean = 0;
  for (let i = 0; i < LATTICE_TOTAL_CELLS; i += 1) {
    grid[i] = weights[i] > 0 ? sums[i] / weights[i] : 0;
    mean += grid[i];
  }
  mean /= LATTICE_TOTAL_CELLS;

  let energy = 0;
  for (let i = 0; i < LATTICE_TOTAL_CELLS; i += 1) {
    const d = grid[i] - mean;
    energy += d * d;
  }
  return { grid, energy };
}

function findBestGridWithPhaseLock(
  signal: HighPassSignal,
  initPitch: number,
  initAngle: number,
  refineGeometry: boolean,
): {
  grid: Float64Array;
  pitchPx: number;
  angleDeg: number;
  candidates: LatticeDecodedCandidate[];
} {
  const stepStride = Math.max(1, Math.min(3, Math.floor(Math.min(signal.width, signal.height) / 240)));

  // 1. Sub-cell phase search (0, 0.25, 0.5, 0.75) over strided pixels
  let bestOx = 0;
  let bestOy = 0;
  let bestEnergy = -1;
  for (const ox of [0, 0.25, 0.5, 0.75]) {
    for (const oy of [0, 0.25, 0.5, 0.75]) {
      const folded = foldImageToLatticeGrid(signal, initPitch, initAngle, ox, oy, stepStride);
      if (folded.energy > bestEnergy) {
        bestEnergy = folded.energy;
        bestOx = ox;
        bestOy = oy;
      }
    }
  }

  let bestPitch = initPitch;
  let bestAngle = initAngle;

  // 2. Local pitch / angle / sub-cell polish for camera distortion
  if (refineGeometry) {
    let polishEnergy = bestEnergy;
    for (const dp of [-0.14, -0.07, 0, 0.07, 0.14]) {
      const p = initPitch + dp;
      if (p < 5) continue;
      for (const da of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const a = initAngle + da;
        const folded = foldImageToLatticeGrid(signal, p, a, bestOx, bestOy, stepStride);
        if (folded.energy > polishEnergy) {
          polishEnergy = folded.energy;
          bestPitch = p;
          bestAngle = a;
        }
      }
    }

    for (const dox of [-0.125, 0, 0.125]) {
      for (const doy of [-0.125, 0, 0.125]) {
        const ox = (bestOx + dox + 1) % 1;
        const oy = (bestOy + doy + 1) % 1;
        const folded = foldImageToLatticeGrid(signal, bestPitch, bestAngle, ox, oy, stepStride);
        if (folded.energy > polishEnergy) {
          polishEnergy = folded.energy;
          bestOx = ox;
          bestOy = oy;
        }
      }
    }
  }

  // 3. Full-resolution coherent fold
  const finalFold = foldImageToLatticeGrid(signal, bestPitch, bestAngle, bestOx, bestOy, 1);
  const candidates = decodeSoftLatticeGrid(finalFold.grid).map((c) => ({
    ...c,
    pitchPx: Number(bestPitch.toFixed(2)),
    angleDeg: Number(bestAngle.toFixed(2)),
  }));

  return {
    grid: finalFold.grid,
    pitchPx: bestPitch,
    angleDeg: bestAngle,
    candidates,
  };
}

export interface DecodePriceTraceOptions {
  channels?: readonly ForensicChannel[];
  moireSmoothPasses?: number;
  forceCameraSearch?: boolean;
}

const FAST_SCREENSHOT_PITCHES = [12, 18, 24, 9, 10, 14.4, 15, 16, 8, 6, 20] as const;

export function decodePriceTraceFromRgba(
  rgba: RgbaImage,
  options?: DecodePriceTraceOptions,
): ForensicsDecodeResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const working = downscaleRgbaIfNeeded(rgba, 1400);
  const channels = options?.channels ?? (['chromaB', 'chromaRG', 'lumaY', 'blueOnly'] as const);
  const moirePasses = options?.moireSmoothPasses ?? 1;

  const allCandidates = new Map<string, LatticeDecodedCandidate>();
  const channelsTried: ForensicChannel[] = [];
  let bestChannel: ForensicChannel | null = null;
  let bestPilotSnr = 0;
  let detectedPitchPx: number | null = null;
  let detectedAngleDeg: number | null = null;
  let usedFastPath = false;

  const registerCandidate = (cand: LatticeDecodedCandidate, ch: ForensicChannel, fast: boolean) => {
    const tagged: LatticeDecodedCandidate = { ...cand, channel: ch };
    if (tagged.pilotSnr > bestPilotSnr) {
      bestPilotSnr = tagged.pilotSnr;
      bestChannel = ch;
      detectedPitchPx = tagged.pitchPx ?? null;
      detectedAngleDeg = tagged.angleDeg ?? null;
    }
    const existing = allCandidates.get(tagged.masterCode);
    const better =
      !existing ||
      (tagged.crcValid && !existing.crcValid) ||
      (tagged.crcValid &&
        existing.crcValid &&
        tagged.chaseFlips !== existing.chaseFlips &&
        tagged.chaseFlips < existing.chaseFlips) ||
      (tagged.crcValid === existing.crcValid &&
        (!tagged.crcValid || tagged.chaseFlips === existing.chaseFlips) &&
        (tagged.confidence > existing.confidence ||
          (tagged.confidence === existing.confidence && tagged.pilotSnr > existing.pilotSnr)));
    if (better) {
      allCandidates.set(tagged.masterCode, tagged);
    }
    if (
      tagged.crcValid &&
      tagged.pilotSnr >= 3.8 &&
      tagged.rmSoftMargin >= 2.8 &&
      tagged.chaseFlips === 0 &&
      fast
    ) {
      usedFastPath = true;
    }
  };

  for (const ch of channels) {
    channelsTried.push(ch);
    const smooth = ch === 'lumaY' ? Math.max(1, moirePasses) : moirePasses;
    const hp = extractHighPassChannel(working, ch, 14, smooth);

    // 1. Fast path for unrotated 0-deg screenshots across common DPRs
    if (!options?.forceCameraSearch) {
      for (const pitch of FAST_SCREENSHOT_PITCHES) {
        if (pitch * LATTICE_GRID_SIZE > Math.min(working.width, working.height) * 1.4) continue;
        const attempt = findBestGridWithPhaseLock(hp, pitch, 0, false);
        for (const cand of attempt.candidates.slice(0, 2)) {
          registerCandidate(cand, ch, true);
        }
        const winner = attempt.candidates.find(
          (c) => c.crcValid && c.pilotSnr >= 3.8 && c.rmSoftMargin >= 2.8 && c.chaseFlips === 0,
        );
        if (winner) {
          const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const sorted = Array.from(allCandidates.values()).sort(byCandidatePriority);
          return {
            matched: sorted[0] ?? null,
            candidates: sorted.slice(0, 5),
            telemetry: {
              elapsedMs: Math.round(endedAt - startedAt),
              channelsTried,
              bestChannel,
              bestPilotSnr,
              detectedPitchPx,
              detectedAngleDeg,
              usedFastPath: true,
            },
          };
        }
      }
    }

    // 2. Camera path: 2D FFT period & rotation estimation + local coordinate refinement
    const hypotheses = estimateLatticePeriodAndAngle(hp, 4);
    for (const hyp of hypotheses) {
      const attempt = findBestGridWithPhaseLock(hp, hyp.pitchPx, hyp.angleDeg, true);
      for (const cand of attempt.candidates.slice(0, 2)) {
        registerCandidate(cand, ch, false);
      }
      const winner = attempt.candidates.find(
        (c) => c.crcValid && c.pilotSnr >= 3.2 && c.rmSoftMargin >= 2.2,
      );
      if (winner) {
        const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const sorted = Array.from(allCandidates.values()).sort(byCandidatePriority);
        return {
          matched: sorted[0] ?? null,
          candidates: sorted.slice(0, 5),
          telemetry: {
            elapsedMs: Math.round(endedAt - startedAt),
            channelsTried,
            bestChannel,
            bestPilotSnr,
            detectedPitchPx,
            detectedAngleDeg,
            usedFastPath: false,
          },
        };
      }
    }
  }

  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const sorted = Array.from(allCandidates.values()).sort(byCandidatePriority);
  const matched =
    sorted.find(
      (c) =>
        c.crcValid && (c.pilotSnr >= 3.4 || (c.pilotSnr >= 2.6 && c.rmSoftMargin >= 2.4)),
    ) ?? null;

  return {
    matched,
    candidates: sorted.slice(0, 5),
    telemetry: {
      elapsedMs: Math.round(endedAt - startedAt),
      channelsTried,
      bestChannel,
      bestPilotSnr,
      detectedPitchPx,
      detectedAngleDeg,
      usedFastPath,
    },
  };
}

function byCandidatePriority(a: LatticeDecodedCandidate, b: LatticeDecodedCandidate): number {
  if (a.crcValid !== b.crcValid) return a.crcValid ? -1 : 1;
  if (a.crcValid && b.crcValid && a.chaseFlips !== b.chaseFlips) {
    return a.chaseFlips - b.chaseFlips;
  }
  if (b.confidence !== a.confidence) return b.confidence - a.confidence;
  return b.pilotSnr - a.pilotSnr;
}

export type ForensicVisualMode =
  | 'local-chroma'
  | 'local-rg'
  | 'local-luma'
  | 'local-blue'
  | 'global-auto';

export interface ForensicVisualOptions {
  mode: ForensicVisualMode;
  gain: number;
  invert: boolean;
  moireSmoothPasses: number;
}

/**
 * Generates high-contrast grayscale forensic visualization RGBA pixels using either
 * camera-robust local high-pass filtering or classic global blue difference.
 */
export function renderForensicVisualRgba(
  src: RgbaImage,
  options: ForensicVisualOptions,
): RgbaImage {
  const { width, height, data } = src;
  const out = new Uint8ClampedArray(width * height * 4);
  const gain = clamp(options.gain, 4, 64);

  if (options.mode === 'global-auto') {
    for (let i = 0; i < data.length; i += 4) {
      const diff = Math.abs((data[i] + data[i + 1]) * 0.5 - data[i + 2]);
      const enhanced = Math.min(255, Math.round(diff * gain));
      const lum = options.invert ? 255 - enhanced : enhanced;
      out[i] = lum;
      out[i + 1] = lum;
      out[i + 2] = lum;
      out[i + 3] = 255;
    }
    return { width, height, data: out };
  }

  const channel: ForensicChannel =
    options.mode === 'local-rg'
      ? 'chromaRG'
      : options.mode === 'local-luma'
        ? 'lumaY'
        : options.mode === 'local-blue'
          ? 'blueOnly'
          : 'chromaB';
  const hp = extractHighPassChannel(src, channel, 14, options.moireSmoothPasses);

  for (let i = 0; i < hp.values.length; i += 1) {
    const enhanced = Math.min(255, Math.round(Math.abs(hp.values[i]) * gain));
    const lum = options.invert ? 255 - enhanced : enhanced;
    const p = i * 4;
    out[p] = lum;
    out[p + 1] = lum;
    out[p + 2] = lum;
    out[p + 3] = 255;
  }

  return { width, height, data: out };
}
