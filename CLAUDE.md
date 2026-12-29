# side-sport-webapp

## Overview
"Zirkel" (until version 20: "Sport") is Vincent's circuit timer for strength training at home: kettlebell
(20 kg), gymnastic rings, hangboard, twice a week. All exercises of a round back
to back, then a rest, then the next round. He uses it on an iPhone as an
installed PWA. UI language: German (exercise names in English).

- Live: <https://zirkel-vb.web.app>, version 21 since 2026-12-29. It is a
  second Hosting site (`zirkel-vb`) in the Firebase project `sport-tracker-vb`;
  the old address <https://sport-tracker-vb.web.app> still serves the same app.
  The repository, the Firebase project and this folder keep the old name
  "sport".
- Repo: `vincentbeermann/sport-tracker` (public).
- Side project, not research. Build when there is appetite.

## Design contract
- **A tool for the act, not a log.** Vincent on 2026-12-29: tracking, streaks
  and statistics never helped him; the old tracker fell asleep in mid-2026,
  while the meditation app 600 survived because it is used during the sit
  (timer and bell). So: no dashboard, no streak, no heatmap, no set logger, no
  planner. Do not add them back.
- **One reminder, and it is a question.** The same evening Vincent asked for
  it after all: Tuesday and Thursday, "has there been a workout today?", and
  only if none is stored for that day. That is the whole of it. No second
  reminder, no count ("2 of 2 this week"), no streak wording, no morning note.
  When 600 reminded him twice a day he found it too much within a week.
- Planning and the weekly overview live in `side-goals` ("Takt"). Nothing of
  that is duplicated here.
- A workout must survive a reload and a locked phone, and no signal may sound
  twice.

## Architecture (version 21)
No build step. Vanilla JS, one global per file, loaded by `index.html` in order.

```
Code/
  dev-server.mjs          Local dev: serves public/ + proxies the emulators (not deployed)
  public/
    index.html            Shell, script order, service-worker registration
    app.js                Hash router (zirkel, mehr), toast, APP_VERSION
    storage.js            window.api: createSession, exportAll, one-time localStorage migration
    exercises.js          window.EXERCISES (gear, cues, animation key) and window.CIRCUIT (the round, start values)
    settings.js           window.Settings: device-local values (sound, lockSignal, circuit)
    firebase-config.js    Web config; USE_EMULATOR = true on localhost
    firebase-init.js      Auth (Google), Firestore with offline persistence, login overlay
    messaging.js          window.Reminders: push permission, token under users/{uid}/pushTokens
    firebase-messaging-sw.js  Shows the push when the app is closed (own scope, next to sw.js)
    sw.js                 Offline cache. CACHE_VERSION must match APP_VERSION; list new files in APP_SHELL
    modules/
      signal.js           window.Signal: the tones, live and as a pre-rendered track (ported from Bell in 600)
      circuit.js          Main screen: setup, running workout, done; segment queue, persistence
      more.js             "Mehr": sound switches, sound test, the reminder switch, export
    vendor/               Firebase compat SDK (app, auth, firestore, messaging)
  legacy/                 The Express server of version 1. Unused.
scripts/send-reminders.mjs  The sender of the reminder (runs in GitHub Actions)
.github/workflows/reminder.yml  Starts the sender; `workflow_dispatch` only
firestore.rules           /users/{uid}/{collection}/{docId}: owner only
```

### The circuit
Agreed with Vincent on 2026-12-29, defined in `exercises.js`:
KB Swing, Ring Row, Goblet Squat, Ring Push-up, Dead Hang, KB Clean & Press
(one side per half). Start values: 3 rounds, 40 s work, 15 s change of
equipment, 2 min rest between rounds, 10 s countdown, no warm-up block. That is
36 segments and 19:55 in total. Rounds and the three times can be changed on
the start screen and are remembered on the device (`settings:circuit`). The
exercises themselves are changed in `exercises.js`.

### How a workout works
- `buildSegments()` builds the whole queue at Start: `ready` (countdown), then
  per exercise `work`, with a `change` before every further exercise and a
  `rest` before every further round. Each lead-in segment already names the
  exercise it leads into. This is the segment queue of the former kettlebell
  module, extended by rounds.
