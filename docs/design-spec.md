# 4Ps at 18 · Seat Finder — design spec (v1)

Owner: ui-designer (Rams) · 2026-12-10 · Flow approved by Renz 2026-12-10.
All names, tables and counts below are **sample data**.

**User:** event staff at a busy hall, on their own phone, one hand, bright light, weak signal.
**One task:** a guest says a name → staff reads Table and Seat aloud in under 5 seconds.
**Rules for the build:** results render on the same keystroke (no debounce, no waiting for
motion). Motion uses `transform` and `opacity` only. No exit animations: things leave at once,
arrive gently. Light theme only (bright hall) **[My suggestion]**.

## 1. Tokens (CSS)

Brand source: Renz's Notion page "DSWD Brand Color Design Palette" (Blue #2e3192, Red #ee1c25,
Yellow #fef200; Arial primary, Montserrat). Every other color is a tint/shade I derived **[My suggestion]**.
Contrast = WCAG 2.x formula, computed with a script (2026-12-10). AA needs 4.5 (text) / 3.0 (large text, icons, borders).

```css
:root{
  /* brand */
  --blue:#2e3192;      /* primary: top bar, result card, buttons, links   */
  --red:#ee1c25;       /* support: error ICONS and borders only (4.35 on white: fails small text) */
  --yellow:#fef200;    /* accent: 4px strip on result card + focus ring on blue ONLY. Never on white */
  /* derived */
  --red-text:#b3141c;  /* error text on white 6.92 · on --red-tint 6.06 */
  --red-tint:#fdecec;
  --ink:#1a1c3d;       /* main text: 16.44 on white, 15.11 on --bg */
  --muted:#4a4f6a;     /* designation, secondary text: 8.02 on white, 7.37 on --bg */
  --on-blue:#ffffff;   /* text on blue: 10.66 */
  --on-blue-2:#cfd2ec; /* labels/designation on blue: 7.15 */
  --blue-tint:#e8e9f5; /* chips, current-row bg; blue text on it 8.83 */
  --bg:#f4f5fb;  --surface:#ffffff;
  --line:#dfe1ef;      /* decorative dividers only (1.3) */
  --field-line:#8a8fb0;/* input border 3.16 on white (non-text 3:1 OK) */
  --focus-on-light:var(--blue);   /* 3px ring, 10.66 */
  --focus-on-blue:var(--yellow);  /* 3px ring, 9.09 on blue */
  --banner-bg:var(--ink); --banner-fg:#fff;  /* 16.44 */

  /* type — Arial stack; Android has no Arial, falls back to system sans [Not checked on device] */
  --font:Arial,"Helvetica Neue",Roboto,system-ui,sans-serif;
  --font-num:"Montserrat",var(--font); /* self-host ONE weight (700, latin+digits subset, woff2),
                                          font-display:optional, cached by service worker */
  --t-num:700 3rem/1 var(--font-num);        /* 48px Table/Seat value, tabular-nums */
  --t-title:700 1.375rem/1.75rem var(--font);/* 22/28 card name */
  --t-input:400 1.125rem/1.5rem var(--font); /* 18px: >=16 stops iOS zoom on focus */
  --t-body:400 1rem/1.375rem var(--font);    /* 16/22 row name (700) and text */
  --t-small:400 .875rem/1.25rem var(--font); /* 14/20 designation (card and list) */
  --t-label:700 .8125rem/1rem var(--font);   /* 13px CAPS, letter-spacing .06em */

  --s1:4px; --s2:8px; --s3:12px; --s4:16px; --s5:24px; --s6:32px;
  --r-sm:8px;  /* input, rows, buttons */ --r-lg:16px; /* card */ --r-pill:999px; /* chips */
  --shadow-card:0 6px 16px rgba(46,49,146,.25);
  --tap:48px;  /* minimum tap target, every control */
  --ease-out:cubic-bezier(.2,.8,.2,1); --ease-in:cubic-bezier(.4,0,1,1);
}
```
All sizes in `rem` so Android "large font" scales the UI. Max content width 480px, centered.

## 2. Layout — 360 × 740 (keyboard open ≈ 430px visible)

**Shell (search screen):** top bar 56px (blue): left two lines "4Ps at 18" (13px `--on-blue-2`) /
"Seat Finder" (18px bold white); right "updated 14:32" (13px `--on-blue-2`, 24-hour) + refresh
icon button 48×48. Search row 72px (white, sticky with top bar): input 56px tall, full width minus
16px margins, `type=search enterkeyhint=search autocomplete=off autocorrect=off spellcheck=false`;
✕ button 48×48 inside the right edge, shown only when text exists. Below: scroll area (`--bg`).
Height budget with keyboard: 56 + 72 + card ≈ 200 = 328px, so the card is always visible.
The keyboard "Search" key blurs the input → keyboard closes → list is visible.

