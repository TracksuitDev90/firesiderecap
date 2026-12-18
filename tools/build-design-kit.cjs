#!/usr/bin/env node
// Builds the generated parts of design-kit/ from the studio's own renderer, so
// the kit always matches the cards: tokens, SVG shapes, glass tiles, blank
// tickets, the grain texture, sample cards and a copy of the fonts.
//
//   node tools/build-design-kit.cjs
//
// Needs Playwright with Chromium (`npm i -g playwright && npx playwright install chromium`).
// Pages are served straight from the repo through request routing, so no
// server is needed. Sample-card emoji come from the Twemoji CDN; set
// TWEMOJI_DIR to a folder of Twemoji SVGs (e.g. from `npm pack @twemoji/svg`)
// to build offline.
//
// Hand-written files (design-kit/README.md, index.html, example/) are left alone.

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'design-kit');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png',
};

function write(rel, data) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
}

// --------------------------------------------------- runs in the browser --

async function renderKit() {
  const R = await import('/src/render.js');
  const S = await import('/src/state.js');
  const C = await import('/src/color.js');
  const A = await import('/src/assets.js');
  const G = R.geometry;
  const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const png = (c, type = 'image/png', q) => c.toDataURL(type, q).split(',')[1];

  // Canvas path → SVG path data, by replaying the renderer's own path code.
  function svgPath(draw) {
    const f = (n) => String(+n.toFixed(2));
    let d = [], cur = null, start = null;
    const line = (x, y) => {
      if (cur && Math.abs(cur[0] - x) < 1e-6 && Math.abs(cur[1] - y) < 1e-6) return;
      d.push(`L${f(x)} ${f(y)}`);
      cur = [x, y];
    };
    draw({
      beginPath() { d = []; cur = null; },
      moveTo(x, y) { d.push(`M${f(x)} ${f(y)}`); cur = start = [x, y]; },
      lineTo: line,
      arcTo(x1, y1, x2, y2, r) {
        const [x0, y0] = cur;
        const v1 = [x0 - x1, y0 - y1], v2 = [x2 - x1, y2 - y1];
        const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
        const ang = Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (l1 * l2))));
        const dist = r / Math.tan(ang / 2);
        line(x1 + (v1[0] / l1) * dist, y1 + (v1[1] / l1) * dist);
        const t2 = [x1 + (v2[0] / l2) * dist, y1 + (v2[1] / l2) * dist];
        const sweep = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1) > 0 ? 1 : 0;
        d.push(`A${f(r)} ${f(r)} 0 0 ${sweep} ${f(t2[0])} ${f(t2[1])}`);
        cur = t2;
      },
      arc(cx, cy, r, a0, a1, ccw = false) {
        const sx = cx + r * Math.cos(a0), sy = cy + r * Math.sin(a0);
        const ex = cx + r * Math.cos(a1), ey = cy + r * Math.sin(a1);
        if (cur) line(sx, sy);
        else { d.push(`M${f(sx)} ${f(sy)}`); cur = start = [sx, sy]; }
        const tau = Math.PI * 2;
        const delta = ((((ccw ? a0 - a1 : a1 - a0) % tau) + tau) % tau);
        d.push(`A${f(r)} ${f(r)} 0 ${delta > Math.PI + 1e-9 ? 1 : 0} ${ccw ? 0 : 1} ${f(ex)} ${f(ey)}`);
        cur = [ex, ey];
      },
      closePath() { d.push('Z'); cur = start; },
    });
    return d.join('');
  }

  const base = S.defaultProject();
  const style = base.style;
  const glassAlpha = +(1 - style.glass * 0.5).toFixed(3);

  // ---- tokens
  const accents = S.ACCENTS.map((a) => ({
    name: a.name,
    slug: slugOf(a.name),
    hex: a.hex,
    onAccent: C.onColor(a.hex),
    auraA: C.shift(a.hex, 48, { l: 0.08, s: 0.1 }),
    auraB: C.shift(a.hex, -62, { s: 0.1 }),
    hue1: C.shift(a.hex, -42),
    hue2: C.shift(a.hex, 165, { s: -0.1 }),
    hue3: C.shift(a.hex, -85),
    deep: C.mix(a.hex, '#000000', 0.7),
  }));
  const fonts = Object.fromEntries(Object.entries(S.DISPLAY_FONTS).map(([k, f]) => [k, {
    label: f.label, family: f.family.replace(/'/g, ''), weight: f.weight, tracking: f.tracking,
  }]));

  // ---- SVG shapes
  const ticket = svgPath((ctx) => R.ticketPath(ctx));
  const squircle = svgPath((ctx) => R.squircle(ctx, 0, 0, G.tile, G.tile));

  // ---- raster pieces
  const files = {};
  files['textures/grain.png'] = png(R.getNoise());

  const TILE_PAD = 80, TK = 2; // padding keeps the whole glow
  accents.forEach((a, i) => {
    const c = document.createElement('canvas');
    c.width = c.height = (G.tile + TILE_PAD * 2) * TK;
    const ctx = c.getContext('2d');
    ctx.setTransform(TK, 0, 0, TK, 0, 0);
    R.drawTile(ctx, TILE_PAD, TILE_PAD, G.tile, a.hex, R.seeded(0x51ed + i * 7919), null, '', '', TK);
    files[`tiles/tile-${a.slug}.png`] = png(c);
  });

  accents.forEach((a) => {
    const p = S.defaultProject();
    p.style.grain = 0; // grain ships separately, as textures/grain.png
    const member = { ...p.members[0], id: `kit-${a.slug}`, accent: a.hex };
    const c = document.createElement('canvas');
    R.drawCard(c, { project: p, member, assets: { emoji: new Map() }, scale: 1, blank: true });
    files[`tickets/ticket-${a.slug}.png`] = png(c);
  });

  // Sample cards, exactly as the studio exports them.
  const sample = S.defaultProject();
  const ids = Object.fromEntries(sample.fields.map((f) => [f.label, f.id]));
  const labels = ['This year your vibes were', 'Messages sent', 'Voice hours', 'Level rank', 'Most mentioned', 'Top emoji', 'Most active during', 'Longest streak'];
  const people = [
    { id: 'anette-a2', name: 'Anette', accent: '#ff4d1f', v: ['aurora’s mom, monster fueled top ramen champion', '20408', '107', '#30', 'Cody (143), Devon (77), Safoof (47)', '😭', 'October / Fridays', '42 days'] },
    { id: 'cody-c7', name: 'Cody', accent: '#c6f432', v: ['certified night owl', '15230', '88', '#12', 'Anette (143), Devon (40)', '🔥', 'December / Saturdays', '211 days'] },
    { id: 'devon-d4', name: 'Devon', accent: '#9d5cff', v: ['voice chat landlord', '9001', '212', '#4', 'Cody (77), Safoof (12)', '💀', 'March / Sundays', '19 days'] },
  ];
  const cards = [];
  for (const who of people) {
    const member = { ...S.blankMember(who.accent), id: who.id, name: who.name, values: {} };
    labels.forEach((l, i) => { member.values[ids[l]] = who.v[i]; });
    const emoji = new Map([[ids['Top emoji'], await A.loadEmoji(member.values[ids['Top emoji']])]]);
    const c = document.createElement('canvas');
    R.drawCard(c, { project: sample, member, assets: { avatar: null, emoji }, scale: 1 });
    cards.push(c);
  }
  // One card at full size (the real export: transparent PNG), plus all three on Discord's dark theme.
  files['cards/card-anette.png'] = png(cards[0]);
  const cw = 480, ch = Math.round((cw * G.height) / G.width), gap = 40, padding = 50;
  const strip = document.createElement('canvas');
  strip.width = padding * 2 + cw * 3 + gap * 2;
  strip.height = ch + padding * 2;
  const sx = strip.getContext('2d');
  sx.fillStyle = '#313338';
  sx.fillRect(0, 0, strip.width, strip.height);
  sx.imageSmoothingQuality = 'high';
  cards.forEach((c, i) => sx.drawImage(c, padding + i * (cw + gap), padding, cw, ch));
  files['cards/three-cards-on-discord.jpg'] = png(strip, 'image/jpeg', 0.9);

  return { geometry: G, style, glassAlpha, accents, fonts, ticket, squircle, tilePad: TILE_PAD, tileScale: TK, files };
}

