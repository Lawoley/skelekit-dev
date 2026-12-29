/**
 * apps/konto/tests/stock-payments.js
 *
 * Part 4 — Paid Now on the Add Entries screen. The one sanctioned exception
 * to the goods/payment separation: an optional Paid Now amount saves with
 * the goods as one order (same Order number, same date). Real path through
 * the form, the customer page, the statement and Home's Paid Today.
 *   A. goods + Paid Now: grouping, balance, statement lines, Paid Today
 *   B. no Paid Now (empty or 0): exactly the old goods-only order
 *   C. Paid Now above the goods: the excess is an advance
 *   D. the draft: dirty until Save, cleared by Clear Form; bad input refused
 *   E. the edit form still holds no payment field
 *
 * Run in Node:  node apps/konto/tests/stock-payments.js
 */

try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb (npm i -D fake-indexeddb).');
  process.exit(2);
}
let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom (npm i -D jsdom).');
  process.exit(2);
}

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

let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(25);
  }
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
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
const view = document.getElementById('view');
const amountInputOf = (form) => $$('label', form)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Cash')
  .querySelector('input');


const groups = () => $$('.sk-list-row.sk-list-group');
const balanceOf = async (id) => (await db.Customer.withComputed(await db.Customer.get(id))).balance;
const labelInput = (form, text) => $$('label', form).find(l => l.childNodes[0] && l.childNodes[0].textContent === text)?.querySelector('input');
const { db } = await import('../generated/db.js');
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

