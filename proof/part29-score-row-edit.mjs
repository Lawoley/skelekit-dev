// proof/part29-score-row-edit.mjs
//
// Real-browser proof that a ClassRegister Score row can be opened and edited (Item 8 shape: tap expands the row,
// the row menu offers Edit and Delete, Edit opens the kit form in edit mode, no inline Delete on any row).
//   (a) Scores view: tap expands; menu = Edit, Delete (Delete last, danger); Edit form pre-filled with the record;
//       Save updates the same id, the list, the student page figure and the class summary
//   (b) the same on the student page Scores section (form anchored between the heading and the list)
//   (c) no inline Delete button on any Score row in either view
//   (d) menu Delete: confirm names the assessment; declining changes nothing; accepting removes exactly that score
//   (e) the Add Scores roster-panel edit still saves under the same id
//   (f) the Subject edit path is unchanged
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig AUDIT_REPO=$PWD node proof/part29-score-row-edit.mjs
//   PROOF_SHOTS screenshot folder (default proof/part29-shots); PROOF_LIVE / PROOF_PROXY run against a live origin
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const SEED = process.env.PROOF_SEED || path.join(SEEDS, 'classregister-rich.json');
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part29-shots');
const LIVE = process.env.PROOF_LIVE || '';
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = LIVE ? null : await startServer();
const browser = await launch();

const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme: 'light', ignoreHTTPSErrors: true, ...(process.env.PROOF_PROXY ? { proxy: { server: process.env.PROOF_PROXY } } : {}) });
await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, ['skelekit-classregister-theme', 'light']);
let page;
if (LIVE) { page = await ctx.newPage(); await page.goto(`${LIVE}/apps/classregister/`, { waitUntil: 'networkidle' }); await sleep(600); }
else page = await openApp(ctx, '/apps/classregister/');
const dialogs = []; let answer = true;
page.on('dialog', (d) => { dialogs.push(d.message()); answer ? d.accept() : d.dismiss(); });
const skip = page.getByText('Skip for now').first();
if (await skip.count()) { await skip.click(); await sleep(400); }
await page.locator('.app-header__disc').first().click(); await sleep(350);
await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
await page.locator('input[type="file"]').first().setInputFiles(SEED); await sleep(6000);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.sk-home-pivot'); await sleep(700);

