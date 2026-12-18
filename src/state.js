// Project data model + defaults. A "project" is one year's recap: the event
// details, the shared style, the field schema, and every member's values (plus
// any style settings changed on that member's card only).

import { nameKey } from './paste.js';

export const FIELD_TYPES = {
  stat: {
    label: 'Stat',
    help: 'A big number or short value in the member’s accent colour. Consecutive stats sit side by side; tick “Own row” to give one a full row. In the stub, “October / Fridays” shows as a big line and a small line.',
    placeholder: '20408',
  },
  quote: {
    label: 'Quote',
    help: 'A line of text set in italic serif. Great for vibes, titles, inside jokes.',
    placeholder: 'aurora’s mom, monster fueled top ramen champion',
  },
  list: {
    label: 'Ranked list',
    help: 'Names with optional counts: “Cody (143), Devon (77)”. Comma or line separated.',
    placeholder: 'Cody (143), Devon (77), Safoof (47)',
  },
  emoji: {
    label: 'Emoji',
    help: 'Paste an emoji, or upload a custom server emoji. In the stub it sits on a glass tile.',
    placeholder: '😭',
  },
};

export const ACCENTS = [
  { name: 'Vermilion', hex: '#ff4d1f' },
  { name: 'Tangerine', hex: '#ff8c1a' },
  { name: 'Sunflower', hex: '#ffd23f' },
  { name: 'Acid', hex: '#c6f432' },
  { name: 'Mint', hex: '#3deb8f' },
  { name: 'Aqua', hex: '#3fd9e8' },
  { name: 'Cobalt', hex: '#4f7dff' },
  { name: 'Violet', hex: '#9d5cff' },
  { name: 'Orchid', hex: '#d86bff' },
  { name: 'Hot pink', hex: '#ff4fa3' },
  { name: 'Blush', hex: '#ff9ec7' },
  { name: 'Pearl', hex: '#ece5d8' },
];

export const DISPLAY_FONTS = {
  unbounded: { label: 'Unbounded: wide & loud', family: "'Unbounded'", weight: 800, tracking: -0.035 },
  archivo: { label: 'Archivo Black: classic heavy', family: "'Archivo Black'", weight: 400, tracking: -0.025 },
  intertight: { label: 'Inter Tight: clean grotesk', family: "'Inter Tight'", weight: 800, tracking: -0.045 },
  bricolage: { label: 'Bricolage: characterful', family: "'Bricolage Grotesque'", weight: 800, tracking: -0.04 },
  syne: { label: 'Syne: art-school', family: "'Syne'", weight: 800, tracking: -0.02 },
  serif: { label: 'Instrument Serif: editorial', family: "'Instrument Serif'", weight: 400, tracking: -0.02 },
};

export const IMAGE_STYLES = {
  duotone: 'Duotone (accent)',
  mono: 'Black & white',
  halftone: 'Halftone dots',
  natural: 'Natural colour',
};

export const uid = () => Math.random().toString(36).slice(2, 10);

export const PROJECT_VERSION = 5;

/**
 * Who gets a card this year, and their voice hours (those come from a different
 * bot than the CSV). A CSV import only fills in these cards; anyone else in the
 * spreadsheet is skipped.
 */
export const ROSTER = [
  { name: 'Abby', voice: '2.5' },
  { name: 'Andruw', voice: '243' },
  { name: 'Authority', voice: '460' },
  { name: 'B7', voice: '251' },
  { name: 'Cam', voice: '89' },
  { name: 'Cindy', voice: '17' },
  { name: 'Clayton', voice: '109' },
  { name: 'Cody', voice: '629' },
  { name: 'Daddy Surburban', voice: '42' },
  { name: 'Denver', voice: '7' },
  { name: 'Devon', voice: '1780' },
  { name: 'Dexy', voice: '80' },
  { name: 'Domo', voice: '210' },
  { name: 'fan fan', voice: '11' },
  { name: 'Freddy', voice: '53' },
  { name: 'Gavin', voice: '3' },
  { name: 'Harry', voice: '148' },
  { name: 'Haven', voice: '105' },
  { name: 'Kaytea', voice: '266' },
  { name: 'Kikki', voice: '94' },
  { name: 'Levi', voice: '1.7' },
  { name: 'Locomotion', voice: '12' },
  { name: 'Louis', voice: '0' },
  { name: 'Meegan', voice: '89' },
  { name: 'Michael', voice: '22' },
  { name: 'MountainGoat', voice: '0' },
  { name: 'Paper', voice: '202' },
  { name: 'Ray Canadian', voice: '17' },
  { name: 'Safoof', voice: '577' },
  { name: 'Smitty', voice: '2' },
  { name: 'Sprial', voice: '2' },
  { name: 'Versse', voice: '591' },
  { name: 'Vixa', voice: '33' },
  { name: 'Xavier', voice: '108' },
  { name: 'Zakk', voice: '77' },
];