**A. Passcode (once per phone)** — form sits in the lower half (thumb zone).
```
┌──────────────────────────────┐  bg --blue, top half: icon 72px + "Seat Finder"
│        [chair icon]          │  white card from the middle down
│        Seat Finder           │
├──────────────────────────────┤
│ Event passcode               │  label 13px caps --muted
│ [ ••••••            👁 ]     │  56px field, show/hide 48×48
│ Wrong passcode. Try again.   │  ← only on error: --red-text 14px, field border --red,
│ [        Open         ]      │     text kept + selected for retype. Button 56px --blue
└──────────────────────────────┘
```
**B. First load (skeleton)** — input is live; a query typed now runs the moment data lands.
```
│ Seat Finder        updated –:– ⟳│
│ [ Search a name…            ]  │
│ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓ (card block)    │  --blue-tint blocks, shimmer
│ ▓▓▓▓▓  ▓▓▓▓▓▓▓▓▓               │  "Loading guest list…" 14px --muted (also for screen readers)
```
**C. Empty query (hint + counts)**
```
│ [ Search a name…            ]  │
│ Type any part of a name.       │  16px --ink
│ Any order works: "cruz juan".  │  14px --muted
│ 1,204 guests · 120 tables      │  14px --muted, from loaded data (sample numbers)
```
**D. One/best match** (shown at 2+ letters; 1 letter → hint "Type one more letter")
```
│ [ juan dela              ✕ ]   │
│┌▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔┐ │  4px --yellow strip on top (the only yellow)
││ Juan Dela Cruz             │ │  22/28 bold white, wraps, never truncated
││ with 1 companion           │ │  14px --on-blue-2 (companion part, see §5)
││ ┌TABLE────┐ ┌SEAT─────┐    │ │  two boxes, 50/50, rgba(255,255,255,.12) bg, r 8
││ │   12    │ │    4    │    │ │  48px Montserrat 700, label 13px caps
││ Region VII                 │ │  16px white
││ Regional Program Coordinator│ │  14px --on-blue-2, full text (up to 3+ lines)
│└────────────────────────────┘ │  card r16, pad 16, shadow-card; aria-live="polite"
│ ALSO FROM REGION VII · 23     │  13px caps --muted; sticky under search row
│ T  S  Name                     │
│ 3  1  Ana Sample               │  rows min 56px: T 40px, S 40px (bold, tabular-nums),
│       Provincial Link (1 line) │  name 16 bold --ink (2 lines max), designation 14 --muted 1 line
│ 3  2  …                        │  tap row = make it the card (scroll to top)
```
**E. Many matches** — card D for the best match, then between card and list:
```
│ OTHER MATCHES (6)              │
│ (Juan Cruz T5·S2)(Juana C… T9·S1)→│ chips 48px tall, pill, --blue-tint, max 220px, ellipsis;
```
horizontal scroll, tap = switch card (no re-query). Show max 15 chips, then a text chip
"+41 more · type more letters" (not tappable). Ranking: exact full name > every word
starts a name word > substring; ties by table, seat.
**F. No match**
```
│ [ xqzt                   ✕ ]   │
│ No guest matches "xqzt".       │  16px --ink
│ Check the spelling, or try     │  14px --muted
│ the last name only.            │
```
**G. Guest with no region** → list header "SAME TABLE · 7" (table-mates by seat).
No region and no table → no list; card shows Table "—", Seat "—".
**H. Offline / load error after a good load** — banner at top of scroll area (input never moves):
```
│ ● Offline · showing list from 14:32   Retry │  36px, --banner-bg, white 14px, red dot icon
```
Shown once when a refresh fails; hides on next success. Search keeps working on the last list.
**I. Load error, no list yet:** centered "Can't load the guest list. Check signal." + 48px
"Retry" button. Auto-retry every 60s still runs.

**Silent refresh (60s):** never resets the query, focus, scroll or chip position. Card keeps the
same guest by ID. If that guest's table or seat changed → value updates + highlight (§3) +
"Seat changed 14:33" line in the card. If the guest was removed → card text "No longer on the list".
Empty seats (rows with no name) are filtered out on load.

## 3. Motion

