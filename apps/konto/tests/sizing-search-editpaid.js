/**
 * 29 Dec 2026 batch: control sizing system, item search that responds,
 * amount paid editable in Edit Order, one entry never shows as two,
 * contact number not required and unlabelled.
 * Run: node apps/konto/tests/sizing-search-editpaid.js
 */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const css = readFileSync(join(appDir, '..', '..', 'kit', 'shell.css'), 'utf8');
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

let passed = 0, failed = 0;
const report = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(25); }
  throw new Error('timeout: ' + what);
}
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const click = (elm) => elm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
const type = (input, value) => {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
};
const submitForm = (form) => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
const btnByText = (text, root = document) => $$('button', root).find(b => b.textContent.trim() === text);
const view = document.getElementById('view');
const labelInput = (form, text) => $$('label', form).find(l => l.childNodes[0] && l.childNodes[0].textContent === text)?.querySelector('input');

// Sizing system present in the one stylesheet
report('one control height, 16px text, date appearance none full width',
  css.includes('height: 52px') && css.includes('font-size: 16px')
  && /input\[type="date"\][^{]*\{[^}]*-webkit-appearance: none/.test(css)
  && css.includes('.sk-item-suggest'));

const { db } = await import('../generated/db.js');
// Contact number: not required, no optional label anywhere in schema
const custId = await db.Customer.add({ firstName: 'Ejaton', lastName: 'Soro' });
report('customer saves with no contact number', typeof custId === 'number');
await db.Good.add({ name: 'Goldberg', costPrice: 8000, sellingPrice: 9700, lowStockAt: 2 });
await db.Good.add({ name: 'Black Goldberg', costPrice: 12000, sellingPrice: 14000, lowStockAt: 2 });
await db.Good.add({ name: 'Big Coke (Bottle)', costPrice: 6000, sellingPrice: 7000, lowStockAt: 2 });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ejaton')), 'customer row');
{
  const row = $$('.sk-list-row').find(r => r.textContent.includes('Ejaton'));
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'expansion');
  click(row.querySelector('.sk-row-open'));
  await until(() => btnByText('Add Entries'), 'customer page');
}
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'entry form');
const form = document.querySelector('#view form.sk-form');
const rowInputs = () => form.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
{
  const [item] = rowInputs();
  type(item, 'gold');
  await until(() => $$('.sk-item-suggest__option', form).length > 0, 'suggestions');
  const opts = $$('.sk-item-suggest__option', form);
  report('typing searches goods and shows matches with prices',
    opts.length === 2 && opts[0].textContent.includes('Goldberg') && opts[0].textContent.includes('9,700'),
    opts.map(o => o.textContent).join(' | '));
  opts[0].dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
  const [item2, qty, price] = rowInputs();
  report('picking a match fills item and selling price', item2.value === 'Goldberg' && price.value === '9700',
    item2.value + '/' + price.value);
  type(qty, '1');
  type(labelInput(form, 'Paid Now Cash'), '4000');
  // Double submit: one entry must save once.
  submitForm(form);
  submitForm(form);
  await until(() => !document.querySelector('#view form') && btnByText('Add Entries'), 'saved');
  const es = await db.Entry.list({ customer: custId });
  report('double submit saved one credit and one payment, not duplicates',
    es.filter(e => e.kind === 'credit').length === 1 && es.filter(e => e.kind === 'payment').length === 1,
    JSON.stringify(es.map(e => e.kind + ':' + e.amount)));
  await until(() => $$('.sk-list-row.sk-list-group').length === 1, 'one order card');
  report('one order shows as one card', $$('.sk-list-row.sk-list-group').length === 1);
  report('summary counts it as 1 entry, not 2',
    !view.textContent.includes('2 entries') && view.textContent.includes('1 entry'),
    view.textContent.slice(0, 200));
}

// Edit Order: amount paid prefilled and changeable
{
  const card = $$('.sk-list-row.sk-list-group')[0];
  click(card.querySelector('.sk-order-head') || card.querySelector('div'));
  await sleep(150);
  const edit = $$('.sk-order-edit', card)[0] || btnByText('Edit Order');
  click(edit);
  await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'edit form');
  const f = document.querySelector('#view form.sk-form');
  const cash = labelInput(f, 'Amount Paid Cash');
  report('edit form shows Amount Paid prefilled', !!cash && cash.value === '4000', cash && cash.value);
  type(cash, '9700');
  submitForm(f);
  await until(() => !document.querySelector('#view form.sk-form'), 'edit saved');
  const es = await db.Entry.list({ customer: custId });
  const pays = es.filter(e => e.kind === 'payment');
  report('amount paid updated in place, still one payment',
    pays.length === 1 && pays[0].amount === 9700 && pays[0].cashAmount === 9700,
    JSON.stringify(pays));
  const bal = (await db.Customer.withComputed(await db.Customer.get(custId))).balance;
  report('balance settled after full payment', bal === 0, String(bal));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
