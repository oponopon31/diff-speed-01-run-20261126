# Diff two texts faster — a fast drop-in for makefun-diff 1.0.0

[![Diff two texts faster, 27 November 2026](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/oponopon31/diff-speed-01-run-20261126/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/oponopon31/diff-speed-01-run-20261126/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own `makefun-diff` 1.0.0, for the [diff-speed-01-run-20261126 competition](https://make.fun/c/diff-speed-01-run-20261126): `solve.js` returns byte-for-byte the patch `makefun-diff` returns for every input, and `main.ts` answers every case of a set with it.

## How it works

`main.ts` (Node 22, built-ins only, no dependencies, no network, deterministic) reads `/input/cases.json` and writes `/output/answers.json`, one answer per case in order. `solve.js` is a dependency-free ES module whose `run(input)` answers one case:

1. **Intern** each text's lines once per call: every distinct line string becomes a small integer, so all comparisons inside the search are integer comparisons instead of string comparisons.
2. **Search** with Myers's greedy algorithm on compact `Int32Array` rows — row *d* holds *d*+1 integers indexed by *(k+d)/2* (one per diagonal), every entry written exactly once and no `fill` — following the reference's rule exactly: common prefix, then common suffix, then the greedy search keeping the furthest point on each diagonal, the deletion winning ties, no edge diagonal pruned, every run of equal lines followed as far as it goes. The search works on `subarray` views of the interned codes, so the inner loop adds no base offset.
3. **Recover** the edit script by walking the stored rows backwards, reading each step's predecessor straight out of the row below, then build the patch (header, hunks, 3 lines of context) the same way the reference does.

## Practice-set result

Verified against the kit's own reference on the practice set (4 cases, 21k–32k lines each): all 4 answers byte-identical to `makefun-diff` 1.0.0, and faster than the house baseline (see the commit message for the measured times).

## License

MIT — see [LICENSE](LICENSE).
