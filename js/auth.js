// Google sign-in with the Google Identity Services token client.
// The access token lives about an hour; it's kept in localStorage until then.
// A site without a server can't renew it in the background, so the app renews
// it on the next tap once it's close to running out (see renew()).
import { GOOGLE_CLIENT_ID, SCOPES } from './config.js';

const TOKEN_KEY = 'hub.token';
let tokenClient = null;
let gisLoading = null;
let pending = null;
let renewing = null;

// Renew when less than this much time is left.
const RENEW_WITHIN_MS = 10 * 60 * 1000;

function storedToken() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    if (t && t.access_token) return t;
  } catch { /* ignore */ }
  return null;
}

function readToken() {
  const t = storedToken();
  return t && t.expires_at > Date.now() + 60 * 1000 ? t : null;
}

// True when the token is missing, expired, or about to expire.
export function needsRenewal() {
  const t = storedToken();
  return !t || t.expires_at < Date.now() + RENEW_WITHIN_MS;
}

export function isReady() {
  return !!tokenClient;
}

// The renewal in progress, if any. Requests wait on it instead of failing.
export function pendingRenewal() {
  return renewing;
}

// Must be called from a tap or click. With an existing Google session and
// consent, Google's window closes by itself without asking anything.
export function renew() {
  if (!renewing) renewing = signIn().finally(() => { renewing = null; });
  return renewing;
}

export function getToken() {
  return readToken()?.access_token || null;
}

export function hasClientId() {
  return !!GOOGLE_CLIENT_ID;
}

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoading) return gisLoading;
  gisLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisLoading = null; reject(new Error('Could not load Google sign-in. Check your connection.')); };
    document.head.appendChild(s);
  });
  return gisLoading;
}

// Load the sign-in script early so the button responds instantly
// (popups must open directly from the tap on iOS).
export async function prepare() {
  if (!hasClientId()) return;
  await loadGis();
  if (!tokenClient) {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES,
      callback: (resp) => {
        const p = pending; pending = null;
        if (!p) return;
        if (resp.error) { p.reject(new Error(resp.error_description || resp.error)); return; }
        const token = { access_token: resp.access_token, expires_at: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
        try { localStorage.setItem(TOKEN_KEY, JSON.stringify(token)); } catch { /* private mode */ }
        p.resolve(token.access_token);
      },
      error_callback: (err) => {
        const p = pending; pending = null;
        if (p) p.reject(new Error(err?.type === 'popup_closed' ? 'Sign-in was cancelled.' : (err?.message || 'Sign-in failed.')));
      },
    });
  }
}

// Must be called from a tap or click.
export function signIn({ firstTime = false } = {}) {
  if (!tokenClient) return Promise.reject(new Error('Sign-in is still loading. Try again in a moment.'));
  if (pending) return pending.promise; // one Google window at a time
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  pending = { resolve, reject, promise };
  tokenClient.requestAccessToken({ prompt: firstTime ? 'consent' : '' });
  return promise;
}

export function signOut() {
  const token = getToken();
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  if (token && window.google?.accounts?.oauth2) {
    try { window.google.accounts.oauth2.revoke(token, () => {}); } catch { /* ignore */ }
  }
}

export function forgetToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}
