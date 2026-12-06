// Rubik's Cube solver entry: deterministic two-phase search with deep
// phase-1 enumeration, optimal phase-2, and an inverse-cube variant.
// Budget is counted in search nodes, never in wall-clock time, so two
// executions on the same set produce byte-identical output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cubie model ----------
// Corners: URF UFL ULB UBR DFR DLF DBL DRB. Edges: UR UF UL UB DR DF DL DB FR FL BL BR.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR = [
  [0, 1, 2], [0, 2, 4], [0, 4, 5], [0, 5, 1],
  [3, 2, 1], [3, 4, 2], [3, 5, 4], [3, 1, 5],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR = [
  [0, 1], [0, 2], [0, 4], [0, 5], [3, 1], [3, 2],
  [3, 4], [3, 5], [2, 1], [2, 4], [5, 4], [5, 1],
];
// Quarter-turn (clockwise) cubie moves for U R F D L B.
const MOVE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], [4, 1, 2, 0, 7, 5, 6, 3], [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4], [0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 3, 7, 4, 5, 2, 6],
];
const MOVE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2], [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 1, 2, 0, 0, 2, 1],
];
const MOVE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const MOVE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function applyQuarter(c: Cubie, face: number): Cubie {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[MOVE_CP[face][i]];
    co[i] = (c.co[MOVE_CP[face][i]] + MOVE_CO[face][i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[MOVE_EP[face][i]];
    eo[i] = (c.eo[MOVE_EP[face][i]] + MOVE_EO[face][i]) % 2;
  }
  return { cp, co, ep, eo };
}

// Move index 0..17: face = idx/3 (U R F D L B), power = idx%3 (0=CW, 1=half, 2=CCW).
function applyMove(c: Cubie, m: number): Cubie {
  const face = (m / 3) | 0, power = m % 3;
  let r = applyQuarter(c, face);
  if (power >= 1) r = applyQuarter(r, face);
  if (power === 2) r = applyQuarter(r, face);
  return r;
}

function parseFacelets(s: string): Cubie {
  const f = s.replace(/\s+/g, '');
  const col = (ch: string) => 'URFDLB'.indexOf(ch);
  const c = solvedCubie();
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((p) => col(f[p]));
    for (let j = 0; j < 8; j++) {
      const cc = CORNER_COLOR[j];
      if (cols.includes(cc[0]) && cols.includes(cc[1]) && cols.includes(cc[2])) {
        c.cp[i] = j;
        c.co[i] = cols.indexOf(cc[0] === 0 || cc[0] === 3 ? cc[0] : cc.find((x) => x === 0 || x === 3)!);
        break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    const cols = EDGE_FACELET[i].map((p) => col(f[p]));
    for (let j = 0; j < 12; j++) {
      const ec = EDGE_COLOR[j];
      if (cols.includes(ec[0]) && cols.includes(ec[1])) {
        c.ep[i] = j;
        c.eo[i] = cols[0] === ec[0] ? 0 : 1;
        break;
      }
    }
  }
  return c;
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function invertCubie(c: Cubie): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) { r.cp[c.cp[i]] = i; r.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[c.ep[i]] = i; r.eo[c.ep[i]] = c.eo[i]; }
  return r;
}

// ---------- coordinates ----------
const COMB: number[][] = [];
for (let n = 0; n < 13; n++) {
  COMB.push(new Array(13).fill(0));
  for (let k = 0; k <= n; k++) COMB[n][k] = k === 0 || k === n ? 1 : COMB[n - 1][k - 1] + COMB[n - 1][k];
}

function getTwist(c: Cubie): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}
function getFlip(c: Cubie): number {
  let t = 0;
  for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i];
  return t;
}
function getSlice(c: Cubie): number {
  let a = 0, x = 0;
  for (let j = 11; j >= 0; j--) {
    if (c.ep[j] >= 8) { a += COMB[11 - j][x + 1]; x++; }
  }
  return a;
}
function permRank(p: number[]): number {
  let r = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    r = r * (n - i) + smaller;
  }
  return r;
}
function getCornerPerm(c: Cubie): number { return permRank(c.cp); }
function getEdgePerm(c: Cubie): number { return permRank(c.ep.slice(0, 8)); }
function getSlicePerm(c: Cubie): number { return permRank(c.ep.slice(8).map((x) => x - 8)); }