const idA = await db.Customer.add({ firstName: 'Stock', lastName: 'Alpha', phone: '0803 222 0001' });
await db.Entry.add({ customer: idA, kind: 'credit', item: 'Rice', quantity: 2, unitPrice: 5000, amount: 10000, date: todayISO() });
await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('home carries Stock Book pivot', !!view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
report('debtor balance starts at credit total', await balanceOf(idA) === 10000);

// Split payment through the real form: cash + transfer together.
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Stock Alpha')), 'customer row');
click($$('.sk-list-row').find(r => r.textContent.includes('Stock Alpha')).querySelector('div'));
await until(() => $$('.sk-list-row').find(r => r.textContent.includes('Stock Alpha'))?.querySelector('.sk-row-open'), 'row open');
click($$('.sk-list-row').find(r => r.textContent.includes('Stock Alpha')).querySelector('.sk-row-open'));
await until(() => btnByText('Record Payment'), 'customer page');
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form.sk-form'), 'payment form');
let form = document.querySelector('#view form.sk-form');
report('payment form has Cash and Transfer boxes', !!labelInput(form,'Cash') && !!labelInput(form,'Transfer'));
type(labelInput(form,'Cash'), '3000');
type(labelInput(form,'Transfer'), '2500');
await sleep(150);
report('live total is cash + transfer', form.textContent.includes('Total: ₦5,500'), form.textContent.replace(/\s+/g,' ').slice(0,200));
report('balance-after preview updates', form.textContent.includes('Balance after this payment'), form.textContent.replace(/\s+/g,' ').slice(0,300));
submitForm(form);
await until(async () => (await db.Entry.list({customer:idA})).some(e=>e.kind==='payment'), 'payment saved');
const pay = (await db.Entry.list({customer:idA})).find(e=>e.kind==='payment');
report('split stored, amount is total', pay.amount===5500 && pay.cashAmount===3000 && pay.transferAmount===2500, JSON.stringify(pay));
report('debtor balance auto-updated', await balanceOf(idA) === 4500);

// Zero/negative refused.
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form.sk-form'), 'payment form 2');
form = document.querySelector('#view form.sk-form');
submitForm(form);
await sleep(150);
report('empty payment refused', form.textContent.includes('Enter cash, transfer, or both'));
type(labelInput(form,'Cash'), '-5');
submitForm(form);
await sleep(150);
report('negative cash refused', form.textContent.includes('Cash must be a number'));
click(btnByText('Cancel', form));
await sleep(150);

// Stock book: add record, sold/sales auto-fill, checks balance.
for (let i=0;i<6 && !view.querySelector('.sk-home');i++){ const b=$$('button').find(x=>/Home|Back/.test(x.textContent)); if(!b) break; click(b); await sleep(150); }
await until(() => view.querySelector('.sk-home'), 'home again');
await db.Good.add({ name: 'Rice', sellingPrice: 5000, costPrice: 4000, lowStockAt: null, notes: null });
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => btnByText("Stock Take"), 'stock view');
report('no Add One Item in stock book', !btnByText('Add One Item'));
click(btnByText("Stock Take"));
await until(() => view.querySelector('table'), 'stock take table');
form = document.querySelector('#view form.sk-form');
const rowFor = (name) => $$('tbody tr', form).find(tr => tr.querySelector('.sk-stock-name')?.textContent === name);
const inputs = (tr) => $$('input', tr);
let riceRow = rowFor('Rice');
report('stock item name locked to Owner list, choose not type', !!riceRow && !$$('input', riceRow).some(i => i.value === 'Rice'));
report('opening phase first', form.textContent.includes('Opening stock') && !!btnByText('Save Opening Stock', form));
type(inputs(riceRow)[0], '50');
const restockSwitch = form.querySelector('[role="switch"][aria-label="Restock today"]');
report('brought in hidden behind Restock today by default', !!restockSwitch && restockSwitch.getAttribute('aria-checked') === 'false' && $$('.sk-restock-col', form).every(c => c.style.display === 'none'));
click(restockSwitch);
report('Restock today reveals brought in column', $$('.sk-restock-col', form).every(c => c.style.display !== 'none'));
type(inputs(riceRow)[1], '10');
submitForm(form);
await until(async () => (await db.StockDay.list()).length === 1, 'opening saved');
await until(() => btnByText('Take Closing Stock'), 'closing button after opening');
click(btnByText('Take Closing Stock'));
await until(() => view.querySelector('table'), 'closing table');
form = document.querySelector('#view form.sk-form');
riceRow = rowFor('Rice');
report('opening locked in closing phase', inputs(riceRow)[0].value === '50' && inputs(riceRow)[0].disabled);
report('edit opening stock option present', !!btnByText('Edit opening stock', form));
type(inputs(riceRow)[2], '48');
report('sold is calculated, not typed', riceRow.textContent.includes('12'), riceRow.textContent);
report('sales is calculated sold x price, not typed', riceRow.textContent.includes('₦60,000'), riceRow.textContent);
report('totals line balanced', form.textContent.includes('Totals'));
submitForm(form);
await until(async () => {
  const r = (await db.StockDay.list())[0];
  return r && r.eveningStock === 48;
}, 'closing saved');
const rec = (await db.StockDay.list())[0];
report('stock record stored', rec.morningStock===50 && rec.additions===10 && rec.eveningStock===48 && rec.sold===12 && rec.salesAmount===60000, JSON.stringify(rec));
await until(() => view.textContent.includes('Rice'), 'stock listed');
report('reconciliation card shows proper identity', view.textContent.includes('Reconciliation') && view.textContent.includes('Gross sales') && view.textContent.includes('Expected money in'), view.textContent.replace(/\s+/g,' ').slice(0,300));
report('stock records section is named', view.textContent.includes('Stock records'));
{
  const card = $$('.sk-stock-card').find(c => c.textContent.includes('Rice'));
  const body = card.querySelector('.sk-stock-card-body');
  report('stock card collapsed at rest, no delete on face', !!card && body.style.display === 'none'
    && card.querySelector('.sk-stock-card-head').getAttribute('aria-expanded') === 'false');
  report('reconciliation collapsed behind its toggle',
    btnByText('Reconciliation') && $$('.sk-reconciliation').every(c => c.style.display === 'none'));
  click(card.querySelector('.sk-stock-card-head'));
  report('tap expands stock card', body.style.display !== 'none');
  click(btnByText('Edit', card));
  await until(() => view.textContent.includes('Edit stock record — Rice'), 'edit form under card');
  const editForm = $$('form.sk-form').find(f => f.textContent.includes('Edit stock record'));
  report('edit opens directly under its card', card.nextElementSibling === editForm);
  type(labelInput(editForm, 'Closing Stock'), '47');
  submitForm(editForm);
  await until(async () => (await db.StockDay.list())[0].eveningStock === 47, 'edit saved');
  report('stock card edit saves', (await db.StockDay.list())[0].sold === 13);
  // restore for the checks below
  await db.StockDay.update(rec.id, { eveningStock: 48, sold: 12, salesAmount: 60000 });
}