const pivot = (id) => page.evaluate((i) => document.querySelector(`.sk-home-pivot[data-view-target="${i}"]`).click(), id);
const dbq = (fn, arg) => page.evaluate(async ([src, a]) => {
  const { db } = await import(new URL('generated/db.js', location.href).href);
  return (new Function('db', 'a', `return (async () => { ${src} })()`))(db, a);
}, [fn, arg]);
const home = async () => { await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(500); };
const filterTo = async (t) => {
  await page.locator('.sk-ref-picker-button').first().click(); await sleep(300);
  await page.locator('.sk-ref-picker-search').first().fill(t.last); await sleep(500);
  await page.locator('.sk-ref-picker-option', { hasText: t.name }).first().click(); await sleep(900);
};
const rows = () => page.evaluate(() => [...document.querySelectorAll('#view .sk-list-row')].length);
const inlineDeletes = () => page.evaluate(() => [...document.querySelectorAll('#view .sk-list-row button')].filter((b) => b.textContent.trim() === 'Delete').length);
const menuLabels = async (rowIdx) => {
  await page.locator('#view .sk-list-row').nth(rowIdx).locator('.sk-row-actions').click(); await sleep(300);
  return page.evaluate(() => [...document.querySelectorAll('.sk-row-menu__row')].map((b) => ({ t: b.textContent.trim(), danger: /danger/.test(b.className) || getComputedStyle(b).color !== getComputedStyle(document.body).color })));
};
const pickMenu = async (label) => { await page.locator('.sk-row-menu__row', { hasText: new RegExp(`^${label}$`) }).click(); await sleep(500); };
const formValues = () => page.evaluate(() => {
  const f = document.querySelector('#view form'); if (!f) return null;
  const ref = (n) => { const w = f.querySelector(`[data-field="${n}"]`); return w ? w.textContent.replace(/\s+/g, ' ').trim() : null; };
  const inp = (n) => { const i = f.querySelector(`[data-field="${n}"] input`); return i ? i.value : null; };
  return { pupil: ref('pupil'), subject: ref('subject'), assessment: inp('assessment'), score: inp('score'), maxScore: inp('maxScore'),
    del: [...f.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Delete score') };
});

// a stored score with a maxScore, for a student who has more than one score
const target = await dbq(`
  const all = await db.Score.list(); const pupils = await db.Pupil.list(); const subs = await db.Subject.list();
  const by = new Map(); for (const s of all) by.set(s.pupil, (by.get(s.pupil) || 0) + 1);
  const s = all.find((x) => x.maxScore != null && by.get(x.pupil) > 1 && !x.auto);
  const p = pupils.find((x) => x.id === s.pupil); const sub = subs.find((x) => x.id === s.subject);
  return { id: s.id, pupil: s.pupil, name: p.firstName + ' ' + p.lastName, first: p.firstName, last: p.lastName, subject: sub.name, assessment: s.assessment, score: s.score, max: s.maxScore, count: all.length };`);
console.log('target', JSON.stringify(target));
const NEW = target.score >= 5 ? target.score - 3 : target.score + 2;

// ---- (a) Scores view ------------------------------------------------------------------------------------
await pivot('scores'); await sleep(1200);
// filter to the student so the list is small
await filterTo(target);
const idx = await page.evaluate(([a, sc, mx]) => [...document.querySelectorAll('#view .sk-list-row')].findIndex((r) => r.textContent.includes(a) && r.textContent.includes(sc + '/' + mx)), [target.assessment, target.score, target.max]);
report('(a) Scores view lists the target score for the filtered student', idx >= 0, `row ${idx}`);
report('(c) Scores view: no inline Delete on any Score row', (await inlineDeletes()) === 0, `${await rows()} rows`);
await page.locator('#view .sk-list-row').nth(idx).locator('.sk-row-inner').click(); await sleep(400);
const exp = await page.evaluate((i) => { const r = document.querySelectorAll('#view .sk-list-row')[i].querySelector('.sk-row-expansion'); return r ? r.textContent.replace(/\s+/g, ' ').trim() : null; }, idx);
report('(a) Tapping the row expands it in place with student, subject, assessment, score', !!exp && exp.includes(target.name) && exp.includes(target.subject) && exp.includes(target.assessment) && exp.includes(target.score + '/' + target.max), exp);
await page.screenshot({ path: path.join(SHOTS, 'p29-f12-scores-row-expanded-360.png') });
const menu = await menuLabels(idx);
report('(a) Row menu lists Edit then Delete (Delete last, danger-styled)', menu.length === 2 && menu[0].t === 'Edit' && menu[1].t === 'Delete' && menu[1].danger && !menu[0].danger, JSON.stringify(menu));
await page.screenshot({ path: path.join(SHOTS, 'p29-f12-scores-row-menu-360.png') });
await pickMenu('Edit');
const fv = await formValues();
report('(a) Edit opens the form pre-filled with the score\u2019s own values', !!fv && fv.pupil.includes(target.name) && fv.subject.includes(target.subject) && fv.assessment === target.assessment && fv.score === String(target.score) && fv.maxScore === String(target.max), JSON.stringify(fv));
report('(a) The form carries a quiet Delete score', !!fv && fv.del);
await page.screenshot({ path: path.join(SHOTS, 'p29-f12-scores-edit-form-360.png') });
await page.locator('#view form [data-field="score"] input').fill(String(NEW));
await page.locator('#view form button', { hasText: /^Save changes$/ }).click(); await sleep(1000);
const after = await dbq(`const s = await db.Score.get(a.id); return { score: s.score, n: (await db.Score.list()).length };`, { id: target.id });
report('(a) Saving updates the same record id in place', after.score === NEW && after.n === target.count, JSON.stringify(after));
const listed = await page.evaluate(([a, sc, mx]) => [...document.querySelectorAll('#view .sk-list-row')].some((r) => r.textContent.includes(a) && r.textContent.includes(sc + '/' + mx)), [target.assessment, NEW, target.max]);
report('(a) The list shows the new figure', listed);
// student page + class summary follow
await home(); await pivot('pupils'); await sleep(900);
await page.locator('#view .sk-list-row', { hasText: target.name }).first().locator('.sk-row-inner').click(); await sleep(300);
await page.locator('#view .sk-row-open').first().click(); await sleep(1200);
const fig = await page.evaluate(() => { const f = document.querySelector('.detail-figure'); return f ? f.textContent.replace(/\s+/g, ' ').trim() : null; });
console.log('student figure after edit:', fig);
report('(a) The student page shows the edited score and a figure', await page.evaluate(([a, sc, mx]) => document.body.textContent.includes(a) && document.body.textContent.includes(sc + '/' + mx), [target.assessment, NEW, target.max]) && !!fig, fig);

// ---- (b)/(c) student page Scores section -------------------------------------------------------------------
report('(c) Student page: no inline Delete on any Score row', (await inlineDeletes()) === 0, `${await rows()} score rows`);
const sIdx = await page.evaluate(([a, sc, mx]) => [...document.querySelectorAll('#view .sk-list-row')].findIndex((r) => r.textContent.includes(a) && r.textContent.includes(sc + '/' + mx)), [target.assessment, NEW, target.max]);
await page.locator('#view .sk-list-row').nth(sIdx).locator('.sk-row-inner').click(); await sleep(400);
const sExp = await page.evaluate((i) => { const r = document.querySelectorAll('#view .sk-list-row')[i].querySelector('.sk-row-expansion'); return r ? r.textContent.replace(/\s+/g, ' ').trim() : null; }, sIdx);
report('(b) Student page: tapping a Score row expands it', !!sExp && sExp.includes(target.subject) && sExp.includes(target.assessment), sExp);
const sMenu = await menuLabels(sIdx);
report('(b) Student page row menu lists Edit then Delete (danger last)', sMenu.length === 2 && sMenu[0].t === 'Edit' && sMenu[1].t === 'Delete' && sMenu[1].danger, JSON.stringify(sMenu));
await pickMenu('Edit');
const sfv = await formValues();
report('(b) Student page Edit form is pre-filled', !!sfv && sfv.assessment === target.assessment && sfv.score === String(NEW) && sfv.maxScore === String(target.max) && sfv.subject.includes(target.subject) && sfv.pupil.includes(target.name), JSON.stringify(sfv));
const anchored = await page.evaluate(() => { const f = document.querySelector('#view form'); const h = [...document.querySelectorAll('#view h2')].find((x) => x.textContent.trim() === 'Scores'); const firstRow = document.querySelector('#view .sk-list-row'); return !!(h && f && (h.compareDocumentPosition(f) & 4) && (f.compareDocumentPosition(firstRow) & 4)); });
report('(b) The form sits between the Scores heading and the list', anchored);
await page.screenshot({ path: path.join(SHOTS, 'p29-f12-student-edit-form-360.png') });
await page.locator('#view form [data-field="score"] input').fill(String(target.score));
await page.locator('#view form button', { hasText: /^Save changes$/ }).click(); await sleep(1000);
const back = await dbq(`return (await db.Score.get(a)).score;`, target.id);
report('(b) Student page save updates the same id (restored to the original figure)', back === target.score, String(back));
const fig2 = await page.evaluate(() => { const f = document.querySelector('.detail-figure'); return f ? f.textContent.replace(/\s+/g, ' ').trim() : null; });
report('(b) The student-page average follows the edit (31/60 then 34/60 give different averages)', !!fig2 && fig2 !== fig, `${fig} -> ${fig2}`);
// class summary follows: compare the summary row for the student after each store state
const sumRow = async () => { await home(); await pivot('summary'); await sleep(1200); return page.evaluate((n) => { const r = [...document.querySelectorAll('#view tr, #view .sk-list-row')].find((x) => x.textContent.includes(n)); return r ? r.textContent.replace(/\s+/g, ' ').trim() : null; }, target.last); };
const sum1 = await sumRow();
console.log('summary row after restore:', sum1);
const avg2 = (fig2 || '').match(/Average ([\d.]+)%/);
report('(a) The class summary row carries the same average as the student page', !!sum1 && !!avg2 && sum1.includes(avg2[1] + '%'), sum1);

// ---- (d) menu Delete: decline then accept ------------------------------------------------------------------
await home(); await pivot('scores'); await sleep(1200);
await filterTo(target);
const dIdx = await page.evaluate(([a, sc, mx]) => [...document.querySelectorAll('#view .sk-list-row')].findIndex((r) => r.textContent.includes(a) && r.textContent.includes(sc + '/' + mx)), [target.assessment, target.score, target.max]);
const c0 = (await dbq(`return (await db.Score.list()).length;`));
dialogs.length = 0; answer = false;
await menuLabels(dIdx); await pickMenu('Delete'); await sleep(400);
report('(d) Menu Delete confirm names the assessment', dialogs.length === 1 && dialogs[0].includes(`"${target.assessment}"`), JSON.stringify(dialogs));
report('(d) Declining changes nothing (count unchanged, record present)', (await dbq(`return (await db.Score.list()).length;`)) === c0 && (await dbq(`return !!(await db.Score.get(a));`, target.id)));
answer = true; dialogs.length = 0;
await menuLabels(dIdx); await pickMenu('Delete'); await sleep(900);
const c1 = (await dbq(`return (await db.Score.list()).length;`));
report('(d) Accepting removes exactly that score', c1 === c0 - 1 && !(await dbq(`return !!(await db.Score.get(a));`, target.id)), `${c0} -> ${c1}`);
// in-form Delete score on another record
await home(); await pivot('scores'); await sleep(1200);
await menuLabels(0); await pickMenu('Edit');
const ofv = await formValues();
report('(d) In-form Delete score is present on the Scores view form', !!ofv && ofv.del);
dialogs.length = 0; answer = false;
await page.locator('#view form button', { hasText: /^Delete score$/ }).click(); await sleep(500);
report('(d) In-form Delete asks the same confirm, declining keeps the record', dialogs.length === 1 && dialogs[0].startsWith('Delete "') && (await dbq(`return (await db.Score.list()).length;`)) === c1, JSON.stringify(dialogs));

// ---- (e) roster-panel edit still works -----------------------------------------------------------------------
await home(); await pivot('scores'); await sleep(1200);
await page.locator('#view button', { hasText: /^Add Scores$/ }).first().click(); await sleep(700);
const rosterTarget = await dbq(`
  const all = await db.Score.list(); const subs = await db.Subject.list(); const pupils = await db.Pupil.list();
  const s = all.find((x) => !x.auto && x.maxScore != null && x.id !== a);
  const sub = subs.find((x) => x.id === s.subject); const p = pupils.find((x) => x.id === s.pupil);
  return { id: s.id, subject: sub.name, assessment: s.assessment, score: s.score, max: s.maxScore, last: p.lastName, first: p.firstName };`, target.id);
const pickOpt = (idx, re) => page.evaluate(([i, src]) => { const l = document.querySelectorAll('#view .sk-form .sk-option-list')[i]; const o = [...l.querySelectorAll('.sk-option')].find((x) => new RegExp(src).test(x.textContent.trim())); o.click(); }, [idx, re]);
await pickOpt(0, `^${rosterTarget.subject}$`); await sleep(300);
await pickOpt(1, `^${rosterTarget.assessment}`); await sleep(900);
const rrow = page.locator('#view .sk-form .sk-list-row', { hasText: rosterTarget.last }).filter({ hasText: rosterTarget.first }).first();
const rv = await rrow.locator('input').inputValue();
report('(e) Roster panel reopens the saved score in place', rv === String(rosterTarget.score), `${rv} vs ${rosterTarget.score}`);
const RNEW = rosterTarget.score >= 2 ? rosterTarget.score - 1 : rosterTarget.score + 1;
await rrow.locator('input').fill(String(RNEW));
await page.locator('#view .sk-form button', { hasText: /^Save Scores$/ }).click(); await sleep(1200);
const rs = await dbq(`const s = await db.Score.get(a); return s ? s.score : null;`, rosterTarget.id);
report('(e) Roster-panel save changes the same record id', rs === RNEW, `${rosterTarget.score} -> ${rs}`);
await page.screenshot({ path: path.join(SHOTS, 'p29-f12-roster-panel-360.png') });

// ---- (f) subject edit path unchanged ---------------------------------------------------------------------------
await home(); await pivot('subjects'); await sleep(1000);
await menuLabels(0); await pickMenu('Edit');
const sf = await page.evaluate(() => { const f = document.querySelector('#view form'); return f ? { name: f.querySelector('[data-field="name"] input').value, del: [...f.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Delete subject') } : null; });
report('(f) Subject Edit still opens its pre-filled form with Delete subject', !!sf && !!sf.name && sf.del, JSON.stringify(sf));
await page.screenshot({ path: path.join(SHOTS, 'p29-f12-subject-edit-360.png') });

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
await browser.close(); if (server) server.close();
process.exit(failed === 0 ? 0 : 1);
