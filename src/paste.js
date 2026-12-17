// Paste a list: turn lines like "Anette 107" into rows, then work out which
// card each line belongs to by name. Used for voice hours, which come from a
// different bot than the CSV.

/** Comparable form of a name: case, accents, fancy Unicode letters, spaces and punctuation ignored. */
export function nameKey(s) {
  return String(s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

const HOURS = /^(?:h|hrs?|hours?)\.?$/i;
const MINUTES = /^(?:m|mins?|minutes?)\.?$/i;

// A value at the end of a line, after a separator: "— 88.5 hours", ": 212", " (107)",
// " 107h 30m", " 107:30", " 42 days".
const TAIL = new RegExp(
  String.raw`(?:^|[\s:=|,;–—(\[\-])\s*[(\[]?\s*(?:` +
    String.raw`(\d+)\s*h(?:ours?|rs?)?\.?\s*(\d{1,2})\s*m(?:in(?:ute)?s?)?\.?` + // 107h 30m
    String.raw`|(\d+):([0-5]\d)(?::[0-5]\d)?` + // 107:30
    String.raw`|(\d[\d,]*(?:\.\d+)?)\s*(\p{L}{1,8}\.?)?` + // 107, 88.5 hours, 42 days
    String.raw`)\s*[)\]]?\s*$`,
  'iu',
);
// Or at the start: "107 Anette", "107h - Anette".
const HEAD = /^[([]?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:(h|hrs?|hours?|m|mins?|minutes?)\.?)?\s*[)\]]?[\s:=|,;–—-]+(.+)$/iu;

function toNumber(raw) {
  const s = String(raw);
  if (/^\d+,\d{1,2}$/.test(s)) return Number(s.replace(',', '.')); // 107,5
  return Number(s.replace(/,/g, '')); // 1,234
}

function cleanName(s) {
  return String(s)
    .replace(/^[\s"'“”‘’@]+|[\s"'“”‘’:=|,;–—-]+$/gu, '')
    .trim();
}

/**
 * One line → { name, num, suffix, converted } or null. `num` is in hours when
 * the line gave hours or minutes; `suffix` keeps any other unit ("days").
 */
export function parseLine(line) {
  // List markers and ranks: "- ", "• ", "1. ", "1) ", "#1 ".
  const s = String(line)
    .trim()
    .replace(/^(?:[-•*·▪>]+\s*|#\s*\d+[.):]?\s+|\d+[.)]\s+)/u, '')
    .trim();
  if (!s) return null;

  const t = s.match(TAIL);
  const tailName = t ? cleanName(s.slice(0, t.index)) : '';
  if (tailName) {
    const name = tailName;
    if (t[1]) return { name, num: Number(t[1]) + Number(t[2]) / 60, suffix: '', converted: true };
    if (t[3]) return { name, num: Number(t[3]) + Number(t[4]) / 60, suffix: '', converted: true };
    const num = toNumber(t[5]);
    const unit = t[6] || '';
    if (!unit || HOURS.test(unit)) return { name, num, suffix: '', converted: false };
    if (MINUTES.test(unit)) return { name, num: num / 60, suffix: '', converted: true };
    return { name, num, suffix: ` ${unit.replace(/\.$/, '')}`, converted: false };
  }

  const h = s.match(HEAD);
  if (h) {
    const name = cleanName(h[3]);
    if (!name) return null;
    const minutes = h[2] && MINUTES.test(h[2]);
    const num = toNumber(h[1]);
    return { name, num: minutes ? num / 60 : num, suffix: '', converted: !!minutes };
  }
  return null;
}

/** Every line with a name and a number. Lines without both (headers, blanks) are counted, not returned. */
export function parseList(text) {
  const rows = [];
  let skipped = 0;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = parseLine(line);
    if (row && Number.isFinite(row.num)) rows.push(row);
    else skipped++;
  }
  return { rows, skipped };
}

/** The value written to the card. */
export function valueText(row, round) {
  const n = round ? Math.round(row.num) : row.converted ? Math.round(row.num * 10) / 10 : row.num;
  return `${n}${row.suffix}`;
}

/** Edits between two strings, where swapping two neighbouring letters counts as one ("sprial" vs "spiral"). */
function editDistance(a, b) {
  const A = Array.from(a), B = Array.from(b);
  let before = [];
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
    }
    before = prev;
    prev = cur;
  }
  return prev[B.length];
}

/** How alike two name keys are, 0–1. 1 means the same name. */
export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  // "anette99" vs "anette"
  const da = a.replace(/\p{N}+/gu, ''), db = b.replace(/\p{N}+/gu, '');
  if (da.length >= 3 && da === db) return 0.95;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const ratio = short.length / long.length;
  // "anette" vs "anettexo"
  if (short.length >= 3 && long.startsWith(short)) return 0.85 + 0.1 * ratio;
  if (short.length >= 4 && long.includes(short)) return 0.78 + 0.1 * ratio;
  // Typos: "anete" vs "anette"
  return 1 - editDistance(a, b) / Math.max(Array.from(a).length, Array.from(b).length);
}

export const MATCH_THRESHOLD = 0.72;

/**
 * Pair each row with at most one member, best matches first, so two lines never
 * land on the same card. → [{ memberId, score }] in row order (memberId null = no match).
 */
export function matchRows(rows, members) {
  const keys = members.map((m) => nameKey(m.name));
  const pairs = [];
  rows.forEach((r, i) => {
    const k = nameKey(r.name);
    keys.forEach((mk, j) => {
      const score = similarity(k, mk);
      if (score >= MATCH_THRESHOLD) pairs.push({ i, j, score });
    });
  });
  pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
  const out = rows.map(() => ({ memberId: null, score: 0 }));
  const rowDone = new Set(), memberDone = new Set();
  for (const p of pairs) {
    if (rowDone.has(p.i) || memberDone.has(p.j)) continue;
    rowDone.add(p.i);
    memberDone.add(p.j);
    out[p.i] = { memberId: members[p.j].id, score: p.score };
  }
  return out;
}
