// Fast drop-in for makefun-diff 1.0.0: returns exactly its patch for every
// { old, new }, but without its per-step object allocation.
//
// The rule, in brief: cut each text after every "\n" (a "\r" stays part of its
// line; a last line without "\n" is a line too); keep the common prefix of
// lines, then the common suffix of what is left; between them run Myers's
// greedy search, taking the deletion when a deletion and an insertion reach
// the same point, never stepping past either text's end, and following every
// run of equal lines as far as it goes; the first path to reach both ends is
// the script. The patch is the header line, then hunks of at most 3 kept
// lines of context, runs at most 6 kept lines apart sharing a hunk, deletions
// listed before insertions, and a line with no trailing newline written with
// one and followed by "%".
//
// Speed comes from three changes of representation, not from a different
// answer: distinct lines are interned to small integers once per case, the
// search runs on those integers with one flat Int32Array holding every
// diagonal's furthest reach (no object per path, no linked history — the
// script is recovered afterwards by walking the stored reaches back), and the
// patch is assembled from small pieces joined once at the end.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

// Op codes for the runs the search recovers, in the order the patch needs.
const KEEP = 0;
const DEL = 1;
const INS = 2;

/**
 * Split a text into its lines' contents. Returns [parts, count] where parts
 * is text.split('\n') and count is the number of lines: every part but the
 * last is a line with a newline, and the last part is a line too unless it
 * is empty (an empty text has no lines; a text ending in "\n" has no extra
 * line after it). Line i has a trailing newline exactly when i is not the
 * last part, so two lines are equal exactly when their contents are equal
 * and their newline-ness matches — and newline-ness matches by position
 * from the end, which is what the prefix/suffix scans below rely on.
 */
function splitLines(text) {
  const parts = text.split('\n');
  const count = parts[parts.length - 1] === '' ? parts.length - 1 : parts.length;
  return [parts, count];
}

/**
 * The edit script between the interned middle slices a[0..n) and b[0..m),
 * as runs of [op, count] in order. The forward pass stores, for every edit
 * count d and diagonal k, the furthest old-lines-consumed reach after the
 * snake, in one flat buffer where row d starts at d*d and holds 2d+1
 * entries (index k+d). A stored value is the reach plus one, so 0 marks a
 * diagonal no path reached and the buffer never needs a fill pass. The
 * backward pass replays the same choice the forward pass made — the
 * deletion when both candidates reach the same point — and pins each snake
 * to the reach its predecessor recorded, so a snake never swallows the
 * edit before it. Both slices carry a trailing sentinel id (-1 and -2,
 * never equal to a real id or to each other), so the snake loop needs no
 * bounds checks: it stops exactly where either slice ends.
 */
