import { drawCard, stubFields, CARD_W, CARD_H } from './render.js';
import {
  FIELD_TYPES, ACCENTS, DISPLAY_FONTS, IMAGE_STYLES,
  defaultProject, normalizeProject, blankMember, nextAccent, uid, slug, cardStyle, hasOwnLook, PROJECT_VERSION,
} from './state.js';
import { loadImage, loadEmoji, fileToDataUrl, urlToDataUrl, isImageValue } from './assets.js';
import { extractAccent, onColor } from './color.js';
import { toCsv } from './csv.js';
import {
  ROLES, readDataFile, tableToSource, buildIndex, personValues, personFiles, applyPerson, suggestPeople,
  normKey, normHeader, sampleValue, columnTypes, fileKey, rememberMap,
} from './data.js';
import { randomLook } from './look.js';
import { makeZip } from './zip.js';
import * as storage from './storage.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const FONT_SPECS = [
  "800 40px 'Unbounded'", "400 40px 'Archivo Black'", "800 40px 'Bricolage Grotesque'", "800 40px 'Syne'",
  "400 40px 'Inter Tight'", "500 40px 'Inter Tight'", "600 40px 'Inter Tight'", "700 40px 'Inter Tight'",
  "800 40px 'Inter Tight'", "400 40px 'Instrument Serif'", "italic 400 40px 'Instrument Serif'",
  "500 40px 'JetBrains Mono'",
];

const state = {
  project: null,
  tab: 'member',
  search: '',
  geometry: null,
  renderToken: 0,
  draft: null, // the data dialog's unsaved files + column choices
  looks: new Map(), // member id → earlier looks, for Undo after Randomize
  lookOpen: false,
  badUrls: new Set(), // photo URLs from the data that wouldn't load
};

const P = () => state.project;
const active = () => P().members.find((m) => m.id === P().activeId) || P().members[0];
const activeIndex = () => P().members.indexOf(active());
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ------------------------------------------------------------ fonts --

async function ensureFonts(text = '') {
  const sample = `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ${text}`;
  await Promise.all(FONT_SPECS.map((f) => document.fonts.load(f, sample).catch(() => {})));
}

function cardText(member) {
  const p = P();
  return [member.name, p.event.title, p.event.subtitle, p.event.finePrint, p.event.admit,
    ...p.fields.map((f) => `${f.label} ${member.values[f.id] ?? ''}`)].join(' ');
}

// ----------------------------------------------------------- render --

async function prepareAssets(project, member) {
  const avatar = member.avatar ? await loadImage(member.avatar) : null;
  const emojiFields = project.fields.filter((f) => f.type === 'emoji' && String(member.values[f.id] ?? '').trim());
  const imgs = await Promise.all(emojiFields.map((f) => loadEmoji(member.values[f.id])));
  return { avatar, emoji: new Map(emojiFields.map((f, i) => [f.id, imgs[i]])) };
}

let rafPending = false;
function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(async () => {
    rafPending = false;
    const token = ++state.renderToken;
    const member = active();
    const [assets] = await Promise.all([prepareAssets(P(), member), ensureFonts(cardText(member))]);
    if (token !== state.renderToken) return;
    state.geometry = drawCard($('#card'), { project: P(), member, assets, scale: 1 });
    $('#card').classList.toggle('can-drag', !!state.geometry.hero.geo);
  });
}

/** Cards export as PNG so the ticket's cut-outs stay transparent when posted to Discord. */
async function renderToBlob(member, scale) {
  const [assets] = await Promise.all([prepareAssets(P(), member), ensureFonts(cardText(member))]);
  const c = document.createElement('canvas');
  drawCard(c, { project: P(), member, assets, scale });
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('the browser could not encode the image');
  return blob;
}

const fileName = (member, index) =>
  `${slug(P().event.title)}-recap-${slug(P().event.year)}-${String(index + 1).padStart(2, '0')}-${slug(member.name)}.png`;

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// -------------------------------------------------------------- data --
// The loaded stats files (see data.js). Cards link to a person by name, and
// fill in as soon as their name matches; values typed on a card are kept.

let indexCache = null;
const hasData = () => P().data.sources.length > 0;
const dataIndex = () => (indexCache ||= buildIndex(P().data));
const dataChanged = () => { indexCache = null; };

/** The person in the data this card is linked to, or whose name it has. */
function personFor(m) {
  if (!m || !hasData()) return null;
  const idx = dataIndex();
  if (m.dataKey) {
    const p = idx.byKey.get(m.dataKey);
    if (p) return p;
  }
  if (m.dataKey === '') return null; // unlinked on purpose
  return idx.byKey.get(normKey(m.name)) || null;
}

/** People in the data that no card is for yet. */
function peopleWithoutCards(idx = dataIndex()) {
  const have = new Set();
  for (const m of P().members) {
    if (m.sample) continue;
    const linked = m.dataKey ? idx.byKey.get(m.dataKey) : null;
    if (linked) have.add(linked);
    const named = idx.byKey.get(normKey(m.name));
    if (named) have.add(named);
  }
  return idx.people.filter((p) => !have.has(p));
}

let photoFailTimer = 0;
let photoFails = 0;
function syncAvatar(m, url, overwrite) {
  if (!url) {
    // The photo came from the data and this person has none: take it off.
    if (m.avatarSrc) { m.avatar = null; delete m.avatarSrc; }
    return;
  }
  if (m.avatar && !m.avatarSrc) return; // a photo they uploaded always wins
  if (m.photoOff && !overwrite) return; // removed on purpose
  if (m.avatarSrc === url && m.avatar) return;
  if (state.badUrls.has(url)) return;
  m.avatarSrc = url;
  urlToDataUrl(url)
    .then((d) => {
      if (m.avatarSrc !== url || !P().members.includes(m)) return;
      Object.assign(m, { avatar: d, avatarZoom: 1, avatarX: 0.5, avatarY: 0.4 });
      delete m.photoOff;
      changed({ members: true, inspector: m === active() && state.tab === 'member' });
    })
    .catch(() => {
      state.badUrls.add(url);
      if (m.avatarSrc === url) delete m.avatarSrc;
      photoFails++;
      clearTimeout(photoFailTimer);
      photoFailTimer = setTimeout(() => {
        toast(`Couldn’t load ${plural(photoFails, 'photo')} from your data (the image host blocks it). Upload those by hand.`, { error: true });
        photoFails = 0;
      }, 1200);
    });
}

/** Fill a card from a person in the data. Returns whether anything changed. */
function syncMember(m, person = personFor(m), { overwrite = false } = {}) {
  if (!person) return false;
  // The untouched sample card's made-up values shouldn't count as edits.
  const { changed: did, avatar } = applyPerson(m, person, P().fields, { overwrite: overwrite || !!m.sample });
  m.dataKey = person.key;
  if (did) delete m.sample;
  syncAvatar(m, avatar, overwrite);
  return did;
}

/** Link every card to its person (by name) and, with auto-fill on, fill it. */
function linkAll({ overwrite = false, fill = P().data.autoFill } = {}) {
  let n = 0;
  for (const m of P().members) {
    const person = personFor(m);
    if (!person) continue;
    m.dataKey = person.key;
    if ((fill || overwrite) && syncMember(m, person, { overwrite })) n++;
  }
  return n;
}

function addFromData(person) {
  const p = P();
  if (p.members.every((x) => x.sample)) p.members = []; // the first real card replaces the sample
  const m = { ...blankMember(nextAccent(p.members)), name: person.name, dataKey: person.key };
  p.members.push(m);
  syncMember(m, person);
  return m;
}

/** A card for everyone in the data who doesn't have one; the rest get filled. */
function makeAllCards({ overwrite = false } = {}) {
  const p = P();
  const missing = peopleWithoutCards();
  if (p.members.every((x) => x.sample)) p.members = [];
  const filled = linkAll({ overwrite, fill: true });
  for (const person of missing) addFromData(person);
  if (!p.members.length) p.members.push(blankMember());
  if (!p.members.some((m) => m.id === p.activeId)) p.activeId = p.members[0].id;
  return { added: missing.length, filled };
}