// ------------------------------------------------------------- in node --

function tokensJson(k) {
  const color = (v, description) => ({ $type: 'color', $value: v, ...(description ? { $description: description } : {}) });
  const dim = (v, description) => ({ $type: 'dimension', $value: `${v}px`, ...(description ? { $description: description } : {}) });
  const G = k.geometry;
  return {
    $description: 'Fireside Recap design tokens. Sizes are in card pixels: the card is 1000 × 1440. Generated by tools/build-design-kit.cjs.',
    color: {
      base: {
        backdrop: color(k.style.bg, 'What the see-through glass sits on (inside the ticket only)'),
        ticket: color(k.style.ticket, `Ticket glass, drawn at ${k.glassAlpha} opacity over the backdrop`),
        ink: color(k.style.ink, 'Text'),
        muted: color(k.style.muted, 'Labels'),
        discordDark: color('#313338', 'Discord dark theme chat background, for previews'),
      },
      accent: Object.fromEntries(k.accents.map((a) => [a.slug, {
        value: color(a.hex, a.name),
        onAccent: color(a.onAccent, 'Readable text on a solid accent fill'),
        auraA: color(a.auraA, 'Chromatic aura behind the name, up-left ghost'),
        auraB: color(a.auraB, 'Chromatic aura behind the name, down-right ghost'),
        hue1: color(a.hue1, 'Photo-less hero field / glows'),
        hue2: color(a.hue2, 'Photo-less hero field / glows'),
        hue3: color(a.hue3, 'Photo-less hero field / glows'),
        deep: color(a.deep, 'Photo-less hero field base'),
      }])),
    },
    font: {
      display: Object.fromEntries(Object.entries(k.fonts).map(([key, f]) => [key, {
        $type: 'typography',
        $value: { fontFamily: f.family, fontWeight: f.weight, letterSpacing: `${f.tracking}em` },
        $description: f.label,
      }])),
      ui: { $type: 'fontFamily', $value: 'Inter Tight' },
      serif: { $type: 'fontFamily', $value: 'Instrument Serif' },
      mono: { $type: 'fontFamily', $value: 'JetBrains Mono' },
    },
    type: {
      name: { $type: 'typography', $value: { fontFamily: '{font.display.unbounded}', fontSize: `${G.nameSize}px`, lineHeight: 0.98, letterSpacing: '-0.035em' }, $description: 'Member name, accent colour. Shrinks to fit; long names wrap to two lines' },
      title: { $type: 'typography', $value: { fontFamily: 'Unbounded', fontWeight: 800, fontSize: '28px', letterSpacing: '-0.015em', textTransform: 'uppercase' }, $description: 'Event title, top left' },
      subtitle: { $type: 'typography', $value: { fontFamily: 'Instrument Serif', fontStyle: 'italic', fontSize: '34px' }, $description: 'e.g. “Recap 2026”, ink at 78%' },
      label: { $type: 'typography', $value: { fontFamily: 'Inter Tight', fontWeight: 700, fontSize: '16.5px', letterSpacing: '0.16em', textTransform: 'uppercase' }, $description: 'Every label, muted colour' },
      quote: { $type: 'typography', $value: { fontFamily: 'Instrument Serif', fontStyle: 'italic', fontSize: '48px', lineHeight: 1.1, letterSpacing: '-0.005em' }, $description: 'Max 3 lines, balanced rag' },
      statLarge: { $type: 'typography', $value: { fontFamily: '{font.display.unbounded}', fontSize: '98px', letterSpacing: '-0.03em' }, $description: 'Stats in rows of 1–2. Every stat on a card shares one size' },
      statSmall: { $type: 'typography', $value: { fontFamily: '{font.display.unbounded}', fontSize: '78px', letterSpacing: '-0.03em' }, $description: 'Stats in rows of 3' },
      listName: { $type: 'typography', $value: { fontFamily: 'Inter Tight', fontWeight: 600, fontSize: '35px', lineHeight: 1.4, letterSpacing: '-0.015em' } },
      listCount: { $type: 'typography', $value: { fontFamily: 'JetBrains Mono', fontWeight: 500, fontSize: '18px' }, $description: 'Superscript count after a name, accent colour' },
      stubValue: { $type: 'typography', $value: { fontFamily: '{font.display.unbounded}', fontSize: '40px', letterSpacing: '-0.03em' }, $description: 'Stub big line, accent colour, centred under its label' },
      stubSub: { $type: 'typography', $value: { fontFamily: 'Instrument Serif', fontStyle: 'italic', fontSize: '32px' }, $description: 'Stub small line, ink at 86%, centred under its label' },
      finePrint: { $type: 'typography', $value: { fontFamily: 'Inter Tight', fontWeight: 400, fontSize: '17px', lineHeight: '25px' }, $description: 'Ink at 50%, max 2 lines' },
    },
    size: {
      card: { width: dim(G.width), height: dim(G.height) },
      ticketRadius: dim(G.radius),
      sidePadding: dim(G.pad),
      contentWidth: dim(G.contentWidth),
      notchRadius: dim(G.notch),
      perforationY: dim(G.perforationY, 'Distance from the top of the card to the perforation'),
      stubHeight: dim(G.stubHeight),
      emojiTile: dim(G.tile),
      scallopRadius: dim(6, 'Bites along the bottom edge, ~24px apart'),
    },
    space: Object.fromEntries(Object.entries(G.spacing).map(([key, v]) => [key, dim(v)])),
  };
}

