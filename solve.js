// v2 candidate: same Myers greedy search as v1 (byte-identical output by
// construction), with compact rows: row d holds d+1 entries indexed by
// j = (k+d)/2 instead of 2d+1 entries indexed by k+d, and no fill(-1) —
// every entry is written exactly once (a computed x, or -1 when neither
// predecessor can move). Same tie-break, same snakes, same backtrack rule.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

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

// Same greedy Myers as v1, compact rows. rows[d] has d+1 entries; entry j
// is the furthest x on diagonal k = 2j - d. -1 where no path of d edits
// reaches that diagonal.
function editRuns(a, a0, a1, b, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0) return m === 0 ? [] : [INSERT, m];
  if (m === 0) return [DELETE, n];
  a = a.subarray(a0, a1);
  b = b.subarray(b0, b1);

  const rows = [];
  let row = new Int32Array(1);
  let x = 0;
  while (x < n && a[x] === b[x]) x++;
  row[0] = x;
  rows.push(row);
  if (x >= n && x >= m) return [KEEP, x];

  let d = 0;
  outer: for (d = 1; d <= n + m; d++) {
    const prev = rows[d - 1];
    row = new Int32Array(d + 1);
    // k = -d (j = 0): insertion only, from prev diagonal k+1 at index 0.
    let k = -d;
    let pxIns = prev[0];
    if (pxIns >= 0 && pxIns - (k + 1) < m) {
      let nx = pxIns;
      let ny = nx - k;
      while (nx < n && a[nx] === b[ny]) { nx++; ny++; }
      row[0] = nx;
      if (nx >= n && ny >= m) break outer;
    } else {
      row[0] = -1;
    }
    // Interior diagonals k = -d+2 .. d-2, j = 1 .. d-1.
    // Deletion from prev[j-1], insertion from prev[j].
    for (k = -d + 2; k <= d - 2; k += 2) {
      const j = (k + d) >> 1;
      const pxDel = prev[j - 1];
      const canDel = pxDel >= 0 && pxDel < n;
      const pxIns2 = prev[j];
      const canIns = pxIns2 >= 0 && pxIns2 - (k + 1) < m;
      if (!canDel && !canIns) { row[j] = -1; continue; }
      let nx;
      if (canDel && (!canIns || pxDel + 1 >= pxIns2)) nx = pxDel + 1;
      else nx = pxIns2;
      let ny = nx - k;
      while (nx < n && a[nx] === b[ny]) { nx++; ny++; }
      row[j] = nx;
      if (nx >= n && ny >= m) break outer;
    }
    // k = d (j = d): deletion only, from prev[d-1].
    k = d;
    const pxDel = prev[d - 1];
    if (pxDel >= 0 && pxDel < n) {
      let nx = pxDel + 1;
      let ny = nx - k;
      while (nx < n && a[nx] === b[ny]) { nx++; ny++; }
      row[d] = nx;
      if (nx >= n && ny >= m) break outer;
    } else {
      row[d] = -1;
    }
    rows.push(row);
  }

  // Backtrack with compact indexing. At depth `depth`, diagonal k, the
  // deletion predecessor is prev[(k+depth-2)/2] and the insertion
  // predecessor prev[(k+depth)/2] (both -1 when the index is out of range).
  const rev = [];
  let cx = n;
  let cy = m;
  for (let depth = d; depth >= 1; depth--) {
    const k = cx - cy;
    const prev = rows[depth - 1];
    const di = (k + depth - 2) >> 1;
    const pxDel = di >= 0 && di < prev.length ? prev[di] : -1;
    const canDel = pxDel >= 0 && pxDel < n;
    const ii = (k + depth) >> 1;
    const pxIns = ii >= 0 && ii < prev.length ? prev[ii] : -1;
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
    for (let i = cx - qx; i > 0; i--) rev.push(KEEP);
    rev.push(op);
    cx = op === DELETE ? qx - 1 : qx;
    cy = op === DELETE ? qy : qy - 1;
  }
  for (let i = cx; i > 0; i--) rev.push(KEEP);

  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const op = rev[i];
    if (runs.length > 0 && runs[runs.length - 2] === op) runs[runs.length - 1]++;
    else runs.push(op, 1);
  }
  return runs;
}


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

  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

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

  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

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
      for (; at < c.o; at++) { const L = aLines[at]; out.push(L.endsWith('\n') ? '=' + L : '=' + L + '\n%\n'); }
      for (let i = 0; i < c.dels; i++) { const L = aLines[c.o + i]; out.push(L.endsWith('\n') ? '-' + L : '-' + L + '\n%\n'); }
      for (let i = 0; i < c.ins; i++) { const L = bLines[c.p + i]; out.push(L.endsWith('\n') ? '+' + L : '+' + L + '\n%\n'); }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) { const L = aLines[at]; out.push(L.endsWith('\n') ? '=' + L : '=' + L + '\n%\n'); }
  }
  return out.join('');
}