/** Typing a name that matches someone in the data links (and fills) the card. */
function relinkByName(m) {
  if (!hasData()) return false;
  const person = dataIndex().byKey.get(normKey(m.name));
  if (!person || person.key === m.dataKey) return false;
  m.dataKey = person.key;
  if (P().data.autoFill) syncMember(m, person);
  return true;
}

function linkTo(m, key) {
  const person = dataIndex().byKey.get(key);
  if (!person) return;
  if (!String(m.name || '').trim() || m.name === blankMember().name) m.name = person.name;
  m.dataKey = person.key;
  syncMember(m, person);
  changed({ members: true, inspector: true });
}

function updateDataButton() {
  $('#data-btn-label').textContent = hasData() ? `Data · ${dataIndex().people.length}` : 'Load data';
}

// ------------------------------------------------------------ saving --

let saveTimer = 0;
function persist() {
  $('#save-state').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const ok = await storage.save('project', P());
    $('#save-state').textContent = ok ? 'Saved' : 'Not saved';
  }, 450);
}

/** Call after any change; the flags say which panels need rebuilding. */
function changed({ members = false, inspector = false } = {}) {
  if (members) renderMembers();
  if (inspector) renderInspector();
  applyAccent();
  updateDataButton();
  scheduleRender();
  persist();
}

// ------------------------------------------------------------- toast --

let toastTimer = 0;
function toast(msg, { error = false, sticky = false, progress = null } = {}) {
  const el = $('#toast');
  el.className = `toast show${error ? ' error' : ''}`;
  el.innerHTML = `${esc(msg)}${progress !== null ? `<div class="progress"><i style="width:${Math.round(progress * 100)}%"></i></div>` : ''}`;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => el.classList.remove('show'), error ? 6000 : 3200);
}

// ------------------------------------------------------ member list --

function applyAccent() {
  const accent = active().accent;
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--on-accent', onColor(accent));
  $('#undo-look').disabled = !(state.looks.get(active().id) || []).length;
}

function filledCount(m) {
  return P().fields.filter((f) => String(m.values[f.id] ?? '').trim()).length;
}

function renderMembers() {
  const list = $('#member-list');
  const q = state.search.trim().toLowerCase();
  const members = P().members;
  $('#member-count').textContent = members.length;
  const total = P().fields.length;
  const items = members
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => !q || String(m.name).toLowerCase().includes(q));
  // From the data: search finds people without a card yet; one click makes theirs.
  let extra = '';
  if (hasData()) {
    const missing = peopleWithoutCards();
    if (q) {
      const kq = normKey(q);
      extra = missing
        .filter((p) => p.name.toLowerCase().includes(q) || p.keys.some((k) => k.includes(kq)))
        .slice(0, 8)
        .map((p) => `<li class="member-item ghost" role="option" aria-selected="false" data-action="add-from-data" data-key="${esc(p.key)}"
            title="Make a card for ${esc(p.name)}, filled from your data">
            <span class="avatar">+</span>
            <span class="member-meta"><strong>${esc(p.name)}</strong><span>add from data</span></span>
          </li>`)
        .join('');
    } else if (missing.length) {
      extra = `<li class="member-data" role="presentation">${missing.length} more ${missing.length === 1 ? 'person' : 'people'} in your data.
        Search to add someone, or <button class="link" data-action="add-all-from-data">add all ${missing.length}</button>.</li>`;
    }
  }
  list.innerHTML = items.length || extra
    ? items
        .map(({ m, i }) => {
          const n = filledCount(m);
          const initial = esc((Array.from(String(m.name || '?').trim())[0] || '?').toUpperCase());
          return `<li class="member-item" role="option" data-action="select-member" data-id="${m.id}"
              aria-selected="${m.id === P().activeId}" style="--m-accent:${esc(m.accent)};--m-on:${onColor(m.accent)}">
            ${m.avatar ? `<img class="avatar" src="${esc(m.avatar)}" alt="">` : `<span class="avatar">${initial}</span>`}
            <span class="member-meta"><strong>${esc(m.name || 'Untitled')}</strong><span>${String(i + 1).padStart(2, '0')}</span></span>
            <span class="fill${n === total ? ' done' : ''}" title="${n} of ${total} fields filled">${n}/${total}</span>
          </li>`;
        })
        .join('') + extra
    : `<li class="member-empty">No one matches “${esc(state.search)}”.</li>`;
  const idx = activeIndex();
  $('#pager-label').innerHTML = `${esc(active().name || 'Untitled')}<em>${idx + 1}/${members.length}</em>`;
}

// ---------------------------------------------------------- inspector --

const icon = {
  up: '<svg viewBox="0 0 20 20"><path d="m6 12 4-4 4 4"/></svg>',
  down: '<svg viewBox="0 0 20 20"><path d="m6 8 4 4 4-4"/></svg>',
  x: '<svg viewBox="0 0 20 20"><path d="m6 6 8 8M14 6l-8 8"/></svg>',
  image: '<svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 15 4-4 3 3 2-2 3 3"/></svg>',
  dice: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="3.5" width="13" height="13" rx="3.2"/><circle cx="7.2" cy="7.2" r=".85" fill="currentColor"/><circle cx="10" cy="10" r=".85" fill="currentColor"/><circle cx="12.8" cy="12.8" r=".85" fill="currentColor"/></svg>',
  undo: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 4 8l3.5 3.5"/><path d="M4.5 8H12a4.5 4.5 0 0 1 0 9H9"/></svg>',
  lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>',
  unlock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 5.8-1.1"/></svg>',
  plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>',
  restore: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10a6 6 0 1 0 1.8-4.3"/><path d="M4 3.5V6.5h3"/></svg>',
};

function rangeField(label, key, value, min, max, step, fmt = (v) => `${Math.round(v * 100)}`, scope = 's') {
  return `<label class="field"><span>${label}</span>
    <div class="range"><input type="range" data-${scope}="${key}" min="${min}" max="${max}" step="${step}" value="${value}">
    <output>${fmt(Number(value))}</output></div></label>`;
}

function colorField(label, key, value, scope = 's') {
  return `<label class="field"><span>${label}</span>
    <div class="color-input"><input type="color" data-${scope}="${key}" value="${esc(value)}" aria-label="${label}">
    <input type="text" data-${scope}="${key}" value="${esc(value)}" spellcheck="false" aria-label="${label} hex"></div></label>`;
}

function valueInput(f, m) {
  const v = m.values[f.id] ?? '';
  const ph = esc(f.hint || FIELD_TYPES[f.type].placeholder);
  if (f.type === 'quote') return `<textarea class="value-input serif" data-v="${f.id}" rows="2" placeholder="${ph}">${esc(v)}</textarea>`;
  if (f.type === 'list') return `<textarea class="value-input" data-v="${f.id}" rows="2" placeholder="${ph}">${esc(v)}</textarea>`;
  if (f.type === 'emoji') {
    if (isImageValue(v)) {
      return `<div class="emoji-row"><div class="custom-emoji"><img src="${esc(v)}" alt=""><span>Custom emoji</span>
        <button class="icon-btn small" data-action="emoji-clear" data-id="${f.id}" aria-label="Remove custom emoji">${icon.x}</button></div></div>`;
    }
    return `<div class="emoji-row"><input type="text" class="value-input emoji" data-v="${f.id}" value="${esc(v)}" placeholder="${ph}" aria-label="${esc(f.label)}">
      <button class="btn small" data-action="emoji-upload" data-id="${f.id}" title="Upload a custom server emoji">Upload</button></div>`;
  }
  return `<input type="text" class="value-input big" data-v="${f.id}" value="${esc(v)}" placeholder="${ph}" aria-label="${esc(f.label)}">`;
}

