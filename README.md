# Fireside Recap Studio

A live template for Fireside's end-of-year Discord recap cards, like Spotify Wrapped for the server.
Fill in each member's stats, pick their accent colour, drop in their photo, and download a
1000 × 1440 card. You can also export the whole server as a `.zip` in one go.

![Three example cards](docs/preview.jpg)

The design is a glass admission ticket. It has one accent colour per member, the member's photo faded
and grain-textured into the top, a heavy display name with a subtle chromatic aura, and big stat
numbers. Below the perforation, the stub has the same three slots on every card: a hypercolor glass
tile for their top emoji, the month and day they were most active, and their longest streak.

Cards export as **just the ticket on a transparent PNG**, so the rounded corners, side notches and
scalloped foot show whatever is behind them in Discord (dark or light theme).

## Running it

There's no build step and no backend. It's a static site.

- **Hosted:** enable GitHub Pages for this repo (Settings → Pages → *Deploy from a branch* →
  `main` / root). The studio will be live at `https://<user>.github.io/firesiderecap/`.
- **Locally:** serve the folder with any static server, then open the printed URL:

  ```sh
  npx serve .            # or: python3 -m http.server
  ```

  Opening `index.html` straight from disk won't work, because browsers block fonts and JS modules
  from `file://` pages.

Everything you enter autosaves in your browser. Nothing is uploaded anywhere.

## Yearly workflow

The studio starts with one card for each of this year's 35 members, with their voice hours already
filled in (the list is `ROSTER` in `src/state.js`).

**Start fresh** (at the bottom of the Members list) deletes every card, photo, stat and field and
puts those 35 cards back, keeping your Style settings. Use it whenever things get messy, then
import the CSV again.

1. **Fields tab:** the cards use the default fields: vibes, messages sent, voice hours, level rank,
   most mentioned, and the stub's top emoji, most active during and longest streak.
2. **Spreadsheet:** download a CSV with a column per field. Fill it in from Statbot and your XP bot
   (Google Sheets, Excel and Numbers all work), or use the bot's own export as it is.
3. **Import CSV:** fills in the cards that are already there. Only the default fields are filled, and
   only for the people on the list: everyone else in the spreadsheet, and any other columns, are
   skipped. You can re-import after fixing a number.
4. **Voice hours:** already on the cards. To change them, click **Voice hours** and paste a list of
   names and hours. Each line is matched to the right card for you (see below).
5. **Photos:** click through each member and drag their avatar onto the preview. Drag the photo on
   the card to reposition it, and scroll to zoom. **Match photo** picks an accent from their avatar.
6. **Export all:** a `.zip` with every card as a transparent PNG, named `fireside-recap-2026-07-anette.png`.
7. **Save:** download a project file (includes photos) as a backup. Next year, open it and use
   *Style → Start a new year* to clear the stats but keep names, photos, fields and styling.

## Fields

Fields are shared by every card. **A blank value hides that field on that one card**, so not
everyone needs every stat.

| Type | Looks like | Input |
| --- | --- | --- |
| **Stat** | Big number in the accent colour. Consecutive stats sit side by side (up to 3 per row). Tick **Own row** to give one a row to itself. Every number on a card is the same size. | `20408` shows as `20,408`. Short text like `#30` or `211 days` works too. |
| **Quote** | Italic serif line, with smart quotes added automatically. | `aurora's mom, monster fueled top ramen champion` |
| **Ranked list** | Names with small accent-coloured counts. | `Cody (143), Devon (77), Safoof (47)`, comma or line separated |
| **Emoji** | A glass tile in the stub, or inline with the stats in the body. | Paste an emoji (rendered with Twemoji, same as Discord) or **Upload** a custom server emoji. |

The card lays itself out from top to bottom in field order, and scales everything down when a card
has lots of stats. Long names wrap onto two lines.

### The ticket stub

Every card has the same three slots below the perforation:

| Slot | Field | Example value |
| --- | --- | --- |
| 1 | Top emoji | `😭` |
| 2 | Most active during | `October / Fridays` shows *October* big and *Fridays* small underneath |
| 3 | Longest streak | `42 days`, or `42 / days` for a big *42* with *days* small underneath |

Each label sits at the left of its column and the value is centred under it. A blank slot shows a
quiet dash, so the three columns stay put on every card.

The stub is set in the Fields tab: **In stub** on a stat or emoji field moves it below the
perforation (up to three, left to right; extra ones go back in the body). Older projects are
upgraded when they open. "Most active" becomes *Most active during* and "To be decided" becomes
*Longest streak*, and the values already filled in are kept.

## Voice hours

Click **Voice hours** in the top bar and paste a list with one person per line, a name and then
their hours. Most formats work, including a column copied straight from a spreadsheet:

```text
Anette 107
cody: 88.5 hours
DEVON - 212
1. safoof — 47h
Zoë	6,432 minutes
```

Each line is matched to a card by name. Case, spaces, punctuation, accents, fancy Unicode letters
and small typos don't matter, and two lines never land on the same card. The preview shows where
every line will go before anything changes:

