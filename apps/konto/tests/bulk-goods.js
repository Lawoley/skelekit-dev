/**
 * Bulk goods + bulk stock + profit range + wording.
 * 30+ goods cannot go one by one: paste catalogue, one-screen stock table,
 * worker selling prices visible, owner cost separate, credit wording only
 * where credit is meant, profit audit range today/week/month/custom.
 * Run: node apps/konto/tests/bulk-goods.js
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
const labelInput = (form, text) => $$('label', form).find(l => l.childNodes[0] && l.childNodes[0].textContent === text)?.querySelector('input');
const { db } = await import('../generated/db.js');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = iso(new Date());
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };

// Old stock: Rice sold 10 two months ago (outside month), for range checks.
await db.Customer.add({ firstName: 'Bulk', lastName: 'Tester', phone: '0803 000 0000' });
await db.StockDay.add({ date: daysAgo(60), item: 'Rice', morningStock: 20, additions: 0, eveningStock: 10, sold: 10, unitPrice: 5000, salesAmount: 50000 });
await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
report('Add Entries subscript does not say credit', !view.textContent.includes('Goods out on credit') && view.textContent.includes('Goods out to a customer'));
report('no Goods entry on home; goods live in Owner', !view.querySelector('.sk-home-pivot[data-view-target="goods"]'));

// Paste 35 goods at once, in Owner behind the PIN.
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Set Owner PIN'), 'set pin first');
let pinForm = document.querySelector('#view form.sk-form');
type(labelInput(pinForm, 'Owner PIN'), '1234');
type(labelInput(pinForm, 'Confirm PIN'), '1234');
submitForm(pinForm);
await until(() => btnByText('Add Good'), 'owner goods management');
const lines = ['Rice, 5000', 'Beans, 4200'];
for (let i = 3; i <= 35; i++) lines.push('Good ' + i + ', ' + (1000 + i));
const area = view.querySelector('textarea');
type(area, lines.join('\n'));
click(btnByText('Add these goods'));
await until(async () => (await db.Good.list()).length === 35, '35 goods pasted');
report('35 goods pasted in one go', true);
await until(() => view.textContent.includes('Selling price: ₦5,000'), 'goods listed');
report('owner sees selling prices', view.textContent.includes('Rice') && view.textContent.includes('₦4,200'));

// Bulk stock table: all goods one screen, fill two rows, paste a third.
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home 2');
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => btnByText('Bulk Stock Entry'), 'stock view');
click(btnByText('Bulk Stock Entry'));
await until(() => view.querySelector('table'), 'bulk table');
let form = document.querySelector('#view form.sk-form');
let rows = $$('tbody tr', form);
report('bulk table has every good on one screen', rows.length >= 35, rows.length + ' rows');
const rowFor = (name) => $$('tbody tr', form).find(tr => tr.querySelector('input').value === name);
const inputs = (tr) => $$('input', tr); // item, morning, brought in, evening (price is read-only from Goods)
let rice = rowFor('Rice');
report('selling price fetched read-only from goods list, no price column', rice.textContent.includes('₦5,000 each') && inputs(rice).length === 4 && !form.textContent.includes('Price'));
report('additions labelled Brought in', form.textContent.includes('Brought in') && !form.textContent.includes('Additions'));
report('morning carried from last evening count', inputs(rice)[1].value === '10', inputs(rice)[1].value);
type(inputs(rice)[1], '50'); type(inputs(rice)[2], '10'); type(inputs(rice)[3], '48');
report('sold/sales auto in table', rice.textContent.includes('12') && rice.textContent.includes('₦60,000'), rice.textContent);
let beans = rowFor('Beans');
type(inputs(beans)[1], '30'); type(inputs(beans)[3], '25');
const stockArea = form.querySelector('textarea');
type(stockArea, 'Good 3, 20, 5, 20, 1003');
click(btnByText('Fill table', form));
await sleep(100);
report('paste fills table row', inputs(rowFor('Good 3'))[1].value === '20' && rowFor('Good 3').textContent.includes('5'));
report('totals line live', form.textContent.includes('Totals'));
submitForm(form);
await until(async () => (await db.StockDay.list({ date: today })).length === 3, 'bulk saved');
const saved = await db.StockDay.list({ date: today });
const riceRec = saved.find(r => r.item === 'Rice');
report('bulk rows saved with auto sold/sales', riceRec.sold === 12 && riceRec.salesAmount === 60000, JSON.stringify(riceRec));
report('untouched catalogue rows skipped', saved.length === 3);

// Evening above morning+additions refused in bulk.
await until(() => btnByText('Bulk Stock Entry'), 'stock again');
click(btnByText('Bulk Stock Entry'));
await until(() => view.querySelector('table'), 'bulk table 2');
form = document.querySelector('#view form.sk-form');
rice = rowFor('Rice');
type(inputs(rice)[3], '999');
submitForm(form);
await sleep(150);
report('bulk evening>morning refused', form.textContent.includes('evening is more than morning'));
click(btnByText('Cancel', form));
await sleep(100);

// Owner: set cost for Rice, profit range checks.
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home 3');
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Unlock Owner Section'), 'unlock pin');
form = document.querySelector('#view form.sk-form');
type(labelInput(form, 'Owner PIN'), '1234');
submitForm(form);
await until(() => view.textContent.includes('Profit Audit'), 'owner unlocked');
report('global low-stock level settable in Owner', view.textContent.includes('Low-stock warning') && view.textContent.includes('Warn me at or below'));
report('range buttons present', ['Today', 'Week', 'Month', 'Custom', 'All'].every(t => btnByText(t)));
report('goods with no cost flagged, profit not counted', view.textContent.includes('no cost price set yet'));
click(btnByText('Today'));
await until(() => view.textContent.includes('Profit Audit — Today'), 'today range');
report('today sales exclude old stock', view.textContent.includes('₦86,015'), view.textContent.replace(/\s+/g, ' ').slice(0, 400));
click(btnByText('Week'));
await until(() => view.textContent.includes('Profit Audit — This week'), 'week range');
report('week range includes today, excludes old', view.textContent.includes('₦86,015'));
click(btnByText('Month'));
await until(() => view.textContent.includes('Profit Audit — This month'), 'month range');
report('month range includes today, excludes old', view.textContent.includes('₦86,015'));
click(btnByText('All'));
await until(() => view.textContent.includes('Profit Audit — All time'), 'all range');
report('all-time sales include old stock', view.textContent.includes('₦136,015'));
click(btnByText('Custom'));
await until(() => btnByText('Apply Dates'), 'custom dates');
const dateInputs = $$('input[type="date"]', view);
type(dateInputs[0], daysAgo(61)); type(dateInputs[1], daysAgo(59));
click(btnByText('Apply Dates'));
await sleep(200);
report('custom range shows only old sale', view.textContent.includes('₦50,000') && !view.textContent.includes('₦136,015'), view.textContent.replace(/\s+/g, ' ').slice(0, 300));


// Siblings: customers paste, payments paste, reports/history custom, goods autofill.
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home siblings');
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => btnByText('Add Customer'), 'customers view');
type(view.querySelector('textarea'), 'Adaeze Obi, 0803 123 4567\nMusa Bello, 0705 987 6543\nBulk Tester, 0803 000 0000');
click(btnByText('Add these customers'));
await until(async () => (await db.Customer.list()).length === 3, 'customers pasted');
report('customers pasted, dupe skipped', true);
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home pay');
click(view.querySelector('.sk-home-pivot[data-view-target="recordPayment"]'));
await until(() => view.querySelector('textarea'), 'payment view');
type(view.querySelector('textarea'), 'Adaeze Obi, 5000, 0\nNobody Here, 100, 0');
click(btnByText('Record these payments'));
await until(async () => (await db.Entry.list()).some(e => e.kind === 'payment' && e.amount === 5000), 'payment pasted');
await sleep(100);
report('payments pasted, unmatched reported', view.textContent.includes('Not recorded'));
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home reports');
click(view.querySelector('.sk-home-pivot[data-view-target="reports"]'));
await until(() => view.textContent.includes('Credit given'), 'reports wording');
report('reports says Credit given, not Goods out', !view.textContent.includes('Goods out'));
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home entries');
click(view.querySelector('.sk-home-pivot[data-view-target="addEntries"]'));
await until(() => view.querySelector('.sk-batch-row input'), 'add entries');
await sleep(200);
const itemIn = view.querySelector('.sk-batch-row input');
type(itemIn, 'Rice');
await sleep(100);
const priceIn = $$('.sk-batch-row input', view)[2];
report('add entries price autofills from goods', priceIn.value === '5000', priceIn.value);

console.log(`\nbulk-goods: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
