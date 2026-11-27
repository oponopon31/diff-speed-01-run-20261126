// A faster drop-in for make.fun's makefun-diff 1.0.0.
//
// run(input) returns, for every input { old, new }, byte for byte the patch
// makefun-diff 1.0.0 returns: same lines, same edit script, same hunks, same
// text. The speed comes from three changes to the reference's shape, none of
// which changes what it computes:
//
//   1. Lines are interned once per call: each distinct line string becomes a
//      small integer, so every comparison inside the search is an integer
//      comparison instead of a string comparison. The reference compares the
//      same pairs of long strings again and again on its snakes.
//   2. Myers's search runs on flat Int32Array rows with no allocation inside
//      the loop. The reference builds a path object (plus a linked list of
//      components) for every diagonal of every edit depth; this build keeps
//      one integer per diagonal per depth and nothing else.
//   3. The edit script is recovered by walking the stored rows backwards,
//      reading each step's predecessor straight out of the row below, instead
//      of carrying a history object along every path.
//
// The search itself follows the header rule of makefun-diff's index.js
// exactly: common prefix, then common suffix, then Myers's greedy search from
// the first lines, keeping on each diagonal the path furthest into the old
// text, taking the deletion when a deletion and an insertion reach the same
// point, never moving past either text's end, pruning no edge diagonal, and
// following every run of equal lines as far as it goes. The first path to
// reach both ends is the script, and the patch is built from it the same way.
//
// Pure: no clock, no randomness, no locale, nothing kept from one call to the
// next. Deterministic: two runs on the same input give byte-identical output.

/** The patch's first word, as makefun-diff writes it. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Internal op codes for one line of the edit script. */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * One text's lines: the string lines and, beside them, the integer code of
 * each line. A text is cut after every '\n' (the only separator; a '\r' is
 * part of its line), and a last line with no '\n' is a line too; the empty
 * text has no lines. Two lines share a code exactly when they are the same
 * code units, newline or its absence included, which is the reference's
 * equality: the code is twice the id of the line's text without its newline,
 * plus one when the line ends in '\n'. The map is per call: nothing is shared
 * between calls.
 */
function tokenize(text, ids) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = parts[last] === '' ? last : parts.length;
  const lines = new Array(count);
  const codes = new Int32Array(count);
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    lines[i] = line;
    let id = ids.get(parts[i]);
    if (id === undefined) {
      id = ids.size;
      ids.set(parts[i], id);
    }
    codes[i] = id * 2 + 1;
  }
  if (count > last) {
    const line = parts[last];
    lines[last] = line;
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    codes[last] = id * 2;
  }
  return { lines, codes };
}

/**
 * The edit script of a[a0..a1) into b[b0..b1) as a flat run list, in order:
 * [op, count, op, count, ...] with op one of KEEP, DELETE, INSERT. The
 * search is Myers's greedy one, the reference's rule: for d = 0, 1, 2, ...
 * edits and each diagonal k = x - y from -d to d in steps of 2, the furthest
 * point a path of d edits reaches on k is one old line past the furthest
 * (d-1)-point on diagonal k-1 (a deletion) or one new line past the furthest
 * (d-1)-point on diagonal k+1 (an insertion), whichever lies further into the
 * old text, and the deletion when both reach the same point; a move past the
 * end of either text is no candidate. From that point the path follows every
 * run of equal lines as far as it goes. The first path to reach both ends is
 * the script.
 *
 * Positions are line counts consumed (x old lines, y new lines), not the
 * reference's "last line consumed": x = oldPos + 1, y = x - k.
 */
