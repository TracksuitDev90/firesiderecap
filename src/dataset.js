// The imported spreadsheet: one entry per person, kept in the project so any
// card can be linked to any row, including people whose Discord name doesn't
// look like the name on their card.
//
// A dataset is { fileName, importedAt, sources, people }:
//   sources  which field each part of the spreadsheet fills: [{ fieldId, from }]
//   people   [{ key, name, user?, accent?, avatar?, values: { fieldId: text },
//              lists: { fieldId: [[name, count], …] } }]
// Ranked lists are kept as names + counts, so a name that belongs to a card can
// be shown as that card's name instead of a seasonal Discord display name.

import { labelKey, fieldForHeader } from './state.js';
import { nameKey, similarity, MATCH_THRESHOLD } from './paste.js';
import { customEmojiUrl } from './assets.js';

// Header names (compared with labelKey) for the columns that aren't stats.
const DISPLAY_COLS = ['display name', 'displayname', 'server nickname', 'nickname', 'nick', 'name', 'member',
  'member name', 'global name'];
const USER_COLS = ['username', 'user name', 'user', 'discord name', 'discord username', 'handle', 'tag'];
const ACCENT_COLS = ['accent', 'color', 'colour', 'accent color', 'accent colour'];
const AVATAR_COLS = ['avatar', 'avatar url', 'pfp', 'photo', 'image', 'profile picture'];

// "Most active during" is built from a month column and a day-of-the-week column.
const MONTH_COLS = ['most active month', 'busiest month', 'top month', 'active month', 'peak month', 'favorite month'];
const DAY_COLS = ['most active weekday', 'most active day', 'most active day of week', 'most active day of the week',
  'busiest weekday', 'busiest day', 'top weekday', 'top day', 'active weekday', 'peak weekday', 'peak day'];

// Numbered columns: "top_mentioned_1", "top_mentioned_1_count", "top_emoji_2"…
const NUMBERED = /^(.+?) (\d{1,2})(?: (count|messages|reactions|times|uses|score|exchanges))?$/;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];

/** "Mar" → "March"; anything else unchanged. */
function monthName(v) {
  const k = String(v).trim().toLowerCase().replace(/\.$/, '');
  return (k.length >= 3 && MONTHS.find((m) => m.toLowerCase().startsWith(k))) || v;
}

/** "Tuesday" → "Tuesdays", "Tue" → "Tuesdays"; anything else unchanged. */
function weekdays(v) {
  const s = String(v).trim();
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const k = s.toLowerCase().replace(/\.$/, '').replace(/s$/, '');
  const d = k.length >= 3 && days.find((x) => x.toLowerCase().startsWith(k));
  return d ? `${d}s` : s;
}

/** Tidy a cell: trims, and "107.0" (how some exports write whole numbers) becomes "107". */
export function cleanCell(v) {
  const s = String(v ?? '').trim();
  return /^-?\d+\.0+$/.test(s) ? s.replace(/\.0+$/, '') : s;
}

/** A name inside a ranked list can't contain the list's separators. */
const listName = (s) => String(s).replace(/\s*[,;\n]+\s*/g, ' ').trim();

/**
 * Work out where everything in the spreadsheet goes. Each field takes its first
 * match, in this order: a column with the field's own label; for Most active
 * during, a month column plus a weekday column; a column with another name for
 * the field ("vibe", "longest_streak_days"); numbered columns ("top_mentioned_1",
 * "_2", "_3" with their "_count"s). Each column is used once.
 */
