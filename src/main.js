import { drawCard, stubFields, CARD_W, CARD_H } from './render.js';
import {
  FIELD_TYPES, ACCENTS, DISPLAY_FONTS, IMAGE_STYLES,
  defaultProject, normalizeProject, blankMember, nextAccent, uid, slug, PROJECT_VERSION,
  ROSTER, rosterVoice, CARD_EVENT_KEYS, cardProject,
} from './state.js';
import { buildDataset, matchCards, personValues, personLabel } from './dataset.js';
import { loadImage, loadEmoji, fileToDataUrl, urlToDataUrl, isImageValue } from './assets.js';
import { extractAccent, onColor } from './color.js';
import { parseCsv, toCsv } from './csv.js';
import { makeZip } from './zip.js';
import { parseList as parsePasted, matchRows, nameKey, valueText } from './paste.js';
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
};

const P = () => state.project;
const active = () => P().members.find((m) => m.id === P().activeId) || P().members[0];
const activeIndex = () => P().members.indexOf(active());

// ------------------------------------------------------------ fonts --

async function ensureFonts(text = '') {
  const sample = `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ${text}`;
  await Promise.all(FONT_SPECS.map((f) => document.fonts.load(f, sample).catch(() => {})));
}

function cardText(member) {
  const p = cardProject(P(), member);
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
  scheduleRender();
  persist();
}

// ------------------------------------------------------------- toast --

let toastTimer = 0;
function toast(msg, { error = false, sticky = false, progress = null, duration = 0 } = {}) {
  const el = $('#toast');
  el.className = `toast show${error ? ' error' : ''}`;
  el.innerHTML = `${esc(msg)}${progress !== null ? `<div class="progress"><i style="width:${Math.round(progress * 100)}%"></i></div>` : ''}`;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => el.classList.remove('show'), duration || (error ? 6000 : 3200));
}
$('#toast').addEventListener('click', () => $('#toast').classList.remove('show'));

// ------------------------------------------------------ member list --

function applyAccent() {
  const accent = active().accent;
  document.documentElement.style.setProperty('--accent', accent);
  document.documentElement.style.setProperty('--on-accent', onColor(accent));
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
  list.innerHTML = items.length
    ? items
        .map(({ m, i }) => {
          const n = filledCount(m);
          const noRow = P().dataset && !m.dataKey;
          const initial = esc((Array.from(String(m.name || '?').trim())[0] || '?').toUpperCase());
          return `<li class="member-item" role="option" data-action="select-member" data-id="${m.id}"
              aria-selected="${m.id === P().activeId}" style="--m-accent:${esc(m.accent)};--m-on:${onColor(m.accent)}">
            ${m.avatar ? `<img class="avatar" src="${esc(m.avatar)}" alt="">` : `<span class="avatar">${initial}</span>`}
            <span class="member-meta"><strong>${esc(m.name || 'Untitled')}</strong><span>${String(i + 1).padStart(2, '0')}${noRow ? '<b class="no-row" title="Not linked to a spreadsheet row yet"> · no row</b>' : ''}${m.style || m.event ? '<b class="own-style" title="Has style settings of its own (Style tab)"> · own style</b>' : ''}</span></span>
            <span class="fill${n === total ? ' done' : ''}" title="${n} of ${total} fields filled">${n}/${total}</span>
          </li>`;
        })
        .join('')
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
};

function rangeField(label, key, value, min, max, step, fmt = (v) => `${Math.round(v * 100)}`, scope = 's', cls = '') {
  return `<label class="field${cls}"><span>${label}</span>
    <div class="range"><input type="range" data-${scope}="${key}" min="${min}" max="${max}" step="${step}" value="${value}">
    <output>${fmt(Number(value))}</output></div></label>`;
}