function maskDataUri(k) {
  const G = k.geometry;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${G.width}' height='${G.height}' viewBox='0 0 ${G.width} ${G.height}'><path fill='#fff' d='${k.ticket}'/></svg>`;
  return 'data:image/svg+xml,' + svg.replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, "'");
}

function tokensCss(k) {
  const G = k.geometry;
  const { r, g, b } = (() => { const n = parseInt(k.style.ticket.slice(1), 16); return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }; })();
  const lines = [
    '/* Fireside Recap design tokens. Generated by tools/build-design-kit.cjs; don\'t edit by hand.',
    '   Sizes are unitless "card pixels" (the card is 1000 × 1440). Multiply by a unit to use them:',
    '   .card { container-type: inline-size; } .card * { --u: calc(100cqw / 1000); }',
    '   font-size: calc(var(--fs-name-size) * var(--u)); */',
    '',
    ':root {',
    '  /* Base colours */',
    `  --fs-backdrop: ${k.style.bg}; /* behind the glass, inside the ticket */`,
    `  --fs-ticket: ${k.style.ticket};`,
    `  --fs-glass: rgba(${r}, ${g}, ${b}, ${k.glassAlpha}); /* ticket over the backdrop */`,
    `  --fs-ink: ${k.style.ink};`,
    `  --fs-muted: ${k.style.muted};`,
    '  --fs-discord-dark: #313338;',
    '',
    '  /* Accent palette */',
    ...k.accents.map((a) => `  --fs-${a.slug}: ${a.hex};`),
    '',
    '  /* Fonts */',
    "  --fs-font-display: 'Unbounded', 'Archivo Black', system-ui, sans-serif;",
    "  --fs-font-ui: 'Inter Tight', system-ui, -apple-system, 'Segoe UI', sans-serif;",
    "  --fs-font-serif: 'Instrument Serif', Georgia, serif;",
    "  --fs-font-mono: 'JetBrains Mono', ui-monospace, monospace;",
    '  --fs-display-weight: 800;',
    '  --fs-display-tracking: -0.035em;',
    '  --fs-label-tracking: 0.16em;',
    '',
    '  /* Type sizes (card px) */',
    `  --fs-name-size: ${G.nameSize};`,
    '  --fs-title-size: 28;',
    '  --fs-subtitle-size: 34;',
    '  --fs-label-size: 16.5;',
    '  --fs-quote-size: 48;',
    '  --fs-stat-size: 98;',
    '  --fs-stat-size-3up: 78;',
    '  --fs-list-size: 35;',
    '  --fs-count-size: 18;',
    '  --fs-stub-size: 40;',
    '  --fs-stub-sub-size: 32;',
    '  --fs-fine-size: 17;',
    '',
    '  /* Geometry (card px) */',
    `  --fs-card-width: ${G.width};`,
    `  --fs-card-height: ${G.height};`,
    `  --fs-radius: ${G.radius};`,
    `  --fs-pad: ${G.pad};`,
    `  --fs-notch: ${G.notch};`,
    `  --fs-perforation-y: ${G.perforationY};`,
    `  --fs-stub-height: ${G.stubHeight};`,
    `  --fs-tile: ${G.tile};`,
    '',
    '  /* The ticket silhouette (same as svg/ticket-mask.svg), inline so it also works from file://,',
    '     where browsers refuse to load mask images from files. mask: var(--fs-ticket-mask) 0 0 / 100% 100%; */',
    `  --fs-ticket-mask: url("${maskDataUri(k)}");`,
    '',
    '  /* Spacing (card px) */',
    ...Object.entries(G.spacing).map(([key, v]) => `  --fs-space-${key.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}: ${v};`),
    '',
    '  /* Effects */',
    `  --fs-grain-overlay: ${+(k.style.grain * 0.55).toFixed(3)}; /* textures/grain.png, mix-blend-mode: overlay */`,
    `  --fs-grain-screen: ${+(k.style.grain * 0.085).toFixed(3)}; /* same texture again, mix-blend-mode: screen */`,
    '}',
    '',
    '/* One class per accent. Put it on the card (or any element) to theme everything inside. */',
    ...k.accents.map((a) => [
      `.fs-accent-${a.slug} {`,
      `  --fs-accent: ${a.hex};`,
      `  --fs-on-accent: ${a.onAccent};`,
      `  --fs-aura-a: ${a.auraA};`,
      `  --fs-aura-b: ${a.auraB};`,
      `  --fs-hue-1: ${a.hue1};`,
      `  --fs-hue-2: ${a.hue2};`,
      `  --fs-hue-3: ${a.hue3};`,
      `  --fs-deep: ${a.deep};`,
      '}',
    ].join('\n')),
    '',
  ];
  return lines.join('\n');
}