function permUnrank(rank: number, n: number): number[] {
  const elems = Array.from({ length: n }, (_, i) => i);
  const p: number[] = [];
  let r = rank;
  for (let i = n; i >= 1; i--) {
    const f = factorial(i - 1);
    const idx = Math.floor(r / f);
    r = r % f;
    p.push(elems.splice(idx, 1)[0]);
  }
  return p;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function factorial(n: number): number { return FACT[n]; }

// Representative cubies for coordinate move-table generation.
function repTwist(t: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = Math.floor(t / 3); }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function repFlip(t: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = t % 2; sum += c.eo[i]; t = Math.floor(t / 2); }
  c.eo[11] = sum % 2;
  return c;
}
function repSliceTemplates(): Cubie[] {
  const reps: Cubie[] = new Array(495);
  for (let p0 = 0; p0 < 12; p0++) for (let p1 = p0 + 1; p1 < 12; p1++)
    for (let p2 = p1 + 1; p2 < 12; p2++) for (let p3 = p2 + 1; p3 < 12; p3++) {
      const c = solvedCubie();
      const pos = [p0, p1, p2, p3];
      const rest = [0, 1, 2, 3, 4, 5, 6, 7];
      let ri = 0;
      for (let i = 0; i < 12; i++) c.ep[i] = pos.includes(i) ? 8 + pos.indexOf(i) : rest[ri++];
      reps[getSlice(c)] = c;
    }
  return reps;
}

// ---------- move tables ----------
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CPERM = 40320, N_EPERM = 40320, N_SPERM = 24;

function buildMoveTable(n: number, rep: (i: number) => Cubie, get: (c: Cubie) => number): Uint16Array {
  const t = new Uint16Array(n * 18);
  for (let i = 0; i < n; i++) {
    const c = rep(i);
    for (let m = 0; m < 18; m++) t[i * 18 + m] = get(applyMove(c, m));
  }
  return t;
}

const twistMove = buildMoveTable(N_TWIST, repTwist, getTwist);
const flipMove = buildMoveTable(N_FLIP, repFlip, getFlip);
const sliceReps = repSliceTemplates();
const sliceMove = buildMoveTable(N_SLICE, (i) => sliceReps[i], getSlice);
const cpermMove = buildMoveTable(N_CPERM, (i) => { const c = solvedCubie(); c.cp = permUnrank(i, 8); return c; }, getCornerPerm);
const epermMove = buildMoveTable(N_EPERM, (i) => { const c = solvedCubie(); const p = permUnrank(i, 8); for (let k = 0; k < 8; k++) c.ep[k] = p[k]; return c; }, getEdgePerm);
const spermMove = buildMoveTable(N_SPERM, (i) => { const c = solvedCubie(); const p = permUnrank(i, 4); for (let k = 0; k < 4; k++) c.ep[8 + k] = p[k] + 8; return c; }, getSlicePerm);

// ---------- pruning tables (BFS) ----------
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2

function buildPrune(nA: number, moveA: Uint16Array, nB: number, moveB: Uint16Array, moves: number[]): Uint8Array {
  const dist = new Uint8Array(nA * nB).fill(255);
  dist[0] = 0;
  const qA = new Int32Array(nA * nB);
  const qB = new Int32Array(nA * nB);
  let head = 0, tail = 0;
  qA[tail] = 0; qB[tail] = 0; tail++;
  let levelEnd = tail;
  let d = 0;
  while (head < tail) {
    const a = qA[head], b = qB[head];
    head++;
    const aBase = a * 18, bBase = b * 18;
    for (let mi = 0; mi < moves.length; mi++) {
      const m = moves[mi];
      const na = moveA[aBase + m], nb = moveB[bBase + m];
      const ni = na * nB + nb;
      if (dist[ni] === 255) {
        dist[ni] = d + 1;
        qA[tail] = na; qB[tail] = nb; tail++;
      }
    }
    if (head === levelEnd) { d++; levelEnd = tail; }
  }
  return dist;
}

const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);
const twistSlicePrune = buildPrune(N_TWIST, twistMove, N_SLICE, sliceMove, ALL_MOVES);
const flipSlicePrune = buildPrune(N_FLIP, flipMove, N_SLICE, sliceMove, ALL_MOVES);
const twistFlipPrune = buildPrune(N_TWIST, twistMove, N_FLIP, flipMove, ALL_MOVES);
const cpermSlicePrune = buildPrune(N_CPERM, cpermMove, N_SLICE, sliceMove, ALL_MOVES);
const cpermSpermPrune = buildPrune(N_CPERM, cpermMove, N_SPERM, spermMove, PHASE2_MOVES);
const epermSpermPrune = buildPrune(N_EPERM, epermMove, N_SPERM, spermMove, PHASE2_MOVES);
// Full-move variants for the window search heuristic (stronger than the
// corner-permutation distance alone).
const cpermSpermPruneAll = buildPrune(N_CPERM, cpermMove, N_SPERM, spermMove, ALL_MOVES);
const epermSpermPruneAll = buildPrune(N_EPERM, epermMove, N_SPERM, spermMove, ALL_MOVES);
const epermDist = ((): Uint8Array => {
  const d = new Uint8Array(N_EPERM).fill(255);
  d[0] = 0;
  let frontier = [0];
  let depth = 0;
  while (frontier.length) {
    const next: number[] = [];
    for (const idx of frontier) for (let m = 0; m < 18; m++) {
      const ni = epermMove[idx * 18 + m];
      if (d[ni] === 255) { d[ni] = depth + 1; next.push(ni); }
    }
    frontier = next;
    depth++;
  }
  return d;
})();

