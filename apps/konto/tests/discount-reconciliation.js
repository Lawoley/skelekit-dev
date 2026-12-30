/**
 * Per-line discount/unit + proper reconciliation + crates.
 * Each row: discount per unit box, line discount and net auto, customer owes net.
 * Reconciliation identity on Stock / History / Reports / Owner:
 * gross stock sales - discounts = net sales = net credit + immediate sales;
 * expected money in = immediate + payments + deposits taken - refunds.
 * Bottles and crates separate boxes, either or both, reports both.
 * Run: node apps/konto/tests/discount-reconciliation.js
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

const custId = await db.Customer.add({ firstName: 'Martins', lastName: 'Buyer', phone: '0803 111 2222' });
await db.Good.add({ name: 'Heineken crate', costPrice: 15000, sellingPrice: 20000, lowStockAt: 2 });
await db.Good.add({ name: 'Malt crate', costPrice: 6000, sellingPrice: 10000, lowStockAt: 2 });
// Stock today: 2 Heineken + 1 Malt sold = gross stock sales 50,000.
await db.StockDay.add({ date: today, item: 'Heineken crate', morningStock: 10, additions: 0, eveningStock: 8, sold: 2, unitPrice: 20000, salesAmount: 40000 });
await db.StockDay.add({ date: today, item: 'Malt crate', morningStock: 5, additions: 0, eveningStock: 4, sold: 1, unitPrice: 10000, salesAmount: 10000 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');

// Add Entries for the customer.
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

report('no order discount toggle or reason clump',
  !form.querySelector('[role="switch"][aria-label="Discount"]')
  && !form.querySelector('.sk-discount-entry')
  && !form.textContent.includes('Discount reason'));
report('each row has a Discount/unit box',
  form.textContent.includes('Discount/unit')
  && $$('.sk-batch-discount', form).length === 1);

let batchIns = $$('.sk-batch-row input', form);
type(batchIns[0], 'Heineken crate'); type(batchIns[1], '2'); type(batchIns[2], '20000'); type(batchIns[3], '2000');
click(btnByText('+ Add Item', form));
await sleep(50);
batchIns = $$('.sk-batch-row input', form);
type(batchIns[4], 'Malt crate'); type(batchIns[5], '1'); type(batchIns[6], '10000'); type(batchIns[7], '1000');
// Gross 50,000. Paid now 10,000 cash. Bottles 0, crates 3 (crates only).
const paidLabels = $$('label', form);
const paidCash = paidLabels.find(l => l.childNodes[0].textContent === 'Paid Now Cash').querySelector('input');
type(paidCash, '10000');
const bottleToggle = form.querySelector('[role="switch"][aria-label="Bottle deposit"]');
click(bottleToggle);
const bottleIns = $$('input', form.querySelector('.sk-bottle-entry'));
type(bottleIns[0], ''); type(bottleIns[1], '3'); type(bottleIns[2], '6000');
report('summary shows gross, discount total auto, net live',
  form.textContent.includes('Total for goods: ₦50,000')
  && form.textContent.includes('Discount: −₦5,000')
  && form.textContent.includes('Net total: ₦45,000') && form.textContent.includes('Payment due: ₦35,000'),
  form.textContent.replace(/\s+/g, ' ').slice(0, 400));
submitForm(form);
await until(async () => (await db.Entry.list()).length === 3, 'order saved');
const entries = await db.Entry.list();
const credits = entries.filter(e => e.kind === 'credit').sort((a, b) => a.id - b.id);
report('lines record gross, discount per unit, line discount, net',
  credits[0].grossAmount === 40000 && credits[0].discountPerUnit === 2000 && credits[0].discountAmount === 4000 && credits[0].amount === 36000
  && credits[1].grossAmount === 10000 && credits[1].discountPerUnit === 1000 && credits[1].discountAmount === 1000 && credits[1].amount === 9000
  && credits.every(e => !e.discountReason),
  JSON.stringify(credits));
const cust = await db.Customer.get(custId);
const bal = (await db.Customer.withComputed(cust)).balance;
report('customer owes net less paid now (45,000 - 10,000)', bal === 35000, String(bal));
const dep = (await db.BottleDeposit.list())[0];
report('crates-only deposit saved, bottles zero',
  dep.bottlesOut === 0 && dep.cratesOut === 3 && dep.depositCash === 6000, JSON.stringify(dep));

// Customer page order card shows gross / discount / net.
await until(() => view.textContent.includes('Gross: ₦50,000'), 'order card gross');
report('order card gross, discount, net, no reason',
  view.textContent.includes('Discount: −₦5,000') && !view.textContent.includes('Regular customer price')
  && view.textContent.includes('Net total: ₦45,000'));
report('customer section crates still out',
  view.textContent.includes('0 bottles still out') && view.textContent.includes('3 crates still out'));

// Reports: front both, period reconciliation exact.
// Gross stock 50,000 - discount 5,000 = net 45,000 = net credit 45,000 + immediate 0.
// Expected money in = 0 + payments 10,000 + deposits 6,000 - refunds 0 = 16,000.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.querySelector('.sk-reports-front'), 'reports front');
const front = view.querySelector('.sk-reports-front').textContent.replace(/\s+/g, ' ');
report('reports front money, bottles, crates, deposits',
  front.includes('Total owed') && front.includes('₦35,000')
  && !front.includes('Bottles owed') && front.includes('Crates owed')
  && front.includes('Deposits held') && front.includes('₦6,000'), front);
await until(() => view.textContent.includes('Expected money in'), 'reports reconciliation');
const rep = view.textContent.replace(/\s+/g, ' ');
report('reports reconciliation gross/discount/net/credit, no immediate section',
  rep.includes('Gross sales') && rep.includes('₦50,000')
  && rep.includes('Discounts') && rep.includes('Net sales') && rep.includes('₦45,000')
  && rep.includes('Credit') && !rep.includes('Immediate sales') && !rep.includes('Walk-in sales:'));
report('reports payments split, deposits, expected money in 16,000',
  rep.includes('Cash payments') && rep.includes('₦10,000')
  && rep.includes('Bottle deposits taken — cash') && rep.includes('₦6,000')
  && rep.includes('Expected money in') && rep.includes('₦16,000'), rep.slice(0, 900));
report('reports crates owed at period end', rep.includes('Crates owed'));

// History reconciliation card.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Expected money in'), 'records reconciliation');
const hist = view.textContent.replace(/\s+/g, ' ');
report('records reconciliation identity exact',
  hist.includes('Gross sales: ₦50,000') && hist.includes('Discounts: −₦5,000')
  && hist.includes('Net sales: ₦45,000') && hist.includes('Credit: ₦45,000')
  && hist.includes('Expected money in') && hist.includes('₦16,000')
  && hist.includes('Crates owed: 3'), hist);

// Stock page day reconciliation.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => view.querySelector('table.sk-stock-table'), 'stock table');
report('stock table gross, discounts, net at bottom, no reconciliation words',
  view.textContent.includes('Gross sales') && view.textContent.includes('₦50,000')
  && view.textContent.includes('Discounts') && view.textContent.includes('Net sales')
  && view.textContent.includes('₦45,000')
  && !view.textContent.includes('Reconciliation'));

// Owner audit: gross 50,000, discount 5,000, net 45,000,
// COGS 2x15,000 + 6,000 = 36,000, profit after discounts 9,000.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Set Owner PIN'), 'set pin');
form = view.querySelector('form.sk-form');
const pinIns = $$('input', form);
type(pinIns[0], '1234'); type(pinIns[1], '1234');
submitForm(form);
await until(() => view.textContent.includes('Profit Audit'), 'owner audit');
const own = view.textContent.replace(/\s+/g, ' ');
report('owner gross, discounts, net, profit after discounts',
  own.includes('Gross sales') && own.includes('₦50,000')
  && own.includes('Discounts') && own.includes('₦5,000')
  && own.includes('Net sales') && own.includes('₦45,000')
  && own.includes('Profit:') && own.includes('₦9,000'), own.slice(0, 700));
report('owner lists discounted order, no reason',
  !own.includes('Regular customer price') && own.includes('Martins Buyer'));
report('owner money card with deposits not profit',
  view.querySelector('.sk-reconciliation') && own.includes('Deposits held')
  && own.includes('Crates owed: 3'));

console.log(`\ndiscount-reconciliation: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