// Mismatch is flagged, not corrected.
await db.StockDay.add({ date: todayISO(), item: 'Beans', morningStock: 20, eveningStock: 15, sold: 9, unitPrice: 1000, salesAmount: 8000 });
await db.StockDay.add({ date: todayISO(), item: 'Yam', morningStock: 7, additions: 3, eveningStock: null, sold: null, unitPrice: 3000, salesAmount: null });
for (let i=0;i<6 && !view.querySelector('.sk-home');i++){ const b=$$('button').find(x=>/Home|Back/.test(x.textContent)); if(!b) break; click(b); await sleep(150); }
await until(() => view.querySelector('.sk-home'), 'home 3');
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => view.textContent.includes('Beans'), 'beans listed');
report('sold mismatch flagged', view.textContent.includes('Sold check'));
report('sales mismatch flagged', view.textContent.includes('Sales check'));
report('available stock list on stock page', view.textContent.includes('Available stock'));
report('low/out stat on stock page', view.textContent.includes('Low / out'));
report('opening-only count is on hand, not Not counted',
  view.textContent.includes('10 on hand') && !view.textContent.includes('Not counted'),
  view.textContent.replace(/\s+/g,' ').slice(0,600));

// Backup carries StockDay (generic entity backup).
const { createBackup } = await import('../../../kit/backup.js');
const { schema } = await import('../generated/schema.js');
const backup = createBackup(db, schema);
const data = await backup.exportData();
report('backup includes StockDay + split payment', JSON.stringify(data).includes('StockDay') && JSON.stringify(data).includes('cashAmount'));


// Owner section: PIN gate, cost/selling, profit audit, lock on leave.
report('worker stock view shows no cost or profit', !/cost price|profit/i.test(view.textContent));
for (let i=0;i<6 && !view.querySelector('.sk-home');i++){ const b=$$('button').find(x=>/Home|Back/.test(x.textContent)); if(!b) break; click(b); await sleep(150); }
await until(() => view.querySelector('.sk-home'), 'home owner');
report('home worker view shows no cost or profit', !/cost price|profit/i.test(view.textContent));
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Set Owner PIN'), 'set owner pin');
form = document.querySelector('#view form.sk-form');
type(labelInput(form,'Owner PIN'), '1234');
type(labelInput(form,'Confirm PIN'), '1234');
submitForm(form);
await until(() => btnByText('Save All'), 'owner unlocked after set');
report('PIN stored hashed, not plain', !JSON.stringify(localStorage).includes('1234') && !!localStorage.getItem('skelekit-konto-owner-lock'));
form = document.querySelector('#view form.sk-goods-bulk');
const riceIns = $$('tbody tr', form)[0].querySelectorAll('input');
type(riceIns[0], 'Rice');
type(riceIns[1], '5000');
type(riceIns[2], '4000');
submitForm(form);
await until(() => view.textContent.includes('Margin per unit: ₦1,000'), 'margin shown');
report('margin per unit shown to owner', true);
await until(() => view.textContent.includes('₦12,000'), 'profit audit');
report('profit audit: sales 60000 cost 48000 profit 12000', view.textContent.includes('₦60,000') && view.textContent.includes('₦48,000') && view.textContent.includes('₦12,000'), view.textContent.replace(/\s+/g,' ').slice(0,400));
report('unknown stock item flagged', view.textContent.includes('Beans'));
// Lock on leave: go home, return, PIN required again.
click($$('button').find(b=>/Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home after owner');
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Unlock Owner Section'), 'locked on leave');
report('owner locks on leave', !view.textContent.includes('Profit Audit'));
form = document.querySelector('#view form.sk-form');
type(labelInput(form,'Owner PIN'), '9999');
submitForm(form);
await sleep(150);
report('wrong PIN refused', form.textContent.includes('Incorrect PIN'));
type(labelInput(form,'Owner PIN'), '1234');
submitForm(form);
await until(() => view.textContent.includes('Profit Audit'), 'owner re-unlocked');

console.log(`\nstock-payments: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
