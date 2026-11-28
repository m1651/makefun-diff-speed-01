# makefun-diff-speed-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/m1651/makefun-diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/m1651/makefun-diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

## The entry

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns exactly
make.fun's own patch for every `{ old, new }` — the same lines, the same
Myers edit script with the deletion winning every tie, the same hunks —
but about 2× faster than the house baseline on the practice set.

## How it works

`main.ts` (Node 22) reads every case from `/input/cases.json`, answers each
one alone with `run()` from `solve.js`, and writes `/output/answers.json`.
Outside the container `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` stand in
for `/input` and `/output`.

`solve.js` is a dependency-free ES module. It changes the representation,
not the answer:

- Lines are cut after every `\n` (a `\r` stays part of its line; a last
  line with no `\n` is a line too) and compared by content plus
  newline-ness, so a bare last line never equals the same line with `\n`.
- The common prefix, then the common suffix of what is left, are kept
  before any search, and a middle with one side empty needs no search.
- The middle's distinct lines are interned to small integers once per
  case (one `Map` for both sides), so the search compares integers.
- Myers's greedy search runs on those integers with one flat `Int32Array`
  holding every diagonal's furthest reach (stored as reach + 1, so 0 marks
  an unreached diagonal and the buffer needs no fill pass). No object is
  allocated per path and no linked history is kept: the script is
  recovered afterwards by walking the stored reaches back, replaying the
  same choice the forward pass made — the deletion when both candidates
  reach the same point — and pinning each snake to its predecessor's
  recorded reach, so a snake never swallows the edit before it. Both
  slices carry a trailing sentinel id, so the snake loop needs no bounds
  checks.
- The patch is assembled from small pieces joined once at the end, with
  hunks of at most 3 kept lines of context, runs at most 6 kept lines
  apart sharing a hunk, deletions listed before insertions, and a bare
  last line written with a newline and followed by `%`.

Run it locally:

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=/tmp/diff-speed-out node main.ts
```

## Verification

- All 4 practice cases are byte-identical to `practice/reference`.
- 3,000 small randomized cases and 200 larger generator-style cases
  (moved blocks, grown/shrunk repeated runs, CRLF texts, bare endings)
  all match makefun-diff 1.0.0 exactly, as do 16 targeted edge cases
  (identical/empty texts, no trailing newline, `\r` inside lines, and
  deletion/insertion tie cases).
- Timing on the practice set (same machine, repeated runs): this entry
  ~0.61–0.69 s per set vs the house baseline ~1.28–1.30 s — about a
  2× speedup. Running `main.ts` twice produces byte-identical
  `/output/answers.json`.

## Competition

- **Title:** Diff two texts faster, 27 November 2026
- **Slug:** `diff-speed-01-run-20261126`
- **Reward:** $100 over the top 10 ($10 each)
- **Deadline:** 2026-11-29T06:07:00Z
- **Bounty:** https://make.fun/bounty/diff-speed-01-run-20261126

## License

MIT — see [LICENSE](LICENSE).

<sub>Entered on [make.fun](https://make.fun/?ref=mee18qb6&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
