import { LngLat, angleDiff, bearing, resample } from './geo';

export type NoteMode = 'simple' | 'advanced';
export type Dir = 'LEFT' | 'RIGHT';
export type Mod = 'TIGHTENS' | 'OPENS' | 'LONG' | null;

export type Corner = {
  start: number; // along-route metres
  end: number;
  apex: number;
  dir: Dir;
  minR: number;
  angle: number; // total degrees turned
  sev: number; // 1 (sharpest) .. 6 (barely a bend)
  hairpin: boolean;
  mod: Mod;
};

export type HazardKind = 'BUMP' | 'CAMERA' | 'RAIL' | 'SURFACE_IN' | 'SURFACE_OUT' | 'ROUNDABOUT';
export type Hazard = { at: number; kind: HazardKind; label: string };

export type Note = {
  id: string;
  at: number; // where the call is about (start of first element)
  end: number;
  text: string; // on-screen, uppercase
  speak: string; // TTS
  sev: number | null; // for colouring; null = hazard
  hazard: boolean;
};

const STEP = 5; // resample spacing (m)
const W = 3; // half-window in samples for curvature (±15 m)
export type Sensitivity = 'low' | 'normal' | 'high';
// curvature that counts as "in a corner" + smallest total turn worth calling
const SENS: Record<Sensitivity, { k: number; angle: number }> = {
  low: { k: 1 / 300, angle: 16 }, // only real corners
  normal: { k: 1 / 450, angle: 11 }, // + sweeping bends
  high: { k: 1 / 700, angle: 7 }, // calls nearly every kink
};
let K_ENTER = SENS.normal.k;
let MIN_ANGLE = SENS.normal.angle;
export function setSensitivity(s: Sensitivity) {
  K_ENTER = SENS[s].k;
  MIN_ANGLE = SENS[s].angle;
}
const LINK_GAP = 35; // metres between corners to chain with INTO

function severityFromRadius(r: number): number {
  if (r < 30) return 1;
  if (r < 50) return 2;
  if (r < 80) return 3;
  if (r < 125) return 4;
  if (r < 200) return 5;
  return 6;
}

/** Corner detection on any polyline (route, recorded track, free-roam look-ahead). */
export function detectCorners(line: LngLat[]): { corners: Corner[]; s: number[]; pts: LngLat[] } {
  const { pts, s } = resample(line, STEP);
  const n = pts.length;
  if (n < 2 * W + 3) return { corners: [], s, pts };

  const h: number[] = [];
  for (let i = 0; i < n - 1; i++) h.push(bearing(pts[i], pts[i + 1]));
  h.push(h[h.length - 1]);

  // signed curvature (1/m), positive = right (bearings grow clockwise)
  const kRaw = new Array(n).fill(0);
  for (let i = W; i < n - W - 1; i++) {
    const dTheta = angleDiff(h[i - W], h[i + W]) * (Math.PI / 180);
    const ds = s[i + W] - s[i - W];
    kRaw[i] = ds > 0 ? dTheta / ds : 0;
  }
  // light smoothing
  const k = kRaw.map((_, i) => {
    let sum = 0, c = 0;
    for (let j = i - 1; j <= i + 1; j++) if (j >= 0 && j < n) { sum += kRaw[j]; c++; }
    return sum / c;
  });

  // contiguous same-sign groups above threshold
  type G = { a: number; b: number; sign: number };
  const groups: G[] = [];
  let cur: G | null = null;
  for (let i = 0; i < n; i++) {
    const sign = Math.abs(k[i]) >= K_ENTER ? Math.sign(k[i]) : 0;
    if (sign !== 0 && cur && cur.sign === sign) cur.b = i;
    else if (sign !== 0) {
      cur = { a: i, b: i, sign };
      groups.push(cur);
    } else cur = null;
  }
  // merge same-sign groups split by tiny straights
  const merged: G[] = [];
  for (const g of groups) {
    const last = merged[merged.length - 1];
    if (last && last.sign === g.sign && (g.a - last.b) * STEP <= 15) last.b = g.b;
    else merged.push({ ...g });
  }

  const corners: Corner[] = [];
  for (const g of merged) {
    // include the window edges, the curvature window smears the corner by ±W
    const a = Math.max(0, g.a - W), b = Math.min(n - 1, g.b + W);
    let angle = 0;
    for (let i = a; i < b; i++) angle += angleDiff(h[i], h[i + 1]);
    const absAngle = Math.abs(angle);
    if (absAngle < MIN_ANGLE) continue;

    let kMax = 0, apexI = g.a;
    for (let i = g.a; i <= g.b; i++) if (Math.abs(k[i]) > kMax) { kMax = Math.abs(k[i]); apexI = i; }
    const minR = 1 / kMax;
    const hairpin = minR < 20 || (absAngle >= 135 && minR < 35);
    let sev = severityFromRadius(minR);
    // a long sweeping bend that turns a lot plays tighter than its radius alone suggests
    if (absAngle > 110 && sev > 1) sev -= 1;

    const len = s[b] - s[a];
    const third = Math.max(1, Math.floor((g.b - g.a + 1) / 3));
    const avg = (from: number, to: number) => {
      let sum = 0, c = 0;
      for (let i = from; i <= to; i++) { sum += Math.abs(k[i]); c++; }
      return c ? sum / c : 0;
    };
    const first = avg(g.a, g.a + third - 1);
    const last = avg(g.b - third + 1, g.b);
    let mod: Mod = null;
    if (!hairpin && g.b - g.a >= 6) {
      if (last > first * 1.6) mod = 'TIGHTENS';
      else if (first > last * 1.6) mod = 'OPENS';
    }
    if (!mod && !hairpin && (len > 140 || absAngle > 120) && sev >= 3 && sev <= 5) mod = 'LONG';

    corners.push({
      start: s[a], end: s[b], apex: s[apexI],
      dir: g.sign > 0 ? 'RIGHT' : 'LEFT',
      minR, angle: absAngle, sev, hairpin, mod,
    });
  }
  return { corners, s, pts };
}

