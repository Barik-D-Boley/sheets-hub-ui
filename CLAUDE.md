# Working on Claude Hub

A static web app (no build step) that edits the Claude Hub Google Sheet. Read `docs/SHEET.md` before touching anything that reads or writes the sheet, and `docs/FEATURES.md` for what each feature must do.

## Rules

- **No build tools, no frameworks, no npm dependencies.** Plain HTML, CSS and ES modules, so the site deploys as-is to GitHub Pages and stays easy to edit. The only outside script is Google Identity Services, loaded from `accounts.google.com`.
- **Find columns by header name, never by position.** Use the column maps in `js/schema.js`.
- **Find rows by `ID`, never by a remembered row number.** Re-read the ID column right before writing (`js/sheets.js` does this). Claude and the sheet's owner edit the same tabs.
- **Write typed values through `batchUpdate` (`updateCells`),** not `values.update` with USER_ENTERED, so text never turns into numbers, dates or formulas.
- **Never delete data without archiving it first.** The archive step writes to the archive tab, then deletes.
- **Never put secrets in the repo.** The OAuth client ID in `js/config.js` is public by design. The spreadsheet ID is entered by the user and kept in `localStorage`.
- **Phone first.** Check every UI change at 390 px wide. Tap targets at least 44 px.
- **Keep demo mode working** (`?demo=1`). It's how changes get tested without a Google account.
- When you change the service worker's cached files, bump `CACHE_VERSION` in `sw.js`.

## Layout

- `index.html`: the page shell.
- `css/styles.css`: all styles, light and dark.
- `js/config.js`: client ID and constants.
- `js/auth.js`: Google sign-in (token client).
- `js/schema.js`: tab and column definitions, row parsing.
- `js/sheets.js`: the Google Sheets backend.
- `js/demo.js`: the in-memory demo backend with sample data.
- `js/store.js`: app state and every action (toggle, add, edit, delete, archive). Talks to a backend.
- `js/ui.js`: rendering and event handling.
- `js/app.js`: startup.
- `sw.js`, `manifest.webmanifest`, `icons/`: installable app.
- `js/morning.js`: the morning check-in (habits, journal, today's plan), the habits editor and the journal list.
- `apps-script/`: scripts that run in the owner's Google account, not part of the website: calendar reminders (`docs/NOTIFICATIONS.md`) and the no-sign-in relay (`docs/RELAY.md`).

## Testing

Serve with `python3 -m http.server 8000` and open `http://localhost:8000/?demo=1`. `tests/smoke.mjs` drives demo mode with Playwright and checks every flow against the demo backend: `NODE_PATH=$(npm root -g) node tests/smoke.mjs` (set `SHOTS=<dir>` to save screenshots). `node tests/calendar.mjs` checks the calendar reminder script against fake Apps Script services. `tests/auth.mjs` checks sign-in renewal in live mode against a fake Google sign-in script and a fake Sheets API: `NODE_PATH=$(npm root -g) node tests/auth.mjs`. `tests/relay.mjs` runs `apps-script/Relay.gs` against fake Apps Script services and drives the app in relay mode through it: `NODE_PATH=$(npm root -g) node tests/relay.mjs`. The demo backend applies the same `batchUpdate` requests the real one sends, so a passing run means the request logic is right; the request shapes themselves were checked once against the real API on a copy of the sheet.

## Claude Hub tracking

Barik tracks his tasks in the Google Sheet **Claude Hub** (spreadsheet ID `1VGFa_r5Gu4AACaI4LA5t74qtVWpOv7eGDeT96fQpY9A`), tab **Projects**. This repo's rows are the ones where `Project or goal` is **"Claude Hub app"**. Use the Google Sheets connector.

- **At the start of a session,** read this project's rows so you know what's open.
- **When your work finishes a task,** update its row before you end your turn:
  - If Barik still needs to check it (an unmerged pull request, anything he hasn't seen): `Who` → `Review`, `Details` → what was done and the PR link. Leave `Done` unchecked.
  - If he has already approved it in the session (for example, he asked you to merge): `Done` → TRUE, `Done on` → today's date, `YYYY-MM-DD` (America/Denver), `Who` → blank, `Details` → a short note with the PR link.
- **Partial progress:** add a note to `Details`, but leave `Done` unchecked.
- **`Who` says who acts next:** blank = Barik, `Claude` = Claude can do it, `Review` = Claude did it and Barik checks it, `Waiting` = blocked on someone else. Rows marked `Claude` are a queue: when asked to work on them, ask your questions first, then do them.
- **A follow-up Barik has to do himself** (run something on his desktop, a step only he can do): add a new row with the same `#`, `Project or goal` and `Type`, `Done` FALSE, `Who` blank, the right `Device` (blank = phone, `Computer`, or `Desktop` for SolidWorks/NX/ParaView/Cubit/MOOSE), and a new unique `ID` (`P-` plus 6 lowercase letters/digits).
- Find columns by header name and rows by `ID`, never by position. Re-read the sheet right before writing, because Barik and other agents edit it too.
- Don't delete, reorder or rename rows. Don't touch other projects' rows, other tabs, or the archive tabs.
- If the Sheets connector isn't available, say so at the end of your reply and list which row IDs should be updated and how.
