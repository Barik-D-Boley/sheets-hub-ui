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

- **A board of cards**, like Google Keep. Every project and goal is a card listing its open steps, and tasks are grouped into Personal, Email, Calling and one card per homework course. You can skim everything and tick things off without opening anything.
- **Projects first**: cards run projects, goals, personal, email, calling, then homework, so due dates don't decide what you see first.
- **Filters**: All, Projects, Goals, Personal, Email, Calling, Homework and Done.
- **Done**: everything finished in the last 7 days, so you can undo.
- **Device filter**: Phone / Laptop / Desktop / All. Each device remembers its own setting.
- **Add, edit, delete** tasks, steps, projects and goals.
- **Archive**: rows finished more than 90 days ago move to the archive tabs. Nothing is deleted.
- **Installable**: add it to your home screen and it opens like an app.

See [docs/FEATURES.md](docs/FEATURES.md) for the full feature list with acceptance criteria, [docs/SHEET.md](docs/SHEET.md) for the sheet layout the app expects, and [docs/SETUP.md](docs/SETUP.md) for the one-time Google Cloud and GitHub Pages setup.

## Running locally

```
python3 -m http.server 8000
```

Then open <http://localhost:8000>. Add `?demo=1` to the address to try the app with sample data and no Google sign-in.

Signing in with Google from localhost only works after you add `http://localhost:8000` as an authorized JavaScript origin (see [docs/SETUP.md](docs/SETUP.md)).