function svgFiles(k) {
  const G = k.geometry;
  const W = G.width, H = G.height;
  const head = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;
  const y = G.perforationY;
  return {
    'svg/ticket.svg': `${head(W, H)}<path fill="${k.style.ticket}" d="${k.ticket}"/></svg>\n`,
    'svg/ticket-mask.svg': `${head(W, H)}<path fill="#fff" d="${k.ticket}"/></svg>\n`,
    'svg/ticket-outline.svg': `${head(W, H)}<defs><linearGradient id="e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".12"/></linearGradient><clipPath id="c"><path d="${k.ticket}"/></clipPath></defs><path d="${k.ticket}" fill="none" stroke="url(#e)" stroke-width="3" clip-path="url(#c)"/></svg>\n`,
    'svg/perforation.svg': (() => {
      const pf = G.perforation;
      return `${head(W, 8)}<line x1="${pf.inset}" y1="4" x2="${W - pf.inset}" y2="4" stroke="${k.style.ink}" stroke-opacity="${pf.alpha}" stroke-width="${pf.width}" stroke-linecap="round" stroke-dasharray="${pf.dash} ${pf.gap}"/></svg>\n`;
    })(),
    'svg/squircle.svg': `${head(G.tile, G.tile)}<path fill="${k.accents[0].hex}" d="${k.squircle}"/></svg>\n`,
    'svg/ticket-guides.svg': `${head(W, H)}<path fill="${k.style.ticket}" d="${k.ticket}"/>`
      + `<g fill="none" stroke="#3fd9e8" stroke-width="2" stroke-dasharray="6 6" opacity=".8">`
      + `<line x1="${G.pad}" y1="0" x2="${G.pad}" y2="${H}"/><line x1="${W - G.pad}" y1="0" x2="${W - G.pad}" y2="${H}"/>`
      + `<line x1="0" y1="${y}" x2="${W}" y2="${y}"/></g>`
      + `<g font-family="monospace" font-size="18" fill="#3fd9e8"><text x="${G.pad + 10}" y="40">pad ${G.pad}</text>`
      + `<text x="${G.pad + 10}" y="${y - 12}">perforation y ${y}</text><text x="${G.pad + 10}" y="${y + 34}">stub ${G.stubHeight}</text>`
      + `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">${W} × ${H}</text></g></svg>\n`,
    'svg/logo-mark.svg': fs.readFileSync(path.join(ROOT, 'assets/favicon.svg'), 'utf8'),
  };
}

