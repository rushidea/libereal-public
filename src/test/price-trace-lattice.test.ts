// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  LATTICE_GRID_SIZE,
  LATTICE_PILOT_CELLS,
  LATTICE_TOTAL_CELLS,
  decodeSoftLatticeGrid,
  encodeMasterCodeToLattice,
  renderLatticeTileRgba,
} from '@/lib/price-trace/lattice';
import {
  cropRgba,
  decodePriceTraceFromRgba,
  renderForensicVisualRgba,
  warpPerspectiveRgba,
  type Point2D,
  type RgbaImage,
} from '@/lib/price-trace/forensics-decoder';

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createGaussian(rand: () => number): () => number {
  return () => {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function rotateGrid90(r: number, c: number, q: number): [number, number] {
  const n = LATTICE_GRID_SIZE;
  switch (q & 3) {
    case 1:
      return [n - 1 - c, r];
    case 2:
      return [n - 1 - r, n - 1 - c];
    case 3:
      return [c, n - 1 - r];
    default:
      return [r, c];
  }
}

function composeTiledScreenRgba(
  masterCode: string,
  width: number,
  height: number,
  options: {
    isDark: boolean;
    deltaB?: number;
    deltaY?: number;
    cellPx?: number;
    withTextOverlays?: boolean;
  },
): RgbaImage {
  const tile = renderLatticeTileRgba(masterCode, {
    isDark: options.isDark,
    deltaB: options.deltaB ?? 12,
    deltaY: options.deltaY ?? 2,
    cellPx: options.cellPx ?? 12,
  });

  const data = new Uint8ClampedArray(width * height * 4);
  const bgR = options.isDark ? 15 : 255;
  const bgG = options.isDark ? 23 : 255;
  const bgB = options.isDark ? 42 : 255;

  for (let y = 0; y < height; y += 1) {
    const ty = y % tile.height;
    for (let x = 0; x < width; x += 1) {
      const tx = x % tile.width;
      const ti = (ty * tile.width + tx) * 4;
      const di = (y * width + x) * 4;

      let r = bgR;
      let g = bgG;
      let b = bgB;

      // Simulated UI card text stripes (~22% area coverage)
      if (options.withTextOverlays) {
        const blockY = y % 96;
        const blockX = x % 240;
        const isPriceBar = blockY >= 12 && blockY <= 26 && blockX >= 14 && blockX <= 118;
        const isCtaPill = blockY >= 58 && blockY <= 72 && blockX >= 14 && blockX <= 74;
        if (isPriceBar) {
          r = options.isDark ? 241 : 17;
          g = options.isDark ? 245 : 24;
          b = options.isDark ? 249 : 39;
        } else if (isCtaPill) {
          r = 16;
          g = 128;
          b = 88;
        }
      }

      const tr = tile.data[ti];
      const tg = tile.data[ti + 1];
      const tb = tile.data[ti + 2];

      if (options.isDark) {
        // CSS mix-blend-mode: screen
        data[di] = clampByte(255 - ((255 - r) * (255 - tr)) / 255);
        data[di + 1] = clampByte(255 - ((255 - g) * (255 - tg)) / 255);
        data[di + 2] = clampByte(255 - ((255 - b) * (255 - tb)) / 255);
      } else {
        // CSS mix-blend-mode: multiply
        data[di] = clampByte((r * tr) / 255);
        data[di + 1] = clampByte((g * tg) / 255);
        data[di + 2] = clampByte((b * tb) / 255);
      }
      data[di + 3] = 255;
    }
  }

  return { width, height, data };
}

function sampleBilinearRgb(src: RgbaImage, sx: number, sy: number): [number, number, number] {
  const cx = Math.max(0, Math.min(src.width - 1.001, sx));
  const cy = Math.max(0, Math.min(src.height - 1.001, sy));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const wx = cx - x0;
  const wy = cy - y0;
  const w00 = (1 - wx) * (1 - wy);
  const w10 = wx * (1 - wy);
  const w01 = (1 - wx) * wy;
  const w11 = wx * wy;
  const i00 = (y0 * src.width + x0) * 4;
  const i10 = (y0 * src.width + x1) * 4;
  const i01 = (y1 * src.width + x0) * 4;
  const i11 = (y1 * src.width + x1) * 4;

  return [
    src.data[i00] * w00 + src.data[i10] * w10 + src.data[i01] * w01 + src.data[i11] * w11,
    src.data[i00 + 1] * w00 + src.data[i10 + 1] * w10 + src.data[i01 + 1] * w01 + src.data[i11 + 1] * w11,
    src.data[i00 + 2] * w00 + src.data[i10 + 2] * w10 + src.data[i01 + 2] * w01 + src.data[i11 + 2] * w11,
  ];
}

function boxBlur3x3(src: RgbaImage): RgbaImage {
  const { width, height, data } = src;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const idx = (ny * width + nx) * 4;
          sr += data[idx];
          sg += data[idx + 1];
          sb += data[idx + 2];
          cnt += 1;
        }
      }
      const outIdx = (y * width + x) * 4;
      out[outIdx] = clampByte(sr / cnt);
      out[outIdx + 1] = clampByte(sg / cnt);
      out[outIdx + 2] = clampByte(sb / cnt);
      out[outIdx + 3] = 255;
    }
  }
  return { width, height, data: out };
}