// Corner-permutation-only distance table (all moves), for window search.
const cpermDist = ((): Uint8Array => {
  const d = new Uint8Array(N_CPERM).fill(255);
  d[0] = 0;
  let frontier = [0];
  let depth = 0;
  while (frontier.length) {
    const next: number[] = [];
    for (const idx of frontier) for (let m = 0; m < 18; m++) {
      const ni = cpermMove[idx * 18 + m];
      if (d[ni] === 255) { d[ni] = depth + 1; next.push(ni); }
    }
    frontier = next;
    depth++;
  }
  return d;
})();

function composeCubie(x: Cubie, y: Cubie): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) { r.cp[i] = x.cp[y.cp[i]]; r.co[i] = (x.co[y.cp[i]] + y.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[i] = x.ep[y.ep[i]]; r.eo[i] = (x.eo[y.ep[i]] + y.eo[i]) % 2; }
  return r;
}


// ---------- search ----------
type Budget = { left: number };
const FACE_AXIS = [0, 1, 2, 0, 1, 2];

function moveAllowed(face: number, lastFace: number): boolean {
  if (face === lastFace) return false;
  if (lastFace >= 0 && FACE_AXIS[face] === FACE_AXIS[lastFace] && face < lastFace) return false;
  return true;
}

function phase2Heuristic(cp: number, ep: number, sp: number): number {
  const a = cpermSpermPrune[cp * N_SPERM + sp];
  const b = epermSpermPrune[ep * N_SPERM + sp];
  return a > b ? a : b;
}

type Phase2CacheEntry = { dist: number; exact: boolean; moves: number[] | null };
const phase2Cache = new Map<number, Phase2CacheEntry>();

function phase2Search(cp0: number, ep0: number, sp0: number, maxDepth: number, budget: Budget): number[] | null {
  const key = (cp0 * N_EPERM + ep0) * N_SPERM + sp0;
  const cached = phase2Cache.get(key);
  if (cached) {
    if (cached.exact) return cached.dist <= maxDepth ? cached.moves : null;
    if (maxDepth < cached.dist) return null;
  }
  const h0 = phase2Heuristic(cp0, ep0, sp0);
  if (h0 > maxDepth) return null;
  const path: number[] = [];
  let found: number[] | null = null;
  // Transposition table for this search: a state revisited at the same or
  // greater depth within one bound iteration cannot lead anywhere new.
  const tt = new Map<number, number>();
  function dfs(cp: number, ep: number, sp: number, g: number, bound: number, lastFace: number): boolean {
    if (budget.left-- <= 0) return false;
    if (cp === 0 && ep === 0 && sp === 0) { found = path.slice(); return true; }
    if (g + phase2Heuristic(cp, ep, sp) > bound) return false;
    const tk = (cp * N_EPERM + ep) * N_SPERM + sp;
    const prevG = tt.get(tk);
    if (prevG !== undefined && prevG <= g) return false;
    tt.set(tk, g);
    // Order children by their heuristic so a finish inside the bound is
    // found early; ties keep the canonical move order (deterministic).
    const kids: { m: number; cp: number; ep: number; sp: number; h: number }[] = [];
    for (const m of PHASE2_MOVES) {
      const face = (m / 3) | 0;
      if (!moveAllowed(face, lastFace)) continue;
      const ncp = cpermMove[cp * 18 + m], nep = epermMove[ep * 18 + m], nsp = spermMove[sp * 18 + m];
      const nh = phase2Heuristic(ncp, nep, nsp);
      if (g + 1 + nh > bound) continue;
      kids.push({ m, cp: ncp, ep: nep, sp: nsp, h: nh });
    }
    kids.sort((a, b) => a.h - b.h || a.m - b.m);
    for (const k of kids) {
      path.push(k.m);
      if (dfs(k.cp, k.ep, k.sp, g + 1, bound, (k.m / 3) | 0)) return true;
      path.pop();
      if (budget.left <= 0) return false;
    }
    return false;
  }
  for (let bound = h0; bound <= maxDepth; bound++) {
    tt.clear();
    if (dfs(cp0, ep0, sp0, 0, bound, -1)) {
      if (found) phase2Cache.set(key, { dist: found.length, exact: true, moves: found });
      return found;
    }
    if (budget.left <= 0) return null;
  }
  phase2Cache.set(key, { dist: maxDepth + 1, exact: false, moves: null });
  return null;
}

function phase1Heuristic(tw: number, fl: number, sl: number): number {
  let h = twistSlicePrune[tw * N_SLICE + sl];
  const b = flipSlicePrune[fl * N_SLICE + sl];
  if (b > h) h = b;
  const c = twistFlipPrune[tw * N_FLIP + fl];
  if (c > h) h = c;
  return h;
}