/** "data" when the value came from the data file; a restore chip when the card says something else. */
function dataTag(f, m, pv) {
  const dv = pv?.values[f.id];
  if (dv === undefined) return '';
  if (String(m.values[f.id] ?? '') === dv) return '<i class="data-tag" title="From your data">data</i>';
  const shown = isImageValue(dv) ? 'custom emoji' : dv.length > 16 ? `${dv.slice(0, 15)}…` : dv;
  return `<button class="data-chip" data-action="use-data" data-id="${f.id}" title="Use the value from your data: ${esc(dv)}">${icon.restore}<span>${esc(shown)}</span></button>`;
}

const valueField = (f, m, pv) =>
  `<label class="field"><span>${esc(f.label)}<span class="field-meta">${dataTag(f, m, pv)}<em>${FIELD_TYPES[f.type].label}</em></span></span>${valueInput(f, m)}</label>`;

/** Who this card is in the data, with a picker to change it. */
function dataBox(m) {
  if (!hasData()) {
    return `<p class="note data-cta" id="data-box">Have a stats export? <button class="link" data-action="data">Load your data</button>
      and cards fill themselves in as you type each name.</p>`;
  }
  const idx = dataIndex();
  const person = personFor(m);
  const options = `<option value="">${person ? 'Not linked' : 'Pick someone from your data…'}</option>`
    + idx.people.map((p) => `<option value="${esc(p.key)}" ${p === person ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  if (person) {
    const pv = personValues(person, P().fields);
    const ids = Object.keys(pv.values);
    const differ = ids.filter((id) => String(m.values[id] ?? '') !== pv.values[id]).length;
    return `<div class="data-box linked" id="data-box">
      <div class="data-row"><span class="dot" aria-hidden="true"></span>
        <select class="data-select" data-link aria-label="Linked to this person in your data">${options}</select></div>
      <p class="data-meta">${plural(ids.length, 'value')} from ${esc(personFiles(person).join(', '))}${differ
        ? ` · ${differ} changed here <button class="link" data-action="fill-from-data" title="Replace this card's values with the ones in your data">use data</button>`
        : ''}</p>
    </div>`;
  }
  const sugg = suggestPeople(m.name, idx.people);
  return `<div class="data-box" id="data-box">
    <div class="data-row"><span class="dot off" aria-hidden="true"></span>
      <select class="data-select" data-link aria-label="Link this card to someone in your data">${options}</select></div>
    <p class="data-meta">${sugg.length
      ? `Did you mean ${sugg.map((p) => `<button class="chip" data-action="link-data" data-key="${esc(p.key)}">${esc(p.name)}</button>`).join(' ')}`
      : 'No one in your data has this name. Type it as it is there, or pick them above.'}</p>
  </div>`;
}

const pct = (v) => `${Math.round(v * 100)}`;

/** Accent + Randomize + this card's own effects. */
function lookSection(m) {
  const st = cardStyle(P(), m);
  const own = hasOwnLook(m);
  const canUndo = (state.looks.get(m.id) || []).length > 0;
  return `
  <section class="section">
    <h3 class="section-title">Look
      <span class="title-actions">
        <button class="icon-btn small" data-action="undo-look" ${canUndo ? '' : 'disabled'} title="Back to the previous look" aria-label="Undo randomize">${icon.undo}</button>
        <button class="btn small" data-action="randomize" title="Random colour and effects for this card (R)">${icon.dice}Randomize</button>
      </span>
    </h3>
    <div class="swatches">
      ${ACCENTS.map((a) => `<button class="swatch" style="--c:${a.hex}" data-action="set-accent" data-hex="${a.hex}"
        aria-pressed="${a.hex.toLowerCase() === String(m.accent).toLowerCase()}" title="${a.name}" aria-label="${a.name}"></button>`).join('')}
    </div>
    <div class="color-row">
      <div class="color-input"><input type="color" data-m="accent" value="${esc(m.accent)}" aria-label="Custom accent">
        <input type="text" data-m="accent" value="${esc(m.accent)}" spellcheck="false" aria-label="Accent hex"></div>
      ${m.avatar ? '<button class="btn small" data-action="accent-from-photo" title="Pick a vivid colour from their photo">Match photo</button>' : ''}
      <button class="icon-btn lock${m.lockAccent ? ' on' : ''}" data-action="lock-accent" aria-pressed="${!!m.lockAccent}"
        title="${m.lockAccent ? 'Colour locked: Randomize keeps it' : 'Lock this colour so Randomize keeps it'}" aria-label="Lock accent colour">${m.lockAccent ? icon.lock : icon.unlock}</button>
    </div>
    <details class="more" ${state.lookOpen ? 'open' : ''}>
      <summary>Effects on this card <em class="pill${own ? ' on' : ''}" id="look-pill">${own ? 'Own look' : 'Shared style'}</em></summary>
      <div class="more-body">
        <label class="field"><span>Photo treatment</span>
          <select data-l="imageStyle">${Object.entries(IMAGE_STYLES).map(([k, l]) => `<option value="${k}" ${k === st.imageStyle ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${rangeField('Photo strength', 'imageStrength', st.imageStrength, 0, 1, 0.01, pct, 'l')}
        ${rangeField('Film grain', 'grain', st.grain, 0, 1, 0.01, pct, 'l')}
        ${rangeField('Chromatic aura on name', 'aura', st.aura, 0, 1, 0.01, pct, 'l')}
        ${rangeField('Glow behind glass', 'glow', st.glow, 0, 1, 0.01, pct, 'l')}
        ${rangeField('Glass see-through', 'glass', st.glass, 0, 1, 0.01, pct, 'l')}
        ${colorField('Glass tint', 'ticket', st.ticket, 'l')}
        <button class="btn small" data-action="clear-look" id="clear-look" ${own ? '' : 'disabled'}>Use the shared style</button>
      </div>
    </details>
  </section>`;
}

function memberTab() {
  const m = active();
  const idx = activeIndex();
  const count = P().members.length;
  const stub = stubFields(P());
  const body = P().fields.filter((f) => !stub.includes(f));
  const pv = hasData() ? personValues(personFor(m), P().fields) : null;
  return `
  <section class="section">
    <label class="field"><span>Display name${hasData() ? '<em>matches your data as you type</em>' : ''}</span>
      <input type="text" data-m="name" value="${esc(m.name)}" placeholder="Username" autocomplete="off" ${hasData() ? 'list="people-list"' : ''}></label>
    ${hasData() ? `<datalist id="people-list">${dataIndex().people.map((p) => `<option value="${esc(p.name)}"></option>`).join('')}</datalist>` : ''}
    ${dataBox(m)}
  </section>

  <section class="section">
    <h3 class="section-title">Photo <small>faded + textured on the card</small></h3>
    <div class="photo">
      <button class="photo-thumb${m.avatar ? ' has-img' : ''}" data-action="upload-photo" aria-label="Upload photo"
        style="${m.avatar ? `background-image:url('${esc(m.avatar)}')` : ''}">${m.avatar ? '' : icon.image}</button>
      <div class="photo-actions">
        <button class="btn small" data-action="upload-photo">${m.avatar ? 'Replace' : 'Upload'}</button>
        ${m.avatar ? '<button class="btn small" data-action="reset-photo">Recenter</button><button class="btn small danger" data-action="remove-photo">Remove</button>' : ''}
      </div>
    </div>
    <div class="url-row">
      <input class="input" type="url" id="photo-url" placeholder="…or paste an image link" aria-label="Photo URL">
      <button class="btn small" data-action="load-photo-url">Load</button>
    </div>
    ${m.avatar ? rangeField('Zoom', 'avatarZoom', m.avatarZoom, 1, 4, 0.01, (v) => `${v.toFixed(2)}×`, 'm') : ''}
    ${m.avatar ? '' : '<p class="note">No photo? The card uses a hypercolor gradient in this member’s accent instead.</p>'}
  </section>

  ${lookSection(m)}

  <section class="section">
    <h3 class="section-title">Stats <small>blank = hidden on this card</small></h3>
    ${body.map((f) => valueField(f, m, pv)).join('')}
    ${body.length ? '' : '<p class="note">No fields yet. Add some in the Fields tab.</p>'}
  </section>

  <section class="section">
    <h3 class="section-title">Ticket stub <small>blank = a quiet dash</small></h3>
    ${stub.map((f) => valueField(f, m, pv)).join('')}
    ${stub.length ? '' : '<p class="note">Nothing in the stub. Tick “In stub” on a stat or emoji in the Fields tab.</p>'}
  </section>

  <section class="section">
    <h3 class="section-title">Card</h3>
    <div class="danger-zone">
      <button class="btn small" data-action="move-member" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>Move up</button>
      <button class="btn small" data-action="move-member" data-dir="1" ${idx === count - 1 ? 'disabled' : ''}>Move down</button>
      <button class="btn small" data-action="duplicate-member">Duplicate</button>
      <button class="btn small danger" data-action="delete-member" ${count < 2 ? 'disabled' : ''}>Delete</button>
    </div>
  </section>`;
}

function fieldsTab() {
  const fields = P().fields;
  return `
  <section class="section">
    <h3 class="section-title">Fields <small>shared by every card</small></h3>
    <p class="note">Cards show fields top to bottom in this order, and consecutive stats line up in a row. Tick “In stub” to move a stat or emoji into the ticket stub: up to three, left to right.</p>
    <ul class="schema">
      ${fields.map((f, i) => `
      <li class="schema-item">
        <div class="schema-top">
          <div class="schema-move">
            <button class="icon-btn" data-action="move-field" data-id="${f.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon.up}</button>
            <button class="icon-btn" data-action="move-field" data-id="${f.id}" data-dir="1" ${i === fields.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon.down}</button>
          </div>
          <input type="text" data-f="${f.id}" data-prop="label" value="${esc(f.label)}" aria-label="Field label">
          <button class="icon-btn small" data-action="delete-field" data-id="${f.id}" aria-label="Delete field" title="Delete field">${icon.x}</button>
        </div>
        <div class="schema-bottom">
          <select data-f="${f.id}" data-prop="type" aria-label="Field type">
            ${Object.entries(FIELD_TYPES).map(([k, t]) => `<option value="${k}" ${k === f.type ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
          ${f.type === 'stat' || f.type === 'emoji' ? `<label class="check"><input type="checkbox" data-f="${f.id}" data-prop="stub" ${f.stub ? 'checked' : ''}> In stub</label>` : ''}
          ${f.type === 'stat' && !f.stub ? `<label class="check"><input type="checkbox" data-f="${f.id}" data-prop="wide" ${f.wide ? 'checked' : ''}> Own row</label>` : ''}
        </div>
      </li>`).join('')}
    </ul>
    <div class="add-field">
      ${Object.entries(FIELD_TYPES).map(([k, t]) => `<button class="btn small" data-action="add-field" data-type="${k}">+ ${t.label}</button>`).join('')}
    </div>
  </section>
  <section class="section">
    <h3 class="section-title">Field types</h3>
    ${Object.values(FIELD_TYPES).map((t) => `<p class="note" style="margin:0 0 8px"><strong style="color:var(--ink-2)">${t.label}.</strong> ${esc(t.help)}</p>`).join('')}
  </section>`;
}

function styleTab() {
  const { event: ev, style: st } = P();
  const m = active();
  const own = P().members.filter(hasOwnLook).length;
  return `
  ${hasOwnLook(m) ? `<p class="callout">${esc(m.name || 'This card')} has their own look (Card tab › Look), so the photo, texture and glass settings here don’t change their card.</p>` : ''}
  <section class="section">
    <h3 class="section-title">Randomize <small>${own} of ${P().members.length} with their own look</small></h3>
    <p class="note">Give every card its own accent, photo treatment and effect strengths in one go. Locked colours stay, and each card can still be undone on its own.</p>
    <div class="danger-zone">
      <button class="btn small" data-action="randomize-all">${icon.dice}Randomize every card</button>
      <button class="btn small" data-action="clear-all-looks" ${own ? '' : 'disabled'}>Back to the shared style</button>
    </div>
  </section>

  <section class="section">
    <h3 class="section-title">Event</h3>
    <div class="grid-2">
      <label class="field"><span>Title</span><input type="text" data-e="title" value="${esc(ev.title)}"></label>
      <label class="field"><span>Year</span><input type="text" data-e="year" value="${esc(ev.year)}"></label>
      <label class="field"><span>Subtitle</span><input type="text" data-e="subtitle" value="${esc(ev.subtitle)}"></label>
      <label class="field"><span>Top-right tag</span><input type="text" data-e="admit" value="${esc(ev.admit)}" placeholder="Optional"></label>
    </div>
    <label class="field"><span>Fine print<em>use {name}</em></span><textarea data-e="finePrint" rows="3">${esc(ev.finePrint)}</textarea></label>
  </section>

  <section class="section">
    <h3 class="section-title">Type</h3>
    <label class="field"><span>Display font</span>
      <select data-s="displayFont">${Object.entries(DISPLAY_FONTS).map(([k, f]) => `<option value="${k}" ${k === st.displayFont ? 'selected' : ''}>${f.label}</option>`).join('')}</select></label>
    ${rangeField('Name size <em>all cards</em>', 'nameScale', st.nameScale, 0.5, 1.4, 0.01, pct)}
    ${rangeField('Chromatic aura on name', 'aura', st.aura, 0, 1, 0.01, pct)}
  </section>

  <section class="section">
    <h3 class="section-title">Photo treatment <small>shared</small></h3>
    <label class="field"><span>Style</span>
      <select data-s="imageStyle">${Object.entries(IMAGE_STYLES).map(([k, l]) => `<option value="${k}" ${k === st.imageStyle ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${rangeField('Photo strength', 'imageStrength', st.imageStrength, 0, 1, 0.01, pct)}
  </section>

  <section class="section">
    <h3 class="section-title">Texture &amp; glass <small>shared</small></h3>
    ${rangeField('Film grain', 'grain', st.grain, 0, 1, 0.01, pct)}
    ${rangeField('Glow behind glass', 'glow', st.glow, 0, 1, 0.01, pct)}
    ${rangeField('Glass see-through', 'glass', st.glass, 0, 1, 0.01, pct)}
  </section>

  <section class="section">
    <h3 class="section-title">Colours</h3>
    <div class="grid-2">
      ${colorField('Behind glass', 'bg', st.bg)}
      ${colorField('Ticket', 'ticket', st.ticket)}
      ${colorField('Text', 'ink', st.ink)}
      ${colorField('Labels', 'muted', st.muted)}
    </div>
  </section>

  <section class="section">
    <h3 class="section-title">Export</h3>
    <label class="field"><span>Size<em>transparent PNG</em></span>
      <select data-s="exportScale">
        <option value="1" ${Number(st.exportScale) !== 2 ? 'selected' : ''}>${CARD_W} × ${CARD_H} (Discord)</option>
        <option value="2" ${Number(st.exportScale) === 2 ? 'selected' : ''}>${CARD_W * 2} × ${CARD_H * 2} (print)</option>
      </select></label>
    <p class="note" style="margin:0">Cards export as just the ticket on a transparent background, so the cut-out corners and notches show the Discord chat behind them. The standard size is about 3&nbsp;MB. The large size is around 10&nbsp;MB with grain, right at Discord's free upload limit, so keep it for Nitro or print.</p>
  </section>

  <section class="section">
    <h3 class="section-title">Reset</h3>
    <div class="danger-zone">
      <button class="btn small" data-action="reset-style">Reset style</button>
      <button class="btn small" data-action="new-year" title="Keep fields and style, clear every member's stats">Start a new year</button>
      <button class="btn small danger" data-action="reset-project">Erase everything</button>
    </div>
  </section>`;
}

/** A selector that finds the same control again after the inspector is rebuilt. */
function controlKey(el) {
  if (!el || !$('#inspector').contains(el)) return null;
  const tag = el.tagName.toLowerCase();
  const type = tag === 'input' && el.getAttribute('type') ? `[type="${el.getAttribute('type')}"]` : '';
  for (const k of ['m', 'v', 's', 'e', 'l', 'f']) {
    if (el.dataset[k]) return `${tag}[data-${k}="${CSS.escape(el.dataset[k])}"]${el.dataset.prop ? `[data-prop="${el.dataset.prop}"]` : ''}${type}`;
  }
  if (el.dataset.link !== undefined) return `${tag}[data-link]`;
  return el.id ? `#${CSS.escape(el.id)}` : null;
}

function renderInspector() {
  document.querySelectorAll('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === state.tab));
  const body = $('#inspector');
  const scroll = body.scrollTop;
  // Keep focus and the caret where they were (a name that matches the data
  // rebuilds the card's values while you're still typing it).
  const focused = document.activeElement;
  const key = controlKey(focused);
  let sel = null;
  try { sel = key && focused.selectionStart !== null ? [focused.selectionStart, focused.selectionEnd] : null; } catch { sel = null; }
  body.innerHTML = state.tab === 'fields' ? fieldsTab() : state.tab === 'style' ? styleTab() : memberTab();
  body.scrollTop = scroll;
  const el = key && body.querySelector(key);
  if (el) {
    el.focus({ preventScroll: true });
    if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text control */ }
  }
}

function refreshDataBox() {
  const box = $('#data-box');
  if (box) box.outerHTML = dataBox(active());
}

// ------------------------------------------------------- input binding --

function readInput(t) {
  if (t.type === 'checkbox') return t.checked;
  if (t.type === 'range' || t.type === 'number') return Number(t.value);
  return t.value;
}

const isHex = (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v).trim());

function syncSiblings(t, key, value) {
  // Keep colour picker + hex text (and range + output) in step.
  const root = t.closest('.color-input, .range');
  if (!root) return;
  root.querySelectorAll('input').forEach((el) => { if (el !== t) el.value = value; });
  const out = root.querySelector('output');
  if (out) out.textContent = key === 'avatarZoom' ? `${Number(value).toFixed(2)}×` : `${Math.round(value * 100)}`;
}

$('#inspector').addEventListener('input', (e) => {
  const t = e.target;
  const d = t.dataset;
  const m = active();
  if (d.m === 'name') {
    m.name = t.value;
    delete m.sample;
    // A name that matches someone in the data links the card and fills it in, live.
    const relinked = relinkByName(m);
    changed({ members: true, inspector: relinked });
    if (!relinked) refreshDataBox();
  } else if (d.m) {
    let v = readInput(t);
    if (d.m === 'accent') {
      if (!isHex(v)) return;
      v = v.trim().toLowerCase();
      syncSiblings(t, d.m, v);
      document.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', s.dataset.hex === v));
      m.accentSet = true; // picked by hand: the data's colour won't replace it
    } else syncSiblings(t, d.m, v);
    m[d.m] = v;
    delete m.sample;
    changed({ members: d.m === 'accent' });
  } else if (d.l) {
    // This card's own effects, over the shared style.
    let v = readInput(t);
    if (t.type === 'color' || (t.type === 'text' && t.closest('.color-input'))) {
      if (!isHex(v)) return;
      v = v.trim().toLowerCase();
    }
    syncSiblings(t, d.l, v);
    m.look = { ...(m.look || {}), [d.l]: v };
    delete m.sample;
    const pill = $('#look-pill');
    if (pill) { pill.textContent = 'Own look'; pill.classList.add('on'); }
    const reset = $('#clear-look');
    if (reset) reset.disabled = false;
    changed();
  } else if (d.v) {
    m.values[d.v] = t.value;
    delete m.sample;
    changed({ members: true });
    // Swap "data" for a restore chip (or back) without rebuilding the inputs.
    const meta = t.closest('.field')?.querySelector('.field-meta');
    const f = P().fields.find((x) => x.id === d.v);
    if (meta && f && hasData()) {
      meta.innerHTML = `${dataTag(f, m, personValues(personFor(m), P().fields))}<em>${FIELD_TYPES[f.type].label}</em>`;
    }
  } else if (d.s) {
    let v = readInput(t);
    if (t.type === 'color' || (t.type === 'text' && t.closest('.color-input'))) {
      if (!isHex(v)) return;
    }
    if (d.s === 'exportScale') v = Number(v);
    syncSiblings(t, d.s, v);
    P().style[d.s] = v;
    changed();
  } else if (d.e) {
    P().event[d.e] = t.value;
    changed();
  } else if (d.f) {
    const f = P().fields.find((x) => x.id === d.f);
    if (!f) return;
    f[d.prop] = readInput(t);
    if (d.prop === 'type') delete f.hint; // the example value belonged to the old type
    const structural = d.prop === 'type' || d.prop === 'stub';
    changed({ members: structural, inspector: structural });
  }
});

$('#inspector').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.link === undefined) return;
  const m = active();
  if (t.value) return linkTo(m, t.value);
  // "Not linked": keep the values, stop following the data.
  m.dataKey = '';
  m.dataFilled = {};
  delete m.avatarSrc;
  changed({ members: true, inspector: true });
});

// <details> toggle doesn't bubble; listen in the capture phase.
$('#inspector').addEventListener('toggle', (e) => {
  if (e.target.matches?.('details.more')) state.lookOpen = e.target.open;
}, true);

$('#member-search').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderMembers();
});
$('#member-search').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const first = $('#member-list [data-action]');
  if (first) {
    e.preventDefault();
    first.click();
  }
});

