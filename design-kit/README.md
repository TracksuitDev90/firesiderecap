# Fireside Recap design kit

The assets for building in the style of the Fireside Recap cards: fonts, colours, type, the ticket shape, textures, glass emoji tiles and a working HTML/CSS ticket.

**Start with `index.html`.** It's the style guide: open it in a browser for every colour, type style, measurement and component on one page. Most of the kit is generated from the same renderer that draws the cards, so the values match the real cards exactly.

![Three recap cards on Discord's dark theme](cards/three-cards-on-discord.jpg)

## What's in here

| Folder | What it's for |
| --- | --- |
| `index.html` | The style guide. |
| `tokens/tokens.css` | CSS variables (`--fs-ink`, `--fs-vermilion`, `--fs-name-size`, …) and one class per accent (`.fs-accent-cobalt`). |
| `tokens/tokens.json` | The same values as W3C design tokens, for Figma (Tokens Studio) or Style Dictionary. |
| `fonts/` | Every font as woff2, plus `fonts.css` with the `@font-face` rules. |
| `svg/` | `ticket.svg` (silhouette), `ticket-mask.svg` (white, for CSS masks), `ticket-outline.svg` (glass edge), `ticket-guides.svg` (measurements), `perforation.svg`, `squircle.svg` (tile shape), `logo-mark.svg`. All 1000 × 1440 except the tile and logo. |
| `textures/grain.png` | 384 px tileable film grain. |
| `tiles/` | The glass emoji tile in all 12 accents. Transparent PNG, 544 × 544. |
| `tickets/` | A blank ticket in all 12 accents: glass, photo field, perforation and edge, with no text and no grain. Transparent PNG, 1000 × 1440. |
| `cards/` | A finished card as exported (transparent PNG) and three cards on Discord's dark theme. |
| `example/` | `fireside-ticket.css` and `ticket.html`: the whole ticket rebuilt in HTML and CSS, with the two Twemoji it uses. |

## Using it on a website

Link the tokens and fonts, then use the variables:

```html
<link rel="stylesheet" href="design-kit/fonts/fonts.css" />
<link rel="stylesheet" href="design-kit/tokens/tokens.css" />
```

```css
.headline {
  font: 800 64px/0.98 var(--fs-font-display);
  letter-spacing: var(--fs-display-tracking);
  color: var(--fs-accent);
}
```

Put an accent class on any element to theme everything inside it. It sets `--fs-accent`, `--fs-on-accent` (black or white text that reads on the accent), `--fs-aura-a` and `--fs-aura-b` (the name's glow colours), `--fs-hue-1` to `--fs-hue-3` (gradient colours) and `--fs-deep` (a dark shade):

```html
<section class="fs-accent-mint">…</section>
```

For a full ticket, copy `example/ticket.html` and `example/fireside-ticket.css`. The ticket is a stack of absolutely positioned layers, cut to shape with `--fs-ticket-mask` from `tokens.css` (the same shape as `svg/ticket-mask.svg`, inlined so it also works when the page is opened straight from disk). Every size is in card pixels multiplied by `--u` (1/1000 of the ticket's width), so it scales to any width. Change the accent class and the tile image to restyle it.

Emoji are Twemoji, the set Discord uses. The example bundles the two it shows in `example/emoji/`. For any other emoji, use the Twemoji SVG named after its code point, e.g. `https://cdn.jsdelivr.net/npm/@twemoji/svg@15.0.0/1f480.svg` for 💀.

Sizes in `tokens.css` have no units, because they're card pixels: multiply by your own unit, e.g. `calc(var(--fs-name-size) * var(--u))`.

## Using it in Figma

1. Install the fonts from `fonts/`, or get them from Google Fonts: Unbounded, Inter Tight, Instrument Serif and JetBrains Mono.
2. Import `tokens/tokens.json` with the Tokens Studio plugin, or copy the values from the style guide.
3. Place `svg/ticket.svg` as a 1000 × 1440 frame and use it as a mask, or start from a blank ticket in `tickets/`.
4. Drop a tile from `tiles/` behind the emoji. Its glow is part of the PNG, so leave room around it.

## The rules that make it look right

- **One accent per ticket.** It colours the name, every stat, the list counts and the tile. Everything else is ink (`#f2efe9`) or muted (`#8e8a85`).
- **Three typefaces, three jobs.** Unbounded 800 for the name and numbers, Inter Tight 700 caps with wide tracking for labels, Instrument Serif italic for the quote and anything soft.
- **The name has an aura.** Two blurred copies in `--fs-aura-a` and `--fs-aura-b`, offset up-left and down-right:
  ```css
  text-shadow:
    calc(-3.15 * var(--u)) calc(-1.4 * var(--u)) calc(10.5 * var(--u)) color-mix(in srgb, var(--fs-aura-a) 53%, transparent),
    calc(3.15 * var(--u)) calc(1.75 * var(--u)) calc(10.5 * var(--u)) color-mix(in srgb, var(--fs-aura-b) 50%, transparent);
  ```
- **Grain goes over everything.** `textures/grain.png` tiled with `mix-blend-mode: overlay` at 22%, plus the same texture with `screen` at 3.4%. After the text, add one more pass at 30% of that so the type sits in the same film. The blank tickets in `tickets/` have no grain, so add it on top.
- **Space generously.** Label to value 20, block to block 58, stat rows 48 apart, at least 40 between stats in a row, 72 above the perforation, 68 side padding. The name sits about 100 above the first label.
- **Rows of stats are spread edge to edge.** The first stat starts at the left padding and the last ends at the right padding, so Level rank sits across from Messages sent, and Voice hours has the row below to itself.
- **The stub has three evenly spaced slots:** top emoji on a glass tile, most active during, and longest streak. The first starts at the left padding, the last ends at the right padding, and the gaps between them are equal. Each value is centred under its label. A slot with no value shows a short faint dash, so the slots sit in the same place on every card.

### Layer order, back to front

1. Backdrop: `#08080a` with three soft accent glows.
2. Glass: `#131315` at 82.5% opacity, so the glows tint it.
3. Photo field: the member's photo in accent duotone, or a gradient in their hues, fading out from 40% of its height.
4. Sheen: a white 5% diagonal.
5. Grain.
6. Text and the stub.
7. Glass edge: a 1.5 px white hairline, 22% at the top, 6% in the middle, 12% at the foot.
8. Top grain at 30%.

### Measurements

All in card pixels.

| | |
| --- | --- |
| Card | 1000 × 1440, exported as a transparent PNG of just the ticket |
| Corner radius | 44 |
| Side padding | 68 (content width 864) |
| Perforation | y = 1120: short round dashes 6 px thick (9 px long), 19 px apart, ink at 60% |
| Side notches | radius 30, centred on the perforation |
| Stub | 320 tall, labels at y = 1174, fine print along the foot |
| Scalloped foot | radius 6, about 24 apart |
| Emoji tile | 112, superellipse with n = 4.6, emoji at 58% of the tile |

## Licences

- Fonts: Unbounded, Inter Tight, Instrument Serif, JetBrains Mono, Archivo Black, Bricolage Grotesque and Syne are all under the SIL Open Font License, so they're free to use on a website. The files come from Fontsource.
- Emoji: Twemoji, CC-BY 4.0. Credit Twemoji somewhere on the site if you use them.
- Everything else here was made for Fireside Recap.

## Regenerating

The generated files come from `tools/build-design-kit.cjs` in the Fireside Recap Studio repo. If the card design changes, run it from the repo root to rebuild them:

```sh
node tools/build-design-kit.cjs
```

It needs Playwright with Chromium. Set `TWEMOJI_DIR` to a folder of Twemoji SVGs to build without the CDN. It doesn't touch the hand-written files: `README.md`, `index.html` and `example/`.