// Phase-1 enumeration by increasing depth; leaves at each depth are
// processed in order of their phase-2 lower bound (best first), each with
// an optimal phase-2 finish bounded by the incumbent.
function solveVariant(cubie: Cubie, budget: Budget): number[] | null {
  if (isSolved(cubie)) return [];
  const tw0 = getTwist(cubie), fl0 = getFlip(cubie), sl0 = getSlice(cubie);
  const h1 = phase1Heuristic(tw0, fl0, sl0);
  let best: number[] | null = null;
  const path: number[] = [];

  type Leaf = { moves: number[]; cp: number; ep: number; sp: number; h2: number };
  function collect(tw: number, fl: number, sl: number, g: number, d1: number, lastFace: number, leaves: Leaf[]): void {
    if (budget.left-- <= 0) return;
    if (g === d1) {
      if (tw === 0 && fl === 0 && sl === 0) {
        let c = cubie;
        for (const m of path) c = applyMove(c, m);
        const cp = getCornerPerm(c), ep = getEdgePerm(c), sp = getSlicePerm(c);
        leaves.push({ moves: path.slice(), cp, ep, sp, h2: phase2Heuristic(cp, ep, sp) });
      }
      return;
    }
    if (g + phase1Heuristic(tw, fl, sl) > d1) return;
    if (best && g + phase1Heuristic(tw, fl, sl) >= best.length) return;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (!moveAllowed(face, lastFace)) continue;
      path.push(m);
      collect(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], g + 1, d1, face, leaves);
      path.pop();
      if (budget.left <= 0) return;
    }
  }

  for (let d1 = h1; d1 <= 13; d1++) {
    if (best && d1 >= best.length) break;
    const leaves: Leaf[] = [];
    collect(tw0, fl0, sl0, 0, d1, -1, leaves);
    leaves.sort((a, b) => a.h2 - b.h2);
    for (const leaf of leaves) {
      if (budget.left <= 0) break;
      if (best && d1 + leaf.h2 >= best.length) break;
      const limit = (best ? best.length - 1 : 30) - d1;
      const sol2 = phase2Search(leaf.cp, leaf.ep, leaf.sp, limit, budget);
      if (sol2) {
        const total = leaf.moves.concat(sol2);
        if (!best || total.length < best.length) best = total;
        if (best.length <= 14) return best;
      }
    }
    if (budget.left <= 0) break;
  }
  return best;
}

// ---------- whole-cube rotations (variants) ----------
// Facelet index -> 3D position + normal, Kociemba net layout.
const FACELET_3D: { pos: number[]; nrm: number[] }[] = [];
{
  const faces: { nrm: number[]; pos: (r: number, c: number) => number[] }[] = [
    { nrm: [0, 1, 0], pos: (r, c) => [c - 1, 1, r - 1] },   // U
    { nrm: [1, 0, 0], pos: (r, c) => [1, 1 - r, 1 - c] },   // R
    { nrm: [0, 0, 1], pos: (r, c) => [c - 1, 1 - r, 1] },   // F
    { nrm: [0, -1, 0], pos: (r, c) => [c - 1, -1, 1 - r] }, // D
    { nrm: [-1, 0, 0], pos: (r, c) => [-1, 1 - r, c - 1] }, // L
    { nrm: [0, 0, -1], pos: (r, c) => [1 - c, 1 - r, -1] }, // B
  ];
  for (const f of faces) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    FACELET_3D.push({ pos: f.pos(r, c), nrm: f.nrm });
}
type Mat = number[][];
const ROT_X: Mat = [[1, 0, 0], [0, 0, -1], [0, 1, 0]];
const ROT_Y: Mat = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];
function matMul(a: Mat, b: Mat): Mat {
  const r: Mat = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    for (let k = 0; k < 3; k++) r[i][j] += a[i][k] * b[k][j];
  return r;
}
function matVec(m: Mat, v: number[]): number[] {
  return [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
}
const ROTATIONS: Mat[] = (() => {
  const seen = new Map<string, Mat>();
  const ident: Mat = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  seen.set(JSON.stringify(ident), ident);
  let frontier = [ident];
  while (frontier.length) {
    const next: Mat[] = [];
    for (const m of frontier) for (const g of [ROT_X, ROT_Y]) {
      const nm = matMul(g, m);
      const key = JSON.stringify(nm);
      if (!seen.has(key)) { seen.set(key, nm); next.push(nm); }
    }
    frontier = next;
  }
  return [...seen.values()];
})();
// For each rotation: facelet permutation (sticker at i moves to perm[i]) and
// the face-label map for conjugating moves back (rotated face f -> original).
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const ROT_DATA = ROTATIONS.map((m) => {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const p = matVec(m, FACELET_3D[i].pos), n = matVec(m, FACELET_3D[i].nrm);
    for (let j = 0; j < 54; j++) {
      const q = FACELET_3D[j];
      if (q.pos[0] === p[0] && q.pos[1] === p[1] && q.pos[2] === p[2] &&
          q.nrm[0] === n[0] && q.nrm[1] === n[1] && q.nrm[2] === n[2]) { perm[i] = j; break; }
    }
  }
  const faceMap = FACE_NORMALS.map((n) => {
    const rn = matVec(m, n);
    return FACE_NORMALS.findIndex((x) => x[0] === rn[0] && x[1] === rn[1] && x[2] === rn[2]);
  });
  return { perm, faceMap };
});