- The running workout is written to localStorage (`sport-active-circuit`) and
  the time is always derived from the wall clock; the current segment is where
  the clock is in the queue. A reload, a killed app or a locked phone cannot
  lose it. Pausing accumulates paused time; skipping moves the clock's origin
  back by what was left of the segment.
- While a workout runs, the router stays on the timer, header and tab bar are
  hidden, the screen is kept awake, and the service worker does not reload the
  page.
- "Beenden" asks once on the button itself ("Sicher?", 3 s) instead of a dialog.
- If the clock ran out while the app was closed, the workout counts as finished
  on the next launch.

### Signals with the phone locked
An iPhone stops JavaScript timers and Web Audio when it locks, but a playing
`<audio>` element keeps going. So at Start, `Signal.startTrack()` builds one WAV
(8 kHz mono, silence with every tone at its offset, about 19 MB for 20 minutes)
and plays it. The timer asks `Signal.covers(t)` before playing a signal live, so
nothing sounds twice; if the track is not playing (setting off, autoplay
refused, after a reload) the live Web Audio tone is the fallback. Pause, resume
and skip rebuild the track from the current position. After a reload a button
asks for one tap, because audio needs a gesture.

Tones: three ticks before every start, a high tone at the start of work, a low
tone at its end, a double tone for the change of sides, three rising tones at
the end.

### Data (`users/{uid}/sessions/{id}`)
A finished workout writes one document, nothing in the app reads it back:
```js
{ date: 'YYYY-MM-DD' (LOCAL day), ts: epoch ms of the Start tap,
  module: 'circuit', duration: minutes, completed: true | false }
```
Ended by hand within the first minute: nothing is written. Documents of the old
tracker (`module` run / yoga / kb / gym, with `sets`, `notes`, `variant`,
`distance`) and `meta/plan` are still in Firestore, untouched and no longer
shown. "Mehr" can export all sessions as JSON. The app has no way to delete
data. `pushTokens` holds one document per device that switched the reminder
on; the sender deletes a token only when FCM reports it as no longer
registered.

### Reminder
About 18:00 Berlin time on Tuesday and Thursday, one push: "Zirkel heute?",
only to someone with no session stored for that day (a workout ended by hand
counts as one). Switched on once per device under "Mehr" (needs the installed
app on the iPhone); `Reminders.refresh()` at every launch keeps the token
alive.

The rule lives in two places that must agree: the clock asks for these times,
and the sender (`dueNow()` in `scripts/send-reminders.mjs`) sends only on those
two days from 14h, whatever starts it. A manual "Run workflow" follows the same
rule unless "force" is ticked (then it also ignores a workout of today).
Dry run: `node scripts/send-reminders.mjs --selftest`.

The clock is NOT GitHub's cron (its runs start hours late, and in a public
repository GitHub switches a scheduled workflow off after 60 days without
activity, which killed the old reminder in August 2026). It is the Google Apps
Script "Wecker" in Vincent's Google account (source: `scripts/wecker.gs` in the
`takt` repository, `~/Documents/active/side-goals`), which starts `reminder.yml`
through the GitHub API. Its token (script property `GITHUB_TOKEN`) must cover
this repository with "Actions: read and write".

This repository is public, and so are the logs of its workflow runs: the
sender logs counts only, never a user id or a token. Secret
`FCM_SERVICE_ACCOUNT` is set by Vincent only; never print or commit the key.

