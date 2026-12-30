/**
 * Walk-in sale: paid in full at the counter, no customer registration.
 * Sales Today includes it live, Credit Today and balances never do,
 * expected money counts its payment once, stock leaves the shelf.
 * Run: node apps/konto/tests/walk-in-sale.js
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
function btnByText(text, root = document) { return $$('button', root).find(b => b.textContent.trim() === text); }
const view = document.getElementById('view');
const { db } = await import('../generated/db.js');
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = iso(new Date());
const stat = (label) => $$('.sk-home-stat', view)
  .find(x => x.querySelector('.sk-home-stat__label').textContent === label)
  ?.querySelector('.sk-home-stat__value').textContent;

// One credit customer owing 18,600; Goldberg morning 10, no evening count.
const custId = await db.Customer.add({ firstName: 'Ejatonsoro' });
await db.Good.add({ name: 'Goldberg', costPrice: 8000, sellingPrice: 9700, lowStockAt: 2 });
await db.StockDay.add({ date: today, item: 'Goldberg', morningStock: 10, additions: 0, eveningStock: null, sold: null, unitPrice: 9700, salesAmount: 0 });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Goldberg', quantity: 2, unitPrice: 9700, grossAmount: 19400, discountPerUnit: 400, discountAmount: 800, amount: 18600, date: today, orderId: 'o1' });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
report('before walk-in: Sales Today 18,600, Credit Today 18,600',
  stat('Sales Today').includes('18,600') && stat('Credit Today').includes('18,600'),
  stat('Sales Today') + ' / ' + stat('Credit Today'));

// No Walk-in pivot on Home: it lives inside Add Entries as a switch.
report('no Walk-in Sale pivot on Home',
  !$$('.sk-home-pivot', view).some(b => b.textContent.includes('Walk-in')));
click($$('.sk-home-pivot', view).find(b => b.textContent.includes('Entries')));
await until(() => btnByText('Add Entries', view), 'entries');
click(btnByText('Add Entries', view));
await until(() => btnByText('Walk-in', view), 'add entries switch');
click(btnByText('Walk-in', view));
await until(() => view.textContent.includes('no customer needed'), 'walk-in form');
report('walk-in form has no customer picker and no bottle deposit',
  !view.querySelector('.sk-ref-picker') && !view.textContent.includes('Bottle deposit'));

// 1 Goldberg at 9,700, discount 200/unit: net 9,500. Cash is typed, never auto-filled.
const row = view.querySelector('.sk-batch-row');
const inputs = $$('input', row);
type(inputs[0], 'Goldberg');
type(inputs[1], '1');
type(inputs[2], '9700');
await sleep(150);
type($$('.sk-batch-row input', view)[3], '200');
await sleep(150);
const paidCash = $$('label', view).find(l => l.textContent.startsWith('Paid Cash'))?.querySelector('input');
report('Paid Cash starts empty, payment due shows 9,500 sticky',
  paidCash && paidCash.value === ''
  && view.querySelector('.sk-due-bar__value').textContent.includes('9,500')
  && view.querySelector('.sk-due-bar__label').textContent === 'Payment due',
  paidCash && paidCash.value);
const noteInput = $$('label', view).find(l => l.childNodes[0].textContent === 'Note')?.querySelector('input');
type(noteInput, 'Paid at counter');
const nameInput = $$('label', view).find(l => l.childNodes[0].textContent === 'Name')?.querySelector('input');
report('walk-in form has a Name box, not required', !!nameInput);
type(nameInput, 'Iya Tobi');

// Underpaying is refused: a walk-in sale is paid in full.
type(paidCash, '9000');
click(btnByText('Save Sale', view));
await sleep(300);
report('underpayment refused with the match message',
  view.textContent.includes('paid in full') && view.textContent.includes('9,500'));
report('nothing saved on refusal', (await db.Entry.list()).filter(e => e.kind === 'sale').length === 0);

// Split cash 5,000 + transfer 4,500 saves with no customer anywhere.
type(paidCash, '5000');
const paidTransfer = $$('label', view).find(l => l.textContent.startsWith('Paid Transfer'))?.querySelector('input');
type(paidTransfer, '4500');
click(btnByText('Save Sale', view));
await until(async () => (await db.Entry.list()).some(e => e.kind === 'sale'), 'sale saved');
await until(() => view.textContent.includes('Iya Tobi'), 'entries after save');
const saleLines = (await db.Entry.list()).filter(e => e.kind === 'sale');
const salePay = (await db.Entry.list()).filter(e => e.kind === 'payment' && !e.customer);
report('walk-in name saved on sale and payment for tracing',
  saleLines[0].walkInName === 'Iya Tobi' && salePay[0].walkInName === 'Iya Tobi'
  && view.textContent.includes('Iya Tobi'));
report('sale line + payment saved, customer null on both',
  saleLines.length === 1 && saleLines[0].customer == null && saleLines[0].amount === 9500
  && salePay.length === 1 && salePay[0].amount === 9500
  && salePay[0].cashAmount === 5000 && salePay[0].transferAmount === 4500,
  JSON.stringify(saleLines.map(e => [e.kind, e.customer, e.amount])));
report('entries list names the walk-in, summary has net credit and no walk-in cell',
  view.textContent.includes('Iya Tobi') && view.textContent.includes('net credit')
  && !view.textContent.includes('walk-in sales'));
report('note saved on the sale and shown on its card, payment due settled',
  saleLines[0].note === 'Paid at counter'
  && view.textContent.includes('Note: Paid at counter')
  && view.textContent.includes('Payment due') && view.textContent.includes('Settled'));

// Home: Sales 28,100 (18,600 credit + 9,500 walk-in), Credit still 18,600,
// Paid 9,500, Advances 0, outstanding unchanged.
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home again');
report('Sales Today includes walk-in, Credit Today does not',
  stat('Sales Today').includes('28,100') && stat('Credit Today').includes('18,600'),
  stat('Sales Today') + ' / ' + stat('Credit Today'));
report('Paid/Cash/Transfer include walk-in money, Advances stay 0',
  stat('Paid Today').includes('9,500') && stat('Cash Today').includes('5,000')
  && stat('Transfer Today').includes('4,500') && stat('Advances Today').includes('0'),
  [stat('Paid Today'), stat('Cash Today'), stat('Transfer Today'), stat('Advances Today')].join(' / '));
report('outstanding unchanged by walk-in', view.textContent.includes('18,600'));

// Stock: available drops by credit 2 + walk-in 1 = 7 on hand.
click($$('.sk-home-pivot', view).find(b => b.textContent.includes('Stock')));
await until(() => view.querySelector('table.sk-stock-table'), 'stock book');
report('stock table counts walk-in goods out (expected closing 7)',
  view.querySelector('input[aria-label$="closing"]').placeholder === '7', view.textContent.slice(0, 400));

// Reports reconciliation: gross 29,100 - discount 1,000 = net 28,100;
// net credit 18,600; walk-in 9,500; immediate 9,500; expected money
// 9,500 once (payment), never double-counted.
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home third');
click($$('.sk-home-pivot', view).find(b => b.textContent.includes('Records')));
await until(() => view.textContent.includes('Net sales'), 'reports');
const rep = view.textContent;
report('reconciliation gross/discount/net, sales one figure, no walk-in/immediate sections',
  rep.includes('29,100') && rep.includes('28,100')
  && !rep.includes('Walk-in sales:') && !rep.includes('Immediate sales')
  && rep.includes('9,500'), rep.slice(0, 900));
report('payments count walk-in payment once, no expected money in',
  /Payments:[^₦]*₦9,500/.test(rep) && !rep.includes('Expected money in'),
  rep.match(/Payments:[^\n]*/)?.[0]);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