// -------------------------------------------------------- data dialog --
// Files are staged in `state.draft` until Load/Save, so Cancel changes nothing.

const dlg = $('#data-dialog');

function openDataDialog(newSources = []) {
  const p = P();
  const draft = state.draft && dlg.open ? state.draft : {
    sources: p.data.sources.map((src) => ({
      ...src,
      map: src.map.map((t) => (!t || ROLES.includes(t) || p.fields.some((f) => f.id === t) ? t : '')),
      newTypes: columnTypes(src),
    })),
    autoFill: p.data.autoFill,
    overwrite: false,
    fresh: [],
  };
  for (const ns of newSources) {
    // A newer copy of a loaded file replaces it (re-importing after fixing a number):
    // same name, or the same export on another day (same headers).
    const same = (x) => x.fileName === ns.fileName
      || (fileKey(x.fileName) === fileKey(ns.fileName) && x.headers.join('\u0000') === ns.headers.join('\u0000'));
    const i = draft.sources.findIndex(same);
    if (i >= 0) draft.sources[i] = ns;
    else draft.sources.push(ns);
    draft.fresh.push(ns.id);
  }
  state.draft = draft;
  renderDataDialog();
  if (!dlg.open) dlg.showModal();
}

function closeDataDialog() {
  state.draft = null;
  if (dlg.open) dlg.close();
}

