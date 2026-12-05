# Fireside Recap Studio

A live template for Fireside's end-of-year Discord recap cards, like Spotify Wrapped for the server.
Load your stats exports once and every card fills itself in as you type each member's name. Pick
an accent colour (or hit **Randomize**), drop in their photo, and download a 1000 × 1440 card.
You can also export the whole server as a `.zip` in one go.

![Three example cards](docs/preview.jpg)

The design is a glass admission ticket. It has one accent colour per member, the member's photo faded
and grain-textured into the top, a heavy display name with a subtle chromatic aura, and big stat
numbers. Below the perforation, the stub has three slots: a hypercolor glass tile for their top
emoji, their most active month and day, and a third slot that's being held for a stat still to be
decided.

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

1. **Fields tab:** set up this year's stats. Rename, reorder, add or remove fields.
2. **Load data:** drop in your Statbot export, your XP bot export, a spreadsheet, or all of them at
   once. Check where each column goes (it guesses), then either **Make cards** for everyone or
   **Load only** and build cards one at a time. See [Your data](#your-data).
3. **Make each card:** add a card and type their name. As soon as it matches someone in the data,
   their stats fill in. Or search the member list for anyone in the data and click to add them.
4. **Photos:** drag each member's avatar onto the preview. Drag the photo on the card to reposition
   it, and scroll to zoom. **Match photo** picks an accent from their avatar.
5. **Look:** pick an accent, or press **Randomize** (or the <kbd>R</kbd> key) until you like it.
   See [Randomize](#randomize).
6. **Export all:** a `.zip` with every card as a transparent PNG, named `fireside-recap-2026-07-anette.png`.
7. **Save:** download a project file (includes photos and data) as a backup. Next year, open it and
   use *Style → Start a new year* to clear the stats and data but keep names, photos, fields and styling.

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

Tick **In stub** on a stat or emoji field (Fields tab) to move it below the perforation. The stub
holds up to three, left to right. Any extra ones go back in the body. A new project starts with:

| Slot | Field | Example value |
| --- | --- | --- |
| 1 | Top emoji | `😭` |
| 2 | Most active | `October / Fridays` shows *October* big and *Fridays* small underneath |
| 3 | To be decided | A placeholder. Rename it in the Fields tab once you've picked the stat |

A blank stub slot shows a quiet dash, so the three columns stay put on every card. Projects saved
before the stub had slots are upgraded automatically: their first emoji keeps the tile, and the
other two slots are added after it.

## Your data

**Load data** (top bar) takes the stats exports you already have and keeps them in the project, so
cards can fill themselves in from them. Nothing is uploaded anywhere.

- **Formats:** CSV (comma, tab or semicolon), Excel `.xlsx` (every sheet with data is read) and
  JSON (a list of people, `{ "name": { …stats } }`, or either wrapped in an object). Title rows above
  the header row are skipped.
- **Several files:** load Statbot and your XP bot side by side. People join up across files by name,
  and by any **Another name to match** column (usernames, nicknames), so `safoof_` in one export
  and `Safoof` in another are the same person. When two files fill the same field, the most
  recently loaded one wins.
- **Columns:** the dialog shows every column with an example value and where it goes: the name on
  the card, another name to match, accent colour, photo URL, any of your fields, a new field (stat,
  quote, ranked list or emoji), or skip. It guesses from the headers (`Msgs` → *Messages sent*,
  `rank` → *Level rank*), skips ID columns, and remembers your choices for next time.
- **Make cards / Load only:** *Make cards* creates a card for everyone in the data who doesn't have
  one. *Load only* keeps the data handy: then name a card, or search the member list
  (<kbd>Enter</kbd> adds the first match), and that person's card fills in.

### How cards follow the data

- **Live by name.** With *Fill cards in automatically* on, typing a name that matches someone fills
  their card straight away. The Card tab shows who the card is linked to, with a picker to link it to
  someone else, suggestions ("Did you mean…") when the name is close, and *Not linked* to stop.
- **Your edits stay.** Values from the data are marked **data**. If you change one, the card keeps
  your value and shows the data's value as a chip you can click to put it back. **use data** in the
  link box resets the whole card.
- **Updated exports.** Load a newer copy of a file (same name, or the same export on another day)
  and it replaces the old one. Values you haven't edited update everywhere. Tick *Replace values
  I've changed* to have the data win over edits too.
- **Switching people.** Relink a card (or retype its name) and the old person's values swap for the
  new person's, again keeping anything you typed yourself.
- **Colours and photos.** An accent column applies unless you've picked a colour by hand. A photo URL
  column loads the photo (if the image host allows it) unless you've uploaded one yourself.
- Discord custom emoji written as `<:name:id>` become the emoji's image.

The **Spreadsheet** button still downloads a CSV with a column per field, already filled with what's
on the cards. Fill it in and load it back: its columns map one to one.

```csv
name,accent,avatar_url,This year your vibes were,Messages sent,Voice hours,Level rank,Most mentioned,Top emoji,Most active
Anette,#ff4d1f,,"aurora's mom, monster fueled top ramen champion",20408,107,#30,"Cody (143), Devon (77)",😭,October / Fridays
Cody,,,certified night owl,15230,88,#12,"Anette (143)",🔥,December / Saturdays
```

## Style options

Style tab: the event title, year, an optional top-right tag, and the fine print (`{name}` is
replaced by the member's name). There's also a display font, name size (applies to every card),
photo treatment (duotone, black & white, halftone, natural), film grain, chromatic aura, glow behind
glass, glass see-through, base colours, and export size.

### Randomize

**Randomize** (under the card, in *Card → Look*, or the <kbd>R</kbd> key) gives the current card a new
accent colour, photo treatment, photo strength, film grain, chromatic aura, glow, glass see-through,
a faint tint in the glass, and a new arrangement of the glows behind it. The ranges stay inside what
reads well on the ticket, so every roll still looks like part of the set. New colours are picked
away from the card's current one and from hues other cards already use.

- **Undo** (the arrow next to it) steps back through earlier rolls, one card at a time.
- **Lock** (the padlock by the colour) keeps the accent, so Randomize only changes the effects.
- *Card → Look → Effects on this card* shows the card's own settings to fine-tune by hand. *Use the
  shared style* puts the card back on the Style tab's settings.
- *Style → Randomize every card* rolls the whole set at once, spreading accents around the wheel.
  *Back to the shared style* undoes that for every card. Fonts, name size and base colours are
  always shared, so the set still reads as one series.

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
src/main.js         editor: state, inspector, data dialog, export, drag-to-frame
src/state.js        data model, defaults, palettes, font presets, per-card style
src/data.js         data files: reading, column guessing, matching people, filling cards
src/look.js         Randomize: accents and effect strengths
src/xlsx.js         minimal .xlsx reader (no library)
src/assets.js       image + Twemoji loading
src/color.js        colour utilities + accent extraction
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
