/**
 * Connected components of a binary mask (8-connectivity, two-pass union-find) with weighted
 * moments, for the low-res motion images (≈ 650 × 350). Pure TS: on images this small a
 * typed-array pass is cheaper than marshalling through OpenCV.js.
 */

export interface Component {
  readonly label: number;
  /** Pixel count. */
  area: number;
  /** Sum of weights, and weighted first / second raw moments (pixel units). */
  w: number;
  sx: number;
  sy: number;
  sxx: number;
  sxy: number;
  syy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Pixels lying on the band mask (e.g. the rail band outside the playing surface). */
  band: number;
}

export interface Labelled {
  /** Label per pixel, 0 = background, else component index + 1. */
  readonly labels: Int32Array;
  readonly components: Component[];
}

function find(parent: Int32Array, a: number): number {
  let r = a;
  while (parent[r] !== r) r = parent[r] as number;
  let x = a;
  while (parent[x] !== r) {
    const nx = parent[x] as number;
    parent[x] = r;
    x = nx;
  }
  return r;
}

function union(parent: Int32Array, a: number, b: number): number {
  const ra = find(parent, a);
  const rb = find(parent, b);
  if (ra === rb) return ra;
  if (ra < rb) {
    parent[rb] = ra;
    return ra;
  }
  parent[ra] = rb;
  return rb;
}

/**
 * Label the non-zero pixels of `mask` (w × h). `weight` (optional, same size) weights the
 * moments; `band` (optional) counts pixels on a secondary mask per component. Components with
 * fewer than `minArea` pixels are dropped (their pixels get label 0).
 */
export function labelComponents(
  mask: Uint8Array,
  w: number,
  h: number,
  opts: { weight?: Float32Array; band?: Uint8Array; minArea?: number } = {},
): Labelled {
  const n = w * h;
  const labels = new Int32Array(n);
  // Provisional labels start at 1; parent[0] unused.
  let cap = 1024;
  let parent = new Int32Array(cap);
  let next = 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (mask[i] === 0) continue;
      let l = 0;
      // Neighbours already visited: W, NW, N, NE.
      if (x > 0 && labels[i - 1] !== 0) l = labels[i - 1] as number;
      if (y > 0) {
        const up = i - w;
        if (x > 0 && labels[up - 1] !== 0) l = l === 0 ? (labels[up - 1] as number) : union(parent, l, labels[up - 1] as number);
        if (labels[up] !== 0) l = l === 0 ? (labels[up] as number) : union(parent, l, labels[up] as number);
        if (x < w - 1 && labels[up + 1] !== 0) {
          l = l === 0 ? (labels[up + 1] as number) : union(parent, l, labels[up + 1] as number);
        }
      }
      if (l === 0) {
        if (next >= cap) {
          const grown = new Int32Array(cap * 2);
          grown.set(parent);
          parent = grown;
          cap *= 2;
        }
        parent[next] = next;
        l = next++;
      }
      labels[i] = l;
    }
  }
  // Resolve roots and compact to component indices.
  const compOf = new Int32Array(next).fill(-1);
  const comps: Component[] = [];
  const weight = opts.weight;
  const band = opts.band;
  for (let i = 0; i < n; i++) {
    const l0 = labels[i] as number;
    if (l0 === 0) continue;
    const r = find(parent, l0);
    let c = compOf[r] as number;
    if (c < 0) {
      c = comps.length;
      compOf[r] = c;
      comps.push({
        label: c + 1,
        area: 0,
        w: 0,
        sx: 0,
        sy: 0,
        sxx: 0,
        sxy: 0,
        syy: 0,
        minX: w,
        minY: h,
        maxX: -1,
        maxY: -1,
        band: 0,
      });
    }
    const comp = comps[c] as Component;
    const x = i % w;
    const y = (i - x) / w;
    const wt = weight ? (weight[i] as number) : 1;
    comp.area++;
    comp.w += wt;
    comp.sx += wt * x;
    comp.sy += wt * y;
    comp.sxx += wt * x * x;
    comp.sxy += wt * x * y;
    comp.syy += wt * y * y;
    if (x < comp.minX) comp.minX = x;
    if (x > comp.maxX) comp.maxX = x;
    if (y < comp.minY) comp.minY = y;
    if (y > comp.maxY) comp.maxY = y;
    if (band && band[i] !== 0) comp.band++;
    labels[i] = c + 1;
  }
  const minArea = opts.minArea ?? 1;
  if (minArea <= 1) return { labels, components: comps };
  const keep = comps.filter((c) => c.area >= minArea);
  if (keep.length === comps.length) return { labels, components: comps };
  const remap = new Int32Array(comps.length + 1);
  const out: Component[] = keep.map((c, k) => {
    remap[c.label] = k + 1;
    return { ...c, label: k + 1 };
  });
  for (let i = 0; i < n; i++) {
    const l = labels[i] as number;
    if (l !== 0) labels[i] = remap[l] as number;
  }
  return { labels, components: out };
}

export interface Moments {
  /** Weighted centroid, pixels. */
  readonly cx: number;
  readonly cy: number;
  /** Major / minor axis standard deviations, pixels. */
  readonly major: number;
  readonly minor: number;
  /** Major-axis angle in image coordinates (radians from +u, v down), π-periodic. */
  readonly angle: number;
}

/** Centroid and second-moment axes of weighted moment sums. */
export function momentsOf(m: {
  w: number;
  sx: number;
  sy: number;
  sxx: number;
  sxy: number;
  syy: number;
}): Moments {
  const cx = m.sx / m.w;
  const cy = m.sy / m.w;
  const mxx = m.sxx / m.w - cx * cx;
  const mxy = m.sxy / m.w - cx * cy;
  const myy = m.syy / m.w - cy * cy;
  const tr = (mxx + myy) / 2;
  const d = Math.sqrt(((mxx - myy) / 2) ** 2 + mxy * mxy);
  return {
    cx,
    cy,
    major: Math.sqrt(Math.max(0, tr + d)),
    minor: Math.sqrt(Math.max(0, tr - d)),
    angle: 0.5 * Math.atan2(2 * mxy, mxx - myy),
  };
}

/**
 * 3 × 3 majority filter of a binary mask: a pixel survives if it is set and at least `k` of
 * the 9 pixels of its neighbourhood are set (k = 5 removes isolated noise pixels and thin
 * fringes while keeping blobs). Returns the filtered mask and its pixel count.
 */
export function majorityFilter(mask: Uint8Array, w: number, h: number, k = 5): { mask: Uint8Array; count: number } {
  const rows = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const i = r + x;
      rows[i] = (mask[i] as number) + (x > 0 ? (mask[i - 1] as number) : 0) + (x < w - 1 ? (mask[i + 1] as number) : 0);
    }
  }
  const out = new Uint8Array(w * h);
  let count = 0;
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const i = r + x;
      if (mask[i] === 0) continue;
      const s = (rows[i] as number) + (y > 0 ? (rows[i - w] as number) : 0) + (y < h - 1 ? (rows[i + w] as number) : 0);
      if (s >= k) {
        out[i] = 1;
        count++;
      }
    }
  }
  return { mask: out, count };
}
