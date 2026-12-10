# No-sign-in relay

Google's sign-in pass lasts an hour, and a site without a server can't renew it on its own. So in sign-in mode, the app has to bring up Google's window again. The relay avoids that: it's a small script in your own Google account that the app talks to instead. No sign-in, no Reconnect, nothing flashing.

How it works: the app sends its usual Google Sheets requests to the relay with a secret key. The relay checks the key and passes them to Google as you. It only reaches the sheet it's attached to, and only reads plus `batchUpdate` writes (the same requests the app always sends). The script is [`apps-script/Relay.gs`](../apps-script/Relay.gs).

**The key is the only thing protecting the sheet.** Anyone with the link it emails you can read and edit Claude Hub. Don't share it. If it leaks, run **newRelayKey** (below) and every device using the old key stops working.

Google sign-in still works as before; the relay is optional.

## Turn it on (once, about 5 minutes, on a computer)

1. Open the Claude Hub sheet → **Extensions** → **Apps Script**. This is the same project as the calendar reminders, if you've set those up.
2. Click **+** next to **Files** → **Script**, name it `Relay`, replace its contents with [`apps-script/Relay.gs`](../apps-script/Relay.gs), and click **Save**.
3. **Deploy** → **New deployment**. Click the gear next to **Select type** → **Web app**.
   - Description: `Claude Hub relay`
   - Execute as: **Me**
   - Who has access: **Anyone**. This is needed because the app has no Google sign-in; the key is what keeps others out.
   - Click **Deploy**, and allow access when Google asks (**Advanced** → **Go to (project name) (unsafe)** → **Allow**). The warning appears because it's your own unpublished script.
4. In the function menu at the top, pick **setUpRelay** and click **Run**. Allow the extra access it asks for: sending email as you, so it can email you the link.
5. The log says `Relay ready.` Check your email on the phone for **Claude Hub: connect your phone** and tap the link. The app opens connected, without signing in.

If the email doesn't come, the log also shows the web app URL and the key. In the app, tap **Connect with the relay instead** on the sign-in screen (or **Menu → Stop signing in** if you're already signed in) and paste them.

## Later

- **Changed Relay.gs?** Deploy → **Manage deployments** → edit (pencil) → Version: **New version** → **Deploy**. The URL stays the same.
- **New key:** run **newRelayKey**, then **setUpRelay** to email the new link. Open it on each device.
- **Disconnect a device:** Menu → **Disconnect this device**.
- **Turn it off completely:** Deploy → **Manage deployments** → **Archive**.

## Testing

`NODE_PATH=$(npm root -g) node tests/relay.mjs` runs `Relay.gs` against fake Apps Script services and a fake Sheets API, and drives the app in relay mode through it. It has not yet been run against a real deployment.
