// Free Roam: no route. Snap to the road you're on, follow it forward through junctions
// (straightest continuation, preferring the same road name/ref), and produce a look-ahead line
// the pace-note engine can read.
import { LngLat, angleDiff, bearing, dist, toXY } from './geo';
import { RoadWay, roadsAround } from './overpass';

type Edge = { way: RoadWay; i: number; dirn: 1 | -1 }; // segment geom[i] -> geom[i+dirn]

const CLASS_RANK: Record<string, number> = {
  motorway: 6, trunk: 5, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1,
  motorway_link: 2, trunk_link: 2, primary_link: 2, secondary_link: 1, tertiary_link: 1,
  living_street: 0, service: -1, track: -1,
};

export class RoadGraph {
  ways: RoadWay[];
  points: { at: LngLat; kind: 'BUMP' | 'CAMERA' | 'RAIL' }[];
  center: LngLat;
  radius: number;
  private byNode = new Map<number, { way: RoadWay; idx: number }[]>();

  constructor(d: Awaited<ReturnType<typeof roadsAround>>) {
    this.ways = d.ways;
    this.points = d.points;
    this.center = d.center;
    this.radius = d.radius;
    for (const w of d.ways) {
      w.nodes.forEach((n, idx) => {
        const arr = this.byNode.get(n) ?? [];
        arr.push({ way: w, idx });
        this.byNode.set(n, arr);
      });
    }
  }

  static async load(at: LngLat) {
    return new RoadGraph(await roadsAround(at));
  }

  covers(p: LngLat, margin = 700) {
    return dist(p, this.center) < this.radius - margin;
  }

  /** Find the segment we're driving on, considering heading. */
  snap(p: LngLat, heading: number | null): { edge: Edge; t: number; offset: number } | null {
    let best: { edge: Edge; t: number; offset: number; score: number } | null = null;
    for (const w of this.ways) {
      for (let i = 0; i < w.geom.length - 1; i++) {
        const A = toXY(w.geom[i], p), B = toXY(w.geom[i + 1], p);
        const vx = B[0] - A[0], vy = B[1] - A[1];
        const len2 = vx * vx + vy * vy;
        if (!len2) continue;
        const t = Math.max(0, Math.min(1, (-A[0] * vx - A[1] * vy) / len2));
        const off = Math.hypot(A[0] + vx * t, A[1] + vy * t);
        if (off > 40) continue;
        const segB = bearing(w.geom[i], w.geom[i + 1]);
        for (const dirn of [1, -1] as const) {
          if (w.oneway && dirn !== w.oneway) continue;
          const b = dirn === 1 ? segB : (segB + 180) % 360;
          const angPen = heading == null ? 0 : Math.abs(angleDiff(heading, b));
          if (heading != null && angPen > 70) continue;
          const score = off + angPen * 0.4 - (CLASS_RANK[w.cls] ?? 0) * 0.5;
          if (!best || score < best.score) {
            best = dirn === 1
              ? { edge: { way: w, i, dirn }, t, offset: off, score }
              : { edge: { way: w, i: i + 1, dirn }, t: 1 - t, offset: off, score };
          }
        }
      }
    }
    return best ? { edge: best.edge, t: best.t, offset: best.offset } : null;
  }

  /** Walk forward from a snapped position, returning a look-ahead polyline starting at p. */
  ahead(p: LngLat, heading: number | null, meters = 1500): LngLat[] | null {
    const snap = this.snap(p, heading);
    if (!snap) return null;
    let { way, i, dirn } = snap.edge;
    const line: LngLat[] = [p];
    let total = 0;
    let lastB = bearing(way.geom[i], way.geom[i + dirn]);
    const visited = new Set<string>();
    let guard = 0;
    while (total < meters && guard++ < 4000) {
      const j = i + dirn;
      const next = way.geom[j];
      total += dist(line[line.length - 1], next);
      line.push(next);
      lastB = bearing(way.geom[i], next);
      i = j;
      const atEnd = dirn === 1 ? i >= way.geom.length - 1 : i <= 0;
      const nodeId = way.nodes[i];
      const branches = (this.byNode.get(nodeId) ?? []).flatMap(({ way: w, idx }) => {
        const out: Edge[] = [];
        if (idx < w.geom.length - 1 && w.oneway !== -1) out.push({ way: w, i: idx, dirn: 1 });
        if (idx > 0 && w.oneway !== 1) out.push({ way: w, i: idx, dirn: -1 });
        return out;
      });
      // drop the way we came from (reverse direction)
      const options = branches.filter((e) => !(e.way.id === way.id && e.dirn === -dirn));
      if (options.length === 0) break;
      if (!atEnd && options.length === 1) continue; // plain mid-way vertex
      let pick: Edge | null = null, pickScore = Infinity;
      for (const e of options) {
        const b = bearing(e.way.geom[e.i], e.way.geom[e.i + e.dirn]);
        const turn = Math.abs(angleDiff(lastB, b));
        if (turn > 120) continue;
        let score = turn;
        if (e.way.id === way.id) score -= 40;
        else if (way.name && e.way.name === way.name) score -= 30;
        else if (way.ref && e.way.ref === way.ref) score -= 30;
        score -= ((CLASS_RANK[e.way.cls] ?? 0) - (CLASS_RANK[way.cls] ?? 0)) * 6;
        if (score < pickScore) { pickScore = score; pick = e; }
      }
      if (!pick) break;
      const key = `${pick.way.id}:${pick.i}:${pick.dirn}`;
      if (visited.has(key)) break;
      visited.add(key);
      ({ way, i, dirn } = pick);
    }
    return line.length > 1 ? line : null;
  }
}