function copyFonts() {
  const src = path.join(ROOT, 'assets/fonts');
  fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });
  for (const f of fs.readdirSync(src)) if (f.endsWith('.woff2')) fs.copyFileSync(path.join(src, f), path.join(OUT, 'fonts', f));
  const css = fs.readFileSync(path.join(ROOT, 'styles/fonts.css'), 'utf8').replace(/\.\.\/assets\/fonts\//g, './');
  write('fonts/fonts.css', css);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  const serve = (root, rel, route) => {
    const file = path.join(root, rel);
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  };
  await page.route('http://studio.local/**', (route) => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    serve(ROOT, p, route);
  });
  if (process.env.TWEMOJI_DIR) {
    const dir = path.resolve(process.env.TWEMOJI_DIR);
    await page.route('https://cdn.jsdelivr.net/npm/@twemoji/**', (route) =>
      serve(dir, path.basename(new URL(route.request().url()).pathname), route));
  }
  await page.goto('http://studio.local/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);

  const kit = await page.evaluate(renderKit);
  await browser.close();

  for (const [rel, b64] of Object.entries(kit.files)) write(rel, Buffer.from(b64, 'base64'));
  for (const [rel, svg] of Object.entries(svgFiles(kit))) write(rel, svg);
  write('tokens/tokens.json', `${JSON.stringify(tokensJson(kit), null, 2)}\n`);
  write('tokens/tokens.css', tokensCss(kit));
  copyFonts();
  console.log(`design-kit: ${Object.keys(kit.files).length} images, ${Object.keys(svgFiles(kit)).length} SVGs, tokens and fonts written to ${path.relative(process.cwd(), OUT) || '.'}`);
})();
