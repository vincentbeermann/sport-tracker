// Zirkel - SPA shell.
// Hash-based router. Each module is loaded as a separate file and registered here.

window.APP_VERSION = '21'; // keep in step with CACHE_VERSION in sw.js

const view = document.getElementById('view');
const screenTitle = document.getElementById('screen-title');
const tabbar = document.getElementById('tabbar');

const views = {
  zirkel: {
    title: 'Zirkel',
    render: () => window.CircuitModule.render(),
    onLeave: () => window.CircuitModule.reset(),
  },
  mehr: {
    title: 'Mehr',
    render: () => window.MoreModule.render(),
    onLeave: () => {},
  },
};

const DEFAULT_ROUTE = 'zirkel';
let currentRouteName = null;

function navigate(route) {
  if (!views[route]) route = DEFAULT_ROUTE;
  // A running workout pins the app to the timer: it cannot be left by accident.
  if (window.CircuitModule.isActive()) route = 'zirkel';

  if (currentRouteName && currentRouteName !== route && views[currentRouteName]?.onLeave) {
    try { views[currentRouteName].onLeave(); } catch (e) { console.warn('onLeave error', e); }
  }

  currentRouteName = route;
  view.replaceChildren(views[route].render());
  screenTitle.textContent = views[route].title;

  tabbar.querySelectorAll('a').forEach(a => {
    a.classList.toggle('active', a.dataset.route === route);
  });

  if (window.location.hash !== `#${route}`) {
    history.replaceState(null, '', `#${route}`);
  }
}

function currentRoute() {
  return (window.location.hash || `#${DEFAULT_ROUTE}`).slice(1);
}

window.addEventListener('hashchange', () => {
  if (window.__booted) navigate(currentRoute());
});

// Boot is gated on authentication: firebase-init.js calls window.bootApp()
// once a user is signed in (and after the one-time localStorage migration).
// Until then the login overlay covers the app and nothing is rendered.
window.bootApp = function () {
  window.__booted = true;
  navigate(currentRoute());
  // Keep the push token alive (iOS rotates it); does nothing unless the
  // reminder was switched on under "Mehr".
  if (window.Reminders && window.Reminders.refresh) window.Reminders.refresh();
};

// window.api is provided by storage.js (Firestore-backed, offline-capable)

// Lightweight toast for short confirmations
window.showToast = function (msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 1800);
};
