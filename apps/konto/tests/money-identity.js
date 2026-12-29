/**
 * Money accuracy: one register identity, every figure checked.
 * Today: credit goods gross 40,000 discount 2,000 net 38,000, delivery
 * 3,000, paid now 10,000 cash + 5,000 transfer. Walk-in goods gross
 * 10,000 discount 500 net 9,500, delivery 1,000, paid 6,000 cash +
 * 4,500 transfer. Legacy payment 2,000 (cash). Deposit 4,500 cash +
 * 1,000 transfer, refund 1,500 cash. Expenses 2,500 cash + 1,000
 * transfer. Evening count gross 55,000 reveals 5,000 unrecorded sales.
 * Identity: gross 55,000 − discount 2,500 = net 52,500 = net credit
 * 38,000 + immediate 14,500. Payments 27,500 (cash 18,000, transfer
 * 9,500). Expected money in = unrecorded 5,000 + payments 27,500 +
 * deposits 5,500 − refunds 1,500 − expenses 3,500 = 33,000.
 * Net cash 18,500, net transfer 9,500, register 28,000; expected =
 * unrecorded + register. Balance owed 41,000 − 17,000 = 24,000.
 * Entries summary: net credit, no walk-in cell, colour flags.
 * Search traces the whole order by customer and by item.
 * Run: node apps/konto/tests/money-identity.js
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
const { db } = await import('../generated/db.js');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = iso(new Date());

const custId = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi' });
const ord1 = 'ord-test-1', ord2 = 'ord-test-2';
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Heineken crate', quantity: 2,
  amount: 38000, grossAmount: 40000, discountAmount: 2000, date: today, orderId: ord1, orderNo: 1 });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Delivery charge', quantity: 1,
  amount: 3000, deliveryAmount: 3000, date: today, orderId: ord1, orderNo: 1 });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 15000,
  cashAmount: 10000, transferAmount: 5000, date: today, orderId: ord1, orderNo: 1 });
await db.Entry.add({ customer: null, kind: 'sale', item: 'Trophy crate', quantity: 1,
  amount: 9500, grossAmount: 10000, discountAmount: 500, date: today, orderId: ord2, orderNo: 1 });
await db.Entry.add({ customer: null, kind: 'sale', item: 'Delivery charge', quantity: 1,
  amount: 1000, deliveryAmount: 1000, date: today, orderId: ord2, orderNo: 1 });
await db.Entry.add({ customer: null, kind: 'payment', amount: 10500,
  cashAmount: 6000, transferAmount: 4500, date: today, orderId: ord2, orderNo: 1 });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 2000, date: today });
await db.BottleDeposit.add({ customer: custId, date: today, bottlesOut: 6, bottlesReturned: 2,
  depositCash: 4500, depositTransfer: 1000, refundCash: 0, refundTransfer: 0,
  returnLog: JSON.stringify([{ date: today, bottles: 2, crates: 0, cash: 1500, transfer: 0 }]) });
await db.Expense.add({ date: today, category: 'Fuel', amount: 2500, cashAmount: 2500, transferAmount: 0 });
await db.Expense.add({ date: today, category: 'Lunch', amount: 1000, cashAmount: 0, transferAmount: 1000 });
await db.StockDay.add({ date: today, item: 'Heineken crate', morningStock: 10, additions: 0,
  eveningStock: 8, sold: 2, unitPrice: 20000, salesAmount: 40000 });
await db.StockDay.add({ date: today, item: 'Trophy crate', morningStock: 5, additions: 0,
  eveningStock: 3, sold: 2, unitPrice: 7500, salesAmount: 15000 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
const stat = (label) => {
  const cell = $$('.sk-home-stat', view).find(c =>
    c.querySelector('.sk-home-stat__label')?.textContent === label);
  return cell ? cell.textContent.replace(/\s+/g, ' ') : '';
};
report('home Sales/Credit/Paid exact', stat('Sales Today').includes('52,500')
  && stat('Credit Today').includes('38,000') && stat('Paid Today').includes('27,500'),
  [stat('Sales Today'), stat('Credit Today'), stat('Paid Today')].join(' / '));
report('home Cash/Transfer exact with register net',
  stat('Cash Today').includes('18,000') && stat('Cash Today').includes('register net ₦18,500')
  && stat('Transfer Today').includes('9,500'),
  stat('Cash Today') + ' / ' + stat('Transfer Today'));
report('outstanding 24,000', document.body.textContent.replace(/[^0-9]/g, '').includes('24000'));
const creditCell = $$('.sk-home-stat', view).find(c =>
  c.querySelector('.sk-home-stat__label')?.textContent === 'Credit Today');
const paidCell = $$('.sk-home-stat', view).find(c =>
  c.querySelector('.sk-home-stat__label')?.textContent === 'Paid Today');
report('colour flags: credit red, paid green',
  creditCell.className.includes('sk-home-stat--negative')
  && paidCell.className.includes('sk-home-stat--positive'),
  creditCell.className + ' | ' + paidCell.className);

// Entries: summary, name hierarchy, search trace.
click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => view.textContent.includes('net credit'), 'entries');
let text = view.textContent.replace(/\s+/g, ' ');
report('summary net credit, no walk-in cell, exact figures',
  text.includes('38,000 net credit') && !text.includes('walk-in sales')
  && text.includes('50,000 gross') && text.includes('−₦2,500 discount')
  && text.includes('4,000 delivery') && text.includes('27,500 payments')
  && text.includes('18,000 cash') && text.includes('9,500 transfer'), text.slice(0, 500));
report('customer name distinct on card',
  $$('.sk-entry-customer', view).some(n => n.textContent === 'Adaeze Obi'));
const search = view.querySelector('.sk-list-search');
report('entries search exists', !!search);
search.value = 'trophy';
search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
await until(() => view.textContent.includes('Walk-in sale') && !view.textContent.includes('Adaeze Obi'), 'search filters');
text = view.textContent.replace(/\s+/g, ' ');
report('search by item traces whole walk-in order',
  text.includes('Walk-in sale') && text.includes('10,500') && text.includes('Settled'), text.slice(0, 500));
search.value = 'adaeze';
search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
await until(() => view.textContent.includes('Adaeze Obi'), 'search customer');
text = view.textContent.replace(/\s+/g, ' ');
report('search by customer traces whole order with due',
  text.includes('Payment due') && text.includes('26,000'), text.slice(0, 500));

// Read-only view: tap card reads, Edit is separate.
const card = $$('.sk-list-group', view).find(c => c.textContent.includes('Adaeze Obi'));
click(card.querySelector('.sk-order-totals'));
await until(() => view.textContent.includes('Edit Order') && view.textContent.includes('Goods'), 'read-only view');
text = view.textContent.replace(/\s+/g, ' ');
report('read-only view figures, no form',
  text.includes('Adaeze Obi') && text.includes('Net total: ₦38,000')
  && text.includes('Payment due: ₦26,000') && !view.querySelector('form'), text.slice(0, 500));
click($$('button', view).find(b => b.textContent.trim() === '← Back'));
await until(() => view.textContent.includes('net credit'), 'back to entries');
click($$('button', view).find(b => b.textContent.trim() === '← Home'));
await until(() => view.querySelector('.sk-home'), 'home from entries');

// Reports reconciliation: every figure.
click(view.querySelector('.sk-home-pivot[data-view-target="reports"]'));
await until(() => view.textContent.includes('Expected money in'), 'reports');
text = view.textContent.replace(/\s+/g, ' ');
for (const [name, needle] of [
  ['gross sales', 'Gross sales: ₦55,000'],
  ['discounts', 'Discounts given: −₦2,500'],
  ['net sales', 'Net sales: ₦52,500'],
  ['net credit', 'Net credit given: ₦38,000'],
  ['delivery', 'Delivery charges: ₦4,000'],
  ['walk-in', 'Walk-in sales: ₦9,500'],
  ['immediate', 'Immediate sales: ₦14,500'],
  ['payments cash', 'Payments, cash: ₦18,000'],
  ['payments transfer', 'Payments, transfer: ₦9,500'],
  ['payments total', 'Payments received: ₦27,500'],
  ['deposits', 'Deposits taken: ₦5,500'],
  ['refunds negative', 'Refunds paid: −₦1,500'],
  ['net cash', 'Net cash: ₦18,500'],
  ['net transfer', 'Net transfer: ₦9,500'],
  ['expenses', 'Expenses paid out: −₦3,500'],
  ['expected', 'Expected money in: ₦33,000'],
]) report('reports ' + name, text.includes(needle), needle + ' || ' + text.slice(0, 900));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