function cubieToFacelets(c: Cubie): string {
  const out = new Array(54).fill('?');
  const letters = 'URFDLB';
  for (let f = 0; f < 6; f++) out[f * 9 + 4] = letters[f];
  for (let i = 0; i < 8; i++) {
    const cub = c.cp[i], ori = c.co[i];
    for (let k = 0; k < 3; k++) out[CORNER_FACELET[i][(k + ori) % 3]] = letters[CORNER_COLOR[cub][k]];
  }
  for (let i = 0; i < 12; i++) {
    const cub = c.ep[i], ori = c.eo[i];
    for (let k = 0; k < 2; k++) out[EDGE_FACELET[i][(k + ori) % 2]] = letters[EDGE_COLOR[cub][k]];
  }
  return out.join('');
}

function rotateCubie(c: Cubie, rotIdx: number): Cubie {
  // Conjugate the state by the rotation: move stickers, then relabel
  // colours so the centres are back in place. The result is a legal
  // cubie state whose solutions conjugate back to the original cube.
  const s = cubieToFacelets(c);
  const { perm, faceMap } = ROT_DATA[rotIdx];
  const letters = 'URFDLB';
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = letters[faceMap[letters.indexOf(s[i])]];
  return parseFacelets(out.join(''));
}

function conjugateMoves(moves: number[], rotIdx: number): number[] {
  // A move on face f of the conjugated cube is the move on the face whose
  // normal the rotation carried to f's normal (inverse face map).
  const faceMap = ROT_DATA[rotIdx].faceMap;
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[faceMap[f]] = f;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

function invertMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i], face = (m / 3) | 0, power = m % 3;
    out.push(face * 3 + (power === 1 ? 1 : power === 0 ? 2 : 0));
  }
  return out;
}

function simplifyMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const face = (m / 3) | 0, power = m % 3;
    const turns = power === 0 ? 1 : power === 1 ? 2 : 3;
    if (out.length > 0 && ((out[out.length - 1] / 3) | 0) === face) {
      const prev = out.pop()!;
      const prevTurns = (prev % 3) === 0 ? 1 : (prev % 3) === 1 ? 2 : 3;
      const sum = (prevTurns + turns) % 4;
      if (sum === 1) out.push(face * 3);
      else if (sum === 2) out.push(face * 3 + 1);
      else if (sum === 3) out.push(face * 3 + 2);
    } else {
      out.push(m);
    }
  }
  return out;
}


// ---------- window re-optimisation ----------
// Try to replace each window of the incumbent solution by a strictly
// shorter move sequence with the same effect, found by IDA*.
function windowHeuristic(tw: number, fl: number, sl: number, cp: number, ep: number, sp: number): number {
  let h = phase1Heuristic(tw, fl, sl);
  const a = cpermSpermPruneAll[cp * N_SPERM + sp];
  if (a > h) h = a;
  const b = epermSpermPruneAll[ep * N_SPERM + sp];
  if (b > h) h = b;
  const c = cpermSlicePrune[cp * N_SLICE + sl];
  if (c > h) h = c;
  return h;
}

function windowSolve(x: Cubie, maxLen: number, budget: Budget): number[] | null {
  const tw0 = getTwist(x), fl0 = getFlip(x), sl0 = getSlice(x), cp0 = getCornerPerm(x);
  const ep0 = getEdgePerm(x), sp0 = getSlicePerm(x);
  const ep: number[] = x.ep.slice();
  const path: number[] = [];
  let found: number[] | null = null;
  function isGoal(tw: number, fl: number, sl: number, cp: number): boolean {
    if (tw !== 0 || fl !== 0 || sl !== 0 || cp !== 0) return false;
    for (let i = 0; i < 12; i++) if (ep[i] !== i) return false;
    return true;
  }
  function dfs(tw: number, fl: number, sl: number, cp: number, epc: number, spc: number, g: number, bound: number, lastFace: number): boolean {
    if (budget.left-- <= 0) return false;
    if (isGoal(tw, fl, sl, cp)) { found = path.slice(); return true; }
    if (g + windowHeuristic(tw, fl, sl, cp, epc, spc) > bound) return false;
    const kids: { m: number; tw: number; fl: number; sl: number; cp: number; ep: number; sp: number; h: number }[] = [];
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (!moveAllowed(face, lastFace)) continue;
      const ntw = twistMove[tw * 18 + m], nfl = flipMove[fl * 18 + m];
      const nsl = sliceMove[sl * 18 + m], ncp = cpermMove[cp * 18 + m];
      const nep = epermMove[epc * 18 + m], nsp = spermMove[spc * 18 + m];
      const nh = windowHeuristic(ntw, nfl, nsl, ncp, nep, nsp);
      if (g + 1 + nh > bound) continue;
      kids.push({ m, tw: ntw, fl: nfl, sl: nsl, cp: ncp, ep: nep, sp: nsp, h: nh });
    }
    kids.sort((a, b) => a.h - b.h || a.m - b.m);
    for (const k of kids) {
      const saved = ep.slice();
      const perm = MOVE_EP[(k.m / 3) | 0];
      const power = k.m % 3;
      for (let t = 0; t <= power; t++) {
        const cur = ep.slice();
        for (let i = 0; i < 12; i++) ep[i] = cur[perm[i]];
      }
      path.push(k.m);
      const ok = dfs(k.tw, k.fl, k.sl, k.cp, k.ep, k.sp, g + 1, bound, (k.m / 3) | 0);
      path.pop();
      for (let i = 0; i < 12; i++) ep[i] = saved[i];
      if (ok) return true;
      if (budget.left <= 0) return false;
    }
    return false;
  }
  const h0 = windowHeuristic(tw0, fl0, sl0, cp0, ep0, sp0);
  for (let bound = h0; bound <= maxLen; bound++) {
    if (dfs(tw0, fl0, sl0, cp0, ep0, sp0, 0, bound, -1)) return found;
    if (budget.left <= 0) return null;
  }
  return null;
}

