// Splits, sectors and corner-by-corner comparisons for timed runs and repeat trips.
import type { Corner } from './paceNotes';

export type Sample = [along: number, t: number, speed: number];

export type CornerSplit = { label: string; entry: number; exit: number; minSpeed: number; at: number };
export type Splits = {
  step: number; // trace resolution (m)
  trace: number[]; // seconds elapsed at every `step` metres
  sectors: number[]; // seconds spent in each sector
  sectorAt: number[]; // sector end positions (m)
  corners: CornerSplit[];
  turns?: { text: string; at: number; t: number }[]; // nav maneuvers (repeat trips)
};

export function timeAt(s: Sample[], along: number): number | null {
  if (!s.length || along < s[0][0]) return null;
  for (let i = 1; i < s.length; i++) {
    if (s[i][0] >= along) {
      const [a0, t0] = s[i - 1], [a1, t1] = s[i];
      return a1 === a0 ? t1 : t0 + ((along - a0) / (a1 - a0)) * (t1 - t0);
    }
  }
  return null;
}

const traceAt = (trace: number[], step: number, along: number) => {
  const i = along / step;
  const a = Math.floor(i), b = Math.min(trace.length - 1, a + 1);
  if (a >= trace.length) return null;
  return trace[a] + (trace[b] - trace[a]) * (i - a);
};

/** Turn raw samples into splits. `sectors` = number of equal-distance sectors. */
export function buildSplits(
  samples: Sample[], total: number, corners: Corner[], cornerLabel: (c: Corner) => string,
  sectorCount = 3, turns?: { text: string; at: number }[],
): Splits {
  const clean = samples.filter((s, i) => i === 0 || s[0] >= samples[i - 1][0]); // monotonic along
  const step = total > 8000 ? 100 : 25;
  const trace: number[] = [];
  for (let a = 0; a <= total; a += step) {
    const t = timeAt(clean, a);
    trace.push(t ?? (trace.length ? trace[trace.length - 1] : 0));
  }
  const sectorAt = Array.from({ length: sectorCount }, (_, i) => (total * (i + 1)) / sectorCount);
  const sectors: number[] = [];
  let prev = 0;
  for (const end of sectorAt) {
    const t = timeAt(clean, Math.min(end, clean[clean.length - 1]?.[0] ?? end)) ?? prev;
    sectors.push(t - prev);
    prev = t;
  }
  const cs: CornerSplit[] = corners.map((c) => {
    const entry = timeAt(clean, c.start) ?? 0;
    const exit = timeAt(clean, c.end) ?? entry;
    let minSpeed = Infinity;
    for (const s of clean) if (s[0] >= c.start && s[0] <= c.end) minSpeed = Math.min(minSpeed, s[2]);
    return { label: cornerLabel(c), entry, exit, minSpeed: isFinite(minSpeed) ? minSpeed : 0, at: c.start };
  });
  return {
    step, trace, sectors, sectorAt, corners: cs,
    turns: turns?.map((m) => ({ text: m.text, at: m.at, t: timeAt(clean, m.at) ?? 0 })).filter((x) => x.t > 0),
  };
}

/** Live gap vs a reference run at this point on the track (negative = ahead). */
export function liveDelta(ref: Splits | undefined, along: number, elapsed: number): number | null {
  if (!ref) return null;
  const t = traceAt(ref.trace, ref.step, along);
  return t == null ? null : elapsed - t;
}

export type Loss = { label: string; at: number; delta: number; why?: string };
export type Comparison = {
  total: number; // + slower, - faster
  sectors: number[];
  corners: { label: string; delta: number; minSpeedDelta: number }[];
  losses: Loss[]; // biggest places time went away
  gains: Loss[];
};

/** Compare a run to a reference run on the same track. */
export function compare(cur: Splits, ref: Splits, imperialSpeed: (ms: number) => string): Comparison {
  const sectors = cur.sectors.map((s, i) => s - (ref.sectors[i] ?? s));
  const corners = cur.corners.map((c, i) => {
    const r = ref.corners[i];
    if (!r) return { label: c.label, delta: 0, minSpeedDelta: 0 };
    return { label: c.label, delta: (c.exit - c.entry) - (r.exit - r.entry), minSpeedDelta: c.minSpeed - r.minSpeed };
  });

  // "breaking points": 150 m windows where the gap grew the most
  const n = Math.min(cur.trace.length, ref.trace.length);
  const win = Math.max(1, Math.round(150 / cur.step));
  const windows: Loss[] = [];
  for (let i = 0; i + win < n; i += win) {
    const d = (cur.trace[i + win] - cur.trace[i]) - (ref.trace[i + win] - ref.trace[i]);
    const at = i * cur.step;
    const c = cur.corners.find((cc) => cc.at >= at - 30 && cc.at <= at + win * cur.step);
    const ci = c ? cur.corners.indexOf(c) : -1;
    let why: string | undefined;
    if (ci >= 0 && ref.corners[ci]) {
      const sd = cur.corners[ci].minSpeed - ref.corners[ci].minSpeed;
      if (Math.abs(sd) > 1) why = sd < 0 ? `${imperialSpeed(-sd)} slower through ${c!.label}` : `${imperialSpeed(sd)} faster through ${c!.label}`;
    }
    windows.push({ label: c ? c.label : `${Math.round(at)} m in`, at, delta: d, why });
  }
  return {
    total: (cur.trace[n - 1] ?? 0) - (ref.trace[n - 1] ?? 0),
    sectors,
    corners,
    losses: windows.filter((w) => w.delta > 0.15).sort((a, b) => b.delta - a.delta).slice(0, 3),
    gains: windows.filter((w) => w.delta < -0.15).sort((a, b) => a.delta - b.delta).slice(0, 3),
  };
}

/** Repeat trips: compare time between matching turns. */
export function compareTurns(cur: Splits, ref: Splits) {
  if (!cur.turns?.length || !ref.turns?.length) return [];
  const out: { text: string; delta: number }[] = [];
  for (let i = 1; i < cur.turns.length; i++) {
    const a = cur.turns[i - 1], b = cur.turns[i];
    const ra = ref.turns.find((x) => x.text === a.text);
    const rb = ref.turns.find((x) => x.text === b.text);
    if (!ra || !rb || rb.t <= ra.t) continue;
    out.push({ text: b.text, delta: (b.t - a.t) - (rb.t - ra.t) });
  }
  return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
}
