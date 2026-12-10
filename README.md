# Claude Hub

A phone-first web app for the **Claude Hub** Google Sheet. It's a quicker way to check off tasks and add tasks, project steps and goals than editing the sheet directly. Everything is saved straight to the sheet, so Claude reads and writes the same data the app shows.

## Why a Google Sheet

Claude can already read and edit Google Sheets through its Sheets connector, so the sheet is the shared record between the app and Claude. Whatever you add in the app or in the sheet, and whatever Claude adds, ends up in the same place.

## How it works

- A static site (HTML, CSS, JavaScript) with no build step, hosted on GitHub Pages.
- You sign in with Google in the browser. The app gets a short-lived token, and only your account can read or write the sheet. There are no servers, passwords or API keys in the code.
- The app reads the sheet's header row and finds columns by name. Columns can move or be added without breaking it.
- Every row has a hidden `ID`. The app finds rows by `ID`, not by row number, so edits land on the right row even if Claude has inserted or sorted rows in the meantime.

## What it does

- **Tasks** (Planner Log tab): one-off tasks by due date, with category chips (Personal, Homework, Email, Calling) and a color for each category.
- **Projects** and **Goals** (Projects tab, split by `Type`): one checklist with every open step under its project, phases indented, in the order you set.
- **Reorder**: drag projects and goals into the order you want to finish them. It's saved to the Project Priority tab, so Claude plans from the same list.
- **Done**: everything finished in the last 7 days, so you can undo.
- **Who's next**: filter by All / Claude / Review / Me. Hand a row to Claude, review what Claude did, and keep rows waiting on other people out of the way. Where it can be done (Computer, Desktop) shows as a tag.
- **Add, edit, delete** tasks, steps, projects and goals.
- **Archive**: rows finished more than 90 days ago move to the archive tabs. Nothing is deleted.
- **Installable**: add it to your home screen and it opens like an app.
- **Calendar reminders**: an optional Apps Script copies tasks with a due date into a "Claude Hub" Google Calendar, so your phone reminds you. See [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md).
- **Morning check-in**: the first open each day asks about yesterday's habits, takes a journal entry (Claude tidies it later), and lets you pick today's plan, which shows at the top of Tasks.
- **No-sign-in relay**: an optional Apps Script that lets the phone use the sheet without Google's hourly sign-in. See [docs/RELAY.md](docs/RELAY.md).

See [docs/FEATURES.md](docs/FEATURES.md) for the full feature list with acceptance criteria, [docs/SHEET.md](docs/SHEET.md) for the sheet layout the app expects, and [docs/SETUP.md](docs/SETUP.md) for the one-time Google Cloud and GitHub Pages setup.

## Running locally

```
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Add `?demo=1` to the address to try the app with sample data and no Google sign-in.

Signing in with Google from localhost only works after you add `http://localhost:8000` as an authorized JavaScript origin (see [docs/SETUP.md](docs/SETUP.md)).