/** The three ticket-stub slots every card shares, left to right. */
function stubDefaults() {
  return [
    { id: uid(), label: 'Top emoji', type: 'emoji', stub: true },
    { id: uid(), label: 'Most active during', type: 'stat', stub: true, hint: 'October / Fridays' },
    { id: uid(), label: 'Longest streak', type: 'stat', stub: true, hint: '42 days' },
  ];
}

/** Stub labels from earlier versions, and what they're called now. */
const RENAMED_STUB = { 'most active': 'Most active during', 'to be decided': 'Longest streak' };

/**
 * The fields every card starts with, top to bottom. Messages sent and Level
 * rank share a row (rank across from the big number); Voice hours gets its own.
 */
function defaultFields() {
  return [
    { id: uid(), label: 'This year your vibes were', type: 'quote' },
    { id: uid(), label: 'Messages sent', type: 'stat' },
    { id: uid(), label: 'Level rank', type: 'stat' },
    { id: uid(), label: 'Voice hours', type: 'stat', wide: true },
    { id: uid(), label: 'Most mentioned', type: 'list' },
    ...stubDefaults(),
  ];
}

/**
 * v4 → v5: Level rank moves up beside Messages sent, and Voice hours takes the
 * row below on its own. Only the order and the "Own row" ticks change; field ids
 * and every card's values stay as they are. Skipped if those three stats aren't
 * next to each other (someone arranged the fields by hand).
 */
function pairRankWithMessages(fields) {
  const find = (label) => fields.findIndex((f) => canonicalLabel(f.label) === label && f.type === 'stat' && !f.stub);
  const at = ['messages sent', 'level rank', 'voice hours'].map(find);
  if (at.some((i) => i < 0)) return fields;
  const first = Math.min(...at);
  if (Math.max(...at) - first !== 2) return fields;
  const [messages, rank, voice] = at.map((i) => ({ ...fields[i] }));
  delete messages.wide;
  delete rank.wide;
  voice.wide = true;
  const out = fields.slice();
  out.splice(first, 3, messages, rank, voice);
  return out;
}

/**
 * Other names for the default fields, as CSV headers or older labels. Spreadsheets
 * from the bots use their own column names; these still land in the right field.
 * Keys and aliases are compared with labelKey().
 */
const FIELD_ALIASES = {
  'this year your vibes were': ['vibes', 'vibe', 'your vibes', 'vibes were', 'this year your vibes', 'this year your vibe was'],
  'messages sent': ['messages', 'message', 'total messages', 'total messages sent', 'message count', 'messages count',
    'messages total', 'msgs', 'total msgs', 'msg count'],
  'voice hours': ['voice', 'voice hrs', 'vc hours', 'vc hrs', 'voice chat hours', 'hours in voice', 'hours in vc',
    'total voice hours'],
  'level rank': ['rank', 'xp rank', 'server rank', 'leaderboard rank', 'leaderboard position', 'level ranking'],
  'most mentioned': ['mentions', 'mentioned', 'top mentions', 'most mentions', 'top mentioned', 'most mentioned users',
    'most mentioned people', 'most mentioned user', 'top mentioned users', 'top mentioned people'],
  'top emoji': ['emoji', 'emojis', 'top emojis', 'favorite emoji', 'favourite emoji', 'fav emoji', 'most used emoji'],
  'most active during': ['most active', 'most active month', 'most active time', 'active during'],
  'longest streak': ['streak', 'to be decided', 'best streak', 'message streak', 'longest message streak',
    'longest streak days', 'longest streak in days', 'streak days', 'best streak days', 'longest daily streak',
    'daily streak', 'longest activity streak', 'longest chat streak', 'max streak', 'longest streak day'],
};

/** Comparable form of a label or CSV header: case, accents and punctuation ignored. */
export const labelKey = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The default field a label or header means ("total messages" → "messages sent"), or ''. */
function canonicalLabel(s) {
  const k = labelKey(s);
  if (FIELD_ALIASES[k]) return k;
  return Object.keys(FIELD_ALIASES).find((d) => FIELD_ALIASES[d].includes(k)) || '';
}

/** The field a CSV header fills: the field with that label, or the default field it's another name for. */
export function fieldForHeader(fields, header) {
  const k = labelKey(header);
  if (!k) return null;
  const same = fields.find((f) => labelKey(f.label) === k);
  if (same) return same;
  const c = canonicalLabel(k);
  return (c && fields.find((f) => canonicalLabel(f.label) === c)) || null;
}