| Moment | What moves | Duration | Easing | Notes |
|---|---|---|---|---|
| Result card enter (from empty) | opacity 0→1, translateY 8px→0 | 180ms | --ease-out | content is in the DOM at once |
| Card switch (new best match / chip / row tap) | new content opacity .6→1, translateY 4px→0 | 120ms | --ease-out | only when guest ID changes; a new change mid-animation jumps to end, never queues |
| Other-matches row | opacity 0→1 | 120ms | --ease-out | no stagger |
| List rows | opacity 0→1, translateY 6px→0 | 160ms each, 20ms stagger | --ease-out | first 8 rows only (max 300ms); rest instant; only when region/table changes, not on refresh |
| Clear (✕) | old content removed at once; hint opacity 0→1 | 150ms | --ease-out | focus stays in input, keyboard stays open |
| Offline banner in / out | translateY -8px→0 + opacity / opacity →0 | 200ms / 150ms | --ease-out / --ease-in | |
| Passcode → search | passcode opacity 1→0, scale 1→.98; search opacity 0→1, translateY 12px→0 | 150ms; 220ms starting at 100ms | --ease-in; --ease-out | call `input.focus()` inside the tap handler first (iOS opens the keyboard only in a user gesture) |
| Wrong passcode | translateX 0,-8,8,-6,6,0 px | 300ms | --ease-out | |
| Seat changed on refresh | white overlay on the value box, opacity 0→.3→0 | 1200ms | ease-in-out | |
| Press (rows, chips, buttons) | ::after overlay opacity 0→.08 | 80ms | linear | |
| Refresh / skeleton | icon rotate 360° loop 700ms linear; shimmer translateX loop 1200ms linear | | | stop when idle |

`prefers-reduced-motion: reduce` → no translate, scale, shake, spin or shimmer; opacity fades max
100ms; refresh shows the text "Updating…" instead of the spin. Add `will-change` only while animating.

## 4. App icon + manifest

Full-bleed blue square (maskable). Chair + thin yellow floor line sit inside the center circle of
radius 205 (80% safe zone of 512): farthest point (156,414) is 187px from center. Use for both
`"purpose":"any"` and `"maskable"`; export PNG 192 and 512.
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Seat Finder">
  <rect width="512" height="512" fill="#2e3192"/>
  <g fill="#ffffff">
    <rect x="176" y="136" width="36" height="248" rx="14"/>  <!-- backrest + back leg -->
    <rect x="176" y="276" width="160" height="36" rx="14"/>  <!-- seat -->
    <rect x="300" y="276" width="36" height="108" rx="12"/>  <!-- front leg -->
  </g>
  <rect x="156" y="404" width="200" height="10" rx="5" fill="#fef200"/> <!-- thin accent -->
</svg>
```
Manifest: `"theme_color":"#2e3192"`, `"background_color":"#2e3192"` (splash = blue + icon,
no white flash), `"display":"standalone"`, `"orientation":"portrait"`, `"short_name":"Seat Finder"`.
Also `<meta name="theme-color" content="#2e3192">`.

## 5. Stress tests — worst cases and how the layout holds

| # | Worst case (sample) | Handling |
|---|---|---|
| 1 | Name 60+ chars: "Ma. Kristine Joy Dela Cruz-Villanueva-Santiago III" | Card: wraps, `overflow-wrap:anywhere`, never cut. List: 2 lines then ellipsis. Chip: 1 line ellipsis + T·S so twins stay distinct |
| 2 | Designation of 3+ lines | Card: full text. List: 1-line clamp; tap row to read it all in the card |
| 3 | Companion in name: "Juan Dela Cruz (+1 companion)" / "Ana Sample & guest" | Split at the first "(", "+" or "&": left = name (bold), right = 14px line under it. Search uses the whole string |
| 4 | Long table/seat label: "VIP-A", "Presidential" | ≤3 chars 48px; 4–6 chars 32px; >6 chars 22px and wraps. Boxes stay 50/50 |
| 5 | Seat or table blank | Show "—" in the box; label stays |
| 6 | Same name twice | Best match + the twin as a chip; region and T·S tell them apart |
| 7 | "ma" matches 500 guests | Best card + 15 chips + "+485 more · type more letters" |
| 8 | Region with 300 guests | All rows rendered, `content-visibility:auto` on rows; stagger capped at 8 |
| 9 | Accents and ñ: "Peña", "Nuñez" | Normalize both sides: lowercase, strip accents (ñ→n), drop punctuation, collapse spaces |
| 10 | Query of 1 letter, or only spaces/dots | Treated as empty / "Type one more letter" |
| 11 | Very long region name | Header wraps to 2 lines; count stays on the last line |
| 12 | Guest list loads with 0 rows | "The guest list is empty." 16px; no search results possible |
| 13 | Refresh lands while typing | Query, focus, caret and scroll untouched; only data swaps |
| 14 | Android font size 200% | rem sizes; top bar keeps "Seat Finder" (drops "4Ps at 18" line); T/S boxes wrap labels |
| 15 | 320px-wide phone / landscape | Boxes still side by side (≥120px each) / content max 480px centered |
| 16 | Bright sunlight | Text contrast ≥6:1 everywhere except the AA-floor input border (3.16) |

## Open questions (for Renz, through the PM)
1. Passcode format (digits only? length?) — sets `inputmode=numeric` vs text keyboard.
2. Exact companion format in the sheet — the split rule in §5 #3 is a guess until we see it.
3. Keep the last list only in memory (brief) or also on the phone for reloads? Storing names on
   staff phones is a Rule 7 question.
4. Max guest count — checks the 300-row and 500-match assumptions.
