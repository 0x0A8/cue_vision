/**
 * Camera post-processing for synthetic frames: exposure, white balance, vignette, Gaussian
 * blur (linear light), gamma encoding, Gaussian sensor noise, and optional JPEG-like 8 × 8 DCT
 * quantisation with 4:2:0 chroma. Deterministic for a given seed.
 */
import type { Intrinsics } from '../../src/vision/rectify/cameraModel.ts';
import { mulberry32 } from './rng.ts';
import type { PostFx } from './scene.ts';

export function gaussianBlur(src: Float32Array, w: number, h: number, ch: number, sigma: number): Float32Array {
  if (sigma <= 0.05) return src;
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float64Array(2 * rad + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) {
    const v = Math.exp((-i * i) / (2 * sigma * sigma));
    k[i + rad] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] = (k[i] as number) / sum;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < ch; c++) {
        let acc = 0;
        for (let i = -rad; i <= rad; i++) {
          const xx = Math.min(w - 1, Math.max(0, x + i));
          acc += (k[i + rad] as number) * (src[(y * w + xx) * ch + c] as number);
        }
        tmp[(y * w + x) * ch + c] = acc;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < ch; c++) {
        let acc = 0;
        for (let i = -rad; i <= rad; i++) {
          const yy = Math.min(h - 1, Math.max(0, y + i));
          acc += (k[i + rad] as number) * (tmp[(yy * w + x) * ch + c] as number);
        }
        out[(y * w + x) * ch + c] = acc;
      }
    }
  }
  return out;
}

export function applyPost(
  linIn: Float32Array,
  w: number,
  h: number,
  post: PostFx,
  K: Intrinsics,
  clean: boolean,
  seed: number,
): Uint8ClampedArray {
  const lin = new Float32Array(linIn);
  const wb = clean ? [1, 1, 1] : post.whiteBalance;
  const exposure = clean ? 1 : post.exposure;
  const vig = clean ? 0 : post.vignette;
  const diag2 = (w / 2) ** 2 + (h / 2) ** 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const r2 = ((x - K.cx) ** 2 + (y - K.cy) ** 2) / diag2;
      const g = exposure * (1 - vig * r2);
      const i = (y * w + x) * 3;
      lin[i] = (lin[i] as number) * g * (wb[0] as number);
      lin[i + 1] = (lin[i + 1] as number) * g * (wb[1] as number);
      lin[i + 2] = (lin[i + 2] as number) * g * (wb[2] as number);
    }
  }
  const blurred = clean ? lin : gaussianBlur(lin, w, h, 3, post.blurSigma);
  const gamma = clean ? 2.2 : post.gamma;
  const inv = 1 / gamma;
  // 4096-entry encode table on [0, 1].
  const lut = new Float32Array(4097);
  for (let i = 0; i <= 4096; i++) lut[i] = 255 * (i / 4096) ** inv;
  const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  const sigma = clean ? 0 : post.noiseSigma;
  const enc = new Float32Array(w * h * 3);
  for (let i = 0; i < enc.length; i++) {
    const v = Math.min(1, Math.max(0, blurred[i] as number));
    let e = lut[Math.round(v * 4096)] as number;
    if (sigma > 0) e += sigma * rng.normal();
    enc[i] = e;
  }
  if (!clean && post.jpegQuality !== null) jpegLike(enc, w, h, post.jpegQuality);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    out[p * 4] = enc[p * 3] as number;
    out[p * 4 + 1] = enc[p * 3 + 1] as number;
    out[p * 4 + 2] = enc[p * 3 + 2] as number;
    out[p * 4 + 3] = 255;
  }
  return out;
}

const LUMA_Q = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113,
  92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA_Q = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99,
  47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

const COS = (() => {
  const t = new Float64Array(64);
  for (let x = 0; x < 8; x++) {
    for (let u = 0; u < 8; u++) {
      t[x * 8 + u] = Math.cos(((2 * x + 1) * u * Math.PI) / 16) * (u === 0 ? Math.SQRT1_2 : 1) * 0.5;
    }
  }
  return t;
})();

