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

## 3. Board

The main screen is a board of cards, like Google Keep, so everything you could do is visible at a glance without opening anything.

- Every project and goal is a card that lists its open steps, in sheet order, with a tick box on each. The header shows the project number, the current phase and how many steps are done.
- Planner Log tasks are cards too, sorted into categories by `Source`:
  - **Homework**: `Canvas`. One card per course, taken from the start of the item (`MATH 316 Problem set 11` goes on the **MATH 316** card as "Problem set 11"). Items without a course code go on an **Other** card.
  - **Email**: any `Source` starting with `Email`.
  - **Calling**: `Calling`.
  - **Personal**: everything else, including `Task`.
- Cards are in a fixed order: projects, goals, personal, email, calling, then homework last. Projects come first on purpose; homework is there when you want it, but due dates don't push it to the top. Within homework, the course with the nearest due date comes first.
- A card shows up to 6 open items, then "+N more". Tapping the card's title opens the full list.
- Cards are laid out in columns (2 on a phone, 3 on a tablet, 4 on a wide screen). Each card goes into the shortest column, so the order reads left to right, top to bottom.
- Each category has its own card color, in light and dark mode.
- Projects and goals with nothing left open go in a collapsed "Finished" section at the bottom.

## 4. Filters, full lists and adding from the board

- A row of filter chips: **All, Projects, Goals, Personal, Email, Calling, Homework, Done**. Each device remembers the last filter.
- An "Add a task…" box at the top of the All and task-category filters adds a Planner Log row with one tap of Enter. On a category filter it uses that category's `Source` (`Task`, `Email check`, `Calling`, `Canvas`).
- Each card has a "+" button. On a project or goal it adds a step to that project; on a category card it adds a task in that category, and on a course card it starts the task with the course code.
- A project's full page groups its steps by phase, with "Add step", "Rename" and "Show finished".
- A category or course page lists all its open tasks with due dates and notes, plus the ones finished this week.
- Flags show as labels. `IMPORTANT` and `CRITICAL` stand out. Overdue due dates are red, but only inside their card.

## 5. Check off and undo

- One tap on the checkbox marks a row done: `Done` becomes TRUE and `Done on` today's date.
- The change shows instantly. If saving fails, the checkbox goes back and an error message appears.
- An "Undo" toast appears for a few seconds after checking something off.
- The Done view lists everything finished in the last 7 days, newest first, grouped by day. Unchecking clears `Done`, `Skip` and `Done on`.

## 6. Device filter

- Phone / Laptop / Desktop / All devices, picked from the menu in the top bar, as described in [SHEET.md](SHEET.md).
- Each device remembers its own choice. The first-time default is Phone on phones and All elsewhere.
- The filter applies to every view, including counts and progress.

## 7. Add

- A "+" button opens a form with a choice of: Task, Step, Project (new), Goal (new).
- Task: item (required), due date, category, notes, device. Saved to Planner Log with the category's `Source` and `Date Added` = today. Editing a task shows `Source` as text, so any value can be used.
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
4. Board with category cards, filters and the device filter.
5. Check off, undo, add, edit, delete.
6. Archive and repairs on load.
7. Manifest, icons, service worker.
8. Test in demo mode on a phone-sized screen; test the real API request shapes on a copy of the sheet.
