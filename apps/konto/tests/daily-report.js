/**
 * Daily report by picked date + Entries open on today.
 * Yesterday: credit 20,000 to Ada, walk-in named Iya Tobi 9,500 paid cash,
 * stock Goldberg opening 10 closing 7. Today: payment 5,000 cash from Ada.
 * Entries default today (yesterday hidden until date picked); Reports
 * Daily for yesterday shows entries, stock, debtors at end of yesterday
 * (Ada 20,000 — today's payment does not reduce it), no walk-in/immediate
 * sales sections, and Trace cash for yesterday names Iya Tobi 9,500.
 * Run: node apps/konto/tests/daily-report.js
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
const btnByText = (t, r = document) => [...r.querySelectorAll('button')].find(b => b.textContent.trim() === t);
const btnStarts = (t, r = document) => [...r.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(t));
const { db } = await import('../generated/db.js');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = iso(new Date());
const yesterday = iso(new Date(Date.now() - 86400000));

const ada = await db.Customer.add({ firstName: 'Ada' });
await db.Entry.add({ customer: ada, kind: 'credit', item: 'Goldberg', quantity: 2, unitPrice: 10000, amount: 20000, date: yesterday, orderId: 'y1', orderNo: 1 });
await db.Entry.add({ customer: null, kind: 'sale', item: 'Goldberg', quantity: 1, unitPrice: 9500, amount: 9500, walkInName: 'Iya Tobi', date: yesterday, orderId: 'y2', orderNo: 2 });
await db.Entry.add({ customer: null, kind: 'payment', amount: 9500, cashAmount: 9500, transferAmount: 0, walkInName: 'Iya Tobi', date: yesterday, orderId: 'y2', orderNo: 2 });
await db.Entry.add({ customer: ada, kind: 'payment', amount: 5000, cashAmount: 5000, transferAmount: 0, date: today });
await db.StockDay.add({ date: yesterday, item: 'Goldberg', morningStock: 10, additions: 0, eveningStock: 7, sold: 3, unitPrice: 10000, salesAmount: 30000 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');

// Entries open on today: yesterday's walk-in is not there.
click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => view.textContent.includes('All dates'), 'entries');
let text = view.textContent.replace(/\s+/g, ' ');
report('entries default today, yesterday hidden', !text.includes('Iya Tobi') && text.includes('Ada'), text.slice(0, 400));
const dateInput = view.querySelector('input[aria-label="Entries date"]');
report('entries date picker defaults today', dateInput && dateInput.value === today, dateInput && dateInput.value);
dateInput.value = yesterday;
dateInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
await until(() => view.textContent.includes('Iya Tobi'), 'yesterday entries');
text = view.textContent.replace(/\s+/g, ' ');
report('picking yesterday shows its entries with walk-in name', text.includes('Iya Tobi') && text.includes('9,500'), text.slice(0, 400));

// Reports Daily for yesterday.
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home again');
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Records —'), 'records');
const repDate = view.querySelector('input[aria-label="Date"]');
repDate.value = yesterday;
repDate.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
await until(() => view.textContent.includes('Net sales: ₦30,000'), 'daily sections yesterday');
text = view.textContent.replace(/\s+/g, ' ');
report('daily summary sales one figure, no walk-in/immediate sections',
  text.includes('Net sales: ₦30,000') && !text.includes('Walk-in sales:') && !text.includes('Immediate sales'), text.slice(0, 600));
report('daily entries for yesterday named', text.includes('Entries —') && text.includes('Iya Tobi') && text.includes('Ada'));
{
  const blocks = $$('.balance-card--history', view);
  const iya = blocks.filter(b => b.textContent.includes('Iya Tobi'));
  const adaBlock = blocks.find(b => b.textContent.includes('Ada'));
  report('records: one order card, payment inside, settled',
    iya.length === 1 && iya[0].textContent.includes('Paid') && iya[0].textContent.includes('Settled')
    && !text.includes('Payment — Iya Tobi'), blocks.map(b => b.textContent.replace(/\s+/g, ' ')).join(' | '));
  report('records: paid green, due red',
    !!iya[0].querySelector('.sk-figure-row--positive')
    && !!adaBlock.querySelector('.sk-figure-row--negative')
    && adaBlock.textContent.includes('Payment due'));
}
report('daily stock for yesterday', text.includes('Stock —') && text.includes('Goldberg') && text.includes('Opening 10') && text.includes('Closing 7'));
report('debtors at end of yesterday ignore today payment',
  text.includes('Debtors at end of') && text.includes('Ada: ₦20,000') && text.includes('Total owed: ₦20,000'), text.slice(text.indexOf('Debtors'), text.indexOf('Debtors') + 200));

// History yesterday: same one-card rule, order neutral, paid green.
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home for history');
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Records —'), 'records');
{
  const histDate = view.querySelector('input[aria-label="Date"]');
  histDate.value = yesterday;
  histDate.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await until(() => view.textContent.includes('Iya Tobi'), 'records yesterday');
  const cards = $$('.balance-card--history', view);
  const iya = cards.filter(c => c.textContent.includes('Iya Tobi'));
  const adaCard = cards.find(c => c.textContent.includes('Ada'));
  report('records: one order card, payment inside, no separate payment card',
    iya.length === 1 && iya[0].textContent.includes('Paid') && iya[0].textContent.includes('Settled')
    && !cards.some(c => c.textContent.includes('Payment — Iya Tobi')),
    cards.map(c => c.textContent.replace(/\s+/g, ' ')).join(' | '));
  report('records: order neutral, paid green, due red',
    iya[0].classList.contains('balance-card--neutral')
    && !!iya[0].querySelector('.sk-figure-row--positive')
    && !!adaCard.querySelector('.sk-figure-row--negative'));
}
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home again for reports');
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Records —'), 'records again');
{
  const d = view.querySelector('input[aria-label="Date"]');
  d.value = yesterday;
  d.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await until(() => view.textContent.includes('Iya Tobi') && view.textContent.includes('Trace cash'), 'daily yesterday again');
}

// Trace yesterday's cash from the daily report.
click(btnStarts('Trace cash', view));
await until(() => view.textContent.includes('Payments counted'), 'yesterday cash trace');
text = view.textContent.replace(/\s+/g, ' ');
report('yesterday cash trace names walk-in and headline',
  text.includes('Iya Tobi') && text.includes('9,500') && text.includes('Cash that day'), text.slice(0, 500));
click(btnByText('← Records', view));
await until(() => view.textContent.includes('Records —'), 'back to records');
report('trace back returns to same daily report date',
  view.querySelector('input[aria-label="Date"]').value === yesterday);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
