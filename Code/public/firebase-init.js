// Firebase bootstrap + auth gate.
//
// Responsibilities:
//   - initialise the Firebase app, Auth and Firestore (with offline cache)
//   - wire the local emulator when running on localhost
//   - expose window.fb = { auth, db, uid, signInGoogle, signOut }
//   - show/hide the login overlay based on auth state
//   - run the one-time localStorage -> Firestore migration after first sign-in
//   - call window.bootApp() once a user is signed in (defined in app.js)
//
// Loaded AFTER the vendored SDK and firebase-config.js, BEFORE storage.js.
(function () {
  firebase.initializeApp(window.FIREBASE_CONFIG);

  var auth = firebase.auth();
  var db = firebase.firestore();

  // Emulator wiring MUST happen before Firestore is otherwise "started"
  // (enablePersistence counts as starting it), so connect the emulators first.
  if (window.USE_EMULATOR) {
    // Local dev only. Port 5058 = Code/dev-server.mjs, which proxies both
    // emulators under this same origin (embedded preview browsers block
    // cross-origin GETs to other local ports, which breaks Firestore's channel).
    // Any other local port talks to the emulators directly.
    var viaProxy = location.port === '5058';
    db.settings({ experimentalForceLongPolling: true, experimentalAutoDetectLongPolling: false, merge: true });
    auth.useEmulator(viaProxy ? location.origin : 'http://127.0.0.1:9299', { disableWarnings: true });
    db.useEmulator(viaProxy ? location.hostname : '127.0.0.1', viaProxy ? 5058 : 8282);
    console.info('[firebase] using local emulator suite' + (viaProxy ? ' (via dev proxy)' : ''));
  }

  // Offline persistence — lets the PWA read/write while offline and sync on
  // reconnect. Must be enabled before any read/write; we only touch data after
  // sign-in, so this is safe here.
  db.enablePersistence({ synchronizeTabs: true }).catch(function (e) {
    console.warn('Firestore offline persistence unavailable:', e && e.code);
  });

  var uid = null;

  window.fb = {
    auth: auth,
    db: db,
    get uid() { return uid; },
    signInGoogle: function () {
      // Local emulator: an anonymous test user, no Google round trip.
      if (window.USE_EMULATOR) return auth.signInAnonymously();
      var provider = new firebase.auth.GoogleAuthProvider();
      return auth.signInWithPopup(provider).catch(function (e) {
        console.error('sign-in failed', e);
        var msg = (e && e.message) || 'Unknown error';
        if (e && e.code === 'auth/popup-blocked') {
          // fall back to redirect when the popup is blocked (e.g. iOS PWA)
          return auth.signInWithRedirect(provider);
        }
        alert('Login fehlgeschlagen: ' + msg);
      });
    },
    signOut: function () { return auth.signOut(); },
  };

  function setOverlay(showLogin, user) {
    var overlay = document.getElementById('auth-overlay');
    if (overlay) overlay.style.display = showLogin ? 'flex' : 'none';
    if (showLogin) {
      var login = document.getElementById('btn-login');
      if (login) try { login.focus(); } catch (e) {}
    }
    var who = document.getElementById('auth-who');
    if (who) who.textContent = user ? (user.displayName || user.email || '') : '';
    var signout = document.getElementById('btn-signout');
    if (signout) signout.style.display = user ? '' : 'none';
  }

  var booted = false;

  auth.onAuthStateChanged(function (user) {
    uid = user ? user.uid : null;

    if (!user) {
      setOverlay(true, null);
      return;
    }

    setOverlay(false, user);

    var ready = Promise.resolve();
    // one-time migration of any pre-existing localStorage data
    if (window.api && typeof window.api._migrateFromLocalStorage === 'function') {
      ready = window.api._migrateFromLocalStorage().catch(function (e) {
        console.warn('localStorage migration failed:', e);
      });
    }

    ready.then(function () {
      if (typeof window.bootApp === 'function') window.bootApp();
      booted = true;
    });
  });

  // Wire the overlay buttons once the DOM exists.
  function wireButtons() {
    var login = document.getElementById('btn-login');
    if (login) {
      if (window.USE_EMULATOR) login.textContent = 'Lokal anmelden (Testnutzer)';
      login.addEventListener('click', function () { window.fb.signInGoogle(); });
    }
    var signout = document.getElementById('btn-signout');
    if (signout) signout.addEventListener('click', function () { window.fb.signOut(); });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireButtons);
  } else {
    wireButtons();
  }

  // Offline indicator: a small pill that appears only when the device is
  // offline, reassuring that changes are queued and will sync on reconnect
  // (Firestore offline persistence handles the actual queue).
  function setupOfflineIndicator() {
    var pill = document.createElement('div');
    pill.id = 'offline-pill';
    pill.textContent = '● Offline';
    function update() { pill.style.display = navigator.onLine ? 'none' : 'flex'; }
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    document.body.appendChild(pill);
    update();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupOfflineIndicator);
  } else {
    setupOfflineIndicator();
  }
})();
