/**
 * Delivery charge toggle + expenses + customer timeline + owner stock KPI
 * + Home labels (Sales Today / Credit Today, Advances Today last).
 * Figures: stock sold 2 Heineken (gross 40,000). Order: 2 Heineken on
 * credit 40,000 + delivery charge 3,000, Paid Now 10,000 cash.
 * Expense: Fuel 2,500 cash. Expected money in = immediate 0 + payments
 * 10,000 + deposits 0 - refunds 0 - expenses 2,500 = 7,500.
 * Owner: COGS 30,000, profit after discounts 10,000, + delivery 3,000
 * - expenses 2,500 = profit after expenses 10,500. Stock on hand 8:
 * value at cost 120,000, at selling 160,000, profit on shelf 40,000.
 * Run: node apps/konto/tests/delivery-expenses.js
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

const custId = await db.Customer.add({ firstName: 'Martins', lastName: 'Buyer' });
await db.Good.add({ name: 'Heineken crate', costPrice: 15000, sellingPrice: 20000, lowStockAt: 2 });
await db.StockDay.add({ date: today, item: 'Heineken crate', morningStock: 10, additions: 0, eveningStock: 8, sold: 2, unitPrice: 20000, salesAmount: 40000 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');

// Home labels and order: Sales Today first, Advances Today last.
const labels = $$('.sk-home-stat__label', view).map(l => l.textContent);
report('home stats Sales/Credit/Paid/Cash/Transfer, Advances Today last',
  labels.join('|') === 'Sales Today|Credit Today|Paid Today|Cash Today|Transfer Today|Advances Today',
  labels.join('|'));
report('home sections are Entries/Customers/Stock/Records/Owner', $$('.sk-home-pivot', view).map(p=>p.textContent).join(' ').includes('Records'));

// Add Entries with delivery toggle on.
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Martins Buyer')), 'customers');
const row = $$('.sk-list-row').find(r => r.textContent.includes('Martins Buyer'));
click(row.querySelector('div'));
await until(() => row.querySelector('.sk-row-open'), 'row open');
click(row.querySelector('.sk-row-open'));
await until(() => btnByText('Add Entries'), 'customer detail');
click(btnByText('Add Entries'));
await until(() => view.querySelector('form.sk-form'), 'add entries');
let form = view.querySelector('form.sk-form');
const batchIns = $$('.sk-batch-row input', form);
type(batchIns[0], 'Heineken crate'); type(batchIns[1], '2'); type(batchIns[2], '20000');
const deliveryToggle = form.querySelector('[role="switch"][aria-label="Delivery charge"]');
report('delivery toggle exists, section hidden while off',
  !!deliveryToggle && form.querySelector('.sk-delivery-entry').style.display === 'none');
click(deliveryToggle);
const deliveryInput = form.querySelector('.sk-delivery-entry input');
type(deliveryInput, '3000');
const paidCash = $$('label', form).find(l => l.childNodes[0].textContent === 'Paid Now Cash').querySelector('input');
type(paidCash, '10000');
report('summary goods, delivery, order total separate',
  form.textContent.includes('Total for goods: ₦40,000')
  && form.textContent.includes('Delivery charge: ₦3,000')
  && form.textContent.includes('Order total: ₦43,000') && form.textContent.includes('Payment due: ₦33,000'),
  form.textContent.replace(/\s+/g, ' ').slice(0, 500));
submitForm(form);
await until(async () => (await db.Entry.list()).length === 3, 'order saved');
const entries = await db.Entry.list();
const deliveryLine = entries.find(e => Number(e.deliveryAmount) > 0);
report('delivery saves as own credit line on the order',
  !!deliveryLine && deliveryLine.item === 'Delivery charge' && deliveryLine.amount === 3000
  && entries.every(e => e.orderId === deliveryLine.orderId),
  JSON.stringify(entries));
const cust = await db.Customer.get(custId);
report('customer owes goods + delivery - paid (43,000 - 10,000)',
  (await db.Customer.withComputed(cust)).balance === 33000);

// Order card + timeline on customer page.
await until(() => view.textContent.includes('Delivery charge: ₦3,000'), 'order card delivery');
report('order card goods, delivery, order total',
  view.textContent.includes('Total for goods: ₦40,000')
  && view.textContent.includes('Order total: ₦43,000'));
report('timeline shows lines with balance after each',
  view.textContent.includes('Timeline')
  && view.textContent.includes('Owing ₦33,000')
  && view.textContent.includes('Balance ₦33,000 owing'));

// Record an expense: Fuel 2,500 cash, picked from chips.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => btnByText('Expenses'), 'entries expenses');
click(btnByText('Expenses'));
await until(() => btnByText('Save Expense'), 'expenses form');
form = view.querySelector('form.sk-expense-entry');
click(btnByText('Fuel', form));
const expLabels = $$('label', form);
type(expLabels.find(l => l.childNodes[0].textContent === 'Amount').querySelector('input'), '2500');
submitForm(form);
await until(async () => (await db.Expense.list()).length === 1, 'expense saved');
const expense = (await db.Expense.list())[0];
report('expense saved category, amount, cash split',
  expense.category === 'Fuel' && expense.amount === 2500
  && expense.cashAmount === 2500 && expense.transferAmount === 0,
  JSON.stringify(expense));
await until(() => view.textContent.includes('Expenses today'), 'expenses totals');
report('expenses page totals and recorded list',
  view.textContent.includes('₦2,500') && view.textContent.includes('Recorded expenses'));

// Reports reconciliation: delivery separate, expenses out, expected 7,500.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Net sales'), 'reports reconciliation');
const rep = view.textContent.replace(/\s+/g, ' ');
report('reports delivery charges and expenses by category',
  rep.includes('Delivery charges') && rep.includes('₦3,000')
  && rep.includes('Expense — Fuel') && rep.includes('Expenses'), rep.slice(0, 900));
report('reports net cash 7,500 after expenses, no expected money in',
  rep.includes('Net cash') && rep.includes('₦7,500')
  && !rep.includes('Expected money in'), rep.slice(0, 900));
report('reports net credit excludes delivery (goods 40,000)',
  rep.includes('Credit') && rep.includes('₦40,000'));

// History carries the expense row.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Expense — Fuel'), 'records expense');
report('records expense row and expenses total',
  view.textContent.includes('Expense — Fuel') && view.textContent.includes('Expenses'));

// Settle the balance: timeline must keep history and read Settled.
await db.Entry.add({ customer: custId, kind: 'payment', amount: 33000, cashAmount: 33000, transferAmount: 0, date: today });
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Martins Buyer')), 'customers again');
const row2 = $$('.sk-list-row').find(r => r.textContent.includes('Martins Buyer'));
click(row2.querySelector('div'));
await until(() => row2.querySelector('.sk-row-open'), 'row open again');
click(row2.querySelector('.sk-row-open'));
await until(() => view.textContent.includes('Timeline'), 'timeline settled');
report('settled customer keeps full timeline with settled date',
  view.textContent.includes('Settled ')
  && view.textContent.includes('Delivery charge')
  && view.textContent.includes('Balance Settled'));

// Owner: stock value KPI and profit after expenses.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Set Owner PIN'), 'set pin');
form = view.querySelector('form.sk-form');
const pinIns = $$('input', form);
type(pinIns[0], '1234'); type(pinIns[1], '1234');
submitForm(form);
await until(() => view.textContent.includes('Stock value'), 'owner stock value');
const own = view.textContent.replace(/\s+/g, ' ');
report('owner stock value at cost, selling, profit on shelf',
  own.includes('Value at cost') && own.includes('₦120,000')
  && own.includes('Value at selling price') && own.includes('₦160,000')
  && own.includes('Profit on shelf') && own.includes('₦40,000')
  && own.includes('Units on hand'), own.slice(0, 700));
report('owner profit after discounts, delivery, expenses, after expenses',
  own.includes('Profit:') && own.includes('₦10,000')
  && own.includes('Delivery charges') && own.includes('₦3,000')
  && own.includes('Expenses') && own.includes('₦2,500')
  && own.includes('Profit after expenses') && own.includes('₦10,500'), own.slice(0, 900));

console.log(`\ndelivery-expenses: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
