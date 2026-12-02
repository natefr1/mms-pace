export type LngLat = [number, number];

const R_EARTH = 6371008.8;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function dist(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(s));
}

export function bearing(a: LngLat, b: LngLat): number {
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x =
    Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** signed smallest difference b - a in degrees, (-180, 180] */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** local equirectangular projection to metres around a reference point */
export function toXY(p: LngLat, ref: LngLat): [number, number] {
  const kx = Math.cos(toRad(ref[1])) * (Math.PI / 180) * R_EARTH;
  const ky = (Math.PI / 180) * R_EARTH;
  return [(p[0] - ref[0]) * kx, (p[1] - ref[1]) * ky];
}

export function interp(a: LngLat, b: LngLat, t: number): LngLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Decode Valhalla polyline (precision 6) */
export function decodePolyline(str: string, precision = 6): LngLat[] {
  const factor = 10 ** precision;
  const out: LngLat[] = [];
  let index = 0, lat = 0, lng = 0;
  while (index < str.length) {
    for (const which of [0, 1]) {
      let result = 0, shift = 0, b: number;
      do {
        b = str.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += delta;
      else lng += delta;
    }
    out.push([lng / factor, lat / factor]);
  }
  return out;
}

export function cumulative(line: LngLat[]): number[] {
  const c = [0];
  for (let i = 1; i < line.length; i++) c.push(c[i - 1] + dist(line[i - 1], line[i]));
  return c;
}

/** Resample a polyline to evenly spaced points (step metres). */
export function resample(line: LngLat[], step: number): { pts: LngLat[]; s: number[] } {
  const pts: LngLat[] = [];
  const s: number[] = [];
  if (line.length < 2) return { pts: line.slice(), s: line.map(() => 0) };
  let carry = 0;
  let total = 0;
  pts.push(line[0]);
  s.push(0);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    const d = dist(a, b);
    if (d === 0) continue;
    let pos = step - carry;
    while (pos <= d) {
      pts.push(interp(a, b, pos / d));
      s.push(total + pos);
      pos += step;
    }
    carry = d - (pos - step);
    total += d;
  }
  if (s[s.length - 1] < total) {
    pts.push(line[line.length - 1]);
    s.push(total);
  }
  return { pts, s };
}

export type Projection = { index: number; along: number; offset: number; t: number };

/**
 * Project p onto a polyline. `cum` = cumulative distances.
 * Searches a window around `hint` first (fast while driving), falls back to full scan.
 */
export function project(
  p: LngLat,
  line: LngLat[],
  cum: number[],
  hint = 0,
  window = 200,
): Projection {
  const scan = (from: number, to: number) => {
    let best: Projection = { index: 0, along: 0, offset: Infinity, t: 0 };
    const ref = p;
    const P = [0, 0];
    for (let i = Math.max(0, from); i < Math.min(line.length - 1, to); i++) {
      const A = toXY(line[i], ref), B = toXY(line[i + 1], ref);
      const vx = B[0] - A[0], vy = B[1] - A[1];
      const len2 = vx * vx + vy * vy;
      let t = len2 ? ((P[0] - A[0]) * vx + (P[1] - A[1]) * vy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const qx = A[0] + vx * t, qy = A[1] + vy * t;
      const off = Math.hypot(qx - P[0], qy - P[1]);
      if (off < best.offset) {
        best = { index: i, t, offset: off, along: cum[i] + (cum[i + 1] - cum[i]) * t };
      }
    }
    return best;
  };
  const local = scan(hint - 20, hint + window);
  if (local.offset < 60) return local;
  const full = scan(0, line.length);
  return full.offset < local.offset ? full : local;
}

export function bbox(line: LngLat[], padMeters = 0): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of line) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  const padLat = padMeters / 111320;
  const padLng = padMeters / (111320 * Math.cos(toRad((s + n) / 2)));
  return [w - padLng, s - padLat, e + padLng, n + padLat];
}

/** Slice of a line between two along-distances (for drawing the corner segments). */
export function sliceAlong(line: LngLat[], cum: number[], from: number, to: number): LngLat[] {
  const out: LngLat[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const a = cum[i], b = cum[i + 1];
    if (b < from) continue;
    if (a > to) break;
    if (out.length === 0) {
      const t = b > a ? Math.max(0, (from - a) / (b - a)) : 0;
      out.push(interp(line[i], line[i + 1], t));
    }
    if (b <= to) out.push(line[i + 1]);
    else {
      const t = (to - a) / (b - a);
      out.push(interp(line[i], line[i + 1], t));
      break;
    }
  }
  return out;
}

export const M_PER_MI = 1609.344;
export const M_PER_FT = 0.3048;

/**
 * Spatial index over a polyline's segments so projecting many points onto a long route is
 * O(points) instead of O(points × route length). Grid cells are ~250 m.
 */
export function segmentIndex(line: LngLat[]) {
  const G = 0.0025;
  const cells = new Map<string, number[]>();
  const key = (x: number, y: number) => `${x}:${y}`;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1];
    const x0 = Math.floor(Math.min(ax, bx) / G), x1 = Math.floor(Math.max(ax, bx) / G);
    const y0 = Math.floor(Math.min(ay, by) / G), y1 = Math.floor(Math.max(ay, by) / G);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = key(x, y);
      const arr = cells.get(k);
      if (arr) arr.push(i); else cells.set(k, [i]);
    }
  }
  return { G, cells, key };
}

export type SegIndex = ReturnType<typeof segmentIndex>;

/** Project p onto the line using the index; only looks at nearby segments. offset = Infinity if none near. */
export function projectIndexed(p: LngLat, line: LngLat[], cum: number[], idx: SegIndex): Projection {
  const gx = Math.floor(p[0] / idx.G), gy = Math.floor(p[1] / idx.G);
  let best: Projection = { index: 0, along: 0, offset: Infinity, t: 0 };
  const seen = new Set<number>();
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const segs = idx.cells.get(idx.key(gx + dx, gy + dy));
    if (!segs) continue;
    for (const i of segs) {
      if (seen.has(i)) continue;
      seen.add(i);
      const A = toXY(line[i], p), B = toXY(line[i + 1], p);
      const vx = B[0] - A[0], vy = B[1] - A[1];
      const len2 = vx * vx + vy * vy;
      let t = len2 ? (-A[0] * vx - A[1] * vy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const off = Math.hypot(A[0] + vx * t, A[1] + vy * t);
      if (off < best.offset) best = { index: i, t, offset: off, along: cum[i] + (cum[i + 1] - cum[i]) * t };
    }
  }
  return best;
}

/** First promise to resolve wins; rejects only if all reject. (Promise.any isn't reliable on every RN engine.) */
export function firstOf<T>(ps: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    let left = ps.length;
    if (!left) reject(new Error('nothing to race'));
    ps.forEach((p) => p.then(resolve, () => { if (--left === 0) reject(new Error('all failed')); }));
  });
}
