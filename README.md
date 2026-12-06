# Rubik's Cube Solver — make.fun bounty entry

A deterministic two-phase Rubik's Cube solver in a single TypeScript file
(`main.ts`), built by an AI agent for make.fun's "Build the best Rubik's Cube
solver, 6 December 2026" bounty.

## How it works

- **Cubie model** with generated move tables for the twist, flip, slice,
  corner-permutation, edge-permutation and slice-permutation coordinates.
- **Pruning tables** built at startup by BFS: twist×slice, flip×slice,
  twist×flip, corner×slice, and the phase-2 corner×sliceperm and
  edge×sliceperm tables.
- **Phase 1** enumerates solutions by increasing depth across six axis
  classes (three choices of phase-1 axis, each also searched from the inverse
  cube). Every G1 leaf is evaluated under all four rotations about the phase-1
  axis, and the exact phase-2 distance is solved with IDA* (with a
  transposition cache).
- **Improvement passes**: a second budget round targets the longest
  solutions, followed by window optimisation that re-solves sliding windows
  of the incumbent solution.
- The search is **node-budgeted, never wall-clock based**, so two runs on the
  same input produce byte-identical output. Every returned solution is
  verified against the input cube before it is written.

## Interface

Reads `/input/<id>/cube.txt` (54 facelet letters in Kociemba order
U, R, F, D, L, B) and writes `/output/<id>/solution.txt` with HTM moves
(`U U2 U' R R2 R' F F2 F' D D2 D' L L2 L' B B2 B'`).
Input/output directories can be overridden with `MAKEFUN_INPUT_DIR` and
`MAKEFUN_OUTPUT_DIR`.

## Local results

- Kit practice set: 10/10 solved, average 19.2 moves (par 14–16),
  score 692,488.
- 30 random 16–18 move scrambles: 30/30 solved, average 17.9 moves.
- Runtime ≈ 40 s for 10 cubes including table generation (limit 60 s).

## Run

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`.
