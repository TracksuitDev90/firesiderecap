// Data files: the stats exports (Statbot, an XP bot, a spreadsheet) that cards
// fill themselves from. They're loaded once and kept in the project.
//
// A *source* is one table: `headers`, `rows` (arrays of strings) and a `map`
// that says where each column goes:
//   'name'    the name on the card (also used to match)
//   'alias'   another name to match on (username, nickname…)
//   'accent'  a hex colour          'avatar'  a photo URL
//   <field id>  a card field        ''        skipped
//
// A *person* is everyone's rows across all sources, joined by name/alias.
// Cards link to a person by `member.dataKey`. Filling remembers what it put in
// (`member.dataFilled`), so values nobody has edited keep following the data
// (a new file, a different person) while values typed on the card are kept.

import { parseCsv } from './csv.js';
import { readXlsx, formatNumber } from './xlsx.js';
import { isImageValue } from './assets.js';

const uid = () => Math.random().toString(36).slice(2, 10);

export const ROLES = ['name', 'alias', 'accent', 'avatar'];

export function emptyData() {
  return { sources: [], autoFill: true, memory: {} };
}

export function normalizeData(d) {
  const out = emptyData();
  if (!d || typeof d !== 'object') return out;
  out.autoFill = d.autoFill !== false;
  if (d.memory && typeof d.memory === 'object') out.memory = { ...d.memory };
  if (Array.isArray(d.sources)) {
    out.sources = d.sources
      .filter((s) => s && Array.isArray(s.headers) && Array.isArray(s.rows))
      .map((s) => ({
        id: s.id || uid(),
        fileName: String(s.fileName || 'data'),
        loadedAt: s.loadedAt || null,
        headers: s.headers.map((h) => String(h ?? '')),
        rows: s.rows.filter(Array.isArray).map((r) => r.map((v) => String(v ?? ''))),
        map: s.headers.map((_, i) => (typeof s.map?.[i] === 'string' ? s.map[i] : '')),
      }));
  }
  return out;
}

// ------------------------------------------------------------ matching --

/** Matching key for a name: case, accents, spaces and punctuation don't count. */
export function normKey(s) {
  const t = String(s ?? '').trim();
  const k = t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return k || t.toLowerCase();
}

export const normHeader = (s) =>
  String(s ?? '').trim().toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ');

/** "statbot-2026-12-05 (1).csv" → "statbot": the same export, whatever the day. */
export const fileKey = (name) =>
  String(name || '').toLowerCase().replace(/\.(csv|tsv|txt|xlsx|xlsm|json)\b/g, '').replace(/[^a-z]+/g, '');

/**
 * Remember where columns went. Per file (so re-uploading an export maps it the
 * same way) and per header (so a new file with familiar headers maps too).
 * Which column is *the* name is only remembered per file: "username" is the
 * name in one bot's export and just an alias in another's.
 */
export function rememberMap(memory, src) {
  const fk = fileKey(src.fileName);
  src.headers.forEach((h, i) => {
    const k = normHeader(h);
    if (!k) return;
    const t = src.map[i] || 'skip';
    memory[`${fk}::${k}`] = t;
    if (t !== 'name' && t !== 'alias') memory[k] = t;
  });
}

// Most card-like first: the display name is what goes on the card.
const NAME_HEADERS = [
  'display name', 'displayname', 'server nickname', 'nickname', 'nick', 'name', 'member', 'member name',
  'global name', 'username', 'user name', 'user', 'discord', 'discord name', 'discord username', 'handle', 'tag',
];
const ACCENT_HEADERS = ['accent', 'color', 'colour', 'accent color', 'accent colour', 'hex', 'card color', 'card colour'];
const AVATAR_HEADERS = [
  'avatar', 'avatar url', 'pfp', 'pfp url', 'photo', 'photo url', 'image', 'image url', 'picture',
  'profile picture', 'avatar link', 'icon',
];
const SKIP_HEADERS = ['#', 'no', 'index', 'row', 'user id', 'userid', 'member id', 'discord id', 'id'];