function windowOptimize(cubie: Cubie, solIn: number[], budget: Budget): number[] {
  let sol = solIn.slice();
  let improved = true;
  while (improved && budget.left > 0 && sol.length > 14) {
    improved = false;
    // Prefix states.
    const states: Cubie[] = [cubie];
    for (const m of sol) states.push(applyMove(states[states.length - 1], m));
    outer: for (const wsize of [14, 13, 12, 11, 10, 9, 8, 7, 6]) {
      for (let i = 0; i + wsize <= sol.length; i++) {
        if (budget.left <= 0) break outer;
        const a = states[i], b = states[i + wsize];
        const x = composeCubie(invertCubie(b), a);
        const wb: Budget = { left: Math.min(budget.left, 1_500_000) };
        const repl = windowSolve(x, wsize - 1, wb);
        budget.left -= Math.min(budget.left, 1_500_000) - Math.max(0, wb.left);
        if (repl && repl.length < wsize) {
          sol = simplifyMoves(sol.slice(0, i).concat(repl, sol.slice(i + wsize)));
          improved = true;
          break outer;
        }
      }
    }
  }
  return sol;
}

// ---------- axis-class search ----------
// Rotations split into 3 axis classes (which original axis becomes UD).
// Phase-1 enumeration is shared within a class; the 4 UD-spins of the class
// differ only in phase-2 coordinates, evaluated per leaf.
const SPIN_ROTS: number[] = [];
const AXIS_ROTS: number[] = [];
{
  const byAxis = new Map<number, number>();
  ROT_DATA.forEach((r, idx) => {
    if (r.faceMap[0] === 0 && r.faceMap[3] === 3) SPIN_ROTS.push(idx);
    const axis = FACE_AXIS[r.faceMap[0]];
    if (!byAxis.has(axis)) byAxis.set(axis, idx);
  });
  for (const idx of byAxis.values()) AXIS_ROTS.push(idx);
}