function applyJpeg420ChromaSubsampling(src: RgbaImage): RgbaImage {
  const { width, height, data } = src;
  const out = new Uint8ClampedArray(data.length);

  for (let by = 0; by < height; by += 2) {
    for (let bx = 0; bx < width; bx += 2) {
      let cbSum = 0;
      let crSum = 0;
      let count = 0;
      for (let dy = 0; dy < 2; dy += 1) {
        if (by + dy >= height) continue;
        for (let dx = 0; dx < 2; dx += 1) {
          if (bx + dx >= width) continue;
          const idx = ((by + dy) * width + (bx + dx)) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          cbSum += -0.168736 * r - 0.331264 * g + 0.5 * b;
          crSum += 0.5 * r - 0.418688 * g - 0.081312 * b;
          count += 1;
        }
      }
      const cb = cbSum / count;
      const cr = crSum / count;
      for (let dy = 0; dy < 2; dy += 1) {
        if (by + dy >= height) continue;
        for (let dx = 0; dx < 2; dx += 1) {
          if (bx + dx >= width) continue;
          const idx = ((by + dy) * width + (bx + dx)) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
          out[idx] = clampByte(yVal + 1.402 * cr);
          out[idx + 1] = clampByte(yVal - 0.344136 * cb - 0.714136 * cr);
          out[idx + 2] = clampByte(yVal + 1.772 * cb);
          out[idx + 3] = 255;
        }
      }
    }
  }
  return { width, height, data: out };
}

