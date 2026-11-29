# Sheet layout

The app reads and writes two tabs, keeps the project ranking in a third, and moves old rows into two archive tabs. It finds columns by their header text in row 1, so column order doesn't matter, but **the header names must stay exactly as written here**.

## Projects

Goals and projects share this tab. Each row is one step.

| Column | Values | Notes |
|---|---|---|
| `#` | number or blank | Project number. Goals leave it blank. A new project gets the highest number plus one. |
| `Project or goal` | text | The name. All steps with the same name belong together. |
| `Type` | `Project` or `Goal` | |
| `Phase` | text or blank | Steps are grouped by phase, in the order phases first appear in the sheet. A leading `[n]` (like `[2] Hardware`) is hidden in the app. |
| `Task` | text | The step itself. |
| `Flag` | text or blank | For example `IMPORTANT`, `CRITICAL`, `MOBILE`. Shown as a label. |
| `Done` | checkbox | |
| `Details` | text or blank | Commands and longer instructions. |
| `Device` | blank, `Computer` or `Desktop` | See below. |
| `Done on` | date or blank | Set when `Done` is checked; cleared when unchecked. |
| `ID` | `P-` + 6 letters/digits | Hidden column. Unique, never changed. |

## Planner Log

One-off tasks: homework, emails, errands.

| Column | Values | Notes |
|---|---|---|
| `Date Added` | date | |
| `Item` | text | |
| `Source` | text | For example `Canvas`, `Task`, `Email draft`, `Email follow-up`. Tasks added in the app use `Task`. |
| `Due` | date or blank | |
| `Done` | checkbox | |
| `Skip` | checkbox | Claude uses this for emails that don't need a reply. The app treats it the same as `Done`. |
| `Notes` | text or blank | |
| `Device` | blank, `Computer` or `Desktop` | |
| `Done on` | date or blank | Set when `Done` or `Skip` is checked. |
| `ID` | `T-` + 6 letters/digits | Hidden column. |

## Project Priority

Two rankings, shared by the app and Claude: one for active projects and one for active goals. Optional: without this tab the app shows projects in sheet order and can't save a new order.

| Column | Values | Notes |
|---|---|---|
| `Priority` | number or blank | 1 is what to finish first. Projects are numbered 1, 2, 3, … and goals separately 1, 2, 3, …. Blank means not ranked. |
| `Project or goal` | text | Matches `Project or goal` in Projects. |
| `Notes` | text or blank | Stays with its project when rows move. |
| `Type` | `Project` or `Goal` | Optional. Written by the app so the two rankings are easy to tell apart. |

- Only projects and goals with at least one open step are ranked. Finished ones keep their row (and notes) with `Priority` left blank.
- Saving an order rewrites the tab as: ranked projects, then ranked goals, then every other row. Whole rows move, so notes stay with their project, and nothing is removed.
- The app sorts by `Priority`, then by row. Active projects that aren't ranked show after the ranked ones; the next save adds them.
- Renaming a project in the app renames it here too.

## Categories

The Tasks tab groups Planner Log rows by `Source`:

| Category | Source |
|---|---|
| Homework | `Canvas` |
| Email | anything starting with `Email` |
| Calling | `Calling` |
| Personal | everything else, including `Task` |

## Device

- blank: can be done anywhere, including the phone
- `Computer`: needs the laptop or the desktop
- `Desktop`: needs the home desktop (SolidWorks, NX, ParaView and similar)

What each device filter in the app shows:

| Filter | Shows Device values |
|---|---|
| Phone | blank |
| Laptop | `Computer` |
| Desktop | `Computer`, `Desktop` |
| All | everything |

## Archive tabs

`Projects Archive` and `Planner Log Archive` have the same columns as their source tab plus `Archived on`. When the app opens (at most once a day), it moves every row whose `Done on` is more than 90 days old into the matching archive tab. Rows are only deleted from the source tab after they have been written to the archive.

## Repairs the app makes on load

- A row without an `ID` gets one.
- A row that is checked `Done` (or `Skip`) but has no `Done on` gets today's date.

These keep the app working when someone edits the sheet by hand or Claude forgets a column.