const SYN = {
  msg: 'message', msgs: 'message', messages: 'message', vc: 'voice', lvl: 'level', hrs: 'hour', hr: 'hour',
  hours: 'hour', mins: 'minute', min: 'minute', minutes: 'minute', emote: 'emoji', emotes: 'emoji', emojis: 'emoji',
  fav: 'favorite', favourite: 'favorite', favorites: 'favorite', mentions: 'mention', mentioned: 'mention',
};
const STOP = new Set(['the', 'your', 'you', 'this', 'year', 'of', 'in', 'a', 'an', 'total', 'count', 'number', 'num',
  'were', 'was', 'is', 'my', 'per', 'all', 'time', 'ever', 'and', 'to', 'stat']);

function tokens(s) {
  return new Set(
    normHeader(s)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .map((t) => SYN[t] || (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t))
      .filter((t) => !STOP.has(t)),
  );
}

/**
 * How alike a column header and a field label are, 0..1. Shared words count;
 * the label's last word counts a little extra, since that's what it's about
 * ("rank" fits "Level rank" better than "level" does).
 */
export function similarity(header, label) {
  if (normHeader(header) === normHeader(label)) return 1;
  const A = tokens(header), B = tokens(label);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  if (!inter) return 0;
  const head = [...B].pop();
  return Math.min(0.99, inter / (A.size + B.size - inter) + (A.has(head) ? 0.05 : 0));
}

