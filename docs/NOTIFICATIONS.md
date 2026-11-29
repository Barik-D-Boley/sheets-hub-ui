# Calendar reminders

Tasks in Planner Log that have a due date show up in a **Claude Hub** Google Calendar, so your phone's normal calendar alerts remind you.

- Each open task with a due date (not Done, not Skip) becomes a 15-minute event at **8 AM on its due date**, with one alert when it starts.
- A script checks the sheet every 15 minutes. Changing a due date moves the event; checking a task off, skipping it or clearing its due date deletes the event.
- Overdue tasks don't get new events, since their alert time has passed.
- Events are matched to rows by `ID`, so editing the task's text just renames its event. Events you add to the calendar yourself are left alone.

The script is [`apps-script/CalendarReminders.gs`](../apps-script/CalendarReminders.gs). It runs in your Google account, attached to the sheet, and needs no server.

## Turn it on (once, about 5 minutes, on a computer)

1. Open the Claude Hub sheet → **Extensions** → **Apps Script**.
2. In the editor, click **+** next to **Files** → **Script**, and name it `CalendarReminders`.
3. Replace everything in the new file with the contents of [`apps-script/CalendarReminders.gs`](../apps-script/CalendarReminders.gs), then click **Save** (the disk icon).
4. In the function menu at the top, pick **setUpCalendarReminders**, then click **Run**.
5. Google asks for permission. Click **Review permissions**, pick your account, then **Advanced** → **Go to (project name) (unsafe)** → **Allow**. The warning is because it's your own unpublished script. It asks to see the spreadsheet, manage your calendars and run on a schedule.
6. The log at the bottom says `Reminders on.` with counts. A **Claude Hub** calendar now appears in Google Calendar.
7. On your phone, open the Google Calendar app (or iOS Settings → Calendar → Accounts, if you use Apple Calendar) and make sure the **Claude Hub** calendar is turned on and its notifications are allowed.

If you use `clasp`, the `apps-script/` folder (with `appsscript.json`) can be pushed to the sheet's script project instead of pasting.

## Change or stop it

- Settings are at the top of the script: `REMIND_AT_HOUR` (8), `EVENT_MINUTES` (15), `SYNC_EVERY_MINUTES` (15). After changing them, run **setUpCalendarReminders** again.
- To stop, run **stopCalendarReminders**. The calendar stays; delete it in Google Calendar to remove the events.

## Testing

`node tests/calendar.mjs` runs the script against fake Sheets, Calendar and trigger services and checks what it creates, moves and deletes.