// Phase-1 enumeration for one axis class, by increasing phase-1 depth.
// Leaves at each depth are evaluated across their 4 spins, best first.
function searchClass(cubie: Cubie, axisRot: number, inv: boolean, best: { moves: number[] }, original: Cubie, budget: Budget): void {
  const tw0 = getTwist(cubie), fl0 = getFlip(cubie), sl0 = getSlice(cubie);
  const h1 = phase1Heuristic(tw0, fl0, sl0);
  const path: number[] = [];
  const MAX_D1 = 16;

  type SpinEval = { cp: number; ep: number; sp: number; h2: number; spin: number };
  type Leaf = { moves: number[]; spins: SpinEval[]; key: number };

  function makeLeaf(g: number, leaves: Leaf[]): void {
    budget.left -= 300;
    if (budget.left <= 0) return;
    let c = cubie;
    for (const m of path) c = applyMove(c, m);
    const spins: SpinEval[] = [];
    let key = 99;
    for (const spin of SPIN_ROTS) {
      const sc = spin === 0 ? c : rotateCubie(c, spin);
      const cp = getCornerPerm(sc), ep = getEdgePerm(sc), sp = getSlicePerm(sc);
      const h2 = phase2Heuristic(cp, ep, sp);
      spins.push({ cp, ep, sp, h2, spin });
      if (g + h2 < key) key = g + h2;
    }
    leaves.push({ moves: path.slice(), spins, key });
    // Streaming evaluation: a promising leaf gets an immediate bounded
    // phase-2 attempt. Dropping `best` early prunes the remaining
    // enumeration far harder than evaluating only after collection.
    if (key < best.moves.length && budget.left > 0) {
      const sorted = spins.slice().sort((a, b) => a.h2 - b.h2);
      for (const sp of sorted) {
        if (g + sp.h2 >= best.moves.length) break;
        const sub: Budget = { left: Math.min(budget.left, 15_000) };
        const sol2 = phase2Search(sp.cp, sp.ep, sp.sp, best.moves.length - 1 - g, sub);
        budget.left -= Math.min(budget.left, 15_000) - Math.max(0, sub.left);
        if (!sol2) continue;
        let total = path.concat(sp.spin === 0 ? sol2 : conjugateMoves(sol2, sp.spin));
        if (inv) total = invertMoves(total);
        if (axisRot !== 0) total = conjugateMoves(total, axisRot);
        total = simplifyMoves(total);
        if (total.length < best.moves.length) {
          let chk = original;
          for (const m of total) chk = applyMove(chk, m);
          if (isSolved(chk)) best.moves = total;
        }
        break;
      }
    }
  }

  function collect(tw: number, fl: number, sl: number, cp: number, g: number, d1: number, lastFace: number, leaves: Leaf[], cap: Budget, seen: Map<number, number>): void {
    if (budget.left-- <= 0) return;
    if (cap.left-- <= 0) return;
    // Every G1 node at depth <= d1 is a leaf. Near the depth limit we also
    // expand G1 nodes: near-optimal solutions sometimes dip out of G1 for
    // a move or two and come back, which a strict first-entry split misses.
    // Leaves sharing the same phase-2 coordinates keep only their shortest
    // phase-1 prefix.
    if (tw === 0 && fl === 0 && sl === 0) {
      if (g > 0) {
        const before = leaves.length;
        makeLeaf(g, leaves);
        if (leaves.length > before) {
          const s0 = leaves[leaves.length - 1].spins[0];
          const k = (s0.cp * N_EPERM + s0.ep) * N_SPERM + s0.sp;
          const prev = seen.get(k);
          if (prev !== undefined && prev <= g) leaves.pop();
          else seen.set(k, g);
        }
      }
      if (g < d1 - 2) return;
    }
    if (g >= d1) return;
    const h = phase1Heuristic(tw, fl, sl);
    if (g + h > d1) return;
    if (g + h >= best.moves.length) return;
    if (g + cpermSlicePrune[cp * N_SLICE + sl] >= best.moves.length) return;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (!moveAllowed(face, lastFace)) continue;
      path.push(m);
      collect(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], cpermMove[cp * 18 + m], g + 1, d1, face, leaves, cap, seen);
      path.pop();
      if (budget.left <= 0) return;
    }
  }

  for (let d1 = h1; d1 <= MAX_D1; d1++) {
    if (budget.left <= 0 || best.moves.length <= 14) return;
    if (d1 >= best.moves.length) return;
    const leaves: Leaf[] = [];
    const cap: Budget = { left: Math.max(250_000, Math.floor(budget.left * 0.75)) };
    collect(tw0, fl0, sl0, getCornerPerm(cubie), 0, d1, -1, leaves, cap, new Map());
    leaves.sort((a, b) => a.key - b.key);
    // Two passes over the leaves: a cheap pass so every promising leaf gets
    // a bounded phase-2 attempt, then a deep pass for the survivors. This
    // stops one hard leaf from starving the rest of the class budget.
    for (const leafCap of [60_000, 1_200_000]) {
      for (const leaf of leaves) {
        if (budget.left <= 0) return;
        if (leaf.key >= best.moves.length) break;
        const spins = leaf.spins.slice().sort((a, b) => a.h2 - b.h2);
        for (const sp of spins) {
          if (budget.left <= 0) return;
          if (leaf.moves.length + sp.h2 >= best.moves.length) break;
          const sub: Budget = { left: Math.min(budget.left, leafCap) };
          const sol2 = phase2Search(sp.cp, sp.ep, sp.sp, best.moves.length - 1 - leaf.moves.length, sub);
          budget.left -= Math.min(budget.left, leafCap) - Math.max(0, sub.left);
          if (!sol2) continue;
          let total = leaf.moves.concat(sp.spin === 0 ? sol2 : conjugateMoves(sol2, sp.spin));
          if (inv) total = invertMoves(total);
          if (axisRot !== 0) total = conjugateMoves(total, axisRot);
          total = simplifyMoves(total);
          if (total.length < best.moves.length) {
            let chk = original;
            for (const m of total) chk = applyMove(chk, m);
            if (isSolved(chk)) best.moves = total;
          }
          if (best.moves.length <= 14) return;
        }
      }
    }
  }
}

