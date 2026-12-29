// Tiny user-settings store (localStorage), shared across modules.
// Loaded before the modules so the signals can consult it.
window.Settings = (function () {
  function get(key, def) {
    try {
      var v = localStorage.getItem('settings:' + key);
      return v === null ? def : JSON.parse(v);
    } catch (e) { return def; }
  }
  function set(key, val) {
    try { localStorage.setItem('settings:' + key, JSON.stringify(val)); } catch (e) {}
  }
  return {
    get: get,
    set: set,
    soundOn: function () { return get('sound', true); },
    // Play the signals as an audio track so they still sound on a locked phone.
    lockSignalOn: function () { return get('lockSignal', true); },
  };
})();
