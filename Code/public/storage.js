// Storage layer — Firestore-backed, with offline cache via the Firebase SDK.
// Sessions live at: users/{uid}/sessions/{sessionId}.
//
// Since 2026-12-29 the app is a circuit timer and keeps no log to look at. The
// only write is one small document per finished workout (date and duration);
// nothing in the app reads it back. Sessions stored by the earlier tracker
// (run, yoga, kb, gym, with sets and notes) stay in Firestore untouched and
// are only reachable through the export on the "Mehr" screen.
//
// Offline: the Firebase SDK (firebase-init.js enables persistence) queues
// writes while offline and syncs on reconnect.
//
// Migration: the first build persisted to localStorage under
// 'sport-tracker-v1'. On first sign-in any such sessions are copied into
// Firestore once (idempotent, guarded by a flag); localStorage is left as a
// backup.

(function () {
  var LEGACY_KEY = 'sport-tracker-v1';
  var MIGRATED_FLAG = 'sport-tracker-migrated-to-firestore';

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // The LOCAL calendar day (toISOString would give the UTC day, which is the
  // wrong date late in the evening).
  function localISO(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // ---- Firestore helpers --------------------------------------------------

  function sessionsCol() {
    var uid = window.fb && window.fb.uid;
    if (!uid) throw new Error('not authenticated');
    return window.fb.db.collection('users').doc(uid).collection('sessions');
  }

  async function loadSessions() {
    var snap = await sessionsCol().get();
    return snap.docs.map(function (d) {
      var data = d.data();
      data.id = d.id;
      return data;
    });
  }

  // ---- Public API ----------------------------------------------------------

  window.api = {
    util: { uuid: uuid, localISO: localISO },

    // One document per finished workout. `input.id` makes the write idempotent.
    async createSession(input) {
      var session = {
        date: input.date || localISO(),
        ts: input.ts != null ? input.ts : Date.now(),
        module: input.module,
        duration: input.duration != null ? input.duration : null,
        completed: input.completed !== false,
      };
      var id = input.id || uuid();
      await sessionsCol().doc(id).set(session);
      session.id = id;
      return session;
    },

    async exportAll() {
      var sessions = await loadSessions();
      return { sessions: sessions };
    },

    // Adds sessions whose id is not stored yet. Used by the one-time migration.
    async importAll(data) {
      if (!data || !Array.isArray(data.sessions)) {
        throw new Error('invalid data: expected { sessions: [...] }');
      }
      var col = sessionsCol();
      var existingIds = new Set();
      var snap = await col.get();
      snap.docs.forEach(function (d) { existingIds.add(d.id); });

      var added = 0;
      var skipped = 0;
      var batch = window.fb.db.batch();
      var ops = 0;

      for (var i = 0; i < data.sessions.length; i++) {
        var s = Object.assign({}, data.sessions[i]);
        var id = s.id || uuid();
        delete s.id;
        if (existingIds.has(id)) { skipped++; continue; }
        batch.set(col.doc(id), s);
        added++;
        ops++;
        if (ops >= 400) { await batch.commit(); batch = window.fb.db.batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();

      return { added: added, skipped: skipped, total: added + skipped };
    },

    // One-time migration from the old localStorage build. Idempotent.
    async _migrateFromLocalStorage() {
      try {
        if (localStorage.getItem(MIGRATED_FLAG)) return;
        var raw = localStorage.getItem(LEGACY_KEY);
        if (!raw) { localStorage.setItem(MIGRATED_FLAG, '1'); return; }
        var parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.sessions) || parsed.sessions.length === 0) {
          localStorage.setItem(MIGRATED_FLAG, '1');
          return;
        }
        var res = await this.importAll({ sessions: parsed.sessions });
        localStorage.setItem(MIGRATED_FLAG, '1');
        console.info('[migration] imported', res.added, 'session(s) from localStorage');
        if (window.showToast && res.added > 0) {
          window.showToast(res.added + ' Einheiten aus lokalem Speicher übernommen');
        }
      } catch (e) {
        console.warn('localStorage migration error:', e);
      }
    },
  };
})();
