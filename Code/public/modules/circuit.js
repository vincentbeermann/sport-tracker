// Circuit timer - the app's main screen.
// Screens: setup -> running workout (sequenced segments) -> done.
//
// A "segment" is { type: 'ready'|'work'|'change'|'rest', exercise, duration,
// at, round, n }. The full segment queue is built when the workout starts:
// every exercise of a round back to back (with a short change in between),
// then a rest, then the next round. `at` is the segment's start on the
// workout clock.
//
// The running workout lives in localStorage, not only in memory: a reload, an
// app update or iOS evicting the app does not lose it. Time is always derived
// from the wall clock (Date.now()), never from counting ticks, so the current
// segment is simply "where the clock is in the queue".

window.CircuitModule = (function () {
  var KEY = 'sport-active-circuit';
  var LIMITS = {
    rounds:  { min: 1,  max: 6,   step: 1 },
    workS:   { min: 20, max: 60,  step: 5 },
    changeS: { min: 0,  max: 30,  step: 5 },
    restS:   { min: 30, max: 180, step: 15 },
  };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // Setup choices, remembered between workouts.
  var cfg = loadCfg();

  // The running workout, or null:
  //   { id, beganMs, startMs, pausedAccumMs, pauseStartMs, cfg }
  // beganMs is when Start was tapped; startMs is the origin of the workout
  // clock, which skipping moves back.
  var run = loadRun();
  var segments = run ? buildSegments(run.cfg) : [];
  var events = signalEvents(segments);
  var total = totalS(segments);
  var lastC = run ? clock() : -1;  // clock value at the previous tick
  var trackC0 = 0;                 // clock value at which the current signal track began
  var loopId = null;
  var soundNeedsTap = !!run;       // restored after a reload: audio needs a tap first
  var done = null;                 // { completed, minutes, round, rounds } after a workout
  var els = {};

  function clampCfg(c) {
    var d = window.CIRCUIT.defaults;
    var out = {};
    Object.keys(LIMITS).forEach(function (k) {
      var v = c && typeof c[k] === 'number' ? c[k] : d[k];
      out[k] = Math.max(LIMITS[k].min, Math.min(LIMITS[k].max, v));
    });
    return out;
  }
  function loadCfg() {
    return clampCfg(window.Settings ? window.Settings.get('circuit', null) : null);
  }
  function saveCfg() { if (window.Settings) window.Settings.set('circuit', cfg); }

  function loadRun() {
    try {
      var r = JSON.parse(lsGet(KEY) || 'null');
      if (r && typeof r.startMs === 'number' && r.id && r.cfg) {
        r.cfg = clampCfg(r.cfg);
        return r;
      }
    } catch (e) {}
    return null;
  }
  function persist() { if (run) lsSet(KEY, JSON.stringify(run)); }

  // ------------------- the segment queue -------------------

  function buildSegments(c) {
    var names = window.CIRCUIT.exercises;
    var segs = [];
    var at = 0;
    function push(type, duration, exercise, round, n) {
      segs.push({ type: type, exercise: exercise, duration: duration, at: at, round: round, n: n });
      at += duration;
    }
    for (var r = 1; r <= c.rounds; r++) {
      for (var i = 0; i < names.length; i++) {
        // What comes before this exercise: the countdown, the rest between
        // rounds, or the change of equipment. Each already names the exercise
        // it leads into.
        if (r === 1 && i === 0) push('ready', window.CIRCUIT.leadS, names[i], r, i + 1);
        else if (i === 0) push('rest', c.restS, names[i], r, i + 1);
        else if (c.changeS > 0) push('change', c.changeS, names[i], r, i + 1);
        push('work', c.workS, names[i], r, i + 1);
      }
    }
    return segs;
  }

  function totalS(segs) {
    if (!segs.length) return 0;
    var last = segs[segs.length - 1];
    return last.at + last.duration;
  }

  function hasSides(seg) {
    var ex = window.EXERCISES[seg.exercise];
    return !!(ex && ex.sides);
  }

  // Every signal of the workout, in clock seconds.
  function signalEvents(segs) {
    var ev = [];
    segs.forEach(function (s, i) {
      var end = s.at + s.duration;
      if (s.type === 'work') {
        ev.push({ at: s.at, kind: 'go' });
        if (hasSides(s)) ev.push({ at: s.at + s.duration / 2, kind: 'switch' });
        var next = segs[i + 1];
        if (!next) ev.push({ at: end, kind: 'end' });
        else if (next.type !== 'work') ev.push({ at: end, kind: 'stop' }); // else its "go" marks the change
      } else {
        // 3-2-1 into the next exercise.
        for (var k = 3; k >= 1; k--) {
          if (s.duration > k) ev.push({ at: end - k, kind: 'tick' });
        }
      }
    });
    ev.sort(function (a, b) { return a.at - b.at; });
    return ev;
  }

  // Seconds since Start, pauses taken out.
  function clock() {
    var now = run.pauseStartMs || Date.now();
    return (now - run.startMs - run.pausedAccumMs) / 1000;
  }

  function segIndex(c) {
    for (var i = segments.length - 1; i >= 0; i--) {
      if (c >= segments[i].at) return i;
    }
    return 0;
  }

  // ------------------- render dispatch -------------------

  function render() {
    // The clock ran out while the app was closed: the workout is over.
    if (run && !run.pauseStartMs && clock() >= total) complete(true);

    var root = document.createElement('div');
    if (run) {
      root.className = 'view';
      root.appendChild(renderActive());
      setRunning(true);
      startLoop();
    } else if (done) {
      root.className = 'view view-center';
      root.appendChild(renderDone());
      setRunning(false);
    } else {
      root.className = 'view';
      root.appendChild(renderSetup());
      setRunning(false);
    }
    return root;
  }

  function rerender() {
    var view = document.getElementById('view');
    if (view) view.replaceChildren(render());
  }

  // While a workout runs, header and tab bar are hidden.
  function setRunning(on) { document.body.classList.toggle('running', !!on); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // ------------------- setup screen -------------------

  function fmtSeconds(s) { return s >= 60 ? formatTime(s) + ' min' : s + ' s'; }

  function summary() {
    var n = window.CIRCUIT.exercises.length;
    var min = Math.round(totalS(buildSegments(cfg)) / 60);
    return cfg.rounds + (cfg.rounds === 1 ? ' Runde' : ' Runden') + ' \u00B7 ' + n + ' \u00DCbungen \u00B7 ca. ' + min + ' min';
  }

  function renderSetup() {
    var wrap = document.createElement('div');

    var card = el('div', 'card');
    card.appendChild(el('h3', null, 'Zirkel'));
    var sum = el('p', 'muted circuit-summary', summary());
    card.appendChild(sum);

    function stepper(label, key, fmt) {
      var row = el('div', 'stepper-row');
      row.appendChild(el('span', null, label));
      var box = el('div', 'stepper');
      var minus = el('button', 'ghost', '\u2212');
      var val = el('span', 'stepper-val', fmt(cfg[key]));
      var plus = el('button', 'ghost', '+');
      minus.type = 'button'; plus.type = 'button';
      minus.setAttribute('aria-label', label + ' weniger');
      plus.setAttribute('aria-label', label + ' mehr');
      function change(dir) {
        var L = LIMITS[key];
        cfg[key] = Math.max(L.min, Math.min(L.max, cfg[key] + dir * L.step));
        val.textContent = fmt(cfg[key]);
        sum.textContent = summary();
        saveCfg();
      }
      minus.addEventListener('click', function () { change(-1); });
      plus.addEventListener('click', function () { change(1); });
      box.appendChild(minus); box.appendChild(val); box.appendChild(plus);
      row.appendChild(box);
      card.appendChild(row);
    }
    stepper('Runden', 'rounds', String);
    stepper('Arbeit', 'workS', fmtSeconds);
    stepper('Wechsel', 'changeS', function (s) { return s ? fmtSeconds(s) : 'ohne'; });
    stepper('Rundenpause', 'restS', fmtSeconds);

    var startBtn = el('button', 'circuit-start', 'Start');
    startBtn.type = 'button';
    startBtn.addEventListener('click', startWorkout);
    card.appendChild(startBtn);
    wrap.appendChild(card);

    // One round, each exercise opens its coaching cues.
    var list = el('div', 'card');
    list.appendChild(el('h3', null, 'Eine Runde'));
    window.CIRCUIT.exercises.forEach(function (name, i) {
      var ex = window.EXERCISES[name] || { cues: [] };
      var d = el('details', 'exercise-info');
      var s = document.createElement('summary');
      s.appendChild(el('span', 'exercise-num', String(i + 1)));
      s.appendChild(el('span', 'exercise-name', name));
      s.appendChild(el('span', 'muted exercise-gear', ex.gear || ''));
      d.appendChild(s);
      if (ex.anim) {
        var anim = el('div', 'anim anim-' + ex.anim);
        anim.setAttribute('aria-hidden', 'true');
        anim.appendChild(el('div', 'anim-stage'));
        d.appendChild(anim);
      }
      d.appendChild(cueList(name));
      list.appendChild(d);
    });
    wrap.appendChild(list);
    return wrap;
  }

  function cueList(name) {
    var ul = el('ul', 'cues');
    var ex = window.EXERCISES[name];
    (ex ? ex.cues : []).forEach(function (c) { ul.appendChild(el('li', null, c)); });
    return ul;
  }

  // ------------------- running a workout -------------------

  function startWorkout() {
    saveCfg();
    if (window.Signal) window.Signal.unlock(); // inside the tap: unlocks audio for the whole workout
    run = {
      id: window.api.util.uuid(),
      beganMs: Date.now(),
      startMs: Date.now(),
      pausedAccumMs: 0,
      pauseStartMs: null,
      cfg: clampCfg(cfg),
    };
    segments = buildSegments(run.cfg);
    events = signalEvents(segments);
    total = totalS(segments);
    lastC = -1;
    soundNeedsTap = false;
    done = null;
    persist();
    startTrackFromNow();
    requestWakeLock();
    rerender();
    tick();
  }

  // (Re)start the audio track with every signal that is still to come.
  function startTrackFromNow() {
    if (!window.Signal || !run || run.pauseStartMs) return false;
    var c = clock();
    var list = events
      .filter(function (e) { return e.at >= c - 0.05; })
      .map(function (e) { return { atS: Math.max(0, e.at - c), kind: e.kind }; });
    if (!list.length) { window.Signal.stopTrack(); return false; }
    trackC0 = c;
    return window.Signal.startTrack(list, { title: 'Zirkel', onFail: trackFailed });
  }

  // The browser refused to play the track: play live what it just swallowed.
  function trackFailed() {
    if (!run || run.pauseStartMs) return;
    var c = clock();
    events.forEach(function (e) {
      if (e.at >= trackC0 - 0.05 && e.at <= c && c - e.at < 2) window.Signal.ring(e.kind);
    });
  }

  function signalsAhead() {
    if (!run) return false;
    var c = clock();
    return events.some(function (e) { return e.at > c; });
  }

  function startLoop() {
    if (loopId) return;
    loopId = setInterval(tick, 200);
  }
  function stopLoop() {
    if (loopId) { clearInterval(loopId); loopId = null; }
  }

  function tick() {
    if (!run) return;
    if (!run.pauseStartMs) {
      var c = clock();
      for (var i = 0; i < events.length; i++) {
        if (events[i].at > lastC && events[i].at <= c) fire(events[i], c - events[i].at);
      }
      lastC = c;
      if (c >= total) { finish(true); return; }
    }
    updateDisplay();
  }

  // A signal is due. `late` = how many seconds ago (large after the page slept).
  function fire(e, late) {
    if (late > 3) return; // a stale signal helps nobody
    if (!window.Signal) return;
    if (!window.Signal.covers(e.at - trackC0)) window.Signal.ring(e.kind);
  }

  function renderActive() {
    els = {};
    var wrap = el('div', 'circuit');

    var meta = el('div', 'circuit-meta');
    els.round = el('span');
    els.count = el('span');
    meta.appendChild(els.round);
    meta.appendChild(els.count);
    wrap.appendChild(meta);

    els.stage = el('div', 'circuit-stage');
    els.badge = el('div', 'circuit-badge');
    els.name = el('div', 'circuit-exercise');
    els.hint = el('div', 'circuit-hint');
    els.timer = el('div', 'circuit-timer');
    els.stage.appendChild(els.badge);
    els.stage.appendChild(els.name);
    els.stage.appendChild(els.hint);
    els.stage.appendChild(els.timer);
    wrap.appendChild(els.stage);

    els.next = el('div', 'circuit-next');
    wrap.appendChild(els.next);

    els.cues = el('div', 'circuit-cues');
    wrap.appendChild(els.cues);

    var bar = el('div', 'circuit-progress');
    els.fill = el('div', 'circuit-progress-fill');
    bar.appendChild(els.fill);
    wrap.appendChild(bar);
    els.left = el('div', 'circuit-left muted');
    wrap.appendChild(els.left);

    if (soundNeedsTap && signalsAhead() && (!window.Settings || window.Settings.soundOn())) {
      var hint = el('button', 'circuit-soundhint', 'Die App wurde neu geladen. Hier tippen, damit die Signale wieder kommen.');
      hint.type = 'button';
      hint.addEventListener('click', function () {
        if (window.Signal) window.Signal.unlock();
        soundNeedsTap = false;
        startTrackFromNow();
        hint.remove();
        els.soundhint = null;
      });
      wrap.appendChild(hint);
      els.soundhint = hint;
    }

    var controls = el('div', 'circuit-controls');
    var skipBtn = el('button', 'ghost', '\u00DCberspringen');
    skipBtn.type = 'button';
    skipBtn.setAttribute('aria-label', 'Abschnitt \u00FCberspringen');
    skipBtn.addEventListener('click', skip);
    els.pause = el('button', null, 'Pause');
    els.pause.type = 'button';
    els.pause.addEventListener('click', pauseToggle);
    els.end = el('button', 'ghost', 'Beenden');
    els.end.type = 'button';
    els.end.addEventListener('click', endTapped);
    controls.appendChild(skipBtn);
    controls.appendChild(els.pause);
    controls.appendChild(els.end);
    wrap.appendChild(controls);

    updateDisplay();
    return wrap;
  }

  function nextLabel(idx) {
    var next = segments[idx + 1];
    if (!next) return 'Letzte \u00DCbung';
    if (next.type === 'rest') return 'Danach: Pause';
    return 'Danach: ' + next.exercise;
  }

  function updateDisplay() {
    if (!run || !els.timer) return;
    var c = Math.max(0, Math.min(clock(), total - 0.001));
    var idx = segIndex(c);
    var seg = segments[idx];
    var paused = !!run.pauseStartMs;
    var secondHalf = seg.type === 'work' && hasSides(seg) && c - seg.at >= seg.duration / 2;

    // Texts that only change with the segment (or with pause / the side change).
    var key = idx + '|' + paused + '|' + secondHalf;
    if (els.key !== key) {
      els.key = key;
      var ex = window.EXERCISES[seg.exercise] || {};
      var names = window.CIRCUIT.exercises;
      els.round.textContent = 'Runde ' + seg.round + '/' + run.cfg.rounds;
      els.count.textContent = seg.type === 'rest' ? 'Pause' : '\u00DCbung ' + seg.n + '/' + names.length;

      var kind = seg.type === 'work' ? 'work' : seg.type === 'rest' ? 'rest' : 'ready';
      els.stage.className = 'circuit-stage circuit-stage-' + kind + (paused ? ' paused' : '');

      var badge, name, hint, next;
      if (seg.type === 'work') {
        badge = 'Los';
        name = seg.exercise;
        hint = ex.gear || '';
        if (hasSides(seg)) hint = secondHalf ? 'Andere Seite' : 'Erste Seite, Wechsel beim Doppelton';
        next = nextLabel(idx);
      } else if (seg.type === 'rest') {
        badge = 'Pause';
        name = 'Rundenpause';
        hint = 'Danach Runde ' + seg.round + ': ' + seg.exercise;
        next = '';
      } else {
        badge = seg.type === 'ready' ? 'Bereit machen' : 'Wechsel zu';
        name = seg.exercise;
        hint = ex.gear || '';
        next = '';
      }
      els.badge.textContent = paused ? 'Pausiert' : badge;
      els.name.textContent = name;
      els.hint.textContent = hint;
      els.next.textContent = next;
      els.cues.replaceChildren();
      if (seg.type !== 'rest') els.cues.appendChild(cueList(seg.exercise));
      els.pause.textContent = paused ? 'Weiter' : 'Pause';
      els.pause.className = paused ? '' : 'secondary';
    }

    var timer = formatTime(Math.ceil(seg.at + seg.duration - c));
    if (els.timerText !== timer) {
      els.timerText = timer;
      els.timer.textContent = timer;
      els.left.textContent = 'noch ' + formatTime(Math.ceil(total - c)) + ' insgesamt';
      els.fill.style.width = ((c / total) * 100).toFixed(2) + '%';
    }

    // Once no signal is left, the "switch the signals back on" hint is moot.
    if (els.soundhint && !signalsAhead()) { els.soundhint.remove(); els.soundhint = null; }
  }

  function pauseToggle() {
    if (!run) return;
    if (run.pauseStartMs) {
      run.pausedAccumMs += Date.now() - run.pauseStartMs;
      run.pauseStartMs = null;
      lastC = clock() - 0.001;
      if (window.Signal) window.Signal.unlock();
      soundNeedsTap = false;
      if (els.soundhint) { els.soundhint.remove(); els.soundhint = null; }
      startTrackFromNow();
      requestWakeLock();
    } else {
      run.pauseStartMs = Date.now();
      if (window.Signal) window.Signal.stopTrack();
      releaseWakeLock();
    }
    persist();
    updateDisplay();
  }

  // Jump to the start of the next segment by moving the workout's start back.
  function skip() {
    if (!run) return;
    var c = Math.min(clock(), total);
    var seg = segments[segIndex(c)];
    var end = seg.at + seg.duration;
    run.startMs -= Math.round((end - c) * 1000);
    lastC = end - 0.001; // skip what is left of this segment, keep the signal that opens the next
    persist();
    if (window.Signal) window.Signal.unlock();
    if (!run.pauseStartMs) {
      soundNeedsTap = false;
      startTrackFromNow();
    }
    tick();
  }

  // "Beenden" asks once more on the button itself instead of a dialog.
  var endArmed = null;
  function endTapped() {
    if (!run) return;
    if (endArmed) {
      clearTimeout(endArmed);
      endArmed = null;
      finish(false);
      return;
    }
    els.end.textContent = 'Sicher?';
    els.end.classList.add('armed');
    endArmed = setTimeout(function () {
      endArmed = null;
      if (els.end) { els.end.textContent = 'Beenden'; els.end.classList.remove('armed'); }
    }, 3000);
  }

  // The workout is over (ran through, or ended by hand): store date and
  // duration, drop the running state. Nothing else is recorded.
  function complete(completed) {
    var c = Math.max(0, Math.min(clock(), total));
    var seg = segments[segIndex(Math.min(c, total - 0.001))];
    var info = {
      completed: !!completed,
      minutes: Math.max(1, Math.round(c / 60)),
      round: seg.round,
      rounds: run.cfg.rounds,
    };
    var session = {
      id: run.id,
      date: window.api.util.localISO(new Date(run.beganMs || run.startMs)),
      ts: run.beganMs || run.startMs,
      module: 'circuit',
      duration: info.minutes,
      completed: info.completed,
    };

    stopLoop();
    releaseWakeLock();
    if (endArmed) { clearTimeout(endArmed); endArmed = null; }
    if (window.Signal) {
      // After the closing signal, let it finish; in every other case cut the track.
      if (completed) window.Signal.finishTrack();
      else window.Signal.stopTrack();
    }
    run = null;
    segments = [];
    events = [];
    total = 0;
    els = {};
    soundNeedsTap = false;
    lsDel(KEY);

    if (!completed && c < 60) {
      // A mis-tap or a change of mind: nothing worth keeping.
      if (window.showToast) window.showToast('Unter einer Minute, nicht gespeichert');
      return;
    }
    done = info;
    try {
      Promise.resolve(window.api.createSession(session)).catch(function (e) {
        console.warn('[circuit] could not save the workout:', e);
      });
    } catch (e) {
      console.warn('[circuit] could not save the workout:', e);
    }
  }

  function finish(completed) {
    if (!run) return;
    complete(completed);
    rerender();
  }

  function renderDone() {
    var wrap = document.createElement('div');
    var card = el('div', 'card circuit-done');
    card.appendChild(el('h3', null, done.completed ? 'Geschafft' : 'Beendet'));
    card.appendChild(el('div', 'circuit-done-min', done.minutes + ' min'));
    card.appendChild(el('p', 'muted', done.completed
      ? done.rounds + (done.rounds === 1 ? ' Runde' : ' Runden')
      : 'in Runde ' + done.round + ' von ' + done.rounds));
    wrap.appendChild(card);
    var back = el('button', 'circuit-start', 'Fertig');
    back.type = 'button';
    back.addEventListener('click', function () { done = null; rerender(); });
    wrap.appendChild(back);
    return wrap;
  }

  function formatTime(seconds) {
    if (seconds < 0) seconds = 0;
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  // ------------------- screen wake lock + coming back -------------------
  //
  // The screen is kept awake for the length of a workout. If the phone is
  // locked anyway, the page is frozen; the signal track keeps playing on its
  // own. On return we catch up from the wall clock and make sure a track is
  // running.
  var wakeLock = null;

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', function () { wakeLock = null; });
      }
    } catch (e) { /* unsupported or denied */ }
  }

  function releaseWakeLock() {
    try { if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) {}
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !run) return;
    tick();
    if (!run || run.pauseStartMs) return;
    requestWakeLock();
    if (signalsAhead() && !soundNeedsTap && window.Signal && !window.Signal.trackPlaying()) startTrackFromNow();
  });

  return {
    render: render,
    // Leaving the view never ends a workout: it stays in localStorage and keeps time.
    reset: function () { if (!run) setRunning(false); },
    isActive: function () { return !!run; },
    // for tests in the console
    _segments: function (c) { return buildSegments(clampCfg(c)); },
    _events: function (c) { return signalEvents(buildSegments(clampCfg(c))); },
  };
})();