/** One card per person on the roster, with their voice hours filled in. */
function rosterMembers(voiceId) {
  const members = [];
  for (const r of ROSTER) {
    members.push({ ...blankMember(nextAccent(members)), name: r.name, values: { [voiceId]: r.voice } });
  }
  return members;
}

export function defaultProject() {
  const fields = defaultFields();
  const members = rosterMembers(fields.find((f) => f.label === 'Voice hours').id);
  return {
    version: PROJECT_VERSION,
    event: {
      title: 'Fireside',
      subtitle: 'Recap',
      year: '2026',
      admit: '',
      finePrint:
        'Good for one (1) more year by the fire. Non-transferable, non-refundable, deeply appreciated. Thank you for being here, {name}.',
    },
    style: {
      displayFont: 'unbounded',
      nameScale: 1,
      imageStyle: 'duotone',
      imageStrength: 0.9,
      grain: 0.4,
      aura: 0.35,
      glow: 0.75,
      glass: 0.35,
      bg: '#08080a',
      ticket: '#131315',
      ink: '#f2efe9',
      muted: '#8e8a85',
      exportScale: 1,
    },
    fields,
    members,
    activeId: members[0].id,
    // The last imported spreadsheet, one entry per person (see dataset.js). Cards
    // link to a person with member.dataKey.
    dataset: null,
  };
}

/** The voice hours the roster gives a card name, or ''. */
export function rosterVoice(name) {
  const k = nameKey(name);
  return (k && ROSTER.find((r) => nameKey(r.name) === k)?.voice) || '';
}

/** A stored spreadsheet from a project file, checked, or null. */
function normalizeDataset(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.people) || !Array.isArray(d.sources)) return null;
  const str = (v) => String(v ?? '');
  const people = d.people
    .filter((x) => x && x.key)
    .map((x) => ({
      key: str(x.key),
      name: str(x.name || x.key),
      ...(x.user ? { user: str(x.user) } : {}),
      ...(x.accent ? { accent: str(x.accent) } : {}),
      ...(x.avatar ? { avatar: str(x.avatar) } : {}),
      values: Object.fromEntries(Object.entries(x.values || {}).map(([k, v]) => [k, str(v)])),
      lists: Object.fromEntries(Object.entries(x.lists || {})
        .filter(([, v]) => Array.isArray(v))
        .map(([k, v]) => [k, v.filter(Array.isArray).map(([n, c]) => [str(n), str(c)])])),
    }));
  if (!people.length) return null;
  return {
    fileName: str(d.fileName || 'spreadsheet.csv'),
    importedAt: d.importedAt || null,
    sources: d.sources.filter((s) => s && s.fieldId).map((s) => ({ fieldId: str(s.fieldId), from: str(s.from) })),
    people,
  };
}

/** Style settings a card can have its own value for: everything but the export size. */
export const CARD_STYLE_KEYS = ['displayFont', 'nameScale', 'imageStyle', 'imageStrength', 'grain', 'aura', 'glow',
  'glass', 'bg', 'ticket', 'ink', 'muted'];
/** Event text a card can have its own version of. */
export const CARD_EVENT_KEYS = ['title', 'subtitle', 'year', 'admit', 'finePrint'];

/**
 * The project as one card sees it. project.style and project.event are the
 * shared look (what new cards get); member.style and member.event hold the
 * settings changed on that card only, which win.
 */
export function cardProject(project, member) {
  if (!member?.style && !member?.event) return project;
  return {
    ...project,
    style: { ...project.style, ...member.style },
    event: { ...project.event, ...member.event },
  };
}

export function blankMember(accent = ACCENTS[0].hex) {
  return {
    id: uid(),
    name: 'New member',
    avatar: null,
    avatarZoom: 1,
    avatarX: 0.5,
    avatarY: 0.4,
    accent,
    values: {},
  };
}

/** Pick an accent that's least used so far, so the set of cards stays varied. */
export function nextAccent(members) {
  const counts = new Map(ACCENTS.map((a) => [a.hex, 0]));
  for (const m of members) if (counts.has(m.accent)) counts.set(m.accent, counts.get(m.accent) + 1);
  let best = ACCENTS[0].hex;
  for (const a of ACCENTS.slice(0, -1)) if (counts.get(a.hex) < counts.get(best)) best = a.hex;
  return best;
}