## Local development
```sh
export PATH="/opt/homebrew/opt/openjdk/bin:$PATH"
cd ~/Documents/passive/side-sport-webapp
firebase emulators:exec --only auth,firestore --project demo-sport-tracker 'node Code/dev-server.mjs'
```
Then open <http://localhost:5058> (as a preview: `preview_start {name:
"sport-emu"}`, config in `.claude/launch.json`, which is not in git and is only
found by a session that started in this folder; otherwise run the command above
in the background and open the URL). Emulator
ports are 9299 (Auth) and 8282 (Firestore) so they do not collide with 600 or
Takt. On localhost the login button signs in an anonymous test user and no
service worker is registered. Emulator data is gone when the server stops.

After edits: `node --check` every changed JS file. A typographic quote inside a
JS string kills the whole script silently.

## Deploy
```sh
export PATH="/opt/homebrew/opt/openjdk/bin:$PATH"
cd ~/Documents/passive/side-sport-webapp
firebase deploy --only hosting --project sport-tracker-vb
```
That deploys both Hosting sites listed in `firebase.json` (`zirkel-vb` and
`sport-tracker-vb`), each with the same files and headers. A web address is its
own world in the browser: sign-in, settings, the running workout, the push
permission and the installed app belong to one address and do not carry over.

Before deploying: bump `APP_VERSION` (app.js) and `CACHE_VERSION` (sw.js)
together. Only with Vincent's explicit go-ahead. `deploy.sh` is the old GitHub
Pages deploy (it pushes `main` and force-pushes `gh-pages`): do not run it.

## Open
- Google sign-in on the new address is not yet confirmed on the iPhone. The
  domain is authorized (see the log) and the sign-in flow reaches Google's
  page from there; nobody has completed a sign-in on it yet.
- The old address still serves the app. Once Vincent uses the new one, the old
  site can become a redirect (its own `hosting` entry with `redirects`), so
  that only one address is in use.
- Not testable from the Mac: the signals on a locked iPhone, and whether the
  signal track pauses music that another app is playing. If it does, the switch
  "Auch bei gesperrtem Telefon" under "Mehr" turns the track off.
- Not checked after the deploy of version 19: Google sign-in and the writes to
  the real Firestore, and the service worker (first install, and the update
  from version 18 on the installed iPhone app). The built-in browser of the
  Claude app cannot register a service worker on any site (it fails the same
  way on the live 600 app), so this needs the phone or a normal browser.
- `Code/legacy/`, `Code/serve.sh`, `deploy.sh` and `backups/` are leftovers of
  versions 1 and 2.
- The reminder has not yet been started by the clock. A forced run sent a
  real push on 2026-12-29 (see the log), so sender, key and phone work; the
  first start by the Apps Script trigger is due Thursday 2026-12-31 around
  18:00. If nothing comes although no workout is stored, look for a
  `workflow_dispatch` run of `reminder.yml` at that time: none means the clock
  (token or `setup()`), a run with `sent=0` means the token on the phone.

## Look
One family with 600 and Takt: the same blue-black base (`--bg: #05060a`) and
the same type, Cormorant Garamond for titles, exercise names and numbers,
Inter for text, both served from `vendor/fonts/` (no request to Google). The
app's own colour is a warm coral (`--accent: #ff9e88`; 600 has sage, Takt has
sand). Work is coral, rest is blue (`--info`). Because coral is close to red,
the armed "Sicher?" button is filled in `--danger`, not just red text.

The icon is six dots in a ring, one per exercise of a round, the top one
bright: `python3 scripts/make-icon.py` (needs Pillow) writes `icon-192.png`
and `icon-512.png`. On an iPhone the name and icon of an installed app do not
update: the app has to be removed from the home screen and added again, which
also means signing in and switching the reminder on again.

## Log

### 2026-12-29: the address zirkel-vb.web.app
- Vincent wanted the app under its new name. Created the Hosting site
  `zirkel-vb` in the same Firebase project (same data, same sign-in);
  `firebase.json` now lists both sites, the reminder links to the new address.
  Checked online: both addresses serve version 21, all 26 files identical to
  the repository. No version bump (no served file changed).
- Sign-in did nothing on the new address: creating a Hosting site does not
  add it to the authorized domains of Firebase Authentication. Added
  `zirkel-vb.web.app` at Vincent's request with the Firebase CLI's own
  function (`updateAuthDomains` in `firebase-tools/lib/gcp/auth.js`, called
  from a small node script with the CLI's stored login; the list is replaced
  as a whole, so read it first and send all entries). The list is now
  `localhost`, `sport-tracker-vb.firebaseapp.com`, `sport-tracker-vb.web.app`,
  `zirkel-vb.web.app`. Read it without signing in:
  `curl "https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=<apiKey from firebase-config.js>"`.
  Checked: `signInWithRedirect` from the new address now reaches Google's
  sign-in page instead of failing.

