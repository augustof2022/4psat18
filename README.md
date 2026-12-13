# 4Ps at 18 · Seat Finder

> **Closed.** The public site now shows only a "no longer available" notice (from `closed/`).
> Phones that installed the app have their saved copy removed the next time they open it online.
> To reopen: in `.github/workflows/pages.yml` set the upload `path` back to `app` and restore the two
> "Stamp" steps from git history.

A phone app (PWA) for event staff. Type a guest's name in any order and see their
**table, seat and region**, plus where their colleagues from the same region sit.
The guest list is read **live** from the event's Google Sheet.

- **App:** https://augustof2022.github.io/4psat18/ (GitHub Pages, from `app/`)
- **Data feed:** Google Apps Script web app (from `gas/`, pushed with clasp)

```
Phone (PWA, GitHub Pages)  --GET ?key=PASSCODE-->  Apps Script doGet  --reads-->  Google Sheet
   search runs on the phone                         returns JSON, 15 s cache        (read-only)
```

## How it behaves
- Three tabs at the top: **Search** (find a guest), **Guest list** (everyone, in the same order as the sheet,
  under its section headings; tap a name for the seat card, a table number for the map) and **Floor map**
  (the whole room; tap a table to see who sits there). The app remembers the open tab until it is closed.
- The passcode is typed once per phone. The guest list stays in memory only. It is never saved on the phone.
- The list reloads every 30 s while the app is on screen, and again when the app comes back to the front.
- "updated hh:mm" turns amber when the list is more than 2 minutes old.
- If the sheet suddenly loses 30% or more of its guests (for example, rows being reorganized), the feed keeps
  sending the last good list. The app then shows "The seat plan is being edited. Confirm seats at the desk."
- A row with no table number, or a chair number repeated within a table, is flagged "Confirm it at the desk".
- A person listed more than once is shown with every seat.
- The top bar shows the app version (for example "v14") and the guest list status: green "Live · 12:05" when the
  sheet loaded in the last 2 minutes; amber "Refresh needed", "Offline" or "Check desk" otherwise (tap it to reload).
  When a newer app version is deployed, phones show "New version ... is ready" with an Update button.
- On the table map, pinch with two fingers to zoom in or out (1x to 4x); "Whole room" / "Zoom in" toggles too.
- Tap the Table box (or a table number in the colleague list) to open the table map: the table is lit up, colleagues' tables are tinted, and a direction line says where to walk. Table positions are in `app/floor.js` (from the event floor plan).

## Setup (one time, sheet owner)
1. Open the Apps Script project. Pick `setup` and click **Run**. Allow read access to Sheets.
2. Go to **Project Settings > Script properties** and add `PASSCODE` (6 or more characters).
   You can also add `END_DATE` (`YYYY-MM-DD`). After that day the feed returns nothing.
   If you remove many rows on purpose and the app shows "The seat plan is being edited", add
   `ALLOW_SHRINK` = `yes` to accept the smaller list. Delete it afterwards.
3. Go to **Deploy > Manage deployments** and edit the "Seat Finder feed" deployment.
   Set **Execute as: Me** and **Who has access: Anyone**.

## Update the code
```bash
clasp push
clasp deploy -i AKfycbw49nbMWctntpp1U5-CzUHdPad98URVva4irzMcN7lFvd9W8EZA4SbOmlOfNSbDZHdF -d "what changed"
```
Always deploy to the **same deployment ID**, so the app's address does not change.
`clasp push` alone does not change the live feed.

Changes in `app/` go live when pushed to `main` (GitHub Action). Phones pick them up the next time the app is opened online.

## Develop
- `node --test test/seatfinder.test.js` runs the parser and search tests. They use fake names only.
- `python tools/dev_server.py` gives a local preview with fake data at http://localhost:8018 (passcode `test`).
- `python tools/make_icons.py` redraws the PNG icons.
- Design spec: [`docs/design-spec.md`](docs/design-spec.md).

**Privacy:** this repo is public. Never commit guest names, screenshots with real names, or the passcode.
