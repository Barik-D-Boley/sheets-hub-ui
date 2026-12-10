/**
 * Claude Hub relay.
 *
 * Lets the Claude Hub app read and edit this sheet without a Google sign-in
 * on the phone. The app sends its usual Google Sheets API requests here with
 * a secret key; this script checks the key and sends them on to Google as
 * you. It only ever touches the sheet it is attached to.
 *
 * Setup (once): see docs/RELAY.md. In short, add this file to the sheet's
 * Apps Script project, deploy it as a web app (Execute as: Me, Who has
 * access: Anyone), then run setUpRelay. It emails you a link that connects
 * your phone.
 */

var RELAY_KEY_PROP = 'claudeHubRelayKey';
var RELAY_APP_URL = 'https://barik-d-boley.github.io/sheets-hub-ui/';
var SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets/';

// ---- Run these from the Apps Script editor

/** Makes the secret key (once) and emails you the link that connects the app. */
function setUpRelay() {
  var key = relayKey_() || newKey_();
  var url = ScriptApp.getService().getUrl() || '';
  if (!/\/exec$/.test(url)) {
    Logger.log('Deploy the relay first: Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone). Then run setUpRelay again.');
    Logger.log('Key (if you want to enter it by hand): ' + key);
    return;
  }
  var link = relayLink_(url, key);
  var me = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(me, 'Claude Hub: connect your phone',
    'Open this link on your phone to connect Claude Hub without signing in:\n\n' + link +
    '\n\nAnyone with this link can edit the Claude Hub sheet, so don\'t share it. ' +
    'To shut it off, run newRelayKey in the sheet\'s Apps Script.');
  Logger.log('Relay ready. Emailed the link to ' + me + '.');
  Logger.log('Or enter by hand. Web app URL: ' + url + '  Key: ' + key);
}

/** Replaces the key. Every device connected with the old one stops working. */
function newRelayKey() {
  newKey_();
  Logger.log('New key made. Run setUpRelay to email the new link.');
}

// ---- Web app

/** A quick check that the URL is right: open it in a browser. */
function doGet() {
  return ContentService.createTextOutput('The Claude Hub relay is running.');
}

/**
 * Body (JSON, sent as text/plain so the browser skips a CORS preflight):
 *   { key, method: 'GET' | 'POST', path, body }
 * path is what follows the spreadsheet ID in a Sheets API URL, e.g.
 * '?fields=...', '/values:batchGet?...', '/values/<range>?...', ':batchUpdate'.
 * Answers { id, status, body }: the sheet's ID, and Google's status and JSON.
 */
function doPost(e) {
  var id = SpreadsheetApp.getActive().getId();
  var req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_(id, 400, 'The request isn\'t JSON.');
  }
  var key = relayKey_();
  if (!key || !req || typeof req.key !== 'string' || !sameKey_(req.key, key)) {
    return reply_(id, 401, 'The relay key is wrong.');
  }
  var method = req.method === 'POST' ? 'POST' : 'GET';
  var path = String(req.path || '');
  var allowed = method === 'GET'
    ? /^(\?|\/values:batchGet\?|\/values\/)/.test(path)
    : path === ':batchUpdate';
  if (!allowed || path.indexOf('..') >= 0 || /[\s#]/.test(path)) {
    return reply_(id, 400, 'The relay doesn\'t allow that request.');
  }
  var options = {
    method: method.toLowerCase(),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  };
  if (method === 'POST') {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(req.body || {});
  }
  var res = UrlFetchApp.fetch(SHEETS_API + encodeURIComponent(id) + path, options);
  var body;
  try {
    body = JSON.parse(res.getContentText() || '{}');
  } catch (err) {
    body = { error: { message: res.getContentText().slice(0, 300) } };
  }
  return json_({ id: id, status: res.getResponseCode(), body: body });
}

// ---- Helpers

function relayKey_() {
  return PropertiesService.getScriptProperties().getProperty(RELAY_KEY_PROP);
}

function newKey_() {
  var key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty(RELAY_KEY_PROP, key);
  return key;
}

// Compares every character, so timing doesn't hint at how much matched.
function sameKey_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function relayLink_(url, key) {
  return RELAY_APP_URL + '#relay=' + encodeURIComponent(url) + '&key=' + encodeURIComponent(key);
}

function reply_(id, status, message) {
  return json_({ id: id, status: status, body: { error: { message: message } } });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
