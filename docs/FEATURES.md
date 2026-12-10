# Features

Each feature lists what "done" means. Build order is at the bottom.

## 1. Sign in and connect the sheet

- First visit shows a "Sign in with Google" button.
- After signing in, the app asks for the sheet's link or ID once and remembers it on that device.
- The app only asks Google for access to spreadsheets (`spreadsheets` scope). Nothing is stored anywhere except Google and the browser.
- Google's sign-in pass lasts about an hour, and a site without a server can't renew it in the background. So once less than 10 minutes are left (or it has run out), the next tap anywhere renews it as part of that tap: Google's window may flash for a second, without asking anything. A save started by the same tap waits for the new pass instead of failing.
- If renewing fails or is cancelled, the app keeps showing the last loaded data with a "Reconnect" button, and doesn't try again on its own for two minutes.
- **No-sign-in relay** (optional, see [RELAY.md](RELAY.md)): a small Apps Script web app in the owner's account forwards the app's Sheets requests, checked by a secret key saved on the device. Opening the link `setUpRelay` emails (`#relay=<url>&key=<key>`) connects the device; the key is then removed from the address bar. The URL and key can also be entered by hand from the sign-in screen or the menu. In relay mode there is no sign-in, Reconnect or renewal. The relay only reaches its own sheet and only allows reads and `batchUpdate`.
- "Sign out" in the menu removes the token and the saved data from the device.

## 2. Load and show the data

- Reads Projects and Planner Log in one request and finds columns by header name.
- Shows the last loaded data right away on open, then refreshes from the sheet.
- Refreshes when you pull the refresh button and when the app comes back to the foreground after more than a minute.
- If a required column is missing, shows which one instead of breaking.

## 3. Tasks view

