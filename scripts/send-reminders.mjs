// Sport reminder sender. Runs in GitHub Actions, started by the clock (an Apps
// Script trigger, see CLAUDE.md, Reminder).
//
// One question on Tuesday and Thursday evening: has there been a workout
// today? It only goes to someone with no workout stored for that day.
// Vincent on 2026-12-29 asked for exactly this and nothing more: no streak,
// no count, no plan.
//
// This repository is PUBLIC and so are the logs of its runs: log counts only,
// never a user id, a token or a message that names a person.
//
// Auth: a Firebase service-account JSON in the FCM_SERVICE_ACCOUNT env var (a
// GitHub Actions secret). Never commit or print the key.
//
// Dry run without Firebase:  node scripts/send-reminders.mjs --selftest

const APP_URL = 'https://sport-tracker-vb.web.app';

// The app stores each workout under the day it was done on in local time. The
// runner's clock is UTC, so "today" has to be worked out for the user's zone.
// (Single-user app: one zone for everyone.)
const TZ = 'Europe/Berlin';

function localNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: parseInt(p.hour, 10) };
}

// Mon=0 .. Sun=6 for a 'YYYY-MM-DD' string (pure calendar arithmetic;
// 1970-01-05, day 4, was a Monday).
function weekday(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dayNum = Math.round(Date.UTC(y, m - 1, d) / 86400000);
  return (((dayNum - 4) % 7) + 7) % 7;
}

// When the question may go out. The clock asks for these times; the gate here
// holds whatever starts the run.
const REMINDER_DAYS = [1, 3]; // Tue, Thu
const EARLIEST_HOUR = 14;     // local hour; a start before it sends nothing

export function dueNow(today, hour) {
  return REMINDER_DAYS.includes(weekday(today)) && hour >= EARLIEST_HOUR;
}

const MESSAGE = {
  title: 'Zirkel heute?',
  body: 'Heute ist noch kein Workout gespeichert. 20 Minuten reichen.',
};

function selftest() {
  console.log('when the question is due (2026-12-21 is a Monday):');
  for (let d = 21; d <= 27; d++) {
    const day = `2026-12-${d}`;
    console.log(`  ${day} wd=${weekday(day)}  08h ${dueNow(day, 8) ? 'send' : '-'}   18h ${dueNow(day, 18) ? 'send' : '-'}`);
  }
  console.log('text:', MESSAGE.title, '|', MESSAGE.body);
  console.log('now in', TZ, JSON.stringify(localNow()));
  console.log('summer sample', JSON.stringify(localNow(new Date('2026-07-01T22:30:00Z'))));
}

async function main() {
  const raw = process.env.FCM_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FCM_SERVICE_ACCOUNT env var is missing');
  const serviceAccount = JSON.parse(raw);

  const now = localNow();
  const force = process.env.REMINDER_FORCE === 'true'; // manual test run
  console.log(`[reminder] local=${now.date} ${now.hour}h (${TZ}) force=${force}`);
  if (!force && !dueNow(now.date, now.hour)) {
    console.log('[reminder] not a reminder time (Tue, Thu from 14h): nothing sent');
    return;
  }

  const { default: admin } = await import('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  const db = admin.firestore();
  const messaging = admin.messaging();

  // All push tokens across all users (collection-group query).
  const tokenSnap = await db.collectionGroup('pushTokens').get();
  const byUser = new Map();
  tokenSnap.forEach((doc) => {
    const uid = doc.ref.parent.parent.id;
    if (!byUser.has(uid)) byUser.set(uid, []);
    byUser.get(uid).push(doc.ref);
  });
  console.log(`[reminder] users with tokens: ${byUser.size}`);

  let sent = 0, skipped = 0, pruned = 0, failed = 0;

  for (const [uid, tokenRefs] of byUser) {
    // A workout today, finished or ended by hand: nothing to ask. A forced
    // test run asks anyway.
    const todaySnap = await db.collection('users').doc(uid).collection('sessions')
      .where('date', '==', now.date).limit(1).get();
    if (!force && !todaySnap.empty) { skipped++; continue; }

    for (const ref of tokenRefs) {
      try {
        // Data-only: the messaging service worker renders exactly one
        // notification. A `notification` block would be shown by FCM as well.
        await messaging.send({
          token: ref.id,
          data: { title: MESSAGE.title, body: MESSAGE.body, tag: 'sport-reminder', url: `${APP_URL}/#zirkel` },
        });
        sent++;
      } catch (e) {
        const code = e && e.errorInfo && e.errorInfo.code;
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-argument') {
          await ref.delete().catch(() => {});
          pruned++;
        } else {
          failed++;
          console.warn('[reminder] send failed:', code || 'unknown error');
        }
      }
    }
  }

  console.log(`[reminder] done. sent=${sent} skipped=${skipped} prunedTokens=${pruned} failed=${failed}`);
}

if (process.argv.includes('--selftest')) {
  selftest();
} else {
  main().catch((e) => {
    // Public logs: the code or message only, never the object (it can carry
    // request details).
    console.error('[reminder] fatal:', (e && (e.code || e.message)) || 'unknown error');
    process.exit(1);
  });
}