### 2026-12-29: version 21, renamed to Zirkel
- Vincent asked for a rebranding: name "Zirkel", the look of the family with
  600 and Takt, coral accent, a ring of six dots as icon. Fonts moved from the
  Google CDN into the app; emojis in the tab bar and the login card are gone.
  Technical names (repository, Firebase project, storage keys, cache name)
  stay "sport" on purpose: renaming them would lose the installed state.
- Tested in the local emulator at phone size: login card, start screen,
  "Mehr", a running workout (work and rest), the armed end button, the done
  screen; both fonts load; no script errors.
- Published the same evening with Vincent's go-ahead (PR #12, hosting
  deployed). Checked online: version 21, all 24 files answer 200 and are
  byte-identical to `main`, the page shows the new name and icon and makes no
  request to Google.
- Found while checking: the start address `/` and the icons were served with
  `max-age=3600` (the no-cache rule in `firebase.json` only matched file names
  with an extension), so a browser could show the old page for up to an hour
  after a deploy. Fixed with a rule for `/` and for `png`. 600 and Takt have
  the same gap; not touched from here.

### 2026-12-29: version 20, one reminder
- Vincent, the evening version 19 went live: a push after all, Tuesday and
  Thursday, asking whether there has been a workout, only if there was none.
  Rebuilt slim from what was removed that morning: `messaging.js`, the
  messaging service worker and the SDK file are back from version 18; the
  sender and the workflow are new (two days, one text, no plan, no morning
  slot, no cron). The line in `index.html` that unregistered the messaging
  worker is gone again.
- Tested: `--selftest` (days), a local run on a Tuesday evening (it passed
  the gate and stopped at the `firebase-admin` package, which is not installed
  locally), the app in the local emulator
  ("Mehr" shows the reminder card as not available locally, the timer screen
  loads, no script errors). Not testable locally: permission, token and a real
  push (there is no FCM emulator).
- Published the same evening with Vincent's go-ahead: PR #9 merged, hosting
  deployed. Checked online: version 20, all 20 files (app shell plus the
  messaging service worker) answer 200 and are byte-identical to `main`. The
  clock change is merged in the `takt` repository (PR #8 there).
- Not done at that point, all three by Vincent: the token of the clock must
  cover this repository, `wecker.gs` must be pasted and `setup()` run again,
  and the reminder must be switched on under "Mehr" in the installed app. No
  run of `reminder.yml` has happened yet.
- Later that evening Vincent reported the three steps done. A forced run of
  `reminder.yml` found one device, `sent=1`, no failure, and the push arrived
  on his iPhone. The key behind `FCM_SERVICE_ACCOUNT` (from 2026-06-19) still
  works. The steps on the clock side are his word; they cannot be read from
  the Mac.

### 2026-12-29: version 19, circuit timer
- Reworked from a four-module tracker into a guided circuit timer. Vincent
  chose the six exercises, 40 s / 15 s, 3 rounds with 2 min rest, no warm-up,
  and to store date and duration of a finished workout.
- Removed with his okay: Gym, Running and Yoga modules, dashboard (streak,
  totals, heatmap, per-module breakdown, trend, personal bests), set logger,
  weekly planner, push reminders (client, messaging service worker, sender
  script, cron workflow). The cron had already been switched off by GitHub for
  inactivity since 2026-08-22.
- Ported from 600: running state in localStorage, wall-clock time, signals as a
  pre-rendered audio track.
- Tested in the local emulator at phone size: a full default workout in real
  time, pause, skip, end, reload mid-workout, the stored document, the content
  of the signal track. See "Open" for what could not be tested.
- Published the same day with Vincent's go-ahead: PR #7 merged into `main`,
  hosting deployed. Checked online: `APP_VERSION` 19 and `CACHE_VERSION`
  `sport-firebase-v19`, all 18 files of the app shell answer 200 and are
  byte-identical to `main`, the nine removed files answer 404, the page loads
  to the login overlay.

### 2026-06-18 to 2026-06-23
- Moved from localStorage + GitHub Pages to Firebase (hosting, Firestore, Google
  sign-in), push reminders via FCM, weekly planner, token auto-refresh.

### 2026-04-06
- Versions 1 and 2: Express server with a JSON file, then a client-only PWA with
  localStorage. Four modules (Running, Yoga, Kettlebell HIIT, Gym) and a
  dashboard.