const simpleWord = (sev: number) => (sev <= 2 ? 'HARD' : sev <= 4 ? 'MEDIUM' : 'EASY');

export function cornerText(c: Corner, mode: NoteMode): string {
  if (c.hairpin) return `HAIRPIN ${c.dir}`;
  const core = mode === 'simple' ? `${simpleWord(c.sev)} ${c.dir}` : `${c.dir} ${c.sev}`;
  return c.mod ? `${core} ${c.mod}` : core;
}

/** Turn corners + hazards into ordered callout notes. Chains close corners with INTO. */
export function buildNotes(
  corners: Corner[],
  hazards: Hazard[],
  mode: NoteMode,
  minSev = 6,
): Note[] {
  const used = corners.filter((c) => c.hairpin || c.sev <= minSev);
  const notes: Note[] = [];
  let i = 0;
  while (i < used.length) {
    const chain = [used[i]];
    while (i + 1 < used.length && used[i + 1].start - used[i].end < LINK_GAP && chain.length < 3) {
      i++;
      chain.push(used[i]);
    }
    const parts = chain.map((c) => cornerText(c, mode));
    // Rods puts modifiers after a comma when chained: "LEFT 3 INTO RIGHT 4, OPENS"
    const text = parts.join(' INTO ');
    notes.push({
      id: `c${Math.round(chain[0].start)}`,
      at: chain[0].start,
      end: chain[chain.length - 1].end,
      text,
      speak: text.toLowerCase().replace(/ into /g, ' into, '),
      sev: Math.min(...chain.map((c) => (c.hairpin ? 1 : c.sev))),
      hazard: false,
    });
    i++;
  }
  for (const hz of hazards) {
    notes.push({
      id: `h${hz.kind}${Math.round(hz.at)}`,
      at: hz.at,
      end: hz.at,
      text: hz.label,
      speak: hz.label.toLowerCase(),
      sev: null,
      hazard: true,
    });
  }
  notes.sort((a, b) => a.at - b.at);
  return notes;
}

export type CornerStats = { easy: number; medium: number; hard: number; hairpins: number };
export function stats(corners: Corner[]): CornerStats {
  const out = { easy: 0, medium: 0, hard: 0, hairpins: 0 };
  for (const c of corners) {
    if (c.hairpin) out.hairpins++;
    if (c.sev <= 2) out.hard++;
    else if (c.sev <= 4) out.medium++;
    else out.easy++;
  }
  return out;
}