export function planColumns(headerRow, fields) {
  const raw = headerRow.map((h) => String(h ?? '').trim());
  const keys = raw.map(labelKey);
  const used = new Set();
  const first = (list) => keys.findIndex((k, i) => k && !used.has(i) && list.includes(k));
  const take = (i) => { if (i >= 0) used.add(i); return i; };

  const display = take(first(DISPLAY_COLS));
  const user = take(first(USER_COLS));
  const name = display >= 0 ? display : user >= 0 ? user : take(0);
  const accent = take(first(ACCENT_COLS));
  const avatar = take(first(AVATAR_COLS));

  const groups = new Map(); // base → Map(n → { col, count })
  keys.forEach((k, i) => {
    const m = k.match(NUMBERED);
    if (!m) return;
    const [, base, n, count] = m;
    if (!groups.has(base)) groups.set(base, new Map());
    const item = groups.get(base).get(n) || { col: -1, count: -1 };
    item[count ? 'count' : 'col'] = i;
    groups.get(base).set(n, item);
  });

  const plan = [];
  const free = (i) => i >= 0 && !used.has(i);
  for (const f of fields) {
    const own = labelKey(f.label);
    let i = keys.findIndex((k, j) => k && !used.has(j) && k === own);
    if (i >= 0) {
      plan.push({ field: f, kind: 'col', col: take(i), from: raw[i] });
      continue;
    }
    if (fieldForHeader([f], 'most active during') === f) {
      const month = take(first(MONTH_COLS));
      const day = take(first(DAY_COLS));
      if (month >= 0 || day >= 0) {
        plan.push({ field: f, kind: 'active', month, day, from: [raw[month], raw[day]].filter(Boolean).join(' + ') });
        continue;
      }
    }
    i = keys.findIndex((k, j) => k && !used.has(j) && fieldForHeader([f], k) === f);
    if (i >= 0) {
      // "longest_streak_days": the numbers are days.
      const unit = /\bdays?$/.test(keys[i]) && !/\bdays?\b/.test(own) ? 'days' : '';
      plan.push({ field: f, kind: 'col', col: take(i), unit, from: raw[i] });
      continue;
    }
    for (const [base, items] of groups) {
      if (fieldForHeader([f], base) !== f) continue;
      const list = [...items.entries()]
        .filter(([, it]) => free(it.col))
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([, it]) => it);
      if (!list.length) continue;
      const items2 = f.type === 'list' ? list : list.slice(0, 1);
      for (const it of items2) { take(it.col); take(it.count); }
      const from = items2.length > 1
        ? `${raw[items2[0].col]}–${items2.length}${items2.some((it) => it.count >= 0) ? ', with counts' : ''}`
        : raw[items2[0].col];
      plan.push({ field: f, kind: 'group', items: items2, from });
      break;
    }
  }
  return { name, user: display >= 0 ? user : -1, accent, avatar, plan };
}

/** One spreadsheet row → what it puts in one field. */
function cellFor(entry, r) {
  const cell = (i) => (i >= 0 ? cleanCell(r[i]) : '');
  const f = entry.field;
  if (entry.kind === 'active') {
    return [cell(entry.month) && monthName(cell(entry.month)), cell(entry.day) && weekdays(cell(entry.day))]
      .filter(Boolean).join(' / ');
  }
  if (entry.kind === 'group' && f.type === 'list') {
    return entry.items.map((it) => [listName(cell(it.col)), cell(it.count)]).filter(([n]) => n);
  }
  let v = entry.kind === 'group' ? cell(entry.items[0].col) : cell(entry.col);
  if (!v) return '';
  if (f.type === 'emoji') return customEmojiUrl(v) || v;
  if (entry.unit === 'days' && /^\d+(\.\d+)?$/.test(v)) return `${v} ${v === '1' ? 'day' : 'days'}`;
  return v;
}

/**
 * Read a parsed CSV (rows of cells, headers first) into a dataset for these
 * fields. Rows without a name are skipped.
 */
export function buildDataset(rows, fields, fileName = 'spreadsheet.csv') {
  const cols = planColumns(rows[0] || [], fields);
  const people = [];
  const keys = new Set();
  for (const r of rows.slice(1)) {
    const name = cleanCell(r[cols.name]);
    const user = cols.user >= 0 ? cleanCell(r[cols.user]) : '';
    if (!name && !user) continue;
    const base = nameKey(user) || nameKey(name) || (user || name).toLowerCase();
    let key = base;
    for (let n = 2; keys.has(key); n++) key = `${base}~${n}`;
    keys.add(key);
    const p = { key, name: name || user, values: {}, lists: {} };
    if (user && nameKey(user) !== nameKey(name)) p.user = user;
    const accent = cols.accent >= 0 ? cleanCell(r[cols.accent]) : '';
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(accent)) p.accent = accent.toLowerCase();
    const avatar = cols.avatar >= 0 ? cleanCell(r[cols.avatar]) : '';
    if (/^https?:\/\//i.test(avatar)) p.avatar = avatar;
    for (const entry of cols.plan) {
      const v = cellFor(entry, r);
      if (Array.isArray(v)) { if (v.length) p.lists[entry.field.id] = v; }
      else if (v) p.values[entry.field.id] = v;
    }
    people.push(p);
  }
  return {
    fileName,
    importedAt: new Date().toISOString(),
    sources: cols.plan.map((e) => ({ fieldId: e.field.id, from: e.from })),
    people,
  };
}