describe('camera-robust 2D lattice watermark & offline decoder', () => {
  it('enforces a unique 20-cell pilot autocorrelation peak across all 400 rotation/shift transforms', () => {
    const pilotOnly = new Float64Array(LATTICE_TOTAL_CELLS);
    for (const cell of LATTICE_PILOT_CELLS) {
      pilotOnly[cell.r * LATTICE_GRID_SIZE + cell.c] = cell.val;
    }

    let originPeak = 0;
    let maxSecondary = 0;
    const n = LATTICE_GRID_SIZE;

    for (let q = 0; q < 4; q += 1) {
      for (let sr = 0; sr < n; sr += 1) {
        for (let sc = 0; sc < n; sc += 1) {
          let dot = 0;
          for (const cell of LATTICE_PILOT_CELLS) {
            const [rr, cc] = rotateGrid90((cell.r + sr) % n, (cell.c + sc) % n, q);
            dot += pilotOnly[rr * n + cc] * cell.val;
          }
          const absDot = Math.abs(dot);
          if (q === 0 && sr === 0 && sc === 0) {
            originPeak = absDot;
          } else if (absDot > maxSecondary) {
            maxSecondary = absDot;
          }
        }
      }
    }

    expect(originPeak).toBe(20);
    expect(maxSecondary).toBeLessThanOrEqual(8);
  });

  it('recovers exact masterCode under rotation, cyclic shifts, inverted polarity, and noisy soft grids while rejecting random noise', () => {
    const rand = createPrng(20261217);
    const randn = createGaussian(rand);
    const master = '9K2M4T';
    const baseGrid = encodeMasterCodeToLattice(master);
    const n = LATTICE_GRID_SIZE;

    for (const testCase of [
      { q: 1, sr: 4, sc: 7, polarity: -1, noiseStd: 0.45 },
      { q: 2, sr: 3, sc: 6, polarity: 1, noiseStd: 0.5 },
      { q: 3, sr: 8, sc: 2, polarity: -1, noiseStd: 0.45 },
    ]) {
      const transformed = new Float64Array(LATTICE_TOTAL_CELLS);
      for (let r = 0; r < n; r += 1) {
        for (let c = 0; c < n; c += 1) {
          const [rr, cc] = rotateGrid90((r + testCase.sr) % n, (c + testCase.sc) % n, testCase.q);
          transformed[rr * n + cc] =
            baseGrid[r * n + c] * testCase.polarity + randn() * testCase.noiseStd;
        }
      }

      const candidates = decodeSoftLatticeGrid(transformed);
      expect(candidates[0]?.crcValid).toBe(true);
      expect(candidates[0]?.masterCode).toBe(master);
    }

    // Random Gaussian noise should not yield any high-SNR CRC-10 valid false match
    let falsePositiveCount = 0;
    for (let trial = 0; trial < 20; trial += 1) {
      const noisy = new Float64Array(LATTICE_TOTAL_CELLS);
      for (let i = 0; i < LATTICE_TOTAL_CELLS; i += 1) {
        noisy[i] = randn();
      }
      const res = decodeSoftLatticeGrid(noisy);
      if (res.some((c) => c.crcValid && c.pilotSnr >= 3.2)) {
        falsePositiveCount += 1;
      }
    }
    expect(falsePositiveCount).toBe(0);
  });

  it('decodes direct digital screenshots in both light and dark modes with text overlays', () => {
    const lightShot = composeTiledScreenRgba('7H4P9W', 720, 480, {
      isDark: false,
      deltaB: 12,
      deltaY: 2,
      cellPx: 12,
      withTextOverlays: true,
    });
    const lightDecoded = decodePriceTraceFromRgba(lightShot);
    expect(lightDecoded.matched?.crcValid).toBe(true);
    expect(lightDecoded.matched?.masterCode).toBe('7H4P9W');

    const darkShot = composeTiledScreenRgba('2B6Q8Z', 720, 480, {
      isDark: true,
      deltaB: 12,
      deltaY: 2,
      cellPx: 12,
      withTextOverlays: true,
    });
    const darkDecoded = decodePriceTraceFromRgba(darkShot);
    expect(darkDecoded.matched?.crcValid).toBe(true);
    expect(darkDecoded.matched?.masterCode).toBe('2B6Q8Z');
  });

  it('decodes synthetic camera-shot photos with rotation, scale, vignette, AWB cast, LCD moire, blur, JPEG 4:2:0 subsampling, and noise', () => {
    const screen = composeTiledScreenRgba('3N8V2X', 960, 720, {
      isDark: false,
      deltaB: 12,
      deltaY: 2,
      cellPx: 12,
      withTextOverlays: true,
    });

    const simulateCameraPhoto = (exposure: number, seed: number): RgbaImage => {
      const rand = createPrng(seed);
      const randn = createGaussian(rand);
      const outW = 640;
      const outH = 480;
      const rawCam = new Uint8ClampedArray(outW * outH * 4);
      const angleRad = (-7.5 * Math.PI) / 180;
      const invScale = 1 / 0.83;
      const cosA = Math.cos(angleRad);
      const sinA = Math.sin(angleRad);
      const scrCx = screen.width * 0.5;
      const scrCy = screen.height * 0.5;
      const camCx = outW * 0.5;
      const camCy = outH * 0.5;

      for (let y = 0; y < outH; y += 1) {
        const dy = y - camCy;
        for (let x = 0; x < outW; x += 1) {
          const dx = x - camCx;
          const sx = (dx * cosA - dy * sinA) * invScale + scrCx;
          const sy = (dx * sinA + dy * cosA) * invScale + scrCy;
          const [sr, sg, sb] = sampleBilinearRgb(screen, sx, sy);

          const rNorm = Math.hypot(dx / camCx, dy / camCy);
          const vignette = -26 * rNorm * rNorm + 14 * (dx / camCx) * 0.4;
          const moire = 3.5 * Math.sin(x * 1.45 + y * 0.65);

          const idx = (y * outW + x) * 4;
          // Simulate phone camera auto-exposure, AWB color cast (R-9, B+14), moire, and Gaussian noise
          rawCam[idx] = clampByte(sr * exposure + vignette + moire - 9 + randn() * 1.8);
          rawCam[idx + 1] = clampByte(sg * exposure + vignette + moire + randn() * 1.8);
          rawCam[idx + 2] = clampByte(sb * exposure + vignette + moire + 14 + randn() * 1.8);
          rawCam[idx + 3] = 255;
        }
      }

      const defocused = boxBlur3x3({ width: outW, height: outH, data: rawCam });
      return applyJpeg420ChromaSubsampling(defocused);
    };

    const autoExposedPhoto = simulateCameraPhoto(0.9, 991188);
    const decodedAutoExposure = decodePriceTraceFromRgba(autoExposedPhoto, {
      moireSmoothPasses: 1,
    });
    expect(decodedAutoExposure.matched?.crcValid).toBe(true);
    expect(decodedAutoExposure.matched?.masterCode).toBe('3N8V2X');

    const brightPhoto = simulateCameraPhoto(1.0, 991189);
    const decodedBright = decodePriceTraceFromRgba(brightPhoto, {
      moireSmoothPasses: 1,
    });
    expect(decodedBright.matched?.crcValid).toBe(true);
    expect(decodedBright.matched?.masterCode).toBe('3N8V2X');
  });

  it('supports cropRgba, warpPerspectiveRgba 4-corner rectification, and high-pass forensic visualization', () => {
    const screen = composeTiledScreenRgba('7H4P9W', 640, 480, {
      isDark: false,
      deltaB: 12,
      deltaY: 2,
      cellPx: 12,
      withTextOverlays: false,
    });

    // Forward perspective keystone distortion of the screen quad inside an 800x600 camera frame
    const frameW = 800;
    const frameH = 600;
    const tilted = new Uint8ClampedArray(frameW * frameH * 4).fill(28);
    const dstQuad: [Point2D, Point2D, Point2D, Point2D] = [
      { x: 110, y: 70 },
      { x: 690, y: 95 },
      { x: 740, y: 525 },
      { x: 75, y: 495 },
    ];
    // Compute forward mapping via inverse homography from `screen` -> `dstQuad`
    // by calling warpPerspectiveRgba in reverse or mapping bilinear quad inversely:
    // Use warpPerspectiveRgba on a padded quad test indirectly: create warped image using computeHomography-style bilinear grid
    for (let v = 0; v < screen.height; v += 1) {
      const tv = v / (screen.height - 1);
      for (let u = 0; u < screen.width; u += 1) {
        const tu = u / (screen.width - 1);
        // Projective interpolation on flat plane approximation
        const topX = dstQuad[0].x * (1 - tu) + dstQuad[1].x * tu;
        const topY = dstQuad[0].y * (1 - tu) + dstQuad[1].y * tu;
        const botX = dstQuad[3].x * (1 - tu) + dstQuad[2].x * tu;
        const botY = dstQuad[3].y * (1 - tu) + dstQuad[2].y * tu;
        const px = Math.round(topX * (1 - tv) + botX * tv);
        const py = Math.round(topY * (1 - tv) + botY * tv);
        if (px < 0 || px >= frameW || py < 0 || py >= frameH) continue;
        const si = (v * screen.width + u) * 4;
        const di = (py * frameW + px) * 4;
        tilted[di] = clampByte(screen.data[si] - 6);
        tilted[di + 1] = clampByte(screen.data[si + 1]);
        tilted[di + 2] = clampByte(screen.data[si + 2] + 10);
        tilted[di + 3] = 255;
      }
    }

    const rectified = warpPerspectiveRgba({ width: frameW, height: frameH, data: tilted }, dstQuad, 640, 480);
    const decoded = decodePriceTraceFromRgba(rectified, { forceCameraSearch: true });
    expect(decoded.matched?.crcValid).toBe(true);
    expect(decoded.matched?.masterCode).toBe('7H4P9W');

    const cropped = cropRgba(rectified, { x: 40, y: 40, width: 320, height: 240 });
    expect(cropped.width).toBe(320);
    expect(cropped.height).toBe(240);

    const visual = renderForensicVisualRgba(cropped, {
      mode: 'local-chroma',
      gain: 20,
      invert: true,
      moireSmoothPasses: 1,
    });
    expect(visual.data.length).toBe(320 * 240 * 4);
    const distinctLuma = new Set<number>();
    for (let i = 0; i < visual.data.length; i += 4) {
      distinctLuma.add(visual.data[i]);
    }
    expect(distinctLuma.size).toBeGreaterThan(4);
  });
});