function dctQuant(block: Float64Array, q: readonly number[], scale: number): void {
  const tmp = new Float64Array(64);
  // Forward 2D DCT (separable).
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < 8; x++) s += (block[y * 8 + x] as number) * (COS[x * 8 + u] as number);
      tmp[y * 8 + u] = s;
    }
  }
  const coef = new Float64Array(64);
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < 8; y++) s += (tmp[y * 8 + u] as number) * (COS[y * 8 + v] as number);
      const qq = Math.max(1, Math.floor(((q[v * 8 + u] as number) * scale + 50) / 100));
      coef[v * 8 + u] = Math.round(s / qq) * qq;
    }
  }
  // Inverse.
  for (let v = 0; v < 8; v++) {
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let u = 0; u < 8; u++) s += (coef[v * 8 + u] as number) * (COS[x * 8 + u] as number);
      tmp[v * 8 + x] = s;
    }
  }
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let v = 0; v < 8; v++) s += (tmp[v * 8 + x] as number) * (COS[y * 8 + v] as number);
      block[y * 8 + x] = s;
    }
  }
}

/** In-place JPEG-like quantisation of an interleaved RGB float image (0-255). */
export function jpegLike(rgb: Float32Array, w: number, h: number, quality: number): void {
  const qv = Math.min(100, Math.max(1, quality));
  const scale = qv < 50 ? 5000 / qv : 200 - 2 * qv;
  const Y = new Float64Array(w * h);
  const cw = Math.ceil(w / 2);
  const chh = Math.ceil(h / 2);
  const Cb = new Float64Array(cw * chh);
  const Cr = new Float64Array(cw * chh);
  const cnt = new Float64Array(cw * chh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const r = rgb[i] as number;
      const g = rgb[i + 1] as number;
      const b = rgb[i + 2] as number;
      Y[y * w + x] = 0.299 * r + 0.587 * g + 0.114 * b;
      const ci = (y >> 1) * cw + (x >> 1);
      Cb[ci] = (Cb[ci] as number) + (-0.168736 * r - 0.331264 * g + 0.5 * b);
      Cr[ci] = (Cr[ci] as number) + (0.5 * r - 0.418688 * g - 0.081312 * b);
      cnt[ci] = (cnt[ci] as number) + 1;
    }
  }
  for (let i = 0; i < Cb.length; i++) {
    Cb[i] = (Cb[i] as number) / (cnt[i] as number);
    Cr[i] = (Cr[i] as number) / (cnt[i] as number);
  }
  const block = new Float64Array(64);
  const run = (plane: Float64Array, pw: number, ph: number, q: readonly number[], offset: number) => {
    for (let by = 0; by < ph; by += 8) {
      for (let bx = 0; bx < pw; bx += 8) {
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const yy = Math.min(ph - 1, by + y);
            const xx = Math.min(pw - 1, bx + x);
            block[y * 8 + x] = (plane[yy * pw + xx] as number) - offset;
          }
        }
        dctQuant(block, q, scale);
        for (let y = 0; y < 8 && by + y < ph; y++) {
          for (let x = 0; x < 8 && bx + x < pw; x++) {
            plane[(by + y) * pw + bx + x] = (block[y * 8 + x] as number) + offset;
          }
        }
      }
    }
  };
  run(Y, w, h, LUMA_Q, 128);
  run(Cb, cw, chh, CHROMA_Q, 0);
  run(Cr, cw, chh, CHROMA_Q, 0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const yy = Y[y * w + x] as number;
      const ci = (y >> 1) * cw + (x >> 1);
      const cb = Cb[ci] as number;
      const cr = Cr[ci] as number;
      rgb[i] = yy + 1.402 * cr;
      rgb[i + 1] = yy - 0.344136 * cb - 0.714136 * cr;
      rgb[i + 2] = yy + 1.772 * cb;
    }
  }
}
