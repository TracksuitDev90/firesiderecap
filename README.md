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
puts those 35 cards back, keeping the shared style (style changed on single cards goes with the
cards). Use it whenever things get messy, then import the CSV again.

1. **Fields tab:** the cards use the default fields: vibes, messages sent, voice hours, level rank,
   most mentioned, and the stub's top emoji, most active during and longest streak.
2. **Spreadsheet:** use the stats bot's export as it is (like `all_users.csv`), or download a CSV
   with a column per field and fill it in (Google Sheets, Excel and Numbers all work).
3. **Import CSV:** a window shows which columns fill which field and which person goes on each card.
   Names that match are done. Cards marked **Check** are guesses, and cards marked **No row** need
   you to pick who they are, for someone whose Discord name is nothing like their card's. Then **Fill in**. Only the
   cards and fields that are already there get filled. You can change any card's row later in its
   Card tab (see [Linking a card to a row](#linking-a-card-to-a-row)).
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
| **Stat** | Big number in the accent colour. Consecutive stats sit side by side (up to 3 per row), spread across the card: the first at the left, the last ending at the right. Tick **Own row** to give one a row to itself. Every number on a card is the same size. | `20408` shows as `20,408`. Short text like `#30` or `211 days` works too. |
| **Quote** | Italic serif line, with smart quotes added automatically. | `aurora's mom, monster fueled top ramen champion` |
| **Ranked list** | Names with small accent-coloured counts. | `Cody (143), Devon (77), Safoof (47)`, comma or line separated |
| **Emoji** | A glass tile in the stub, or inline with the stats in the body. | Paste an emoji (rendered with Twemoji, same as Discord) or **Upload** a custom server emoji. |

The card lays itself out from top to bottom in field order, and scales everything down when a card
has lots of stats. Long names wrap onto two lines.

With the default fields, **Messages sent** and **Level rank** share a row (the rank across from the
big number), and **Voice hours** has the row below to itself. Projects saved before this layout are
rearranged to it when they open, as long as those three stats are still next to each other in the
Fields tab. Only the order and the *Own row* ticks change, never the cards or their values.

### The ticket stub

Every card has the same three slots below the perforation:

| Slot | Field | Example value |
| --- | --- | --- |
| 1 | Top emoji | `😭` |
| 2 | Most active during | `October / Fridays` shows *October* big and *Fridays* small underneath |
| 3 | Longest streak | `42 days`, or `42 / days` for a big *42* with *days* small underneath |

The slots are spread evenly: the first starts at the left margin, the last ends at the right margin,
and the gaps between them are equal, so a long label in the middle doesn't crowd the last one. Each
value is centred under its label. A blank slot shows a quiet dash, so the slots stay put on every
card.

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

The first row is headers. Columns are matched to fields by their label (case, spaces and `_` don't
matter), by a common other name for them, or by the patterns a stats bot's export uses:

| Field | Filled from |
| --- | --- |
| Name on the card | `display_name` (or `name`, `nickname`) and `username`: both are used to find each card's row |
| This year your vibes were | `vibe` or `vibes` |
| Messages sent | `messages_sent`, `total messages`, `messages` |
| Voice hours | `voice_hours`. `107.0` comes in as `107` |
| Level rank | `level rank`, `rank`, `xp rank` |
| Most mentioned | `top_mentioned_1`, `_2`, `_3` with their `_count` columns, shown as `Cody (143), Devon (77), Safoof (47)` |
| Top emoji | `top_emoji_1` (or `top emoji`, `emoji`). Custom server emoji like `<:name:123456789>` load from Discord |
| Most active during | `most_active_month` + `most_active_weekday`, shown as *March* with *Tuesdays* underneath |
| Longest streak | `longest_streak_days` (or `streak`), shown as `42 days` |

`accent` (a hex colour like `#ff4d1f`) and `avatar_url` are optional. Every other column is
skipped, and **importing never adds cards or fields.** The import window lists what fills each field,
which fields the file doesn't have (they're left as they are), and who is in the spreadsheet but on
no card. To bring in a stat that isn't on the cards, add the field in the Fields tab first.

Names in **Most mentioned** are shown as the name on that person's card once their card is linked to
their row, so a seasonal display name doesn't end up on someone else's card. People without a card
keep their Discord name.

The studio's own spreadsheet (the **Spreadsheet** button) uses the field labels as headers, so it
imports straight back:

```csv
name,accent,avatar_url,This year your vibes were,Messages sent,Level rank,Most mentioned,Top emoji,Most active during,Longest streak
Anette,#ff4d1f,,"aurora's mom, monster fueled top ramen champion",20408,#30,"Cody (143), Devon (77)",😭,October / Fridays,42 days
Cody,,,certified night owl,15230,#12,"Anette (143)",🔥,December / Saturdays,211 days
```

A blank cell leaves that value as it is, so re-importing never wipes voice hours you pasted in.
Older spreadsheets with a *Most active* or *To be decided* column still land in the renamed fields.

### Linking a card to a row

Each card fills in from one person's row. On import, a card is linked to the row with the same
name: display name or username, ignoring case, accents, emoji and small typos (`safoof99` for
*Safoof*). For the cards left over, if exactly one card and one row have the same voice
hours, they're suggested as a pair to check. Anyone else is marked **No row**.

To link a card by hand, open it and pick the person under **Card → Spreadsheet row**. The list shows
each person's display name and username, and who is already on another card. Picking someone who
is on another card moves them. **Match every card…** opens the import window again, with the
spreadsheet you imported last. Cards without a row say **no row** in the member list.

Linking fills in every field the spreadsheet has. If you type over a value afterwards, your text is
kept until you pick a row for that card again or import again. The spreadsheet is saved with the
project (only the columns the cards use), and **Start a new year** clears it.

Projects saved before the import kept cards to the member list, where an import added a card for
every row and a field for every column, are cleaned up when they open: one card for each person on
the list (keeping their photo and colour), only the default fields, and the voice hours from the
list. Import the CSV again to fill in the rest.

For photos, uploading or dragging files in is the most reliable. Loading from a URL only works when
the image host allows it.

## Style options

Style tab: the event title, year, an optional top-right tag, and the fine print (`{name}` is
replaced by the member's name). There's also a display font, name size, photo treatment (duotone,
black & white, halftone, natural), film grain, chromatic aura, glow behind glass, glass see-through,
base colours, and export size.

**Style is set card by card.** Everything in the Style tab changes only the card that's open, and a
dot marks each setting changed on that card. Cards with style of their own say **own style** in the
member list. To use a setting on every card:

- **Apply to all cards** on a section (Event text, Type, Photo treatment, Texture & glass, Colours)
  copies that section from the open card to every card.
- **Apply whole style to all cards** copies all of it.
- **Reset this card** undoes the changes made on the open card, so it uses the shared look again.

The shared look is what new cards get, and what every card uses for a setting it hasn't changed.
Export size is the same for every card. **Reset every card's style** puts fonts, colours and effects
back to the defaults on all cards, and keeps the event text.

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
src/main.js         editor: state, inspector, import window, export, drag-to-frame
src/state.js        data model, defaults, palettes, font presets
src/assets.js       image + Twemoji loading
src/color.js        colour utilities + accent extraction
src/dataset.js      imported spreadsheet: columns → fields, linking cards to rows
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
