/**
 * Bottle deposit: no tab, Add Entries toggle reveals the section only when
 * on (bottles out, deposit cash/transfer, collateral; no ID, no promised
 * date), records + overdue on customer and History, return/refund action,
 * Reports front bottles owed + deposits held beside money owed.
 * Run: node apps/konto/tests/bottle-deposit.js
 */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/konto/', pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.confirm = () => true;
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(25); }
  throw new Error('timeout waiting for: ' + what);
}
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function click(elm) { elm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); }
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
function submitForm(form) { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); }
function btnByText(text, root = document) { return $$('button', root).find(b => b.textContent.trim() === text); }
const view = document.getElementById('view');
const { db } = await import('../generated/db.js');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };


async function goHome() {
  for (let i = 0; i < 5 && !view.querySelector('.sk-home'); i++) {
    const b = $$('button').find(x => ['\u2190 Home', '\u2190 Back', '\u2190 Customers', '\u2190 Entries', '\u2190 Records', '\u2190 Debtors'].includes(x.textContent.trim()));
    if (!b) break;
    click(b);
    await sleep(250);
  }
  await until(() => view.querySelector('.sk-home'), 'home');
}

const custId = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '0803 000 0000' });
// Old deposit, 10 days out: overdue (no promised date was ever stored).
await db.BottleDeposit.add({ customer: custId, date: daysAgo(10), bottlesOut: 6, cratesOut: 3,
  depositCash: 3000, depositTransfer: 0, collateral: 'blue crate',
  bottlesReturned: 0, cratesReturned: 0, refundCash: 0, refundTransfer: 0, returnedDate: null,
  collateralReturned: false, returnLog: '[]', orderId: null, orderNo: null });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
report('no bottle tab/pivot on home', !view.querySelector('[data-view-target="bottles"]')
  && !view.querySelector('[data-view-target="bottleDeposit"]'));

// Customer page: bottles section, overdue flagged.
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Adaeze Obi')), 'customers list');
const row = $$('.sk-list-row').find(r => r.textContent.includes('Adaeze Obi'));
click(row.querySelector('div'));
await until(() => row.querySelector('.sk-row-open'), 'row expansion');
click(row.querySelector('.sk-row-open'));
await until(() => btnByText('Add Entries'), 'customer detail');
report('customer shows bottles and crates still out + overdue',
  view.textContent.includes('Bottles and crates') && view.textContent.includes('6 bottles still out')
  && view.textContent.includes('3 crates still out')
  && view.textContent.includes('Overdue') && view.textContent.includes('Deposit held: ₦3,000')
  && view.textContent.includes('Collateral: blue crate (held)'));

// Return / refund: partial bottles, part refund, collateral back.
click(btnByText('Return / refund'));
await until(() => view.querySelector('form.sk-bottle-return'), 'return form');
let form = view.querySelector('form.sk-bottle-return');
let ins = $$('input', form);
type(ins[0], '2'); type(ins[1], '1'); type(ins[2], '1000'); type(ins[3], '');
ins[4].checked = true;
submitForm(form);
await until(async () => (await db.BottleDeposit.list())[0].bottlesReturned === 2, 'partial return saved');
let dep = (await db.BottleDeposit.list())[0];
report('partial return + refund + collateral recorded',
  dep.refundCash === 1000 && dep.cratesReturned === 1 && dep.collateralReturned === true
  && JSON.parse(dep.returnLog).length === 1, JSON.stringify(dep));
await until(() => view.textContent.includes('4 bottles still out') && view.textContent.includes('2 crates still out'), 'customer rerendered');
report('deposit held drops by refund', view.textContent.includes('Deposit held: ₦2,000'));

// Add Entries: toggle off hides section, on reveals it. No ID, no date promised.
click(btnByText('Add Entries'));
await until(() => view.querySelector('form.sk-form'), 'add entries form');
form = view.querySelector('form.sk-form');
const toggle = form.querySelector('[role="switch"][aria-label="Bottle deposit"]');
const section = form.querySelector('.sk-bottle-entry');
report('bottle toggle present, section hidden while off',
  !!toggle && toggle.getAttribute('aria-checked') === 'false' && section.style.display === 'none');
click(toggle);
await sleep(50);
report('section appears only when toggle on',
  toggle.getAttribute('aria-checked') === 'true' && section.style.display !== 'none');
const labels = $$('label', section).map(l => l.childNodes[0].textContent);
report('boxes are bottles/crates out and deposit amount, no collateral box',
  JSON.stringify(labels) === JSON.stringify(['Bottles out', 'Crates out', 'Deposit amount', 'Deposit cash', 'Deposit transfer'])
  && !section.textContent.includes('Collateral'),
  labels.join('|'));
report('deposit tick Cash/Transfer/Both, split hidden until Both',
  ['Cash','Transfer','Both'].every(t => btnByText(t, section))
  && $$('label', section)[3].style.display === 'none');
click(btnByText('Both', section));
report('Both reveals split boxes, single amount hidden',
  $$('label', section)[2].style.display === 'none' && $$('label', section)[3].style.display !== 'none');
report('no ID or promised-date field', !/\bID\b|promis|return date/i.test(section.textContent));
const batchIns = $$('.sk-batch-row input', form);
type(batchIns[0], 'Heineken crate'); type(batchIns[1], '2'); type(batchIns[2], '18500');
const bottleIns = $$('input', section);
type(bottleIns[0], '12'); type(bottleIns[1], '2'); type(bottleIns[3], '2000'); type(bottleIns[4], '3000');
submitForm(form);
await until(async () => (await db.BottleDeposit.list()).length === 2, 'new deposit saved');
dep = (await db.BottleDeposit.list()).find(d => d.bottlesOut === 12);
report('deposit saved with order, cash+transfer split, no collateral',
  dep.cratesOut === 2 && dep.depositCash === 2000 && dep.depositTransfer === 3000 && dep.collateral === null
  && dep.orderNo != null, JSON.stringify(dep));
report('goods entry saved as usual', (await db.Entry.list()).some(e => e.kind === 'credit' && e.amount === 37000));

// Reports front: bottles owed + deposits held beside money owed.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.querySelector('.sk-reports-front'), 'reports front');
const front = view.querySelector('.sk-reports-front').textContent.replace(/\s+/g, ' ');
report('reports front money/bottles/deposits side by side',
  front.includes('Total owed') && front.includes('₦37,000')
  && front.includes('Bottles owed') && front.includes('16 (4 overdue)')
  && front.includes('Crates owed') && front.includes('4 (2 overdue)')
  && front.includes('Deposits held') && front.includes('₦7,000'), front);
await until(() => view.textContent.includes('Bottles owed'), 'period summary bottles');
report('period summary carries bottles, crates + deposits held',
  view.textContent.includes('Crates owed')
  && view.textContent.includes('Deposits held'));

// History: today shows deposit + return; 10 days ago shows overdue record.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Bottle deposit — Adaeze Obi'), 'history today');
report('history shows deposit out and return today',
  view.textContent.includes('12 bottles out, 2 crates out') && view.textContent.includes('Bottles/crates returned — Adaeze Obi') && view.textContent.includes('2 bottles returned, 1 crates returned'));
const dateIn = view.querySelector('input[type="date"]');
type(dateIn, daysAgo(10));
await until(() => view.textContent.includes('6 bottles out'), 'history old day');
report('history old record flagged overdue',
  view.textContent.includes('Overdue') && view.textContent.includes('4 bottles still out') && view.textContent.includes('2 crates still out'));

console.log(`\nbottle-deposit: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