- Lists Planner Log rows that are neither Done nor Skip.
- Category chips at the top: All, Personal, Homework, Email, Calling (see [SHEET.md](SHEET.md#categories)), each with its count. Each device remembers the last one picked.
- **Today's plan** comes first (see section 12), then the rest grouped as Today, Overdue, No due date, Tomorrow and Upcoming (everything after tomorrow), in that order. Overdue and Upcoming are sorted by due date. Tasks in the plan aren't repeated below it.
- Each row has a colored edge and a category label (Email rows show their exact Source, like "Email follow-up"), plus the due date, a device label and a notes preview.

## 4. Projects and Goals views

- Projects (Type `Project`) and Goals (Type `Goal`) are each one long checklist: every project in priority order, with all its open steps under its name. Nothing needs to be opened to see a step.
- Inside a project, each phase is a label and its steps are indented under it; steps without a phase sit at the top level. Order is the sheet's. Phase labels drop a leading `[n]`.
- Each project heading shows its rank and done/total steps. Projects and goals are ranked separately, and only those with open steps get a number. Tapping a heading opens the project page: steps by phase, "Add step", "Rename" and "Show finished" (done steps, also grouped by phase).
- **Reorder** (on Projects, or on Goals) opens that tab's active projects or goals with drag handles. Arrow keys move a focused handle. Saving writes the order to Project Priority, so Claude sees it too (see [SHEET.md](SHEET.md#project-priority)).
- Projects with no open steps (after filtering) go in a collapsed "Finished" section at the bottom. Each one folds open to show its done steps by phase.
- Flags show as labels. `IMPORTANT` and `CRITICAL` stand out.

## 5. Check off and undo

- One tap on the checkbox marks a row done: `Done` becomes TRUE and `Done on` today's date.
- The change shows instantly. If saving fails, the checkbox goes back and an error message appears.
- An "Undo" toast appears for a few seconds after checking something off.
- The Done view lists everything finished in the last 7 days, newest first, grouped by day. Within a day, tasks come first, then each project's steps under its name, by phase. Unchecking clears `Done`, `Skip` and `Done on`.

## 6. Who's next filter

- **All · Claude · Review · Me**, from the `Who` column (see [SHEET.md](SHEET.md#who)). Each device remembers its choice; the default is All.
- The filter applies to every view, including counts and progress.
- `Waiting` rows (blocked on someone else) are in a collapsed "Waiting on others" section under All and Me, labeled with their project.
- Rows show a Claude, Review or Waiting tag, and a Computer or Desktop tag for where Barik's part can be done.
- Add and Edit have a "Who's next?" field (Me, Claude, Review, Waiting), so giving a row to Claude, or taking it back after review, is one change. It only appears once the sheet has a `Who` column.

## 7. Add

- A "+" button opens a form with a choice of: Task, Step, Project (new), Goal (new). It starts on Project on the Projects tab, Goal on the Goals tab, Step on a project's page, and Task elsewhere.
- Task: item (required), due date (with Today, Tomorrow, Next week and No date buttons; No date clears it), category, notes, who's next, device. Saved to Planner Log with the category's `Source` (`Task`, `Canvas`, `Email check` or `Calling`) and `Date Added` = today. The category starts on the chip picked in the Tasks view. Editing shows `Source` as text, so any value works.
- Step: project or goal (picked from a list), phase (a dropdown of that project's phases, plus "No phase" and "New phase…", which asks for a name), step (required), details, flag, who's next, device. Saved right after that project's last open step.
- New project or goal: name (required), first step (required), phase, details, who's next, device. A new project gets the next `#`.
- New rows get an `ID`, and checkboxes and dropdowns work in the sheet.

## 8. View, edit and delete

- Tapping a row's text opens a read-only view: the full text, its Details or Notes (links work, with a Copy button), project, phase, flag, who's next, where, and due or done date. The view has "Mark done" and "Edit".
- Edit opens the same fields as Add. While an add or edit sheet is open, the page behind it doesn't scroll, and closing it returns to the same spot.
- The project page title is just the name (no `#` number).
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

## 12. Morning check-in

The first time the app opens each day (with fresh data from the sheet), it walks through up to three steps. Each can be skipped, and a step is left out when the sheet already has it, so doing it on another device counts. "Morning check-in" in the menu runs all three again.

1. **Yesterday's habits.** Every active habit with its answer buttons: yes/no, your own choices (like No / A little / A lot / Excessively) or a number. Tap again to clear. Answers go to Habit Log, one row per habit for yesterday's date; answering again updates those rows. Only yesterday is asked; missed days stay blank. With no habits yet, it offers to set them up once ("Not now" stops asking).
2. **Journal.** A big text box about yesterday, made for the keyboard's mic. Saved as-is to the Journal tab's `Raw` column. Each morning a scheduled Claude session writes a tidied version in your own words to `Entry` (no summary, no extra tasks); the raw text stays.
3. **Plan today.** Checkboxes to pick today's items. Suggested first: tasks overdue or due today (ticked to start with), and the next open step of the top 3 projects and top 3 goals. Then every other task, project step and goal step, folded by group. Only rows that are yours (Who blank or Review) are offered. Saved to Today Plan.

- **Today's plan** shows at the top of Tasks (All category, under All or Me) with done/total. Checking items off works as usual; done ones stay in the plan, struck through. "Change" edits the plan. With no plan yet, a "Plan today" button takes its place.
- **Habits** (menu): add a habit, change its question or answers, or pause it (Active off). Habits are never deleted from the app.
- **Journal** (menu): the last 30 entries, newest first. Tidied ones show the tidied text with the original folded under it; others are marked "Not tidied yet".
- The four tabs are created by the app, with their headers, the first time something is saved to them.

## Build order

1. Planning docs (this file, README, SHEET, SETUP, CLAUDE.md).
2. Data layer: header mapping, row parsing, ID lookup, Sheets API calls, demo backend.
3. Sign in and sheet setup screen.
4. Tasks, Projects, Goals and Done views with the filter.
5. Check off, undo, add, edit, delete.
6. Archive and repairs on load.
7. Manifest, icons, service worker.
8. Test in demo mode on a phone-sized screen; test the real API request shapes on a copy of the sheet.
