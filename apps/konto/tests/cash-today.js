/**
 * Cash Today correspondence: Home Cash/Transfer Today are exactly the
 * cash/transfer on today's payment entries (legacy no-split payments
 * count as cash, as the edit forms have always treated them). Entries
 * summary covers all dates shown, so it states cash today beside
 * cash shown. Bottle deposits and expenses are not entries: they stay
 * out of the headline and appear as register net underneath.
 * Seed: today payment 8,000 (5,000 cash / 3,000 transfer), today legacy
 * payment 2,000 no split, yesterday payment 7,000 cash, today deposit
 * 4,000 cash, today expense 2,000 (1,500 cash / 500 transfer).
 * Cash Today 7,000, Transfer Today 3,000, Paid Today 10,000.
 * Register net cash 7,000 + 4,000 - 1,500 = 9,500; transfer 2,500.
 * Entries: cash today 7,000, cash shown 16,700 (incl. tomorrow-dated 2,700).
 * Run: node apps/konto/tests/cash-today.js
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
const view = document.getElementById('view');
const btnByText = (t, r=document) => [...r.querySelectorAll('button')].find(b => b.textContent.trim() === t);
const { db } = await import('../generated/db.js');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = iso(new Date());
const yesterday = iso(new Date(Date.now() - 86400000));
const tomorrow = iso(new Date(Date.now() + 86400000));

const custId = await db.Customer.add({ firstName: 'Cash', lastName: 'Buyer' });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 8000, cashAmount: 5000, transferAmount: 3000, date: today });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 2000, date: today });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 7000, cashAmount: 7000, transferAmount: 0, date: yesterday });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 2700, cashAmount: 2700, transferAmount: 0, date: tomorrow });
await db.BottleDeposit.add({ customer: custId, date: today, bottlesOut: 4, bottlesReturned: 0,
  depositCash: 4000, depositTransfer: 0 });
await db.Expense.add({ date: today, category: 'Fuel', amount: 2000, cashAmount: 1500, transferAmount: 500 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
const stat = (label) => {
  const cell = $$('.sk-home-stat', view).find(c =>
    c.querySelector('.sk-home-stat__label')?.textContent === label);
  return cell ? cell.textContent.replace(/\s+/g, ' ') : '';
};
report('Paid Today is today payments only', stat('Paid Today').includes('10,000'), stat('Paid Today'));
report('Cash Today = cash on today payment entries, legacy as cash',
  stat('Cash Today').includes('7,000'), stat('Cash Today'));
report('Transfer Today = transfer on today payment entries',
  stat('Transfer Today').includes('3,000'), stat('Transfer Today'));
report('register net cash under Cash Today (deposits - expenses)',
  stat('Cash Today').includes('register net') && stat('Cash Today').includes('9,500'), stat('Cash Today'));
report('register net transfer under Transfer Today',
  stat('Transfer Today').includes('register net') && stat('Transfer Today').includes('2,500'), stat('Transfer Today'));

const cashCell = $$('.sk-home-stat', view).find(c =>
  c.querySelector('.sk-home-stat__label')?.textContent === 'Cash Today');
report('Cash Today is a real tappable button offering trace', cashCell.tagName === 'BUTTON' && stat('Cash Today').includes('tap to trace'), cashCell.tagName);
click(cashCell);
await until(() => view.textContent.includes('Not counted in Cash Today'), 'cash trace');
const trace = view.textContent.replace(/\s+/g, ' ');
report('trace lists counted payments and headline',
  trace.includes('Cash Buyer') && trace.includes('7,000'), trace.slice(0, 500));
report('trace names tomorrow-dated cash as not counted',
  trace.includes('dated the day after') && trace.includes('2,700'), trace.slice(0, 800));
report('trace register net reconciles', trace.includes('Register net, cash') && trace.includes('9,500'), trace.slice(0, 800));
dom.window.history.back();
await until(() => view.querySelector('.sk-home'), 'home after trace back');

click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => view.textContent.includes('All dates'), 'entries date filter');
const text = view.textContent.replace(/\s+/g, ' ');
report('entries open on today only: tomorrow cash not shown, cash is today figure',
  text.includes('7,000 cash') && !text.includes('16,700'), text.slice(0, 600));
click(btnByText('All dates', view));
await until(() => view.textContent.includes('cash shown'), 'entries all dates');
const allText = view.textContent.replace(/\s+/g, ' ');
report('all dates summary states cash today beside cash shown',
  allText.includes('7,000 cash today') && allText.includes('16,700 cash shown')
  && allText.includes('3,000 transfer today') && allText.includes('3,000 transfer shown'), allText.slice(0, 600));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
