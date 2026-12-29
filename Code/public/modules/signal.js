// Zirkel -- Signals for the circuit timer (ported from Bell in the 600 app).
//
// One set of short tones, two ways to hear them:
//
//   live   Web Audio, played at the moment a signal is due. Only works while
//          the page is awake and in front.
//   track  the same tones written into one long, mostly silent audio file that
//          an <audio> element plays for the length of the workout. A playing
//          media element keeps going when the phone is locked, which Web Audio
//          and timers do not. This is what makes the signals sound on a locked
//          iPhone.
//
// The timer always asks covers() before playing a signal live, so nothing
// sounds twice, and falls back to live whenever the track is not playing.

window.Signal = (function () {
  // Each kind is a short run of tones; f: 0 is a gap.
  var KINDS = {
    tick:   [{ f: 660, ms: 90 }],                                              // 3-2-1 before a start
    go:     [{ f: 880, ms: 420 }],                                             // work starts
    stop:   [{ f: 440, ms: 420 }],                                             // work ends
    switch: [{ f: 660, ms: 110 }, { f: 0, ms: 90 }, { f: 660, ms: 110 }],      // change sides
    end:    [{ f: 440, ms: 180 }, { f: 660, ms: 180 }, { f: 880, ms: 520 }],   // workout done
  };

  function soundOn() { return !window.Settings || window.Settings.soundOn(); }
  function lockSignalOn() { return !window.Settings || window.Settings.lockSignalOn(); }

  function lengthS(kind) {
    return KINDS[kind].reduce(function (sum, t) { return sum + t.ms; }, 0) / 1000;
  }

  // The samples of one signal at sample rate sr: a sine with a little second
  // harmonic (small phone speakers carry it better), short fade in and out.
  function synth(kind, sr) {
    var tones = KINDS[kind];
    var out = new Float32Array(Math.ceil(lengthS(kind) * sr));
    var pos = 0;
    tones.forEach(function (t) {
      var len = Math.round((t.ms / 1000) * sr);
      if (t.f) {
        var attack = 0.005 * sr;
        var release = 0.03 * sr;
        for (var i = 0; i < len && pos + i < out.length; i++) {
          var env = Math.min(1, i / attack, (len - i) / release);
          var ph = (2 * Math.PI * t.f * i) / sr;
          out[pos + i] = env * (0.45 * Math.sin(ph) + 0.15 * Math.sin(2 * ph));
        }
      }
      pos += len;
    });
    return out;
  }

  // ------------------------------ live ------------------------------

  var ctx = null;
  var buffers = {};

  // Create / resume the audio context. Call from inside a tap: iOS leaves a
  // context made elsewhere suspended, and then every live signal is silent.
  function unlock() {
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state !== 'running' && ctx.resume) ctx.resume();
    } catch (e) { /* unsupported or blocked */ }
  }

  function ring(kind) {
    if (!soundOn() || !KINDS[kind]) return;
    try {
      unlock();
      if (!ctx) return;
      var buf = buffers[kind];
      if (!buf) {
        var data = synth(kind, ctx.sampleRate);
        buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
        buf.getChannelData(0).set(data);
        buffers[kind] = buf;
      }
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch (e) { /* ignored */ }
  }

  // ------------------------------ track ------------------------------

  var SR = 8000;   // every tone sits well below 4 kHz, so 8 kHz loses nothing
  var pcm = {};    // kind -> Int16Array at SR

  function pcmOf(kind) {
    if (!pcm[kind]) {
      var f = synth(kind, SR);
      var out = new Int16Array(f.length);
      for (var i = 0; i < f.length; i++) out[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
      pcm[kind] = out;
    }
    return pcm[kind];
  }

  function wavHeader(samples) {
    var bytes = samples * 2;
    var b = new ArrayBuffer(44);
    var v = new DataView(b);
    function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, bytes, true);
    return b;
  }

  var ZERO = null; // one shared megabyte of silence; every gap is made of references to it

  // events: [{ atS, kind }] sorted by time, relative to the start of the track.
  function buildBlob(events, totalS) {
    if (!ZERO) ZERO = new Uint8Array(1 << 20);
    var total = Math.ceil(totalS * SR);
    var parts = [null];
    var pos = 0;
    function silence(n) {
      var bytes = n * 2;
      while (bytes > 0) {
        var take = Math.min(bytes, ZERO.length);
        parts.push(take === ZERO.length ? ZERO : ZERO.subarray(0, take));
        bytes -= take;
      }
      pos += n;
    }
    for (var i = 0; i < events.length; i++) {
      var at = Math.max(pos, Math.round(events[i].atS * SR));
      if (at >= total) break;
      silence(at - pos);
      var data = pcmOf(events[i].kind);
      var next = i + 1 < events.length ? Math.round(events[i + 1].atS * SR) : Infinity;
      var n = Math.min(data.length, total - pos, Math.max(0, next - pos));
      if (n > 0) {
        parts.push(new Uint8Array(data.buffer, data.byteOffset, n * 2));
        pos += n;
      }
    }
    if (pos < total) silence(total - pos);
    parts[0] = wavHeader(pos);
    return new Blob(parts, { type: 'audio/wav' });
  }

  var audio = null;
  var url = null;
  var alive = false;
  var startedAt = 0;   // wall clock when this track started
  var trackS = 0;      // its length
  var onEnded = null;

  function stopTrack() {
    alive = false;
    onEnded = null;
    if (audio) { try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) {} }
    if (url) { try { URL.revokeObjectURL(url); } catch (e) {} url = null; }
    try { if (navigator.mediaSession) navigator.mediaSession.metadata = null; } catch (e) {}
  }

  // Start a track whose signals sound at events[i].atS seconds from now.
  // Returns true when playback was requested. opts: { title, onFail }.
  // Call from inside a tap whenever possible: the first play needs one.
  function startTrack(events, opts) {
    opts = opts || {};
    stopTrack();
    if (!soundOn() || !lockSignalOn() || !events.length) return false;
    try {
      var last = events[events.length - 1];
      var total = last.atS + lengthS(last.kind) + 0.5;
      url = URL.createObjectURL(buildBlob(events, total));
      if (!audio) {
        audio = new Audio();
        audio.preload = 'auto';
        audio.setAttribute('playsinline', '');
        audio.addEventListener('ended', function () {
          var cb = onEnded;
          onEnded = null;
          if (cb) cb();
        });
      }
      audio.loop = false;
      audio.src = url;
      alive = true;
      startedAt = Date.now();
      trackS = total;
      var p = audio.play();
      if (p && p.catch) {
        p.catch(function (err) {
          console.warn('[signal] track did not start, using live signals:', err && err.name);
          alive = false;
          if (opts.onFail) opts.onFail();
        });
      }
      try {
        if (navigator.mediaSession && window.MediaMetadata) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: opts.title || 'Zirkel',
            artist: 'Workout',
            artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }],
          });
        }
      } catch (e) {}
      return true;
    } catch (e) {
      console.warn('[signal] could not build the track:', e);
      alive = false;
      return false;
    }
  }

  function trackPlaying() {
    return !!(alive && audio && !audio.paused && !audio.ended);
  }

  // The workout is over: let a signal that is still sounding finish, then free the track.
  function finishTrack() {
    if (trackPlaying()) onEnded = stopTrack;
    else stopTrack();
  }

  // Has the track played (or is it playing right now) the signal that sits atS
  // seconds after the track's start?
  function covers(atS) {
    if (!alive || !audio) return false;
    if (atS < -0.5 || atS > trackS) return false;
    if (audio.ended) return true;      // ran to its end: every signal in it has sounded
    if (audio.paused) return false;
    var expected = (Date.now() - startedAt) / 1000;
    return Math.abs(audio.currentTime - expected) < 2.5;
  }

  return {
    unlock: unlock,
    ring: ring,
    startTrack: startTrack,
    stopTrack: stopTrack,
    finishTrack: finishTrack,
    trackPlaying: trackPlaying,
    covers: covers,
    // for tests in the console
    _build: function (events, totalS) { return buildBlob(events, totalS); },
    _synth: synth,
    _sampleRate: SR,
  };
})();
