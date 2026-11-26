# Features

Each feature lists what "done" means. Build order is at the bottom.

## 1. Sign in and connect the sheet

- First visit shows a "Sign in with Google" button.
- After signing in, the app asks for the sheet's link or ID once and remembers it on that device.
- The app only asks Google for access to spreadsheets (`spreadsheets` scope). Nothing is stored anywhere except Google and the browser.
- When the sign-in expires (about an hour), the app keeps showing the last loaded data and shows a "Reconnect" button. Tapping it signs in again without losing anything.
- "Sign out" in the menu removes the token and the saved data from the device.

## 2. Load and show the data

- Reads Projects and Planner Log in one request and finds columns by header name.
- Shows the last loaded data right away on open, then refreshes from the sheet.
- Refreshes when you pull the refresh button and when the app comes back to the foreground after more than a minute.
- If a required column is missing, shows which one instead of breaking.

## 3. Tasks view

- Lists Planner Log rows that are neither Done nor Skip.
- Groups them into Overdue, Today, Upcoming and No due date. Upcoming is sorted by due date.
- Each row shows the item, the due date, the source (unless it's `Task`), a device label and a notes preview.

## 4. Projects and Goals views

- Projects lists each project (Type `Project`) with its number, open-step count and a progress bar. Goals does the same for Type `Goal`.
- Tapping a project opens its steps grouped by phase, in sheet order. Open steps come first; finished steps are collapsed under "Show finished".
- Projects with no open steps (after filtering) go in a "Finished" section at the bottom.
- Flags show as labels. `IMPORTANT` and `CRITICAL` stand out.

## 5. Check off and undo

- One tap on the checkbox marks a row done: `Done` becomes TRUE and `Done on` today's date.
- The change shows instantly. If saving fails, the checkbox goes back and an error message appears.
- An "Undo" toast appears for a few seconds after checking something off.
- The Done view lists everything finished in the last 7 days, newest first, grouped by day. Unchecking clears `Done`, `Skip` and `Done on`.

## 6. Device filter

- Phone / Laptop / Desktop / All, as described in [SHEET.md](SHEET.md).
- Each device remembers its own choice. The first-time default is Phone on phones and All elsewhere.
- The filter applies to every view, including counts and progress.

## 7. Add

- A "+" button opens a form with a choice of: Task, Step, Project (new), Goal (new).
- Task: item (required), due date, notes, device. Saved to Planner Log with `Source` = `Task` and `Date Added` = today.
- Step: project or goal (picked from a list), phase (suggestions from that project's phases), step (required), details, flag, device. Saved right after that project's last open step.
- New project or goal: name (required), first step (required), phase, details, device. A new project gets the next `#`.
- New rows get an `ID`, and checkboxes and dropdowns work in the sheet.

## 8. Edit and delete

- Tapping a row's text opens it for editing with the same fields as Add.
- Rename a whole project or goal from its page (updates every step's name).
- Delete asks for confirmation, then removes the row from the sheet.

## 9. Archive

- At most once a day, on open, rows finished more than 90 days ago move to the archive tabs with `Archived on` set.
- Also fills in missing `ID` and `Done on` values (see [SHEET.md](SHEET.md)).

## 10. Install on the phone

- Has a web app manifest and icons, so "Add to Home Screen" gives a full-screen app with its own icon.
- The app shell is cached, so it opens even with a bad connection and shows the last loaded data.

## 11. Demo mode

- `?demo=1` runs the app on built-in sample data with no sign-in, for development and screenshots.

## Build order

1. Planning docs (this file, README, SHEET, SETUP, CLAUDE.md).
2. Data layer: header mapping, row parsing, ID lookup, Sheets API calls, demo backend.
3. Sign in and sheet setup screen.
4. Tasks, Projects, Goals and Done views with the device filter.
5. Check off, undo, add, edit, delete.
6. Archive and repairs on load.
7. Manifest, icons, service worker.
8. Test in demo mode on a phone-sized screen; test the real API request shapes on a copy of the sheet.
