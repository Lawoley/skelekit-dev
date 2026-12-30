/**
 * Sales identity: recorded entries are the live net floor, the evening
 * count raises it with walk-ins, a low count flags variance.
 * Run: node apps/konto/tests/sales-identity.js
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
const today = iso(new Date());

async function goHome() {
  for (let i = 0; i < 6 && !view.querySelector('.sk-home'); i++) {
    const b = $$('button').find(x => ['← Home', '← Back', '← Customers', '← Entries', '← Records', '← Debtors'].includes(x.textContent.trim()));
    if (!b) break;
    click(b);
    await sleep(250);
  }
  await until(() => view.querySelector('.sk-home'), 'home');
}
const stat = (label) => $$('.sk-home-stat', view)
  .find(x => x.querySelector('.sk-home-stat__label').textContent === label)
  ?.querySelector('.sk-home-stat__value').textContent;

// Morning stock only, no evening count yet. Entry: 2 Goldberg gross 19,400,
// discount 400/unit = 800, net 18,600. Delivery 1,000 separate. Paid now 5,000.
const custId = await db.Customer.add({ firstName: 'Ejatonsoro' });
await db.Good.add({ name: 'Goldberg', costPrice: 8000, sellingPrice: 9700, lowStockAt: 2 });
const stockId = await db.StockDay.add({ date: today, item: 'Goldberg', morningStock: 10, additions: 0, eveningStock: null, sold: null, unitPrice: 9700, salesAmount: 0 });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Goldberg', quantity: 2, unitPrice: 9700, grossAmount: 19400, discountPerUnit: 400, discountAmount: 800, amount: 18600, date: today, orderId: 'o1' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Delivery charge', quantity: 1, unitPrice: 1000, grossAmount: 1000, discountAmount: 0, deliveryAmount: 1000, amount: 1000, date: today, orderId: 'o1' });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 5000, cashAmount: 5000, transferAmount: 0, date: today, orderId: 'o1' });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
report('Sales Today live net after discount, no evening count needed',
  stat('Sales Today') === '₦18,600', stat('Sales Today'));
report('Credit Today recorded goods net, delivery excluded',
  stat('Credit Today') === '₦18,600', stat('Credit Today'));
report('Paid Today does not reduce sales', stat('Paid Today') === '₦5,000');

click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => view.querySelector('table.sk-stock-table'), 'stock view');
report('stock table gross first, discounts, then net at bottom',
  view.textContent.includes('Gross sales') && view.textContent.includes('₦19,400')
  && view.textContent.includes('Discounts') && view.textContent.includes('₦800')
  && view.textContent.includes('Net sales') && view.textContent.includes('₦18,600'),
  view.textContent.replace(/\s+/g, ' ').slice(0, 300));

await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Expected money in'), 'reports');
let rep = view.textContent.replace(/\s+/g, ' ');
report('reconciliation gross 19,400 - discount 800 = net 18,600',
  rep.includes('Gross sales') && rep.includes('₦19,400')
  && rep.includes('Discounts') && rep.includes('₦800')
  && rep.includes('Net sales') && rep.includes('₦18,600')
  && !rep.includes('Stock below entries'), rep.slice(0, 700));

// Evening count 7: counted sold 3 (one walk-in), gross 29,100, net 28,300.
await db.StockDay.update(stockId, { eveningStock: 7, sold: 3, salesAmount: 29100 });
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => view.querySelector('table.sk-stock-table'), 'stock again');
await goHome();
report('evening count raises Sales Today with walk-in, no double count',
  stat('Sales Today') === '₦28,300', stat('Sales Today'));

// Evening count 9: counted sold 1, net 8,900 below recorded 18,600.
await db.StockDay.update(stockId, { eveningStock: 9, sold: 1, salesAmount: 9700 });
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => view.querySelector('table.sk-stock-table'), 'stock variance');
await goHome();
report('low evening count never erases recorded sales',
  stat('Sales Today') === '₦18,600', stat('Sales Today'));
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Expected money in'), 'reports variance');
rep = view.textContent.replace(/\s+/g, ' ');
report('counted shortfall flagged openly, gross/discount/net still reconcile',
  rep.includes('Stock below entries') && rep.includes('₦9,700')
  && rep.includes('Gross sales') && rep.includes('₦19,400') && rep.includes('Net sales'),
  rep.slice(0, 700));

console.log(`\nsales-identity: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
