# Setup

This is a one-time setup, about 10 minutes, all free. You need it so the app can ask Google for permission to edit your sheet.

## 1. Publish the site with GitHub Pages

1. On GitHub, open the `sheets-hub-ui` repository → **Settings** → **General**, scroll to **Danger Zone**, and change visibility to **Public**. GitHub Pages is free only for public repositories. The code holds no secrets: the sheet is still private to your Google account.
2. **Settings** → **Pages**. Under **Build and deployment**, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
3. After a minute the page shows the site's address, which will be `https://barik-d-boley.github.io/sheets-hub-ui/`.

## 2. Create a Google sign-in client

1. Go to <https://console.cloud.google.com/> and sign in with the Google account that owns the Claude Hub sheet.
2. Create a project: click the project picker at the top → **New project** → name it `Claude Hub` → **Create**. Make sure it's selected.
3. Turn on the Sheets API: **APIs & Services** → **Library** → search for **Google Sheets API** → **Enable**.
4. Set up the consent screen: **APIs & Services** → **OAuth consent screen** (it may be called **Google Auth Platform** → **Branding**).
   - App name `Claude Hub`, your email as the support and developer contact.
   - Audience: **External**.
   - Under **Audience** (or **Test users**), add your own Gmail address as a test user. Leave the app in **Testing**. Only test users can sign in, which is exactly what you want.
5. Create the client: **APIs & Services** → **Credentials** → **Create credentials** → **OAuth client ID** (or **Clients** → **Create client**).
   - Application type: **Web application**.
   - Name: `Claude Hub web`.
   - **Authorized JavaScript origins**: add `https://barik-d-boley.github.io`. Add `http://localhost:8000` too if you want to run it on your computer.
   - Leave **Authorized redirect URIs** empty.
   - **Create**, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
6. Paste the client ID into `js/config.js` as `GOOGLE_CLIENT_ID`, commit and push. The client ID isn't a secret; it only works from the origins you listed.

## 3. First sign-in

1. Open the site on your phone.
2. Tap **Sign in with Google**. Google will warn that the app isn't verified. That's expected for a personal app in Testing: tap **Continue**.
3. Paste the Claude Hub sheet's link when asked.
4. In Safari, tap **Share** → **Add to Home Screen** (Chrome on Android: menu → **Add to Home screen** or **Install app**).

Sign-in lasts about an hour at a time. After that the app shows **Reconnect**; one tap signs you back in.

To skip signing in altogether, set up the optional relay: [RELAY.md](RELAY.md).
