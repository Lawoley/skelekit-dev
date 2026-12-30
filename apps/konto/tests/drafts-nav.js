/**
 * Draft autosave + logical-parent back.
 * - Walk-in is a switch inside Add Entries, not a Home pivot/tab.
 * - Typed entry lines survive swipe-back and reopen (draft restored),
 *   carry across the Customer/Walk-in switch, and clear on save/clear.
 * - Back (history/swipe) lands on the logical parent, never on the
 *   previously visited page, and never asks to discard.
 * Run: node apps/konto/tests/drafts-nav.js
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
let confirmCalls = 0;
globalThis.confirm = () => { confirmCalls++; return false; };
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
const btnByText = (text, root = document) => $$('button', root).find(b => b.textContent.trim() === text);
const pivot = (label) => $$('.sk-home-pivot', view).find(b => b.textContent.includes(label));
const view = document.getElementById('view');
const { db } = await import('../generated/db.js');

const custId = await db.Customer.add({ firstName: 'Ejatonsoro' });
await db.Good.add({ name: 'Goldberg', costPrice: 8000, sellingPrice: 9700, lowStockAt: 2 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
report('no Walk-in pivot on Home', !pivot('Walk-in'));

// Forward steps: Home -> Stock -> Home -> Reports. Swipe back from
// Reports must land Home (its parent), not Stock (previously visited).
click(pivot('Stock'));
await until(() => view.querySelector('table.sk-stock-table'), 'stock');
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home after stock');
click(pivot('Records'));
await until(() => view.textContent.includes('Expected money in'), 'reports');
dom.window.history.back();
await until(() => view.querySelector('.sk-home'), 'swipe back to parent home');
report('swipe back from Reports lands Home, not previously visited Stock',
  !!view.querySelector('.sk-home') && !view.querySelector('table.sk-stock-table'));
report('back never asked to discard', confirmCalls === 0, String(confirmCalls));

// Deep path: Home -> Customers -> Customer -> Add Entries. Type, swipe
// back to the customer (parent), reopen: draft restored.
click(pivot('Customers'));
await until(() => view.textContent.includes('Ejatonsoro'), 'customers');
const custRow = $$('.sk-list-row', view).find(r => r.textContent.includes('Ejatonsoro'));
click(custRow.querySelector('div'));
await until(() => custRow.querySelector('.sk-row-open'), 'row expansion');
click(custRow.querySelector('.sk-row-open'));
await until(() => btnByText('Add Entries', view), 'customer page');
click(btnByText('Add Entries', view));
await until(() => view.querySelector('.sk-batch-row'), 'add entries');
report('Customer/Walk-in switch inside Add Entries',
  !!btnByText('Customer', view) && !!btnByText('Walk-in', view));
let inputs = $$('.sk-batch-row input', view);
type(inputs[0], 'Goldberg');
type(inputs[1], '3');
type(inputs[2], '9700');
await sleep(500); // draft debounce
report('draft autosaved note shows', view.textContent.includes('Draft autosaved'),
  view.textContent.slice(0, 200));
dom.window.history.back();
await until(() => btnByText('Add Entries', view) && !view.querySelector('.sk-batch-row'),
  'swipe back to customer parent');
report('swipe back from Add Entries lands on the customer, no discard ask',
  confirmCalls === 0, String(confirmCalls));
click(btnByText('Add Entries', view));
await until(() => view.querySelector('.sk-batch-row'), 'add entries again');
inputs = $$('.sk-batch-row input', view);
report('draft restored after swipe-back and reopen',
  inputs[0].value === 'Goldberg' && inputs[1].value === '3' && inputs[2].value === '9700'
  && view.textContent.includes('Draft restored'),
  inputs.map(i => i.value).join('/'));

// Switch to Walk-in: typed lines carry across; no customer picker.
click(btnByText('Walk-in', view));
await until(() => view.textContent.includes('no customer needed'), 'walk-in mode');
inputs = $$('.sk-batch-row input', view);
report('lines carry across Customer/Walk-in switch, picker gone',
  inputs[0].value === 'Goldberg' && inputs[1].value === '3'
  && !view.querySelector('.sk-ref-picker'));
click(btnByText('Customer', view));
await until(() => view.textContent.includes('Customer: Ejatonsoro'), 'customer mode back');
inputs = $$('.sk-batch-row input', view);
report('lines carry back to Customer mode', inputs[1].value === '3');

// Clear Form deletes the draft: leave and reopen blank.
click(btnByText('Clear Form', view));
await sleep(500);
dom.window.history.back();
await until(() => btnByText('Add Entries', view) && !view.querySelector('.sk-batch-row'),
  'back to customer after clear');
click(btnByText('Add Entries', view));
await until(() => view.querySelector('.sk-batch-row'), 'add entries third');
inputs = $$('.sk-batch-row input', view);
report('cleared draft does not come back',
  inputs[0].value === '' && !view.textContent.includes('Draft restored'));

// Payment draft: type cash, swipe to parent, reopen restored; save clears.
dom.window.history.back();
await until(() => btnByText('Record Payment', view), 'customer again');
click(btnByText('Record Payment', view));
await until(() => view.querySelector('.sk-form') && btnByText('Save Payment', view), 'record payment');
const cashLabel = $$('label', view).find(l => l.textContent.startsWith('Cash'));
type(cashLabel.querySelector('input'), '5000');
await sleep(500);
dom.window.history.back();
await until(() => btnByText('Record Payment', view) && !view.querySelector('.sk-form'),
  'swipe back from payment to customer');
click(btnByText('Record Payment', view));
await until(() => view.textContent.includes('Draft restored'), 'payment draft restored');
const cashAgain = $$('label', view).find(l => l.textContent.startsWith('Cash'));
report('payment draft restored', cashAgain.querySelector('input').value === '5000');
click(btnByText('Save Payment', view));
await until(async () => (await db.Entry.list()).some(e => e.kind === 'payment' && e.amount === 5000),
  'payment saved');
await sleep(300);
report('no discard confirm anywhere in the run', confirmCalls === 0, String(confirmCalls));

// Expenses sits inside Entries: header back and swipe back land on
// Entries, never Home. Debtors sits inside Customers likewise.
await until(() => btnByText('← Customers', view) || btnByText('← Home', view)
  || view.querySelector('.sk-home'), 'somewhere with a way home');
if (!view.querySelector('.sk-home') && btnByText('← Customers', view)) {
  click(btnByText('← Customers', view));
  await until(() => btnByText('← Home', view) || view.querySelector('.sk-home'),
    'one level up');
}
if (!view.querySelector('.sk-home')) click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home before expenses check');
click(pivot('Entries'));
await until(() => btnByText('Expenses', view), 'entries page');
click(btnByText('Expenses', view));
await until(() => view.textContent.includes('Record expense'), 'expenses page');
report('expenses header back reads ← Entries', !!btnByText('← Entries', view));
dom.window.history.back();
await until(() => btnByText('Add Entries', view) && btnByText('Expenses', view)
  && !view.querySelector('.sk-home'), 'swipe back from expenses to entries');
report('swipe back from Expenses lands on Entries, not Home',
  !view.querySelector('.sk-home'));
click(btnByText('Expenses', view));
await until(() => btnByText('← Entries', view), 'expenses again');
click(btnByText('← Entries', view));
await until(() => btnByText('Add Entries', view) && !view.textContent.includes('Record expense'),
  'header back from expenses to entries');
report('header back from Expenses lands on Entries', !view.querySelector('.sk-home'));
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home before debtors check');
click(pivot('Customers'));
await until(() => btnByText('Debtors', view), 'customers page');
click(btnByText('Debtors', view));
await until(() => view.textContent.includes('Debtors') && btnByText('← Customers', view),
  'debtors page');
dom.window.history.back();
await until(() => btnByText('Debtors', view) && !view.querySelector('.sk-home'),
  'swipe back from debtors to customers');
report('swipe back from Debtors lands on Customers, not Home',
  !view.querySelector('.sk-home'));


// Origin-aware back, every place: Debtors -> customer -> back Debtors;
// Records -> expense -> back Records; statement, order view and invoice
// overlays close on swipe to the page they opened over.
const todayNav = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Goldberg', quantity: 1,
  unitPrice: 9700, amount: 9700, date: todayNav, orderId: 'nav1', orderNo: 99 });
await db.Expense.add({ date: todayNav, category: 'Fuel', amount: 1000, cashAmount: 1000, transferAmount: 0 });
click(btnByText('Debtors', view));
await until(() => $$('.balance-card', view).some(c => c.textContent.includes('Ejatonsoro')), 'debtor card');
click($$('.balance-card', view).find(c => c.textContent.includes('Ejatonsoro')));
await until(() => btnByText('← Debtors', view), 'customer from debtors');
report('customer from Debtors backs to Debtors', !!btnByText('← Debtors', view));
dom.window.history.back();
await until(() => btnByText('← Customers', view) && view.textContent.includes('Debtors'),
  'swipe customer to debtors');
report('swipe back from customer lands on Debtors', true);
// Statement overlay over customer.
click(btnByText('← Customers', view));
await until(() => $$('.sk-list-row', view).some(r => r.textContent.includes('Ejatonsoro')), 'customers again');
const custRow2 = $$('.sk-list-row', view).find(r => r.textContent.includes('Ejatonsoro'));
click(custRow2.querySelector('div'));
await until(() => custRow2.querySelector('.sk-row-open'), 'row expansion 2');
click(custRow2.querySelector('.sk-row-open'));
await until(() => btnByText('Statement', view), 'customer page 2');
click(btnByText('Statement', view));
await until(() => view.textContent.includes('Statement') && btnByText('Print', view), 'statement overlay');
dom.window.history.back();
await until(() => btnByText('Add Entries', view) && btnByText('Statement', view),
  'swipe statement back to customer');
report('swipe back from Statement lands on the customer, not Customers', true);
click(btnByText('← Customers', view));
await until(() => btnByText('← Home', view), 'customers 3');
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home records nav');
click(pivot('Records'));
await until(() => view.textContent.includes('Expected money in'), 'records page');
const expCard = $$('.balance-card', view).find(c => c.textContent.includes('Fuel'));
report('expense row in Records', !!expCard);
click(expCard);
await until(() => btnByText('← Records', view), 'expenses from records');
report('expense from Records backs to Records', !!btnByText('← Records', view));
dom.window.history.back();
await until(() => view.textContent.includes('Expected money in'), 'swipe expenses to records');
report('swipe back from Expenses lands on Records when opened there', true);
click(btnByText('← Home', view));
await until(() => view.querySelector('.sk-home'), 'home entries nav');
click(pivot('Entries'));
await until(() => view.textContent.includes('Order #99'), 'order card');
click($$('.sk-order-totals', view)[0]);
await until(() => btnByText('Edit Order', view), 'read-only order view');
dom.window.history.back();
await until(() => btnByText('Add Entries', view) && view.textContent.includes('Order #99'),
  'swipe order view back to entries');
report('swipe back from order view lands on Entries', true);
click($$('.sk-order-totals', view)[0]);
await until(() => btnByText('Invoice', view), 'order view again');
click(btnByText('Invoice', view));
await until(() => view.textContent.includes('INVOICE'), 'invoice overlay');
dom.window.history.back();
await until(() => btnByText('Edit Order', view), 'swipe invoice back to order view');
report('swipe back from Invoice lands on the order view', true);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