function columnValues(src, i, limit = 200) {
  const out = [];
  for (const r of src.rows) {
    const v = String(r[i] ?? '').trim();
    if (v) out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

export const sampleValue = (src, i) => columnValues(src, i, 1)[0] || '';

/** The field type each column would make if it became a new field. */
export const columnTypes = (src) => src.headers.map((_, i) => inferType(columnValues(src, i)));

const isCustomEmoji = (v) => /^<a?:\w+:\d+>$/.test(v);
const isEmojiLike = (v) => isImageValue(v) || isCustomEmoji(v) || (/^\p{Extended_Pictographic}/u.test(v) && Array.from(v).length <= 8);

/** What type of field a column would make, judging by its values. */
export function inferType(values) {
  const v = values.slice(0, 60);
  if (!v.length) return 'stat';
  if (v.filter(isEmojiLike).length >= v.length * 0.6) return 'emoji';
  if (v.filter((x) => /[,;\n]/.test(x) && /\(\s*\d[\d,.]*\s*\)/.test(x)).length >= v.length * 0.5) return 'list';
  const avg = v.reduce((a, x) => a + x.length, 0) / v.length;
  const wordy = v.filter((x) => /\s/.test(x) && /\p{L}{3,}/u.test(x)).length;
  if (avg > 24 && wordy >= v.length * 0.6) return 'quote';
  return 'stat';
}

const looksLikeId = (h, values) =>
  SKIP_HEADERS.includes(h) || /\b(id|uuid|snowflake|discriminator)$/.test(h)
  || (values.length > 0 && values.every((v) => /^\d{15,21}$/.test(v)));

/**
 * Guess where each column goes. Order: what this project remembered from
 * earlier files, then names/colour/photo by header, then fields by label
 * similarity; anything left over becomes a new field (IDs are skipped).
 */
export function guessMap(src, project) {
  const fields = project.fields;
  const memory = project.data?.memory || {};
  const fk = fileKey(src.fileName);
  const H = src.headers.map(normHeader);
  const map = H.map(() => null);
  const valid = (t) => ROLES.includes(t) || fields.some((f) => f.id === t);
  // Headers often carry a prefix ("user username", "stats messages" from JSON).
  const is = (h, list) => list.some((w) => h === w || h.endsWith(` ${w}`));

  H.forEach((h, i) => {
    const own = memory[`${fk}::${h}`];
    const t = own !== undefined ? own : memory[h] === 'name' || memory[h] === 'alias' ? undefined : memory[h];
    if (t === 'skip') map[i] = '';
    else if (t && valid(t)) map[i] = t;
  });
  // One name column per file; any other name-ish column becomes an alias.
  if (map.filter((t) => t === 'name').length > 1) {
    let seen = false;
    map.forEach((t, i) => { if (t === 'name') { if (seen) map[i] = 'alias'; seen = true; } });
  }
  if (!map.includes('name')) {
    let best = -1;
    for (const want of NAME_HEADERS) {
      best = H.findIndex((h, i) => map[i] === null && h === want);
      if (best < 0) best = H.findIndex((h, i) => map[i] === null && h.endsWith(` ${want}`));
      if (best >= 0) break;
    }
    if (best < 0) {
      // No obvious header: the first column of mostly non-numeric text.
      best = H.findIndex((_, i) => {
        if (map[i] !== null) return false;
        const vs = columnValues(src, i, 50);
        return vs.length && vs.filter((v) => /\p{L}/u.test(v) && !isEmojiLike(v)).length >= vs.length * 0.8;
      });
    }
    if (best >= 0) map[best] = 'name';
  }
  H.forEach((h, i) => {
    if (map[i] !== null) return;
    if (is(h, NAME_HEADERS)) map[i] = 'alias';
    else if (is(h, ACCENT_HEADERS)) map[i] = 'accent';
    else if (is(h, AVATAR_HEADERS)) map[i] = 'avatar';
  });

  const taken = new Set(map.filter((t) => t && !ROLES.includes(t)));
  const pairs = [];
  H.forEach((h, i) => {
    if (map[i] !== null || looksLikeId(h, columnValues(src, i, 30))) return;
    for (const f of fields) {
      if (taken.has(f.id)) continue;
      const s = similarity(src.headers[i], f.label);
      if (s >= 0.5) pairs.push([s, i, f.id]);
    }
  });
  pairs.sort((a, b) => b[0] - a[0]);
  for (const [, i, id] of pairs) {
    if (map[i] !== null || taken.has(id)) continue;
    map[i] = id;
    taken.add(id);
  }

  src.newTypes = H.map((_, i) => inferType(columnValues(src, i)));
  src.map = H.map((h, i) => {
    if (map[i] !== null) return map[i];
    const vals = columnValues(src, i, 30);
    return !vals.length || looksLikeId(h, vals) ? '' : `new:${src.newTypes[i]}`;
  });
  return src;
}

// ------------------------------------------------------------- reading --

const cell = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return formatNumber(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (Array.isArray(v)) return v.map(cell).filter(Boolean).join(', ');
  if (typeof v === 'object') return '';
  return String(v);
};

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix} ${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = cell(v);
  }
  return out;
}

/** Turn JSON stats into a table: an array of objects, {name: {...}}, or a wrapper around either. */
export function jsonToTable(obj) {
  let v = obj;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const arrKey = Object.keys(v).find((k) => Array.isArray(v[k]) && v[k].length && v[k][0] && typeof v[k][0] === 'object');
    if (arrKey) v = v[arrKey];
    else {
      const entries = Object.entries(v).filter(([, x]) => x && typeof x === 'object' && !Array.isArray(x));
      if (entries.length) v = entries.map(([name, x]) => ({ name, ...x }));
    }
  }
  if (!Array.isArray(v) || !v.length) throw new Error('couldn’t find a list of people in it');
  if (Array.isArray(v[0])) return v.map((r) => (Array.isArray(r) ? r.map(cell) : []));
  const flat = v.filter((x) => x && typeof x === 'object').map((x) => flatten(x));
  const paths = [...new Set(flat.flatMap((x) => Object.keys(x)))];
  // {stats: {messages}} → "messages", unless two paths end the same way.
  const leaf = (k) => k.split(' ').pop();
  const clash = new Set(paths.map(leaf).filter((l, i, all) => all.indexOf(l) !== i));
  const headers = paths.map((k) => (clash.has(leaf(k)) ? k : leaf(k)));
  return [headers, ...flat.map((x) => paths.map((k) => x[k] ?? ''))];
}