function colorField(label, key, value, cls = '') {
  return `<label class="field${cls}"><span>${lbl(label)}</span>
    <div class="color-input"><input type="color" data-s="${key}" value="${esc(value)}" aria-label="${label}">
    <input type="text" data-s="${key}" value="${esc(value)}" spellcheck="false" aria-label="${label} hex"></div></label>`;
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

const valueField = (f, m) =>
  `<label class="field"><span>${esc(f.label)}<em>${FIELD_TYPES[f.type].label}</em></span>${valueInput(f, m)}</label>`;

/** Which spreadsheet row fills this card, with a picker to choose any row by hand. */
function dataSection(m) {
  const ds = P().dataset;
  if (!ds) {
    return `<section class="section">
      <h3 class="section-title">Spreadsheet row</h3>
      <p class="note" style="margin:0">Use <b>Import CSV</b> and each card fills in from its person's row. Anyone it can't match by name, like a different Discord name, can be picked here.</p>
    </section>`;
  }
  const person = ds.people.find((x) => x.key === m.dataKey) || null;
  const owners = new Map(P().members.filter((x) => x !== m && x.dataKey).map((x) => [x.dataKey, x.name]));
  const options = [...ds.people].sort(byName).map((x) => {
    const on = owners.get(x.key);
    return `<option value="${esc(x.key)}" ${x === person ? 'selected' : ''}>${esc(personLabel(x) + (on ? ` (now on ${on})` : ''))}</option>`;
  }).join('');
  return `<section class="section data-row${person ? '' : ' is-unlinked'}">
    <h3 class="section-title">Spreadsheet row <small>${esc(ds.fileName)}</small></h3>
    <label class="field"><span>Stats from</span>
      <select data-link aria-label="Spreadsheet row for ${esc(m.name)}">
        <option value="" ${person ? '' : 'selected'}>No row: pick who ${esc(m.name || 'this is')} is</option>
        ${options}
      </select></label>
    <p class="note data-note">${person
      ? `Filled in from ${esc(person.name)}’s row. Pick someone else to refill this card. Values you type below are kept until you pick again.`
      : `<b>Not linked yet.</b> Pick ${esc(m.name || 'this card')} in the list to fill in their stats from the spreadsheet.`}</p>
    <button class="btn small" data-action="open-matches">Match every card…</button>
  </section>`;
}

function memberTab() {
  const m = active();
  const idx = activeIndex();
  const count = P().members.length;
  const stub = stubFields(P());
  const body = P().fields.filter((f) => !stub.includes(f));
  return `
  <section class="section">
    <label class="field"><span>Display name</span>
      <input type="text" data-m="name" value="${esc(m.name)}" placeholder="Username" autocomplete="off"></label>
  </section>

  ${dataSection(m)}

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

  <section class="section">
    <h3 class="section-title">Accent colour</h3>
    <div class="swatches">
      ${ACCENTS.map((a) => `<button class="swatch" style="--c:${a.hex}" data-action="set-accent" data-hex="${a.hex}"
        aria-pressed="${a.hex.toLowerCase() === String(m.accent).toLowerCase()}" title="${a.name}" aria-label="${a.name}"></button>`).join('')}
    </div>
    <div class="color-row">
      <div class="color-input"><input type="color" data-m="accent" value="${esc(m.accent)}" aria-label="Custom accent">
        <input type="text" data-m="accent" value="${esc(m.accent)}" spellcheck="false" aria-label="Accent hex"></div>
      ${m.avatar ? '<button class="btn small" data-action="accent-from-photo" title="Pick a vivid colour from their photo">Match photo</button>' : ''}
    </div>
  </section>

  <section class="section">
    <h3 class="section-title">Stats <small>blank = hidden on this card</small></h3>
    ${body.map((f) => valueField(f, m)).join('')}
    ${body.length ? '' : '<p class="note">No fields yet. Add some in the Fields tab.</p>'}
  </section>

  <section class="section">
    <h3 class="section-title">Ticket stub <small>blank = a quiet dash</small></h3>
    ${stub.map((f) => valueField(f, m)).join('')}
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

// ------------------------------------------------- per-card style --
// project.style and project.event are the shared look: what new cards get, and
// what every card uses for a setting it hasn't changed. member.style and
// member.event hold the settings changed on that card only (cardProject() in
// state.js puts them together). The Style tab edits the card that's open.

const STYLE_SECTIONS = {
  event: { name: 'Event text', keys: ['title', 'year', 'subtitle', 'admit', 'finePrint'] },
  type: { name: 'Type', keys: ['displayFont', 'nameScale', 'aura'] },
  photo: { name: 'Photo treatment', keys: ['imageStyle', 'imageStrength'] },
  texture: { name: 'Texture & glass', keys: ['grain', 'glow', 'glass'] },
  colours: { name: 'Colours', keys: ['bg', 'ticket', 'ink', 'muted'] },
};
const ALL_STYLE_KEYS = Object.values(STYLE_SECTIONS).flatMap((x) => x.keys);
const partOf = (key) => (CARD_EVENT_KEYS.includes(key) ? 'event' : 'style');
const sameSetting = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const isOwn = (m, key) => !!m[partOf(key)] && key in m[partOf(key)];
const ownCount = (m) => ALL_STYLE_KEYS.filter((k) => isOwn(m, k)).length;

/** Drop one of a card's own settings, so it follows the shared look again. */
function clearOwn(m, key) {
  const part = partOf(key);
  if (!m[part]) return;
  delete m[part][key];
  if (!Object.keys(m[part]).length) delete m[part];
}

/** Set a style or event setting on this card only. The same as the shared value = not its own. */
function setOwn(m, key, value) {
  const part = partOf(key);
  if (sameSetting(value, P()[part][key])) return clearOwn(m, key);
  m[part] = { ...(m[part] || {}), [key]: value };
}

/** A label with a dot that shows when the setting is changed on this card only. */
const lbl = (text) => `<b class="lbl">${text}</b>`;

function sectionHead(id) {
  const { name } = STYLE_SECTIONS[id];
  return `<h3 class="section-title">${esc(name)}
    <button class="btn tiny" data-action="style-apply-all" data-section="${id}" title="Use this card's ${esc(name.toLowerCase())} on every card">Apply to all cards</button></h3>`;
}

function styleScope(m) {
  const n = ownCount(m);
  return `<span class="scope-count">${n
    ? `<i class="own-dot"></i>${n} setting${n === 1 ? '' : 's'} changed on this card only`
    : 'Uses the shared look'}</span>`;
}

function styleTab() {
  const m = active();
  const { event: ev, style: st } = cardProject(P(), m);
  const pct = (v) => `${Math.round(v * 100)}`;
  const own = (key) => (isOwn(m, key) ? ' is-own' : '');
  const text = (key, label, extra = '') =>
    `<label class="field${own(key)}"><span>${lbl(label)}</span><input type="text" data-e="${key}" value="${esc(ev[key])}" ${extra}></label>`;
  return `
  <section class="section style-scope">
    <p class="note">Style is set <b>card by card</b>. Everything here changes <b>${esc(m.name || 'this card')}</b> only. To use it on every card, press <b>Apply to all cards</b> on that section.</p>
    <div class="scope-row" id="style-scope">${styleScope(m)}</div>
    <div class="danger-zone">
      <button class="btn small" data-action="style-apply-everything" title="Make every card look like this one">Apply whole style to all cards</button>
      <button class="btn small" data-action="style-reset-card" ${ownCount(m) ? '' : 'disabled'} title="Undo the changes made on this card, so it uses the shared look again">Reset this card</button>
    </div>
  </section>

  <section class="section">
    ${sectionHead('event')}
    <div class="grid-2">
      ${text('title', 'Title')}
      ${text('year', 'Year')}
      ${text('subtitle', 'Subtitle')}
      ${text('admit', 'Top-right tag', 'placeholder="Optional"')}
    </div>
    <label class="field${own('finePrint')}"><span>${lbl('Fine print')}<em>use {name}</em></span><textarea data-e="finePrint" rows="3">${esc(ev.finePrint)}</textarea></label>
  </section>

  <section class="section">
    ${sectionHead('type')}
    <label class="field${own('displayFont')}"><span>${lbl('Display font')}</span>
      <select data-s="displayFont">${Object.entries(DISPLAY_FONTS).map(([k, f]) => `<option value="${k}" ${k === st.displayFont ? 'selected' : ''}>${f.label}</option>`).join('')}</select></label>
    ${rangeField(lbl('Name size'), 'nameScale', st.nameScale, 0.5, 1.4, 0.01, pct, 's', own('nameScale'))}
    ${rangeField(lbl('Chromatic aura on name'), 'aura', st.aura, 0, 1, 0.01, pct, 's', own('aura'))}
  </section>

  <section class="section">
    ${sectionHead('photo')}
    <label class="field${own('imageStyle')}"><span>${lbl('Style')}</span>
      <select data-s="imageStyle">${Object.entries(IMAGE_STYLES).map(([k, l]) => `<option value="${k}" ${k === st.imageStyle ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${rangeField(lbl('Photo strength'), 'imageStrength', st.imageStrength, 0, 1, 0.01, pct, 's', own('imageStrength'))}
  </section>

  <section class="section">
    ${sectionHead('texture')}
    ${rangeField(lbl('Film grain'), 'grain', st.grain, 0, 1, 0.01, pct, 's', own('grain'))}
    ${rangeField(lbl('Glow behind glass'), 'glow', st.glow, 0, 1, 0.01, pct, 's', own('glow'))}
    ${rangeField(lbl('Glass see-through'), 'glass', st.glass, 0, 1, 0.01, pct, 's', own('glass'))}
  </section>

  <section class="section">
    ${sectionHead('colours')}
    <div class="grid-2">
      ${colorField('Behind glass', 'bg', st.bg, own('bg'))}
      ${colorField('Ticket', 'ticket', st.ticket, own('ticket'))}
      ${colorField('Text', 'ink', st.ink, own('ink'))}
      ${colorField('Labels', 'muted', st.muted, own('muted'))}
    </div>
  </section>

  <section class="section">
    <h3 class="section-title">Export <small>every card</small></h3>
    <label class="field"><span>Size<em>transparent PNG</em></span>
      <select data-s="exportScale">
        <option value="1" ${Number(P().style.exportScale) !== 2 ? 'selected' : ''}>${CARD_W} × ${CARD_H} (Discord)</option>
        <option value="2" ${Number(P().style.exportScale) === 2 ? 'selected' : ''}>${CARD_W * 2} × ${CARD_H * 2} (print)</option>
      </select></label>
    <p class="note" style="margin:0">Cards export as just the ticket on a transparent background, so the cut-out corners and notches show the Discord chat behind them. The standard size is about 3&nbsp;MB. The large size is around 10&nbsp;MB with grain, right at Discord's free upload limit, so keep it for Nitro or print.</p>
  </section>

  <section class="section">
    <h3 class="section-title">Reset</h3>
    <div class="danger-zone">
      <button class="btn small" data-action="reset-style" title="Put fonts, colours and effects back to the defaults on every card">Reset every card's style</button>
      <button class="btn small" data-action="new-year" title="Keep fields and style, clear every member's stats">Start a new year</button>
      <button class="btn small danger" data-action="reset-project">Erase everything</button>
    </div>
  </section>`;
}

/** After a Style tab edit: show which settings are this card's own, without rebuilding the panel. */
function markOwn(t, key) {
  const m = active();
  t.closest('.field')?.classList.toggle('is-own', isOwn(m, key));
  const scope = $('#style-scope');
  if (scope) scope.innerHTML = styleScope(m);
  const reset = $('[data-action="style-reset-card"]');
  if (reset) reset.disabled = !ownCount(m);
}

/** Make every card use this card's settings for `keys`. */
function applyToAll(keys, what) {
  const p = P();
  const m = active();
  const look = cardProject(p, m);
  const others = p.members.filter((o) => o !== m && keys.some((k) => isOwn(o, k)));
  if (others.length && !confirm(`Use ${m.name || 'this card'}’s ${what} on every card?\n\n${others.length} other card${others.length === 1 ? ' has' : 's have'} ${what} of ${others.length === 1 ? 'its' : 'their'} own (${listOf(others.map((o) => o.name), 5)}). ${others.length === 1 ? 'It' : 'They'}’ll be replaced.`)) return;
  for (const k of keys) p[partOf(k)][k] = look[partOf(k)][k];
  for (const o of p.members) for (const k of keys) clearOwn(o, k);
  changed({ inspector: true });
  toast(`Every card now uses ${m.name || 'this card'}’s ${what}.`);
}

function renderInspector() {
  document.querySelectorAll('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === state.tab));
  const body = $('#inspector');
  const scroll = body.scrollTop;
  body.innerHTML = state.tab === 'fields' ? fieldsTab() : state.tab === 'style' ? styleTab() : memberTab();
  body.scrollTop = scroll;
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
  if (d.m) {
    let v = readInput(t);
    if (d.m === 'accent') {
      if (!isHex(v)) return;
      v = v.trim().toLowerCase();
      syncSiblings(t, d.m, v);
      document.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', s.dataset.hex === v));
    } else syncSiblings(t, d.m, v);
    m[d.m] = v;
    delete m.sample;
    // Ranked lists on other cards show this card's name for its person.
    if (d.m === 'name' && P().dataset) refill();
    changed({ members: d.m === 'name' || d.m === 'accent' });
  } else if ('link' in d) {
    linkCard(m, t.value);
  } else if (d.v) {
    m.values[d.v] = t.value;
    delete m.sample;
    changed({ members: true });
  } else if (d.s) {
    let v = readInput(t);
    if (t.type === 'color' || (t.type === 'text' && t.closest('.color-input'))) {
      if (!isHex(v)) return;
      v = v.trim().toLowerCase();
    }
    syncSiblings(t, d.s, v);
    if (d.s === 'exportScale') {
      P().style.exportScale = Number(v); // export size is the same for every card
      return changed();
    }
    // Style is per card: this changes the open card only.
    const had = ownCount(m) > 0;
    setOwn(m, d.s, v);
    markOwn(t, d.s);
    changed({ members: had !== ownCount(m) > 0 });
  } else if (d.e) {
    const had = ownCount(m) > 0;
    setOwn(m, d.e, t.value);
    markOwn(t, d.e);
    changed({ members: had !== ownCount(m) > 0 });
  } else if (d.f) {
    const f = P().fields.find((x) => x.id === d.f);
    if (!f) return;
    f[d.prop] = readInput(t);
    if (d.prop === 'type') delete f.hint; // the example value belonged to the old type
    const structural = d.prop === 'type' || d.prop === 'stub';
    changed({ members: structural, inspector: structural });
  }
});

$('#member-search').addEventListener('input', (e) => {
  state.search = e.target.value;
  renderMembers();
});

// ------------------------------------------------------------ actions --

function selectMember(id) {
  if (!P().members.some((m) => m.id === id)) return;
  P().activeId = id;
  changed({ members: true, inspector: state.tab !== 'fields' });
  $(`.member-item[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
}

function step(dir) {
  const ms = P().members;
  const i = (activeIndex() + dir + ms.length) % ms.length;
  selectMember(ms[i].id);
}

function pickFile(id) {
  return new Promise((resolve) => {
    const input = $(id);
    input.value = '';
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

async function setPhoto(file) {
  try {
    const m = active();
    m.avatar = await fileToDataUrl(file);
    Object.assign(m, { avatarZoom: 1, avatarX: 0.5, avatarY: 0.4 });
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

/** A short, readable list: "a, b, c and 4 more". */
function listOf(items, max = 6) {
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')} and ${items.length - max} more`;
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

// ------------------------------------------------- spreadsheet data --
// An imported CSV is kept in the project (one entry per person, see dataset.js).
// Each card links to one person (member.dataKey) and fills in from their row.
// member.dataFilled remembers what the data last wrote, so a value typed on the
// card is never overwritten except by an explicit import or a new pick.

const isVoiceField = (f) => /voice/i.test(f.label);
const voiceField = () => P().fields.find(isVoiceField) || null;
const peopleByKey = () => new Map((P().dataset?.people || []).map((x) => [x.key, x]));
const byName = (a, b) => (nameKey(a.name) || a.name).localeCompare(nameKey(b.name) || b.name);

/**
 * Write each linked card's values from its person. Cards in `force` are always
 * written (an import, a new pick); the rest only where the value is still the
 * one the data put there, so ranked lists pick up card names as links change.
 * A card in `force` with no person loses the values its old row gave it.
 */
function refill(force = new Set()) {
  const p = P();
  const ds = p.dataset;
  if (!ds) return;
  const people = peopleByKey();
  const names = new Map();
  for (const m of p.members) {
    const person = people.get(m.dataKey);
    if (!person) continue;
    names.set(nameKey(person.name), m.name);
    if (person.user) names.set(nameKey(person.user), m.name);
  }
  const ids = new Set(p.fields.map((f) => f.id));
  const voice = voiceField();
  for (const m of p.members) {
    const person = people.get(m.dataKey) || null;
    const forced = force.has(m.id);
    if (!person && !forced) continue;
    const vals = person ? personValues(ds, person, names) : {};
    m.dataFilled = m.dataFilled || {};
    for (const { fieldId: id } of ds.sources) {
      if (!ids.has(id)) continue;
      let v = vals[id] || '';
      if (!v && voice && id === voice.id) v = rosterVoice(m.name);
      const last = m.dataFilled[id];
      const untouched = last !== undefined && String(m.values[id] ?? '') === last;
      if (!forced && !untouched) continue;
      if (v) {
        m.values[id] = v;
        m.dataFilled[id] = v;
      } else if (untouched) {
        m.values[id] = '';
        delete m.dataFilled[id];
      }
    }
    delete m.sample;
  }
}

/** Accent and photo columns (the studio's own spreadsheet has them). → names whose photo didn't load. */
async function applyLooks(members) {
  const people = peopleByKey();
  const jobs = members.map(async (m) => {
    const person = people.get(m.dataKey);
    if (!person) return null;
    if (person.accent) m.accent = person.accent;
    if (!person.avatar) return null;
    try {
      m.avatar = await urlToDataUrl(person.avatar);
      return null;
    } catch {
      return m.name;
    }
  });
  return (await Promise.all(jobs)).filter(Boolean);
}

/**
 * Read a spreadsheet and open the match dialog. Nothing changes until the
 * dialog's "Fill in" is pressed. Only the fields on the cards are filled, and
 * importing never adds cards or fields.
 */
async function importCsv(text, fileName = 'spreadsheet.csv') {
  const rows = parseCsv(text);
  if (rows.length < 2) return toast('That CSV has no data rows.', { error: true });
  const ds = buildDataset(rows, P().fields, fileName);
  if (!ds.people.length) return toast('Couldn’t find any names in that CSV.', { error: true });
  if (!ds.sources.length) {
    return toast(`None of the CSV's columns match a field on the cards (${listOf(P().fields.map((f) => f.label), 8)}).`, { error: true });
  }
  openMatches(ds);
}

// ----------------------------------------------------------- match dialog --

const match = { ds: null, order: [], auto: new Map(), picks: new Map(), manual: new Set() };
const matchDialog = $('#match-dialog');

function openMatches(ds = P().dataset) {
  if (!ds) return toast('Import your CSV first.', { error: true });
  const members = P().members;
  const auto = matchCards(members, ds.people, { voiceId: voiceField()?.id });
  const rank = (m) => {
    const a = auto.get(m.id);
    return !a ? 0 : a.status === 'check' ? 1 : 2;
  };
  Object.assign(match, {
    ds,
    auto,
    picks: new Map(members.map((m) => [m.id, auto.get(m.id)?.key || ''])),
    manual: new Set(),
    // Cards that need a look go first. The order stays put while picking.
    order: members.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map(({ m }) => m.id),
  });
  renderMatches();
  matchDialog.returnValue = '';
  matchDialog.showModal();
  $('#match-rows').scrollTop = 0;
}

function matchState(id) {
  const key = match.picks.get(id) || '';
  if (match.manual.has(id)) return key ? { status: 'pick', why: 'pick' } : { status: 'none', why: 'cleared' };
  if (!key) return { status: 'none', why: '' };
  return match.auto.get(id) || { status: 'ok', why: '' };
}

function matchWhy(st, card) {
  if (st.why === 'pick') return 'Picked by you';
  if (st.why === 'cleared') return 'Left without a row';
  if (st.why.startsWith('name:')) return `Close name: “${st.why.slice(5)}”`;
  if (st.why.startsWith('voice:')) return `Guess: same voice hours as the card (${st.why.slice(6)})`;
  if (st.status === 'none') return `No one called ${card} in the spreadsheet. Pick who it is, or leave it.`;
  return '';
}

function renderMatches() {
  const p = P();
  const ds = match.ds;
  const members = new Map(p.members.map((m) => [m.id, m]));
  const people = [...ds.people].sort(byName);
  const owner = new Map();
  for (const [id, key] of match.picks) if (key) owner.set(key, members.get(id)?.name || '');
  const BADGE = { ok: '', check: 'Check', none: 'No row', pick: 'Your pick' };
  const counts = { ok: 0, check: 0, none: 0, pick: 0 };

  $('#match-title').textContent = `Match cards to ${ds.fileName}`;
  $('#match-rows').innerHTML = match.order.map((id) => {
    const m = members.get(id);
    if (!m) return '';
    const key = match.picks.get(id) || '';
    const st = matchState(id);
    counts[st.status]++;
    const why = matchWhy(st, m.name || 'this card');
    return `<li class="paste-row match-row is-${st.status}">
      <span class="paste-who"><strong>${esc(m.name || 'Untitled')}</strong>${BADGE[st.status] ? `<em>${BADGE[st.status]}</em>` : ''}</span>
      <select data-card="${id}" aria-label="Spreadsheet row for ${esc(m.name)}">
        <option value="">No row (leave the card as it is)</option>
        ${people.map((x) => {
          const on = owner.get(x.key);
          const note = on && x.key !== key ? ` (now on ${on})` : '';
          return `<option value="${esc(x.key)}" ${x.key === key ? 'selected' : ''}>${esc(personLabel(x) + note)}</option>`;
        }).join('')}
      </select>
      ${why ? `<small class="match-why">${esc(why)}</small>` : ''}
    </li>`;
  }).join('');

  const parts = [`<b>${counts.ok + counts.pick}</b> matched`];
  if (counts.check) parts.push(`<b class="warn">${counts.check}</b> to check`);
  if (counts.none) parts.push(`<b class="bad">${counts.none}</b> without a row`);
  $('#match-summary').innerHTML = `${match.order.length} cards: ${parts.join(' · ')}`;

  const label = (id) => p.fields.find((f) => f.id === id)?.label;
  const sourced = new Set(ds.sources.map((x) => x.fieldId));
  $('#match-sources').innerHTML = [
    ...ds.sources.filter((x) => label(x.fieldId)).map((x) => `<li><strong>${esc(label(x.fieldId))}</strong><span>${esc(x.from)}</span></li>`),
    ...p.fields.filter((f) => !sourced.has(f.id)).map((f) => `<li class="missing"><strong>${esc(f.label)}</strong><span>not in this file, left as it is</span></li>`),
  ].join('');

  const spare = people.filter((x) => !owner.has(x.key));
  $('#match-spare').innerHTML = spare.length
    ? `In the spreadsheet but on no card (${spare.length}): ${esc(listOf(spare.map((x) => x.name), 12))}.`
    : '';

  const filling = [...match.picks.values()].filter(Boolean).length;
  $('#match-apply').textContent = `Fill in ${filling} card${filling === 1 ? '' : 's'}`;
}

$('#match-rows').addEventListener('change', (e) => {
  const id = e.target.dataset.card;
  if (!id) return;
  const key = e.target.value;
  // A row fills one card: picking it here takes it off any other card.
  if (key) {
    for (const [other, k] of match.picks) {
      if (other !== id && k === key) { match.picks.set(other, ''); match.manual.add(other); }
    }
  }
  match.picks.set(id, key);
  match.manual.add(id);
  renderMatches();
});

async function applyMatches() {
  const p = P();
  const ds = match.ds;
  const fresh = ds !== p.dataset;
  p.dataset = ds;
  const forced = new Set();
  for (const m of p.members) {
    const key = match.picks.get(m.id) || '';
    const before = m.dataKey || '';
    if (key) {
      m.dataKey = key;
      if (match.manual.has(m.id)) m.dataPick = true;
      else if (key !== before) delete m.dataPick;
    } else {
      delete m.dataKey;
      delete m.dataPick;
    }
    if (fresh || key !== before) forced.add(m.id);
  }
  refill(forced);
  const failed = await applyLooks(p.members.filter((m) => forced.has(m.id)));
  changed({ members: true, inspector: true });

  const linked = p.members.filter((m) => m.dataKey);
  const lines = [`Filled in ${linked.length} of ${p.members.length} cards from ${ds.fileName}.`];
  const none = p.members.filter((m) => !m.dataKey).map((m) => m.name);
  if (none.length) lines.push(`No row yet: ${listOf(none)}. Pick theirs in the Card tab, under Spreadsheet row.`);
  const sourced = new Set(ds.sources.map((x) => x.fieldId));
  const missing = p.fields.filter((f) => !sourced.has(f.id)).map((f) => f.label);
  if (missing.length) lines.push(`Not in the spreadsheet, so left as they were: ${listOf(missing)}.`);
  if (failed.length) lines.push(`Couldn't load photos for: ${listOf(failed)}.`);
  toast(lines.join('\n'), { error: failed.length > 0, duration: lines.length > 1 ? 12000 : 0 });
}

matchDialog.addEventListener('close', () => {
  if (matchDialog.returnValue === 'apply') applyMatches();
});

/** Link one card to a person (or to nobody, with key ''), from the Card tab. */
async function linkCard(m, key) {
  const p = P();
  const forced = new Set([m.id]);
  let moved = null;
  if (key) {
    for (const o of p.members) {
      if (o !== m && o.dataKey === key) {
        delete o.dataKey;
        delete o.dataPick;
        forced.add(o.id);
        moved = o;
      }
    }
    m.dataKey = key;
    m.dataPick = true;
  } else {
    delete m.dataKey;
    delete m.dataPick;
  }
  refill(forced);
  const failed = await applyLooks([m]);
  changed({ members: true, inspector: true });
  const person = peopleByKey().get(key);
  if (!person) return toast(`${m.name} isn't linked to a row any more. Values typed on the card stay.`);
  let msg = `${m.name} now has ${person.name}’s stats.`;
  if (moved) msg += ` That row was on ${moved.name}’s card, which no longer has one.`;
  if (failed.length) msg += ' Couldn’t load the photo from the spreadsheet.';
  toast(msg, { duration: moved ? 7000 : 0, error: failed.length > 0 });
}

function saveProject() {
  const data = JSON.stringify({ ...P(), savedAt: new Date().toISOString() });
  download(new Blob([data], { type: 'application/json' }), `${slug(P().event.title)}-recap-${slug(P().event.year)}.json`);
  toast('Project saved. Keep this file as a backup, or open it on another computer.');
}

function openProject(text) {
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data.members)) throw new Error('not a project file');
    state.project = normalizeProject(data);
    changed({ members: true, inspector: true });
    toast(`Opened project with ${P().members.length} members.`);
  } catch (err) {
    toast(`Couldn't open that file (${err.message}).`, { error: true });
  }
}

async function handleFile(file) {
  if (!file) return;
  if (file.type.startsWith('image/')) return setPhoto(file);
  const text = await file.text();
  if (/\.json$/i.test(file.name) || file.type === 'application/json') return openProject(text);
  if (/\.(csv|tsv|txt)$/i.test(file.name) || file.type.includes('csv')) return importCsv(text, file.name);
  toast('Drop an image, a .csv, or a project .json.', { error: true });
}

// -------------------------------------------------- paste voice hours --
// A list like "Anette 107" per line. Each line is matched to a card by name;
// anything uncertain is flagged so it can be checked before filling in.

const paste = { rows: [], picks: [], overrides: new Map() };
const pasteDialog = $('#paste-dialog');

/** Stable key for a pasted line's manual choice: its name, plus which repeat of that name it is. */
function pasteKeys(rows) {
  const seen = new Map();
  return rows.map((r) => {
    const k = nameKey(r.name) || r.name;
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return `${k}#${n}`;
  });
}

function pasteField() {
  return P().fields.find((f) => f.id === $('#paste-field').value) || null;
}

function openPaste() {
  const fields = P().fields.filter((f) => f.type === 'stat');
  const voice = fields.find(isVoiceField);
  $('#paste-field').innerHTML =
    (voice ? '' : '<option value="new">Voice hours (new field)</option>') +
    fields.map((f) => `<option value="${f.id}" ${f === voice ? 'selected' : ''}>${esc(f.label)}</option>`).join('');
  paste.overrides.clear();
  updatePaste();
  pasteDialog.returnValue = '';
  pasteDialog.showModal();
  $('#paste-text').focus();
}

function updatePaste() {
  const { rows, skipped } = parsePasted($('#paste-text').value);
  const members = P().members;
  const keys = pasteKeys(rows);

  // Choices made in the dialog win; everything else is matched automatically
  // against the cards nobody has been picked for yet.
  const manual = keys.map((k) => paste.overrides.get(k));
  const claimed = new Set(manual.filter((t) => t && t !== 'skip' && t !== 'new'));
  const free = rows.map((_, i) => i).filter((i) => manual[i] === undefined);
  const auto = matchRows(free.map((i) => rows[i]), members.filter((m) => !claimed.has(m.id)));
  const picks = rows.map((_, i) => ({ target: manual[i], manual: true, score: 1 }));
  free.forEach((i, n) => { picks[i] = { target: auto[n].memberId || 'skip', manual: false, score: auto[n].score }; });
  for (const pk of picks) {
    pk.status = pk.target === 'new' ? 'new'
      : pk.target === 'skip' ? (pk.manual ? 'skip' : 'none')
        : pk.manual || pk.score >= 1 ? 'ok' : 'check';
  }
  Object.assign(paste, { rows, picks, keys });

  const field = pasteField();
  const label = field ? field.label : 'Voice hours';
  $('#paste-title').textContent = `Paste ${label.toLowerCase()}`;
  const round = $('#paste-round').checked;
  const sorted = [...members].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' }));
  const BADGE = { ok: '', check: 'Check', none: 'No match', new: 'New card', skip: 'Skipped' };
  $('#paste-rows').innerHTML = rows.map((r, i) => {
    const pk = picks[i];
    return `<li class="paste-row is-${pk.status}">
      <span class="paste-who"><strong>${esc(r.name)}</strong>${BADGE[pk.status] ? `<em>${BADGE[pk.status]}</em>` : ''}</span>
      <select data-row="${i}" aria-label="Card for ${esc(r.name)}">
        <option value="skip" ${pk.target === 'skip' ? 'selected' : ''}>Skip this line</option>
        <option value="new" ${pk.target === 'new' ? 'selected' : ''}>+ New card</option>
        <optgroup label="Cards">${sorted.map((m) => `<option value="${m.id}" ${pk.target === m.id ? 'selected' : ''}>${esc(m.name || 'Untitled')}</option>`).join('')}</optgroup>
      </select>
      <span class="paste-value">${esc(valueText(r, round))}</span>
    </li>`;
  }).join('');

  const count = (st) => picks.filter((pk) => pk.status === st).length;
  const filling = picks.filter((pk) => pk.target !== 'skip').length;
  const parts = [];
  if (rows.length) {
    parts.push(`<b>${count('ok')}</b> matched`);
    if (count('check')) parts.push(`<b class="warn">${count('check')}</b> to check`);
    if (count('none')) parts.push(`<b class="bad">${count('none')}</b> not found`);
    if (count('new')) parts.push(`<b>${count('new')}</b> new`);
    if (count('skip')) parts.push(`${count('skip')} skipped`);
  }
  $('#paste-summary').innerHTML = rows.length
    ? `${rows.length} line${rows.length === 1 ? '' : 's'}: ${parts.join(' · ')}${skipped ? `<span> · ${skipped} without a number ignored</span>` : ''}`
    : `<span>Paste your list on the left. Each line needs a name and a number.${skipped ? ` ${skipped} line${skipped === 1 ? ' has' : 's have'} no number yet.` : ''}</span>`;

  const targeted = new Set(picks.map((pk) => pk.target));
  const missing = rows.length ? members.filter((m) => !m.sample && !targeted.has(m.id)) : [];
  const names = missing.slice(0, 14).map((m) => esc(m.name || 'Untitled')).join(', ');
  $('#paste-missing').innerHTML = missing.length
    ? `Not in your list: ${names}${missing.length > 14 ? ` and ${missing.length - 14} more` : ''}. Their ${esc(label.toLowerCase())} stay as they are.`
    : '';

  const apply = $('#paste-apply');
  apply.disabled = !filling;
  apply.textContent = filling ? `Fill in ${filling} card${filling === 1 ? '' : 's'}` : 'Fill in cards';
}

function applyPaste() {
  const p = P();
  const round = $('#paste-round').checked;
  let field = pasteField();
  if (!field) {
    // No voice hours field yet: add one at the end of the card body (above the stub).
    field = { id: uid(), label: 'Voice hours', type: 'stat' };
    const at = p.fields.findIndex((f) => f.stub);
    p.fields.splice(at < 0 ? p.fields.length : at, 0, field);
  }
  let filled = 0, created = 0;
  paste.rows.forEach((r, i) => {
    const t = paste.picks[i]?.target;
    if (!t || t === 'skip') return;
    let m = p.members.find((x) => x.id === t);
    if (t === 'new') {
      m = { ...blankMember(nextAccent(p.members)), name: r.name };
      p.members.push(m);
      created++;
    }
    if (!m) return;
    m.values[field.id] = valueText(r, round);
    delete m.sample;
    filled++;
  });
  if (!filled) return;
  $('#paste-text').value = '';
  changed({ members: true, inspector: true });
  toast(`Filled in ${field.label.toLowerCase()} on ${filled} card${filled === 1 ? '' : 's'}${created ? `, ${created} of them new` : ''}.`);
}

$('#paste-text').addEventListener('input', updatePaste);
$('#paste-field').addEventListener('change', updatePaste);
$('#paste-round').addEventListener('change', updatePaste);
$('#paste-rows').addEventListener('change', (e) => {
  const i = Number(e.target.dataset.row);
  if (!Number.isInteger(i)) return;
  const v = e.target.value;
  // A card takes one line: picking it here releases it from any other line.
  if (v !== 'skip' && v !== 'new') {
    paste.picks.forEach((pk, j) => { if (j !== i && pk.target === v) paste.overrides.set(paste.keys[j], 'skip'); });
  }
  paste.overrides.set(paste.keys[i], v);
  updatePaste();
});
$('#paste-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !$('#paste-apply').disabled) {
    e.preventDefault();
    pasteDialog.close('apply');
  }
});
pasteDialog.addEventListener('close', () => {
  if (pasteDialog.returnValue === 'apply') applyPaste();
});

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
  'open-matches': () => openMatches(),
  'duplicate-member': () => {
    const src = active();
    const copy = { ...structuredClone(src), id: uid(), name: `${src.name} copy` };
    delete copy.sample;
    delete copy.dataKey;
    delete copy.dataPick;
    delete copy.dataFilled;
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
  'set-accent': (el) => { active().accent = el.dataset.hex; changed({ members: true, inspector: true }); },
  'accent-from-photo': async () => {
    const img = await loadImage(active().avatar);
    const c = img && extractAccent(img);
    if (!c) return toast('Couldn’t find a strong colour in that photo.', { error: true });
    active().accent = c;
    changed({ members: true, inspector: true });
  },
  'upload-photo': async () => setPhoto(await pickFile('#file-photo')),
  'remove-photo': () => { active().avatar = null; changed({ members: true, inspector: true }); },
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
  'import-csv': async () => handleFile(await pickFile('#file-csv')),
  'download-csv': downloadCsv,
  'paste-list': openPaste,
  'save-project': saveProject,
  'open-project': async () => handleFile(await pickFile('#file-project')),
  'style-apply-all': (el) => {
    const sec = STYLE_SECTIONS[el.dataset.section];
    if (sec) applyToAll(sec.keys, sec.name.toLowerCase());
  },
  'style-apply-everything': () => applyToAll(ALL_STYLE_KEYS, 'style'),
  'style-reset-card': () => {
    const m = active();
    delete m.style;
    delete m.event;
    changed({ members: true, inspector: true });
    toast(`${m.name || 'This card'} uses the shared look again.`);
  },
  'reset-style': () => {
    if (!confirm('Reset fonts, colours and effects to the defaults on every card?\n\nStyle changed on single cards is reset too. Event text (title, year, fine print) is kept.')) return;
    P().style = { ...defaultProject().style, exportScale: P().style.exportScale };
    for (const m of P().members) delete m.style;
    changed({ members: true, inspector: true });
  },
  'new-year': () => {
    if (!confirm('Clear every member’s stats and the imported spreadsheet (keeping names, photos, fields and style)?')) return;
    for (const m of P().members) {
      m.values = {};
      delete m.dataKey;
      delete m.dataPick;
      delete m.dataFilled;
    }
    P().dataset = null;
    const y = parseInt(P().event.year, 10);
    if (y) P().event.year = String(y + 1);
    // Cards with a year of their own move on a year too.
    for (const m of P().members) {
      const own = parseInt(m.event?.year, 10);
      if (own) setOwn(m, 'year', String(own + 1));
    }
    changed({ members: true, inspector: true });
    toast('Fresh year. Happy recapping!');
  },
  'start-fresh': () => {
    const ok = confirm(`Start fresh?\n\nThis deletes every card, photo, stat and field, and puts back one card for each of the ${ROSTER.length} people on the list with their voice hours and the default fields.\n\nYour Style settings (title, year, fonts, colours) are kept. Use Save first if you might want the old cards back.`);
    if (!ok) return;
    const fresh = defaultProject();
    state.project = { ...fresh, event: P().event, style: P().style };
    state.search = '';
    $('#member-search').value = '';
    state.tab = 'member';
    changed({ members: true, inspector: true });
    toast(`Fresh start: ${ROSTER.length} cards with their voice hours. Import your CSV to fill in the rest.`, { duration: 6000 });
  },
  'reset-project': () => {
    if (!confirm(`Start over with the ${ROSTER.length} members on the list and the default fields? Photos, stats and settings are erased. Save a project file first if you might want them back.`)) return;
    state.project = freshProject();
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
  if (e.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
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
  handleFile(e.dataTransfer.files[0]);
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
  return defaultProject();
}

async function boot() {
  const saved = await storage.load('project');
  state.project = saved ? normalizeProject(saved) : freshProject();
  if (saved && (Number(saved.version) || 1) < 4) {
    toast(`Cleaned up: one card each for the ${ROSTER.length} people on the list, with only the default fields and their voice hours.\nImport your CSV again to fill in the rest of their stats.`, { duration: 15000 });
  }
  await ensureFonts();
  renderMembers();
  renderInspector();
  applyAccent();
  scheduleRender();
  $('#save-state').textContent = saved ? 'Saved' : '';
  // Store an upgraded project right away, so migration runs once (with stable field ids).
  if (saved && saved.version !== PROJECT_VERSION) persist();
}

boot();
