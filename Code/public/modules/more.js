// "Mehr" - the few things around the timer: sound switches, a sound test and
// the export of what is stored. No statistics, no history.

window.MoreModule = (function () {
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function toggle(label, key, def) {
    var row = el('label', 'settings-row');
    row.appendChild(el('span', null, label));
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = window.Settings.get(key, def);
    box.addEventListener('change', function () { window.Settings.set(key, box.checked); });
    row.appendChild(box);
    return row;
  }

  function render() {
    var root = el('div', 'view');

    var sound = el('div', 'card');
    sound.appendChild(el('h3', null, 'Signale'));
    sound.appendChild(toggle('Ton', 'sound', true));
    sound.appendChild(toggle('Auch bei gesperrtem Telefon', 'lockSignal', true));
    sound.appendChild(el('p', 'muted more-note',
      'Dafür läuft während des Workouts eine fast stille Tonspur mit, in der alle Signale schon enthalten sind.'));
    var test = el('button', 'secondary', 'Ton testen');
    test.type = 'button';
    test.addEventListener('click', function () {
      if (!window.Settings.soundOn()) { window.showToast('Ton ist aus'); return; }
      window.Signal.unlock();
      window.Signal.ring('go');
    });
    sound.appendChild(test);
    root.appendChild(sound);

    var data = el('div', 'card');
    data.appendChild(el('h3', null, 'Daten'));
    data.appendChild(el('p', 'muted more-note',
      'Ein beendetes Workout wird mit Datum und Dauer gespeichert, mehr nicht. Die Einheiten aus dem früheren Tracker liegen unverändert in der Datenbank.'));
    var exp = el('button', 'secondary', 'Alles exportieren');
    exp.type = 'button';
    exp.addEventListener('click', async function () {
      try {
        var all = await window.api.exportAll();
        var blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'sport-' + window.api.util.localISO() + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        window.showToast(all.sessions.length + ' Einträge exportiert');
      } catch (e) {
        console.warn('[more] export failed:', e);
        window.showToast('Export fehlgeschlagen');
      }
    });
    data.appendChild(exp);
    root.appendChild(data);

    root.appendChild(el('p', 'muted more-version', 'Version ' + window.APP_VERSION));
    return root;
  }

  return { render: render };
})();