function editRuns(a, a0, a1, b, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0) return m === 0 ? [] : [INSERT, m];
  if (m === 0) return [DELETE, n];

  // rows[d] is the furthest x reached on each diagonal k of depth d, stored
  // at index k + d; -1 where no path of d edits reaches that diagonal.
  const rows = [];
  let row = new Int32Array(1);
  // Depth 0: the snake from the first lines.
  let x = 0;
  while (x < n && a[a0 + x] === b[b0 + x]) x++;
  row[0] = x;
  rows.push(row);
  if (x >= n && x >= m) return [KEEP, x];

  let d = 0;
  outer: for (d = 1; d <= n + m; d++) {
    const prev = rows[d - 1];
    row = new Int32Array(2 * d + 1);
    row.fill(-1);
    // The two edge diagonals have one candidate each: k = -d takes only an
    // insertion (from diagonal -d + 1), k = d only a deletion (from d - 1).
    // Every interior diagonal has both, at prev[j - 2] and prev[j] for
    // j = k + d, so the interior loop does no index arithmetic at all.
    let k = -d;
    let j;
    let pxIns = prev[0];
    if (pxIns >= 0 && pxIns - (k + 1) < m) {
      let nx = pxIns;
      let ny = nx - k;
      while (nx < n && a[a0 + nx] === b[b0 + ny]) {
        nx++;
        ny++;
      }
      row[0] = nx;
      if (nx >= n && ny >= m) break outer;
    }
    for (k = -d + 2, j = 2; k <= d - 2; k += 2, j += 2) {
      const pxDel = prev[j - 2];
      const canDel = pxDel >= 0 && pxDel < n;
      const pxIns2 = prev[j];
      const canIns = pxIns2 >= 0 && pxIns2 - (k + 1) < m;
      if (!canDel && !canIns) continue;
      // The deletion's reach into the old text is pxDel + 1, the insertion's
      // is pxIns2; the deletion wins the tie, as the reference's rule says.
      let nx;
      if (canDel && (!canIns || pxDel + 1 >= pxIns2)) nx = pxDel + 1;
      else nx = pxIns2;
      let ny = nx - k;
      // The snake: every run of equal lines as far as it goes. One bounds
      // check is enough: a typed array read past its end is undefined, which
      // is never equal to a line code, so the snake stops there too.
      while (nx < n && a[a0 + nx] === b[b0 + ny]) {
        nx++;
        ny++;
      }
      row[j] = nx;
      if (nx >= n && ny >= m) break outer;
    }
    k = d;
    const pxDel = prev[2 * d - 2];
    if (pxDel >= 0 && pxDel < n) {
      let nx = pxDel + 1;
      let ny = nx - k;
      while (nx < n && a[a0 + nx] === b[b0 + ny]) {
        nx++;
        ny++;
      }
      row[2 * d] = nx;
      if (nx >= n && ny >= m) break outer;
    }
    rows.push(row);
  }

  // Walk the stored rows backwards from (n, m) at depth d. At each depth the
  // predecessor is read out of the row below with the same rule the forward
  // pass used, so the recovered script is the forward pass's own path: the
  // snake between the post-move point and the current point is keeps, then
  // one deletion or insertion takes the walk to the predecessor point.
  const rev = [];
  let cx = n;
  let cy = m;
  for (let depth = d; depth >= 1; depth--) {
    const k = cx - cy;
    const prev = rows[depth - 1];
    const pxDel = k - 1 + (depth - 1) >= 0 && k - 1 + (depth - 1) < prev.length ? prev[k - 1 + (depth - 1)] : -1;
    const canDel = pxDel >= 0 && pxDel < n;
    const pxIns = k + 1 + (depth - 1) >= 0 && k + 1 + (depth - 1) < prev.length ? prev[k + 1 + (depth - 1)] : -1;
    const canIns = pxIns >= 0 && pxIns - (k + 1) < m;
    let qx;
    let qy;
    let op;
    if (canDel && (!canIns || pxDel + 1 >= pxIns)) {
      qx = pxDel + 1;
      qy = qx - k;
      op = DELETE;
    } else {
      qx = pxIns;
      qy = qx - k;
      op = INSERT;
    }
    // The snake from the post-move point (qx, qy) to (cx, cy): keeps.
    for (let i = cx - qx; i > 0; i--) rev.push(KEEP);
    rev.push(op);
    cx = op === DELETE ? qx - 1 : qx;
    cy = op === DELETE ? qy : qy - 1;
  }
  // Depth 0's snake from the first lines to (cx, cy): keeps.
  for (let i = cx; i > 0; i--) rev.push(KEEP);

  // Reverse the walk into forward order, merging runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const op = rev[i];
    if (runs.length > 0 && runs[runs.length - 2] === op) runs[runs.length - 1]++;
    else runs.push(op, 1);
  }
  return runs;
}

/**
 * A line as the patch writes it: its op, the line, a newline, and '%' on a
 * line of its own when the line had none.
 */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input, faster. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const ids = new Map();
  const ta = tokenize(input.old, ids);
  const tb = tokenize(input.new, ids);
  const a = ta.codes;
  const b = tb.codes;
  const aLines = ta.lines;
  const bLines = tb.lines;
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  // The edit script's runs: the prefix kept, the middle searched, the
  // suffix kept. Runs are [op, count] pairs, in order.
  const runs = [];
  if (prefix > 0) runs.push(KEEP, prefix);
  const mid = editRuns(a, prefix, n - suffix, b, prefix, m - suffix);
  for (let i = 0; i < mid.length; i += 2) {
    if (runs.length > 0 && runs[runs.length - 2] === mid[i]) runs[runs.length - 1] += mid[i + 1];
    else runs.push(mid[i], mid[i + 1]);
  }
  if (suffix > 0) {
    if (runs.length > 0 && runs[runs.length - 2] === KEEP) runs[runs.length - 1] += suffix;
    else runs.push(KEEP, suffix);
  }

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const kind = runs[i];
    const count = runs[i + 1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  // The patch: the header line, then each hunk with its lines.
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
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}