/** How a person is listed in pickers: "Display name · @username". */
export const personLabel = (p) => (p.user ? `${p.name} · @${p.user}` : p.name);

const voiceNumber = (v) => {
  const s = String(v ?? '').replace(/,/g, '').trim();
  const n = Number(s);
  return s && Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Which person each card is. → Map(memberId → { key, status, why }), where
 * status is 'pick' (chosen by hand earlier), 'ok' (same name, or linked by an
 * earlier import) or 'check' (a guess), and `why` says what the guess is based on.
 *   1. Links that already point at someone in this spreadsheet stay.
 *   2. Names: the card's name against each person's display name and username,
 *      exact matches first, then close ones ("safoof99").
 *   3. Voice hours: when exactly one card left and one person left have the same
 *      number, they're paired up as a guess to check.
 */
export function matchCards(members, people, { voiceId = null } = {}) {
  const byKey = new Map(people.map((p) => [p.key, p]));
  const out = new Map();
  const taken = new Set();
  for (const m of members) {
    if (m.dataKey && byKey.has(m.dataKey) && !taken.has(m.dataKey)) {
      out.set(m.id, { key: m.dataKey, status: m.dataPick ? 'pick' : 'ok', why: '' });
      taken.add(m.dataKey);
    }
  }

  const pairs = [];
  members.forEach((m, j) => {
    if (out.has(m.id)) return;
    const mk = nameKey(m.name);
    people.forEach((p, i) => {
      if (taken.has(p.key)) return;
      const byName = similarity(mk, nameKey(p.name));
      const byUser = p.user ? similarity(mk, nameKey(p.user)) : 0;
      const score = Math.max(byName, byUser);
      if (score >= MATCH_THRESHOLD) pairs.push({ j, i, score, via: byUser > byName ? p.user : p.name });
    });
  });
  pairs.sort((a, b) => b.score - a.score || a.j - b.j || a.i - b.i);
  for (const { j, i, score, via } of pairs) {
    const m = members[j], p = people[i];
    if (out.has(m.id) || taken.has(p.key)) continue;
    out.set(m.id, score >= 1 ? { key: p.key, status: 'ok', why: '' } : { key: p.key, status: 'check', why: `name:${via}` });
    taken.add(p.key);
  }

  if (voiceId) {
    const cards = new Map(), rows = new Map();
    const add = (map, n, x) => map.set(n, [...(map.get(n) || []), x]);
    for (const m of members) {
      const n = voiceNumber(m.values?.[voiceId]);
      if (!out.has(m.id) && n !== null) add(cards, n, m);
    }
    for (const p of people) {
      const n = voiceNumber(p.values[voiceId]);
      if (!taken.has(p.key) && n !== null) add(rows, n, p);
    }
    for (const [n, ms] of cards) {
      const ps = rows.get(n);
      if (ms.length !== 1 || ps?.length !== 1) continue;
      out.set(ms[0].id, { key: ps[0].key, status: 'check', why: `voice:${n}` });
      taken.add(ps[0].key);
    }
  }
  return out;
}

/**
 * What a person puts on a card: field id → text. `names` maps a person's name
 * key to the name on their card, so ranked lists use card names.
 */
export function personValues(dataset, person, names = new Map()) {
  const out = {};
  for (const { fieldId } of dataset.sources) {
    const list = person.lists?.[fieldId];
    if (list) {
      out[fieldId] = list
        .map(([n, c]) => {
          const shown = names.get(nameKey(n)) || n;
          return c ? `${shown} (${c})` : shown;
        })
        .join(', ');
    } else {
      out[fieldId] = person.values?.[fieldId] ?? '';
    }
  }
  return out;
}
