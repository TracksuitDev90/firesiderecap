// Project data model + defaults. A "project" is one year's recap: the event
// details, shared style, the field schema, every member's values, and the
// stats files the cards fill from (see data.js).

import { emptyData, normalizeData } from './data.js';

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

/**
 * Style settings a card can override for itself (member.look), e.g. from
 * Randomize. Everything else (fonts, name size, base colours) stays shared so
 * the set still reads as one series.
 */
export const CARD_STYLE_KEYS = ['imageStyle', 'imageStrength', 'grain', 'aura', 'glow', 'glass', 'ticket'];

/** The shared style with this card's own look on top. */
export function cardStyle(project, member) {
  const st = { ...project.style };
  const own = member?.look;
  if (own) for (const k of CARD_STYLE_KEYS) if (own[k] !== undefined && own[k] !== null && own[k] !== '') st[k] = own[k];
  return st;
}

export const hasOwnLook = (member) => !!member?.look && CARD_STYLE_KEYS.some((k) => member.look[k] !== undefined);

export const PROJECT_VERSION = 2;

/** The three ticket-stub slots, left to right. The third is a placeholder until its stat is chosen. */
function stubDefaults() {
  return [
    { id: uid(), label: 'Top emoji', type: 'emoji', stub: true },
    { id: uid(), label: 'Most active', type: 'stat', stub: true, hint: 'October / Fridays' },
    { id: uid(), label: 'To be decided', type: 'stat', stub: true },
  ];
}

export function defaultProject() {
  const fields = [
    { id: uid(), label: 'This year your vibes were', type: 'quote' },
    { id: uid(), label: 'Messages sent', type: 'stat', wide: true },
    { id: uid(), label: 'Voice hours', type: 'stat' },
    { id: uid(), label: 'Level rank', type: 'stat' },
    { id: uid(), label: 'Most mentioned', type: 'list' },
    ...stubDefaults(),
  ];
  const [vibes, msgs, voice, rank, mentions, emoji, active] = fields.map((f) => f.id);
  const member = {
    ...blankMember(),
    name: 'Anette',
    accent: '#ff4d1f',
    values: {
      [vibes]: 'aurora’s mom, monster fueled top ramen champion',
      [msgs]: '20408',
      [voice]: '107',
      [rank]: '#30',
      [mentions]: 'Cody (143), Devon (77), Safoof (47)',
      [emoji]: '😭',
      [active]: 'October / Fridays',
    },
  };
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
    members: [member],
    activeId: member.id,
    data: emptyData(),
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
    data: normalizeData(p.data),
  };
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
  out.version = PROJECT_VERSION;
  // Retired settings: the serial number and JPEG export (cards are transparent PNGs now).
  delete out.event.serialPrefix;
  delete out.style.exportFormat;
  return out;
}

export const slug = (s) =>
  String(s || 'member')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'member';
