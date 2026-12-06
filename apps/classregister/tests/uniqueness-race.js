/**
 * apps/classregister/tests/uniqueness-race.js
 *
 * The uniqueness guarantee holds under concurrency, at the data layer
 * (fake-indexeddb, no DOM): the check and the write of an add or an update
 * share one transaction, so calls fired in the same tick cannot both pass.
 *   (a) two concurrent adds for one (student, date): exactly one row, the
 *       loser rejected with the same plain-words message a sequential
 *       duplicate gets;
 *   (b) two concurrent updates moving two rows onto one (student, date):
 *       exactly one moves, the other is rejected and keeps its date;
 *   (c) a burst of concurrent adds for many students and one date, each
 *       fired twice, stores exactly one row per student;
 *   (d) sequential controls: duplicate add rejected, colliding update
 *       rejected, self-update allowed, delete then re-add allowed,
 *       the same date for another student allowed.
 *
 * Run in Node:  node apps/classregister/tests/uniqueness-race.js
 * (needs fake-indexeddb:  npm i -D fake-indexeddb)
 */

try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb (npm i -D fake-indexeddb).');
  process.exit(2);
}

let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const { db } = await import('../generated/db.js');

const pupils = [];
for (let i = 0; i < 12; i++) {
  pupils.push(await db.Pupil.add({ firstName: `First${i}`, lastName: `Last${i}`, gender: i % 2 ? 'male' : 'female' }));
}
const [p1, p2, p3] = pupils;
const D1 = '2026-12-06';
const D2 = '2026-12-07';
const rowsFor = async (pupil, date) =>
  (await db.Attendance.list()).filter(r => String(r.pupil) === String(pupil) && r.date === date);
const message = (pupil, date) =>
  `"Attendance" must be unique on (pupil, date): a record with pupil = ${pupil}, date = ${date} already exists`;
const isUniqueRefusal = (res, pupil, date) =>
  res.status === 'rejected' && Array.isArray(res.reason) && res.reason.length === 1 && res.reason[0] === message(pupil, date);

// (a) concurrent duplicate adds, same tick
{
  const [r1, r2] = await Promise.allSettled([
    db.Attendance.add({ pupil: p1, date: D1, status: 'present' }),
    db.Attendance.add({ pupil: p1, date: D1, status: 'present' }),
  ]);
  const wins = [r1, r2].filter(r => r.status === 'fulfilled').length;
  const loser = [r1, r2].find(r => r.status === 'rejected');
  report('(a) concurrent duplicate adds: exactly one wins', wins === 1, `${r1.status}/${r2.status}`);
  report('(a) exactly one row is stored', (await rowsFor(p1, D1)).length === 1);
  report('(a) the loser carries the sequential uniqueness message', !!loser && isUniqueRefusal(loser, p1, D1), JSON.stringify(loser && loser.reason));
}

// (b) concurrent colliding updates
{
  const a = await db.Attendance.add({ pupil: p2, date: D1, status: 'present' });
  const b = await db.Attendance.add({ pupil: p2, date: D2, status: 'present' });
  const c = await db.Attendance.add({ pupil: p3, date: D1, status: 'present' });
  const x = await db.Attendance.add({ pupil: p3, date: D2, status: 'absent' });
  const D3 = '2026-12-08';
  const [u1, u2] = await Promise.allSettled([
    db.Attendance.update(a, { date: D3 }),
    db.Attendance.update(b, { date: D3 }),
  ]);
  const wins = [u1, u2].filter(r => r.status === 'fulfilled').length;
  const loser = [u1, u2].find(r => r.status === 'rejected');
  report('(b) concurrent colliding updates: exactly one wins', wins === 1, `${u1.status}/${u2.status}`);
  report('(b) exactly one row sits on the target date', (await rowsFor(p2, D3)).length === 1);
  report('(b) the loser carries the sequential uniqueness message', !!loser && isUniqueRefusal(loser, p2, D3), JSON.stringify(loser && loser.reason));
  const loserId = u1.status === 'rejected' ? a : b;
  const loserRow = await db.Attendance.get(loserId);
  report('(b) the loser keeps its own date', loserRow && (loserId === a ? loserRow.date === D1 : loserRow.date === D2), loserRow && loserRow.date);
  await db.Attendance.remove(c); await db.Attendance.remove(x);
}

// (c) a burst: every student's add fired twice in one tick
{
  const D = '2026-12-09';
  const calls = [];
  for (const p of pupils) {
    calls.push(db.Attendance.add({ pupil: p, date: D, status: 'present' }));
    calls.push(db.Attendance.add({ pupil: p, date: D, status: 'present' }));
  }
  const res = await Promise.allSettled(calls);
  const rows = (await db.Attendance.list()).filter(r => r.date === D);
  report('(c) burst: one row per student', rows.length === pupils.length && new Set(rows.map(r => r.pupil)).size === pupils.length, `rows=${rows.length}`);
  report('(c) burst: half the calls fulfilled, half refused', res.filter(r => r.status === 'fulfilled').length === pupils.length, `fulfilled=${res.filter(r => r.status === 'fulfilled').length}`);
}

// (d) sequential controls
{
  const pa = pupils[4], pb = pupils[5];
  const id = await db.Attendance.add({ pupil: pa, date: D1, status: 'present' });
  let dup = null;
  try { await db.Attendance.add({ pupil: pa, date: D1, status: 'absent' }); } catch (e) { dup = e; }
  report('(d) sequential duplicate add rejected, same message', Array.isArray(dup) && dup[0] === message(pa, D1), JSON.stringify(dup));
  const other = await db.Attendance.add({ pupil: pa, date: D2, status: 'present' });
  let clash = null;
  try { await db.Attendance.update(other, { date: D1 }); } catch (e) { clash = e; }
  report('(d) sequential colliding update rejected, same message', Array.isArray(clash) && clash[0] === message(pa, D1), JSON.stringify(clash));
  let selfOk = true;
  try { await db.Attendance.update(id, { status: 'absent' }); await db.Attendance.update(id, { date: D1 }); } catch (_) { selfOk = false; }
  report('(d) self-update allowed', selfOk && (await db.Attendance.get(id)).status === 'absent');
  await db.Attendance.remove(id);
  let readd = true;
  try { await db.Attendance.add({ pupil: pa, date: D1, status: 'present' }); } catch (_) { readd = false; }
  report('(d) delete then re-add allowed', readd && (await rowsFor(pa, D1)).length === 1);
  let cross = true;
  try { await db.Attendance.add({ pupil: pb, date: D1, status: 'present' }); } catch (_) { cross = false; }
  report('(d) the same date for another student allowed', cross && (await rowsFor(pb, D1)).length === 1);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