function mapOptions(src, i) {
  const t = src.map[i] || '';
  const opt = (v, label) => `<option value="${esc(v)}" ${v === t ? 'selected' : ''}>${esc(label)}</option>`;
  return opt('', 'Skip')
    + `<optgroup label="Who it is">${opt('name', 'Name on the card')}${opt('alias', 'Another name to match')}</optgroup>`
    + `<optgroup label="Card">${opt('accent', 'Accent colour')}${opt('avatar', 'Photo URL')}</optgroup>`
    + (P().fields.length ? `<optgroup label="Fields">${P().fields.map((f) => opt(f.id, f.label)).join('')}</optgroup>` : '')
    + `<optgroup label="Make a new field">${Object.entries(FIELD_TYPES).map(([k, ft]) => opt(`new:${k}`, `New ${ft.label.toLowerCase()} field`)).join('')}</optgroup>`;
}

function sourceBlock(src, idx) {
  const nameCol = src.map.indexOf('name');
  const names = nameCol < 0 ? [] : [...new Set(src.rows.map((r) => normKey(r[nameCol])).filter(Boolean))];
  const matched = names.filter((k) => {
    const person = idx.byKey.get(k);
    return person && P().members.some((m) => !m.sample && (m.dataKey === person.key || person.keys.includes(normKey(m.name))));
  }).length;
  const used = src.map.filter(Boolean).length;
  return `<section class="source">
    <div class="source-head">
      <div><strong>${esc(src.fileName)}</strong>
        <span>${nameCol < 0 ? `${plural(src.rows.length, 'row')}` : `${names.length} ${names.length === 1 ? 'person' : 'people'}`} · ${used} of ${plural(src.headers.length, 'column')} used${matched ? ` · ${matched} already have cards` : ''}</span></div>
      <button type="button" class="btn small ghost danger" data-action="data-remove-source" data-id="${src.id}">Remove</button>
    </div>
    ${nameCol < 0 ? '<p class="warn">Which column has people’s names? Set it to “Name on the card”.</p>' : ''}
    <div class="map-table" role="table" aria-label="Columns in ${esc(src.fileName)}">
      <div class="map-row head" role="row"><span role="columnheader">Column</span><span role="columnheader">Example</span><span role="columnheader">Goes to</span></div>
      ${src.headers.map((h, i) => {
        const sample = sampleValue(src, i);
        return `<div class="map-row${src.map[i] ? '' : ' skipped'}" role="row">
          <span class="map-col" role="cell" title="${esc(h)}">${esc(h)}</span>
          <span class="map-sample" role="cell" title="${esc(sample)}">${esc(sample) || '<i>empty</i>'}</span>
          <span role="cell"><select data-map="${src.id}" data-col="${i}" aria-label="Where “${esc(h)}” goes">${mapOptions(src, i)}</select></span>
        </div>`;
      }).join('')}
    </div>
  </section>`;
}