- **Matched:** the name is the same as a card's.
- **Check:** a close match, like `safoof99` for *Safoof*. Worth a glance.
- **No match:** pick the card from the drop-down, choose **+ New card**, or leave it skipped.

Below the list it also names any cards your list didn't cover. Minutes and `107h 30m` / `107:30`
are converted to hours, and **Round to whole hours** is on by default. **Fill in** replaces the
voice hours on the matched cards only and leaves everyone else alone. **Goes in** can point the
same paste at any other stat field, such as Longest streak.

## CSV format

The first row is headers. A `name` column is required (`username`, `display name` and `nickname`
work too; with more than one, the one that matches more cards is used). `accent` (a hex colour like
`#ff4d1f`) and `avatar_url` are optional. Every other column is matched to a field by its label
(case insensitive), or by a common other name for it, such as `Total messages` or `Messages` for
*Messages sent*, `Vibes` for *This year your vibes were*, `Rank` for *Level rank*, `Emoji` for *Top
emoji*, `Most active` for *Most active during* and `Streak` for *Longest streak*.

**Importing never adds cards or fields.** A column that doesn't match a field is skipped, and so is
a row that doesn't match a card. Names are matched the same way as voice hours: exact names first,
then close ones like `safoof99` for *Safoof* or `Spiral` for *Sprial*. After an import, a message
lists the close matches worth a check, the cards the spreadsheet had no row for, and how many people
and columns were skipped. To bring in a stat that isn't on the cards, add the field in the Fields tab
first.

```csv
name,accent,avatar_url,This year your vibes were,Messages sent,Level rank,Most mentioned,Top emoji,Most active during,Longest streak
Anette,#ff4d1f,,"aurora's mom, monster fueled top ramen champion",20408,#30,"Cody (143), Devon (77)",😭,October / Fridays,42 days
Cody,,,certified night owl,15230,#12,"Anette (143)",🔥,December / Saturdays,211 days
```

Importing only changes the columns that are in the CSV, and a blank cell leaves that value as it is,
so re-importing never wipes voice hours you pasted in. Older spreadsheets with a *Most active* or
*To be decided* column still land in the renamed fields.

Projects saved before this change, where an import added a card for every row and a field for every
column, are cleaned up when they open: one card for each person on the list (keeping their photo and
colour), only the default fields, and the voice hours from the list. Import the CSV again to fill in
the rest.

For photos, uploading or dragging files in is the most reliable. Loading from a URL only works when
the image host allows it.

## Style options

Style tab: the event title, year, an optional top-right tag, and the fine print (`{name}` is
replaced by the member's name). There's also a display font, name size (applies to every card),
photo treatment (duotone, black & white, halftone, natural), film grain, chromatic aura, glow behind
glass, glass see-through, base colours, and export size.

"Behind glass" and "Glow behind glass" are what the see-through glass sits on. They're painted
inside the ticket only, so the export stays transparent around it.

Exports are always PNG, because JPEG can't keep the transparent edges. Grain makes PNGs heavy: about
3 MB at 1000 × 1440, and around 10 MB at 2000 × 2880. That's right at Discord's free upload limit,
so keep the large size for Nitro or print.

## Project layout

```
index.html          editor shell
styles/app.css      editor UI
styles/fonts.css    self-hosted @font-face rules
src/render.js       the card: canvas layout + drawing (preview = export)
src/main.js         editor: state, inspector, CSV, export, drag-to-frame
src/state.js        data model, defaults, palettes, font presets
src/assets.js       image + Twemoji loading
src/color.js        colour utilities + accent extraction
src/paste.js        voice hours paste: line parsing + name matching
src/csv.js, src/zip.js, src/storage.js
assets/fonts/       woff2 files (Latin + Latin Extended)
design-kit/         style guide, tokens, fonts, SVGs and textures for building in the card's style
tools/              build-design-kit.cjs: regenerates design-kit/ from the renderer
```

The card is drawn on a `<canvas>` at its exact export size and clipped to the ticket's silhouette,
so the preview is exactly what you download, in every browser.

## Design kit

[`design-kit/`](design-kit/) has everything needed to design or build in the style of the cards:
a style guide (`design-kit/index.html`), design tokens for CSS and Figma, the fonts, the ticket
shape as SVG, the grain texture, glass emoji tiles, blank tickets and the ticket rebuilt in HTML/CSS.
See [its README](design-kit/README.md). If the card design changes, run
`node tools/build-design-kit.cjs` to regenerate it.

## Credits

- Fonts: [Unbounded](https://fonts.google.com/specimen/Unbounded), [Archivo Black](https://fonts.google.com/specimen/Archivo+Black),
  [Inter Tight](https://fonts.google.com/specimen/Inter+Tight), [Bricolage Grotesque](https://fonts.google.com/specimen/Bricolage+Grotesque),
  [Syne](https://fonts.google.com/specimen/Syne), [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) and
  [JetBrains Mono](https://www.jetbrains.com/lp/mono/), all under the SIL Open Font License, via [Fontsource](https://fontsource.org).
- Emoji: [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0), loaded from jsDelivr.
