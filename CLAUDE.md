# side-sport-webapp

## Overview
"Sport" is Vincent's circuit timer for strength training at home: kettlebell
(20 kg), gymnastic rings, hangboard, twice a week. All exercises of a round back
to back, then a rest, then the next round. He uses it on an iPhone as an
installed PWA. UI language: German (exercise names in English).

- Live: <https://sport-tracker-vb.web.app> (Firebase project `sport-tracker-vb`),
  version 19 since 2026-12-29.
- Repo: `vincentbeermann/sport-tracker` (public).
- Side project, not research. Build when there is appetite.

## Design contract
- **A tool for the act, not a log.** Vincent on 2026-12-29: tracking, streaks
  and statistics never helped him; the old tracker fell asleep in mid-2026,
  while the meditation app 600 survived because it is used during the sit
  (timer and bell). So: no dashboard, no streak, no heatmap, no set logger, no
  reminders, no planner. Do not add them back.
- Planning and the weekly overview live in `side-goals` ("Takt"). Nothing of
  that is duplicated here.
- A workout must survive a reload and a locked phone, and no signal may sound
  twice.

## Architecture (version 19)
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
    sw.js                 Offline cache. CACHE_VERSION must match APP_VERSION; list new files in APP_SHELL
    modules/
      signal.js           window.Signal: the tones, live and as a pre-rendered track (ported from Bell in 600)
      circuit.js          Main screen: setup, running workout, done; segment queue, persistence
      more.js             "Mehr": sound switches, sound test, export
    vendor/               Firebase compat SDK (app, auth, firestore)
  legacy/                 The Express server of version 1. Unused.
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
`distance`), `meta/plan` and `pushTokens` are still in Firestore, untouched and
no longer shown. "Mehr" can export all sessions as JSON. The app has no way to
delete data.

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
Before deploying: bump `APP_VERSION` (app.js) and `CACHE_VERSION` (sw.js)
together. Only with Vincent's explicit go-ahead. `deploy.sh` is the old GitHub
Pages deploy (it pushes `main` and force-pushes `gh-pages`): do not run it.

## Open
- Not testable from the Mac: the signals on a locked iPhone, and whether the
  signal track pauses music that another app is playing. If it does, the switch
  "Auch bei gesperrtem Telefon" under "Mehr" turns the track off.
- Not checked after the deploy of version 19: Google sign-in and the writes to
  the real Firestore, and the service worker (first install, and the update
  from version 18 on the installed iPhone app). The built-in browser of the
  Claude app cannot register a service worker on any site (it fails the same
  way on the live 600 app), so this needs the phone or a normal browser.
- The icons and the fonts from the Google CDN are still those of the tracker.
- `Code/legacy/`, `Code/serve.sh`, `deploy.sh` and `backups/` are leftovers of
  versions 1 and 2.
- The GitHub Actions secret `FCM_SERVICE_ACCOUNT` and the service-account key
  behind it are no longer used by anything and can be removed by Vincent.

## Log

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
