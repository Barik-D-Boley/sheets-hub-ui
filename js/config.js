// Public configuration. Nothing here is secret.

// OAuth client ID from Google Cloud (see docs/SETUP.md). It only works from
// the origins listed in the Google Cloud console.
export const GOOGLE_CLIENT_ID = '421586600086-mqbolggs7tphet6v1b2mgi1566frp482.apps.googleusercontent.com';

// Only spreadsheet access is requested.
export const SCOPES = 'https://www.googleapis.com/auth/spreadsheets';

// Rows finished more than this many days ago move to the archive tabs.
export const ARCHIVE_AFTER_DAYS = 90;

// The Done view shows rows finished within this many days.
export const RECENT_DONE_DAYS = 7;

// Refresh from the sheet when the app returns to the foreground after this long.
export const REFRESH_AFTER_MS = 60 * 1000;