function renderDataDialog() {
  const d = state.draft;
  if (!d) return;
  const idx = buildIndex(d);
  const total = idx.people.length;
  const missing = peopleWithoutCards(idx).length;
  const ready = d.sources.every((src) => src.map.includes('name'));
  const fresh = d.fresh.length > 0;
  const scroll = $('.modal-body', dlg)?.scrollTop || 0;
  const second = fresh ? 'Load only' : 'Save';
  dlg.innerHTML = `<div class="modal-card">
    <header class="modal-head">
      <div>
        <h2 id="data-title">Your data</h2>
        <p>Load your stats once. Each card fills itself in from the row with the same name, as you type it.</p>
      </div>
      <button type="button" class="icon-btn" data-action="close-data" aria-label="Close">${icon.x}</button>
    </header>
    <div class="modal-body">
      ${d.sources.map((src) => sourceBlock(src, idx)).join('')
        || '<p class="empty-data">No data files loaded. Saving now leaves every card’s values as they are.</p>'}
      <div class="modal-row">
        <button type="button" class="btn small" data-action="data-add-file">${icon.plus}Add a file</button>
        <span>CSV, Excel (.xlsx) or JSON. People in different files join up by name.</span>
      </div>
      <label class="check"><input type="checkbox" data-draft="autoFill" ${d.autoFill ? 'checked' : ''}>
        Fill cards in automatically when their name matches someone</label>
      <label class="check"><input type="checkbox" data-draft="overwrite" ${d.overwrite ? 'checked' : ''}>
        Replace values I’ve changed on cards with the ones in the data</label>
    </div>
    <footer class="modal-foot">
      <span class="modal-sum">${total ? `${total} ${total === 1 ? 'person' : 'people'} · ${total - missing} with a card` : ''}</span>
      <button type="button" class="btn ghost" data-action="close-data">Cancel</button>
      ${missing && ready
        ? `<button type="button" class="btn" data-action="commit-data" title="Keep the data handy; cards fill in when you name them">${second}</button>
           <button type="button" class="btn primary" data-action="commit-data" data-make="1" title="A card for everyone in the data who doesn't have one yet">Make ${plural(missing, 'card')}</button>`
        : `<button type="button" class="btn primary" data-action="commit-data" ${ready ? '' : 'disabled'}>${fresh ? 'Load' : 'Save'}</button>`}
    </footer>
  </div>`;
  $('.modal-body', dlg).scrollTop = scroll;
}

function commitData(make) {
  const d = state.draft;
  if (!d) return;
  if (!d.sources.every((src) => src.map.includes('name'))) {
    return toast('Pick the column with people’s names in every file first.', { error: true });
  }
  const p = P();
  const created = [];
  for (const src of d.sources) {
    src.map = src.map.map((t, i) => {
      if (!t.startsWith('new:')) return t;
      const label = src.headers[i];
      let f = p.fields.find((x) => normHeader(x.label) === normHeader(label));
      if (!f) {
        const type = FIELD_TYPES[t.slice(4)] ? t.slice(4) : 'stat';
        f = { id: uid(), label, type };
        p.fields.push(f);
        created.push(label);
      }
      return f.id;
    });
    // Remember the choices, so a re-upload or next year's export maps itself.
    rememberMap(p.data.memory, src);
  }
  p.data.sources = d.sources.map(({ newTypes, ...src }) => src);
  p.data.autoFill = d.autoFill;
  const overwrite = d.overwrite;
  dataChanged();
  closeDataDialog();

  let msg;
  if (make) {
    const r = makeAllCards({ overwrite });
    msg = `Made ${plural(r.added, 'card')}${r.filled ? `, filled ${r.filled} more` : ''}.`;
  } else {
    const n = linkAll({ overwrite });
    const total = dataIndex().people.length;
    msg = total
      ? `Loaded ${total} ${total === 1 ? 'person' : 'people'}.${n ? ` Filled ${plural(n, 'card')}.` : ''} Type a name on a card, or search the member list, to pull someone in.`
      : 'Data removed. Cards keep their values.';
  }
  if (created.length) msg += ` New field${created.length === 1 ? '' : 's'}: ${created.join(', ')}.`;
  changed({ members: true, inspector: true });
  toast(msg);
}

dlg.addEventListener('change', (e) => {
  const t = e.target;
  const d = state.draft;
  if (!d) return;
  if (t.dataset.map) {
    const src = d.sources.find((x) => x.id === t.dataset.map);
    if (!src) return;
    const i = Number(t.dataset.col);
    if (t.value === 'name') src.map = src.map.map((x) => (x === 'name' ? 'alias' : x)); // one name column per file
    src.map[i] = t.value;
    renderDataDialog();
    $(`select[data-map="${src.id}"][data-col="${i}"]`, dlg)?.focus();
  } else if (t.dataset.draft) {
    d[t.dataset.draft] = t.checked;
  }
});
dlg.addEventListener('close', () => { state.draft = null; });
// Click on the dim backdrop (not a drag that ends there) closes it.
let downOnBackdrop = false;
dlg.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === dlg; });
dlg.addEventListener('click', (e) => { if (downOnBackdrop && e.target === dlg) closeDataDialog(); });
dlg.addEventListener('dragover', (e) => e.preventDefault());
dlg.addEventListener('drop', (e) => {
  e.preventDefault();
  handleFiles(e.dataTransfer.files);
});

// ------------------------------------------------------------ actions --