export const isProjectFile = (obj) =>
  !!obj && typeof obj === 'object' && Array.isArray(obj.members) && Array.isArray(obj.fields) && !!obj.style;

/**
 * Read a dropped/picked file. → { project } for a saved project file, or
 * { tables: [{ name, rows }] } for data (one per sheet in a workbook).
 */
export async function readDataFile(file) {
  const name = file.name || 'data';
  if (/\.(xlsx|xlsm)$/i.test(name) || /spreadsheetml/.test(file.type)) {
    const sheets = await readXlsx(await file.arrayBuffer());
    if (!sheets.length) throw new Error('the workbook is empty');
    return { tables: sheets.map((s) => ({ name: sheets.length > 1 ? `${name} · ${s.name}` : name, rows: s.rows })) };
  }
  if (/\.(xls|numbers|ods)$/i.test(name)) {
    throw new Error('save it as .xlsx or .csv first');
  }
  const text = await file.text();
  if (/\.json$/i.test(name) || file.type === 'application/json' || /^\s*[[{]/.test(text)) {
    let obj;
    try { obj = JSON.parse(text); } catch { throw new Error('it isn’t valid JSON'); }
    if (isProjectFile(obj)) return { project: obj };
    return { tables: [{ name, rows: jsonToTable(obj) }] };
  }
  return { tables: [{ name, rows: parseCsv(text) }] };
}

const colLetter = (i) => (i >= 26 ? colLetter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** A table (header row somewhere near the top) → a source with a guessed map. */
export function tableToSource(name, table, project) {
  const filled = (r) => r.filter((v) => String(v ?? '').trim()).length;
  const top = table.slice(0, 30);
  const widest = Math.max(0, ...top.map(filled));
  // Skip title rows ("Fireside stats 2026" alone in A1) above the real header.
  let h = top.findIndex((r) => filled(r) >= Math.max(1, Math.ceil(widest * 0.6)));
  if (h < 0) h = 0;
  const width = Math.max(0, ...table.map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => String(table[h]?.[i] ?? '').trim());
  let rows = table.slice(h + 1).map((r) => headers.map((_, i) => String(r[i] ?? '').trim())).filter((r) => r.some(Boolean));
  // Drop columns with neither a header nor any values.
  const keep = headers.map((hd, i) => !!hd || rows.some((r) => r[i]));
  rows = rows.map((r) => r.filter((_, i) => keep[i]));
  const src = {
    id: uid(),
    fileName: name,
    loadedAt: new Date().toISOString(),
    headers: headers.map((hd, i) => hd || `Column ${colLetter(i)}`).filter((_, i) => keep[i]),
    rows,
    map: [],
  };
  if (!src.headers.length || !src.rows.length) throw new Error('it has no rows of data under a header row');
  return guessMap(src, project);
}

// --------------------------------------------------------------- index --

/** Everyone in the data, joined across files by name and aliases. */
export function buildIndex(data) {
  const people = [];
  const byKey = new Map();
  for (const src of data?.sources || []) {
    const nameCol = src.map.indexOf('name');
    if (nameCol < 0) continue;
    const aliasCols = src.map.map((t, i) => (t === 'alias' ? i : -1)).filter((i) => i >= 0);
    for (const row of src.rows) {
      const name = String(row[nameCol] ?? '').trim();
      if (!name) continue;
      const keys = [...new Set([nameCol, ...aliasCols].map((i) => String(row[i] ?? '').trim()).filter(Boolean).map(normKey))];
      let person = keys.map((k) => byKey.get(k)).find(Boolean);
      if (!person) {
        person = { key: keys[0], name, keys: [], rows: [] };
        people.push(person);
      }
      person.rows.push({ src, row });
      for (const k of keys) {
        if (!person.keys.includes(k)) person.keys.push(k);
        if (!byKey.has(k)) byKey.set(k, person);
      }
    }
  }
  people.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { people, byKey };
}

function toHex(v) {
  let h = String(v).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(h) ? `#${h.toLowerCase()}` : '';
}

/** Discord's <:name:id> becomes its CDN image, so custom emoji from bot exports just work. */
function cleanValue(raw, field) {
  if (field.type === 'emoji') {
    const m = raw.match(/^<(a?):\w+:(\d+)>$/);
    if (m) return `https://cdn.discordapp.com/emojis/${m[2]}.${m[1] ? 'gif' : 'png'}`;
  }
  return raw;
}

/** A person's values for the current fields: { values: {fieldId: v}, accent, avatar }. Later files win. */
export function personValues(person, fields) {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const out = { values: {}, accent: '', avatar: '' };
  if (!person) return out;
  // When two files fill the same field, the one loaded most recently wins.
  const rows = [...person.rows].sort((a, b) => String(a.src.loadedAt || '').localeCompare(String(b.src.loadedAt || '')));
  for (const { src, row } of rows) {
    src.map.forEach((t, i) => {
      const raw = String(row[i] ?? '').trim();
      if (!raw || !t) return;
      if (t === 'accent') out.accent = toHex(raw) || out.accent;
      else if (t === 'avatar') { if (/^https?:\/\//i.test(raw)) out.avatar = raw; }
      else if (byId.has(t)) out.values[t] = cleanValue(raw, byId.get(t));
    });
  }
  return out;
}

/** Where a person's values come from, for the card's data box. */
export const personFiles = (person) => [...new Set((person?.rows || []).map((r) => r.src.fileName))];

/**
 * Put a person's values on a card.
 *  - values the data filled before and nobody edited follow the data
 *    (updated, or removed when this person doesn't have them);
 *  - empty fields are filled;
 *  - values typed on the card are kept, unless `overwrite`.
 * The accent follows the data unless it was picked by hand. Returns
 * { changed, avatar } – the avatar URL is loaded by the caller.
 */
export function applyPerson(member, person, fields, { overwrite = false } = {}) {
  const pv = personValues(person, fields);
  const prev = member.dataFilled || {};
  const next = {};
  const live = new Set(fields.map((f) => f.id));
  let changed = false;
  const set = (id, v) => {
    if (String(member.values[id] ?? '') !== v) { member.values[id] = v; changed = true; }
    next[id] = v;
  };
  for (const id of new Set([...Object.keys(prev), ...Object.keys(pv.values)])) {
    if (!live.has(id)) continue;
    const cur = String(member.values[id] ?? '');
    const dv = pv.values[id];
    const had = Object.prototype.hasOwnProperty.call(prev, id);
    const untouched = had && cur === prev[id];
    if (dv !== undefined && (overwrite || untouched || (!had && !cur.trim()))) set(id, dv);
    else if (dv !== undefined && !had) next[id] = dv; // they typed their own value first: it counts as an edit
    else if (untouched) { delete member.values[id]; changed = true; } // this person doesn't have it
    else if (had) next[id] = prev[id]; // edited on the card: leave it, and remember it was edited
  }
  member.dataFilled = next;
  if (pv.accent && (overwrite || !member.accentSet) && member.accent !== pv.accent) {
    member.accent = pv.accent;
    changed = true;
  }
  return { changed, avatar: pv.avatar };
}

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Closest names for "did you mean". */
export function suggestPeople(name, people, limit = 3) {
  const k = normKey(name);
  if (k.length < 2) return [];
  const scored = [];
  for (const p of people) {
    let best = 0;
    for (const pk of p.keys) {
      let s = 0;
      if (pk.startsWith(k) || k.startsWith(pk)) s = 3;
      else if (pk.includes(k) || k.includes(pk)) s = 2;
      else if (editDistance(pk, k, Math.max(1, Math.floor(k.length / 4))) <= Math.max(1, Math.floor(k.length / 4))) s = 1;
      best = Math.max(best, s ? s - Math.abs(pk.length - k.length) / 100 : 0);
    }
    if (best > 0) scored.push([best, p]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, p]) => p);
}