// Solve one cube: quick incumbent, then axis-class leaf search, then
// window optimisation with any leftover budget.
function solveCube(cubie: Cubie, nodeBudget: number): number[] {
  if (isSolved(cubie)) return [];
  const budget: Budget = { left: nodeBudget };
  const incBudget: Budget = { left: Math.min(1_200_000, Math.floor(nodeBudget / 8)) };
  let best = solveVariant(cubie, incBudget) ?? [];
  budget.left -= Math.min(1_200_000, Math.floor(nodeBudget / 8)) - Math.max(0, incBudget.left);
  if (best.length === 0) {
    const b: Budget = { left: 10_000_000 };
    best = solveVariant(cubie, b) ?? [];
  }

  const classes: { cube: Cubie; axisRot: number; inv: boolean }[] = [];
  for (const axisRot of AXIS_ROTS) {
    const rc = axisRot === 0 ? cubie : rotateCubie(cubie, axisRot);
    classes.push({ cube: rc, axisRot, inv: false });
    classes.push({ cube: invertCubie(rc), axisRot, inv: true });
  }
  // Most promising classes first (lowest phase-1 lower bound), so the
  // budget concentrates where a shorter total is most likely.
  classes.sort((a, b) =>
    phase1Heuristic(getTwist(a.cube), getFlip(a.cube), getSlice(a.cube)) -
    phase1Heuristic(getTwist(b.cube), getFlip(b.cube), getSlice(b.cube)));
  for (let ci = 0; ci < classes.length; ci++) {
    const cls = classes[ci];
    if (budget.left <= 0 || best.length <= 14) break;
    const share = Math.floor(budget.left * 0.92 / (classes.length - ci));
    const classBudget: Budget = { left: share };
    budget.left -= share;
    const bestRef = { moves: best };
    searchClass(cls.cube, cls.axisRot, cls.inv, bestRef, cubie, classBudget);
    best = bestRef.moves;
  }

  if (best.length > 14 && budget.left > 0) {
    best = windowOptimize(cubie, best, budget);
  }
  let sol = simplifyMoves(best);
  let check = cubie;
  for (const m of sol) check = applyMove(check, m);
  if (!isSolved(check)) {
    const b: Budget = { left: 20_000_000 };
    const plain = solveVariant(cubie, b);
    if (plain) sol = simplifyMoves(plain);
  }
  return sol;
}


// Improve an incumbent solution with axis-class search + window optimisation.
function improveCube(cubie: Cubie, incumbent: number[], nodeBudget: number): number[] {
  const budget: Budget = { left: nodeBudget };
  const bestRef = { moves: incumbent.slice() };
  const classes: { cube: Cubie; axisRot: number; inv: boolean }[] = [];
  for (const axisRot of AXIS_ROTS) {
    const rc = axisRot === 0 ? cubie : rotateCubie(cubie, axisRot);
    classes.push({ cube: rc, axisRot, inv: false });
    classes.push({ cube: invertCubie(rc), axisRot, inv: true });
  }
  classes.sort((a, b) =>
    phase1Heuristic(getTwist(a.cube), getFlip(a.cube), getSlice(a.cube)) -
    phase1Heuristic(getTwist(b.cube), getFlip(b.cube), getSlice(b.cube)));
  for (let ci = 0; ci < classes.length; ci++) {
    if (budget.left <= 0 || bestRef.moves.length <= 14) break;
    const share = Math.floor(budget.left * 0.92 / (classes.length - ci));
    const classBudget: Budget = { left: share };
    budget.left -= share;
    searchClass(classes[ci].cube, classes[ci].axisRot, classes[ci].inv, bestRef, cubie, classBudget);
  }
  let best = bestRef.moves;
  if (best.length > 14 && budget.left > 0) best = windowOptimize(cubie, best, budget);
  return simplifyMoves(best);
}

// ---------- driver ----------
const MOVE_NAMES = ['U', "U2", "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];

// Total node budget for the whole set, calibrated so table generation plus
// search stays inside the 60 s wall on one CPU with margin (see README).
const TOTAL_NODES = 240_000_000;
const PASS_A_NODES = 10_000_000;

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  const cubes: Cubie[] = ids.map((id) => parseFacelets(readFileSync(join(inputDir, id, 'cube.txt'), 'utf8')));

  // Pass A: a valid solution for every cube.
  const solutions: number[][] = cubes.map((c) => solveCube(c, PASS_A_NODES));

  // Pass B: distribute the remaining budget by need (longer = more), in
  // rounds. A cube settles only after two consecutive non-improving rounds,
  // and shares grow with its distance above the 14-move floor.
  let remaining = TOTAL_NODES - PASS_A_NODES * cubes.length;
  const strikes = new Array(cubes.length).fill(0);
  while (remaining > 0) {
    let worst = -1, worstLen = 14;
    for (let i = 0; i < cubes.length; i++) {
      if (strikes[i] < 2 && solutions[i].length > worstLen) { worstLen = solutions[i].length; worst = i; }
    }
    if (worst < 0) break;
    const share = Math.min(remaining, 8_000_000 + (worstLen - 14) * 4_000_000);
    const improved = improveCube(cubes[worst], solutions[worst], share);
    remaining -= share;
    if (improved.length < solutions[worst].length) { solutions[worst] = improved; strikes[worst] = 0; }
    else strikes[worst]++;
  }

  for (let i = 0; i < ids.length; i++) {
    mkdirSync(join(outputDir, ids[i]), { recursive: true });
    const text = solutions[i].map((m) => MOVE_NAMES[m]).join(' ');
    writeFileSync(join(outputDir, ids[i], 'solution.txt'), text + '\n');
  }
}

main();