function myersRuns(a, n, b, m) {
  // One flat buffer for all rows; rows 0..d need (d+1)^2 entries in total.
  let cap = 1 << 20;
  let v = new Int32Array(cap);
  const ensure = (need) => {
    if (need <= cap) return;
    let next = cap;
    while (next < need) next *= 2;
    const grown = new Int32Array(next);
    grown.set(v.subarray(0, cap));
    v = grown;
    cap = next;
  };

  // d = 0: the snake from the start of both slices.
  let x = 0;
  while (a[x] === b[x]) x++;
  v[0] = x + 1;
  if (x >= n && x >= m) return x > 0 ? [[KEEP, x]] : [];
  let D = -1;
  let kEnd = 0;
  outer: for (let d = 1; d <= n + m; d++) {
    ensure((d + 1) * (d + 1));
    const row = d * d;
    const prev = (d - 1) * (d - 1);
    // Walk the diagonals with running indexes: up (k-1), down (k+1) and
    // the write slot all advance by two as k does.
    let ui = prev - 2;
    let di = prev;
    let wi = row;
    for (let k = -d; k <= d; k += 2, ui += 2, di += 2, wi += 2) {
      const up = k > -d ? v[ui] : 0; // deletion's path, reach + 1
      const down = k < d ? v[di] : 0; // insertion's path, reach + 1
      // A deletion is a candidate when its path exists and an old line is
      // left to delete (reach < n, i.e. stored value <= n); an insertion
      // when its path exists and a new line is left to insert. The
      // deletion wins every tie.
      const delX = up > 0 && up <= n ? up : -1;
      const insX = down > 0 && down - k - 2 < m ? down - 1 : -1;
      let nx;
      if (delX >= 0 && (insX < 0 || delX >= insX)) nx = delX;
      else if (insX >= 0) nx = insX;
      else {
        v[wi] = 0;
        continue;
      }
      let ny = nx - k;
      while (a[nx] === b[ny]) {
        nx++;
        ny++;
      }
      v[wi] = nx + 1;
      if (nx >= n && ny >= m) {
        D = d;
        kEnd = k;
        break outer;
      }
    }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk back from (D, kEnd), emitting runs in reverse.
  const rev = [];
  const pushRev = (op, count) => {
    if (count <= 0) return;
    const last = rev[rev.length - 1];
    if (last !== undefined && last[0] === op) last[1] += count;
    else rev.push([op, count]);
  };
  let k = kEnd;
  let cx = v[D * D + k + D] - 1;
  let cy = cx - k;
  for (let d = D; d >= 1; d--) {
    const prev = (d - 1) * (d - 1);
    const up = k > -d ? v[prev + (k - 1) + (d - 1)] : 0;
    const down = k < d ? v[prev + (k + 1) + (d - 1)] : 0;
    const delX = up > 0 && up <= n ? up : -1;
    const insX = down > 0 && down - k - 2 < m ? down - 1 : -1;
    const byDel = delX >= 0 && (insX < 0 || delX >= insX);
    const pk = byDel ? k - 1 : k + 1;
    const px = v[prev + pk + (d - 1)] - 1;
    const py = px - pk;
    // The snake after this edit: from just past the edit to (cx, cy).
    const sx = px + (byDel ? 1 : 0);
    const sy = py + (byDel ? 0 : 1);
    pushRev(KEEP, cx - sx);
    pushRev(byDel ? DEL : INS, 1);
    cx = px;
    cy = py;
    k = pk;
  }
  pushRev(KEEP, cx); // the d = 0 snake, back to the start of both slices
  rev.reverse();
  return rev;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const [ap, n] = splitLines(input.old);
  const [bp, m] = splitLines(input.new);

  // Common prefix, then common suffix of what is left. Two lines are equal
  // exactly when their contents match and their newline-ness matches: line
  // i of a text has a newline exactly when i is not its last part, so the
  // prefix scan compares that too (a bare last line "x" is not the line
  // "x\n"), and the suffix scan does the same for the lines it meets — the
  // two sides sit the same distance from their texts' ends, so for every
  // step past the first both have newlines, and only the first step can
  // pair a bare line with a newline-terminated one.
  let prefix = 0;
  while (
    prefix < n &&
    prefix < m &&
    ap[prefix] === bp[prefix] &&
    prefix < ap.length - 1 === (prefix < bp.length - 1)
  ) {
    prefix++;
  }
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix) {
    const ai = n - 1 - suffix;
    const bi = m - 1 - suffix;
    if (ap[ai] !== bp[bi]) break;
    if (ai < ap.length - 1 !== (bi < bp.length - 1)) break;
    suffix++;
  }

  const nMid = n - prefix - suffix;
  const mMid = m - prefix - suffix;

  // The middle's runs: no search when one side is empty, or both are.
  let midRuns;
  if (nMid === 0 && mMid === 0) midRuns = [];
  else if (nMid === 0) midRuns = [[INS, mMid]];
  else if (mMid === 0) midRuns = [[DEL, nMid]];
  else {
    // Intern the middle's distinct lines to integers, one map for both
    // sides so equal lines share an id. A text's last line, when it is bare
    // (no "\n") and still in the middle, gets a fresh id of its own: its
    // content alone would collide with the same content followed by "\n".
    const ids = new Map();
    let nextId = 0;
    const intern = (parts, lo, hi, lastBareAt, sentinel) => {
      const out = new Int32Array(hi - lo + 1);
      for (let i = lo; i < hi; i++) {
        if (i === lastBareAt) {
          out[i - lo] = nextId++;
          continue;
        }
        const s = parts[i];
        let id = ids.get(s);
        if (id === undefined) {
          id = nextId++;
          ids.set(s, id);
        }
        out[i - lo] = id;
      }
      out[hi - lo] = sentinel;
      return out;
    };
    const aMid = intern(ap, prefix, n - suffix, suffix === 0 && ap[ap.length - 1] !== '' ? n - 1 : -1, -1);
    const bMid = intern(bp, prefix, m - suffix, suffix === 0 && bp[bp.length - 1] !== '' ? m - 1 : -1, -2);
    midRuns = myersRuns(aMid, nMid, bMid, mMid);
  }

  // The full run list: prefix keeps, middle runs, suffix keeps.
  const runs = [];
  const pushRun = (op, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === op) last[1] += count;
    else runs.push([op, count]);
  };
  pushRun(KEEP, prefix);
  for (const [op, count] of midRuns) pushRun(op, count);
  pushRun(KEEP, suffix);

  // Change runs: each a stretch of deletions and insertions between kept
  // lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [op, count] of runs) {
    if (op === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (op === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // Hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  // The patch, as pieces joined once: a kept line is "=" plus its content
  // and newline, a deleted one "-", an inserted one "+"; a bare last line
  // is written with a newline and followed by "%".
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    const emit = (mark, parts, i) => {
      out.push(mark, parts[i], '\n');
      if (i === parts.length - 1 && parts[parts.length - 1] !== '') out.push('%\n');
    };
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) emit('=', ap, at);
      for (let i = 0; i < c.dels; i++) emit('-', ap, c.o + i);
      for (let i = 0; i < c.ins; i++) emit('+', bp, c.p + i);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) emit('=', ap, at);
  }
  return out.join('');
}