function selectMember(id) {
  if (!P().members.some((m) => m.id === id)) return;
  P().activeId = id;
  changed({ members: true, inspector: state.tab === 'member' });
  $(`.member-item[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}

function step(dir) {
  const ms = P().members;
  const i = (activeIndex() + dir + ms.length) % ms.length;
  selectMember(ms[i].id);
}

function pickFiles(id) {
  return new Promise((resolve) => {
    const input = $(id);
    input.value = '';
    input.onchange = () => resolve(Array.from(input.files || []));
    input.click();
  });
}
const pickFile = async (id) => (await pickFiles(id))[0] || null;

async function setPhoto(file) {
  try {
    const m = active();
    m.avatar = await fileToDataUrl(file);
    Object.assign(m, { avatarZoom: 1, avatarX: 0.5, avatarY: 0.4 });
    delete m.avatarSrc; // their own photo now: the data won't replace it
    delete m.photoOff;
    delete m.sample;
    changed({ members: true, inspector: state.tab === 'member' });
  } catch (err) {
    toast(err.message || 'Could not read that image.', { error: true });
  }
}

async function exportAll() {
  const members = P().members;
  const scale = Number(P().style.exportScale) || 1;
  const files = [];
  try {
    for (let i = 0; i < members.length; i++) {
      toast(`Rendering ${members[i].name || 'card'} (${i + 1}/${members.length})…`, { sticky: true, progress: i / members.length });
      const blob = await renderToBlob(members[i], scale);
      files.push({ name: fileName(members[i], i), data: new Uint8Array(await blob.arrayBuffer()) });
    }
    download(makeZip(files), `${slug(P().event.title)}-recap-${slug(P().event.year)}.zip`);
    toast(`Exported ${files.length} card${files.length === 1 ? '' : 's'}.`);
  } catch (err) {
    console.error(err);
    toast(`Export failed: ${err.message}`, { error: true });
  }
}

function downloadCsv() {
  const fields = P().fields;
  const rows = [['name', 'accent', 'avatar_url', ...fields.map((f) => f.label)]];
  for (const m of P().members) {
    rows.push([m.name, m.accent, m.avatar && !m.avatar.startsWith('data:') ? m.avatar : '',
      ...fields.map((f) => (isImageValue(m.values[f.id]) ? '' : m.values[f.id] ?? ''))]);
  }
  download(new Blob([toCsv(rows)], { type: 'text/csv' }), `${slug(P().event.title)}-recap-${slug(P().event.year)}.csv`);
  toast('Spreadsheet downloaded. Fill it in, then use Import CSV.');
}

function saveProject() {
  const data = JSON.stringify({ ...P(), savedAt: new Date().toISOString() });
  download(new Blob([data], { type: 'application/json' }), `${slug(P().event.title)}-recap-${slug(P().event.year)}.json`);
  toast('Project saved. Keep this file as a backup, or open it on another computer.');
}

function openProject(data) {
  state.project = normalizeProject(data);
  state.looks.clear();
  dataChanged();
  changed({ members: true, inspector: true });
  toast(`Opened project with ${P().members.length} members.`);
}

/**
 * Anything dropped or picked: a photo goes on the current card, a saved
 * project opens, and data files (CSV, TSV, Excel, JSON) open the data dialog.
 */
async function handleFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  if (files.every((f) => f.type.startsWith('image/'))) return setPhoto(files[0]);
  const sources = [];
  for (const f of files) {
    if (f.type.startsWith('image/')) continue;
    try {
      const res = await readDataFile(f);
      if (res.project) return openProject(res.project);
      for (const t of res.tables) {
        try {
          sources.push(tableToSource(t.name, t.rows, P()));
        } catch (err) {
          toast(`Couldn’t use ${t.name}: ${err.message}.`, { error: true });
        }
      }
    } catch (err) {
      toast(`Couldn’t read ${f.name}: ${err.message}.`, { error: true });
    }
  }
  if (sources.length) openDataDialog(sources);
}

// ---------------------------------------------------------- randomize --

function pushLook(m) {
  const stack = state.looks.get(m.id) || [];
  stack.push(structuredClone({ accent: m.accent, look: m.look ?? null, seed: m.seed ?? null, accentSet: !!m.accentSet }));
  if (stack.length > 40) stack.shift();
  state.looks.set(m.id, stack);
}

function randomize(m, others) {
  pushLook(m);
  const r = randomLook(P(), m, others);
  Object.assign(m, { accent: r.accent, look: r.look, seed: r.seed });
  if (!m.lockAccent) m.accentSet = true; // chosen now; the data's colour won't replace it
  delete m.sample;
}

function undoLook(m) {
  const prev = state.looks.get(m.id)?.pop();
  if (!prev) return false;
  m.accent = prev.accent;
  m.accentSet = prev.accentSet;
  if (prev.look) m.look = prev.look; else delete m.look;
  if (prev.seed) m.seed = prev.seed; else delete m.seed;
  return true;
}

const actions = {
  'select-member': (el) => selectMember(el.dataset.id),
  prev: () => step(-1),
  next: () => step(1),
  tab: (el) => { state.tab = el.dataset.tab; renderInspector(); },
  'add-member': () => {
    const m = blankMember(nextAccent(P().members));
    P().members.push(m);
    P().activeId = m.id;
    state.tab = 'member';
    changed({ members: true, inspector: true });
    setTimeout(() => { const i = $('[data-m="name"]'); i?.focus(); i?.select(); }, 0);
  },
  'duplicate-member': () => {
    const src = active();
    const copy = { ...structuredClone(src), id: uid(), name: `${src.name} copy` };
    delete copy.sample;
    P().members.splice(activeIndex() + 1, 0, copy);
    P().activeId = copy.id;
    changed({ members: true, inspector: true });
  },
  'delete-member': () => {
    const m = active();
    if (P().members.length < 2 || !confirm(`Delete ${m.name || 'this card'}?`)) return;
    const i = activeIndex();
    P().members.splice(i, 1);
    P().activeId = P().members[Math.min(i, P().members.length - 1)].id;
    changed({ members: true, inspector: true });
  },
  'move-member': (el) => {
    const i = activeIndex(), j = i + Number(el.dataset.dir);
    const ms = P().members;
    if (j < 0 || j >= ms.length) return;
    [ms[i], ms[j]] = [ms[j], ms[i]];
    changed({ members: true, inspector: true });
  },
  'set-accent': (el) => {
    Object.assign(active(), { accent: el.dataset.hex, accentSet: true });
    changed({ members: true, inspector: true });
  },
  'accent-from-photo': async () => {
    const img = await loadImage(active().avatar);
    const c = img && extractAccent(img);
    if (!c) return toast('Couldn’t find a strong colour in that photo.', { error: true });
    Object.assign(active(), { accent: c, accentSet: true });
    changed({ members: true, inspector: true });
  },
  'lock-accent': () => {
    const m = active();
    m.lockAccent = !m.lockAccent;
    changed({ inspector: true });
  },
  randomize: () => {
    const m = active();
    randomize(m, P().members.filter((x) => x !== m).map((x) => x.accent));
    changed({ members: true, inspector: true });
  },
  'undo-look': () => {
    if (undoLook(active())) changed({ members: true, inspector: true });
  },
  'clear-look': () => {
    const m = active();
    pushLook(m);
    delete m.look;
    changed({ inspector: true });
  },
  'randomize-all': () => {
    const n = P().members.length;
    if (n > 1 && !confirm(`Give all ${n} cards a random colour and effects? Locked colours stay, and Undo works card by card.`)) return;
    const done = [];
    for (const m of P().members) {
      randomize(m, done);
      done.push(m.accent);
    }
    changed({ members: true, inspector: true });
    toast(`Randomized ${plural(n, 'card')}. Use Undo on any card to step it back.`);
  },
  'clear-all-looks': () => {
    if (!confirm('Put every card back on the shared style? Accent colours stay.')) return;
    for (const m of P().members) {
      if (!hasOwnLook(m)) continue;
      pushLook(m);
      delete m.look;
    }
    changed({ inspector: true });
  },
  'upload-photo': async () => setPhoto(await pickFile('#file-photo')),
  'remove-photo': () => {
    const m = active();
    m.avatar = null;
    if (m.avatarSrc) m.photoOff = true; // don't bring the data's photo straight back
    delete m.avatarSrc;
    changed({ members: true, inspector: true });
  },
  'reset-photo': () => {
    Object.assign(active(), { avatarZoom: 1, avatarX: 0.5, avatarY: 0.4 });
    changed({ inspector: true });
  },
  'load-photo-url': async () => {
    const url = $('#photo-url')?.value.trim();
    if (!url) return;
    try {
      toast('Loading photo…', { sticky: true });
      active().avatar = await urlToDataUrl(url);
      Object.assign(active(), { avatarZoom: 1, avatarX: 0.5, avatarY: 0.4 });
      delete active().avatarSrc;
      delete active().photoOff;
      changed({ members: true, inspector: true });
      toast('Photo added.');
    } catch (err) {
      toast(err.message, { error: true });
    }
  },
  'emoji-upload': async (el) => {
    const file = await pickFile('#file-emoji');
    if (!file) return;
    try {
      active().values[el.dataset.id] = await fileToDataUrl(file, 256, true);
      changed({ members: true, inspector: true });
    } catch (err) {
      toast(err.message, { error: true });
    }
  },
  'emoji-clear': (el) => { active().values[el.dataset.id] = ''; changed({ members: true, inspector: true }); },
  'add-field': (el) => {
    const type = el.dataset.type;
    P().fields.push({ id: uid(), label: `New ${FIELD_TYPES[type].label.toLowerCase()}`, type });
    changed({ members: true, inspector: true });
    setTimeout(() => { const inputs = document.querySelectorAll('.schema-item input[type=text]'); inputs[inputs.length - 1]?.select(); }, 0);
  },
  'delete-field': (el) => {
    const f = P().fields.find((x) => x.id === el.dataset.id);
    if (!f) return;
    const used = P().members.filter((m) => String(m.values[f.id] ?? '').trim()).length;
    if (used && !confirm(`Delete “${f.label}”? ${used} card${used === 1 ? ' has' : 's have'} a value for it.`)) return;
    P().fields = P().fields.filter((x) => x !== f);
    for (const m of P().members) delete m.values[f.id];
    changed({ members: true, inspector: true });
  },
  'move-field': (el) => {
    const fs = P().fields;
    const i = fs.findIndex((x) => x.id === el.dataset.id), j = i + Number(el.dataset.dir);
    if (j < 0 || j >= fs.length) return;
    [fs[i], fs[j]] = [fs[j], fs[i]];
    changed({ inspector: true });
  },
  download: async () => {
    const m = active();
    try {
      const blob = await renderToBlob(m, Number(P().style.exportScale) || 1);
      download(blob, fileName(m, activeIndex()));
    } catch (err) {
      console.error(err);
      toast(`Download failed: ${err.message}`, { error: true });
    }
  },
  'export-all': exportAll,
  data: async () => (hasData() ? openDataDialog() : handleFiles(await pickFiles('#file-data'))),
  'data-add-file': async () => handleFiles(await pickFiles('#file-data')),
  'data-remove-source': (el) => {
    if (!state.draft) return;
    state.draft.sources = state.draft.sources.filter((x) => x.id !== el.dataset.id);
    renderDataDialog();
  },
  'close-data': closeDataDialog,
  'commit-data': (el) => commitData(el.dataset.make === '1'),
  'add-from-data': (el) => {
    const person = dataIndex().byKey.get(el.dataset.key);
    if (!person) return;
    const m = addFromData(person);
    P().activeId = m.id;
    state.tab = 'member';
    state.search = '';
    $('#member-search').value = '';
    changed({ members: true, inspector: true });
    $(`.member-item[data-id="${m.id}"]`)?.scrollIntoView({ block: 'nearest' });
  },
  'add-all-from-data': () => {
    const n = peopleWithoutCards().length;
    if (n > 25 && !confirm(`Make ${n} cards from your data?`)) return;
    const r = makeAllCards();
    changed({ members: true, inspector: true });
    toast(`Made ${plural(r.added, 'card')} from your data.`);
  },
  'link-data': (el) => linkTo(active(), el.dataset.key),
  'fill-from-data': () => {
    const m = active();
    const person = personFor(m);
    if (!person) return;
    syncMember(m, person, { overwrite: true });
    changed({ members: true, inspector: true });
    toast(`${m.name || 'Card'} now matches your data.`);
  },
  'use-data': (el) => {
    const m = active();
    const dv = personValues(personFor(m), P().fields).values[el.dataset.id];
    if (dv === undefined) return;
    m.values[el.dataset.id] = dv;
    m.dataFilled = { ...(m.dataFilled || {}), [el.dataset.id]: dv };
    changed({ members: true, inspector: true });
  },
  'download-csv': downloadCsv,
  'save-project': saveProject,
  'open-project': async () => handleFiles(await pickFiles('#file-project')),
  'reset-style': () => {
    if (!confirm('Reset fonts, colours and effects to the defaults?')) return;
    P().style = defaultProject().style;
    changed({ inspector: true });
  },
  'new-year': () => {
    if (!confirm('Clear every member’s stats and the loaded data files (keeping names, photos, fields and style)?')) return;
    for (const m of P().members) {
      m.values = {};
      m.dataFilled = {};
    }
    P().data.sources = [];
    dataChanged();
    const y = parseInt(P().event.year, 10);
    if (y) P().event.year = String(y + 1);
    changed({ members: true, inspector: true });
    toast('Fresh year. Happy recapping!');
  },
  'reset-project': () => {
    if (!confirm('Erase all members, photos and settings? Save a project file first if you might want them back.')) return;
    state.project = freshProject();
    state.looks.clear();
    dataChanged();
    changed({ members: true, inspector: true });
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]') || dlg.open) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'r' || e.key === 'R') actions.randomize();
});

// ---------------------------------------------------- drag & drop files --

const stage = $('#stage');
let dragDepth = 0;
stage.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; stage.classList.add('dragover'); } });
stage.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; stage.classList.remove('dragover'); } });
stage.addEventListener('dragover', (e) => e.preventDefault());
stage.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  stage.classList.remove('dragover');
  handleFiles(e.dataTransfer.files);
});

// ---------------------------------------- drag / wheel to frame the photo --

const canvas = $('#card');
function toCard(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * CARD_W, y: ((e.clientY - r.top) / r.height) * CARD_H };
}
function inHero(pt) {
  const h = state.geometry?.hero;
  return h?.geo && pt.x >= h.x && pt.x <= h.x + h.w && pt.y >= h.y && pt.y <= h.y + h.h;
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  const pt = toCard(e);
  if (!inHero(pt)) return;
  const m = active();
  drag = { pt, x: m.avatarX, y: m.avatarY };
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const { hero } = state.geometry;
  const pt = toCard(e);
  const m = active();
  const ox = hero.geo.dw - hero.w, oy = hero.geo.dh - hero.h;
  if (ox > 1) m.avatarX = Math.max(0, Math.min(1, drag.x - (pt.x - drag.pt.x) / ox));
  if (oy > 1) m.avatarY = Math.max(0, Math.min(1, drag.y - (pt.y - drag.pt.y) / oy));
  scheduleRender();
});
const endDrag = () => {
  if (!drag) return;
  drag = null;
  canvas.classList.remove('dragging');
  persist();
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  if (!inHero(toCard(e))) return;
  e.preventDefault();
  const m = active();
  m.avatarZoom = Math.max(1, Math.min(4, (Number(m.avatarZoom) || 1) * Math.exp(-e.deltaY * 0.0015)));
  const slider = $('[data-m="avatarZoom"]');
  if (slider) {
    slider.value = m.avatarZoom;
    syncSiblings(slider, 'avatarZoom', m.avatarZoom);
  }
  scheduleRender();
  persist();
}, { passive: false });

// --------------------------------------------------------------- boot --

function freshProject() {
  const p = defaultProject();
  p.members[0].sample = true;
  return p;
}

async function boot() {
  const saved = await storage.load('project');
  state.project = saved ? normalizeProject(saved) : freshProject();
  await ensureFonts();
  renderMembers();
  renderInspector();
  applyAccent();
  updateDataButton();
  scheduleRender();
  $('#save-state').textContent = saved ? 'Saved' : '';
  // Store an upgraded project right away, so migration runs once (with stable field ids).
  if (saved && saved.version !== PROJECT_VERSION) persist();
}

boot();