/** Fill in anything missing from an older / hand-edited project file. */
export function normalizeProject(p) {
  const d = defaultProject();
  if (!p || typeof p !== 'object' || !Array.isArray(p.members)) return d;
  const out = {
    ...d,
    ...p,
    event: { ...d.event, ...(p.event || {}) },
    style: { ...d.style, ...(p.style || {}) },
    fields: Array.isArray(p.fields) ? p.fields.filter((f) => f && f.id && FIELD_TYPES[f.type]) : d.fields,
    members: p.members.map((m) => ({ ...blankMember(), ...m, values: { ...(m.values || {}) } })),
  };
  out.dataset = normalizeDataset(p.dataset);
  for (const m of out.members) {
    if (!out.dataset || !m.dataKey) { delete m.dataKey; delete m.dataPick; }
    if (!m.dataFilled || typeof m.dataFilled !== 'object') delete m.dataFilled;
    // The card's own style and event text, on top of the shared ones.
    for (const [part, keys] of [['style', CARD_STYLE_KEYS], ['event', CARD_EVENT_KEYS]]) {
      const own = m[part] && typeof m[part] === 'object'
        ? Object.fromEntries(Object.entries(m[part]).filter(([k]) => keys.includes(k)))
        : {};
      if (Object.keys(own).length) m[part] = own;
      else delete m[part];
    }
  }
  if (!out.members.length) out.members = [blankMember()];
  if (!out.members.some((m) => m.id === out.activeId)) out.activeId = out.members[0].id;

  // v1 → v2: the stub became three slots. The first emoji keeps its tile;
  // "Most active" and a placeholder third slot are added after it.
  if ((Number(p.version) || 1) < 2) {
    out.fields = out.fields.map((f) => ({ ...f }));
    const emoji = out.fields.find((f) => f.type === 'emoji');
    if (emoji) emoji.stub = true;
    const [tile, ...rest] = stubDefaults();
    const taken = new Set(out.fields.map((f) => String(f.label).trim().toLowerCase()));
    for (const f of emoji ? rest : [tile, ...rest]) {
      if (taken.has(f.label.toLowerCase())) continue;
      out.fields.push(f);
    }
  }
  // v2 → v3: the stub's text slots got their final names. Values stay put (same field ids).
  if ((Number(p.version) || 1) < 3) {
    const defaults = Object.fromEntries(stubDefaults().map((f) => [f.label, f]));
    const taken = new Set(out.fields.map((f) => String(f.label).trim().toLowerCase()));
    out.fields = out.fields.map((f) => {
      const to = f.stub && RENAMED_STUB[String(f.label).trim().toLowerCase()];
      if (!to || taken.has(to.toLowerCase())) return f;
      taken.add(to.toLowerCase());
      return { ...f, label: to, hint: defaults[to].hint };
    });
  }
  // v3 → v4: cards are the roster only, with the default fields. A CSV import used
  // to add a card for every row and a field for every column; the extras go.
  if ((Number(p.version) || 1) < 4) Object.assign(out, trimToRoster(out));
  // v4 → v5: Level rank sits across from Messages sent. Cards and values untouched.
  if ((Number(p.version) || 1) < 5) out.fields = pairRankWithMessages(out.fields);
  out.version = PROJECT_VERSION;
  // Retired settings: the serial number and JPEG export (cards are transparent PNGs now).
  delete out.event.serialPrefix;
  delete out.style.exportFormat;
  return out;
}

/**
 * Keep the default fields and one card per roster member. Field ids are kept, so
 * values stay put. A column the CSV added under another name ("Total messages")
 * fills in any blanks in its default field before it goes. Cards are matched by
 * exact name and keep their photo, colour and stats; voice hours come from the roster.
 */
function trimToRoster(p) {
  const fields = [];
  const sources = new Map(); // kept field id → other fields that meant the same thing
  for (const def of defaultFields()) {
    const c = labelKey(def.label);
    const same = p.fields.filter((f) => canonicalLabel(f.label) === c);
    const exact = same.find((f) => labelKey(f.label) === c);
    const keep = exact || (same[0] ? { ...def, id: same[0].id } : def);
    fields.push(keep);
    sources.set(keep.id, same.filter((f) => f.id !== keep.id));
  }
  const voice = fields.find((f) => labelKey(f.label) === 'voice hours');

  const byName = new Map();
  for (const m of p.members) {
    const k = nameKey(m.name);
    if (k && !byName.has(k)) byName.set(k, m);
  }
  const members = [];
  for (const r of ROSTER) {
    const old = byName.get(nameKey(r.name));
    const m = old ? { ...old, name: r.name, values: {} } : { ...blankMember(nextAccent(members)), name: r.name };
    if (old) {
      for (const f of fields) {
        const v = [f, ...sources.get(f.id)].map((x) => old.values[x.id]).find((x) => String(x ?? '').trim());
        if (v !== undefined) m.values[f.id] = v;
      }
    }
    m.values[voice.id] = r.voice;
    delete m.sample;
    members.push(m);
  }
  const activeId = members.some((m) => m.id === p.activeId) ? p.activeId : members[0].id;
  return { fields, members, activeId };
}

export const slug = (s) =>
  String(s || 'member')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'member';
