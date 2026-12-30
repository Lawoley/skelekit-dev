/**
 * Bulk goods + bulk stock + profit range + wording.
 * 30+ goods cannot go one by one: Owner bulk table boxes, one-screen stock table,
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
localStorage.setItem('konto-low-stock-global', '100'); // old global level must be ignored and cleared
await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home');
report('home sections plain, no credit subscript', !view.textContent.includes('Goods out on credit'));
report('no Goods entry on home; goods live in Owner', !view.querySelector('.sk-home-pivot[data-view-target="goods"]'));

// Fill 35 goods in the Owner bulk table, behind the PIN. No paste format.
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(() => btnByText('Set Owner PIN'), 'set pin first');
let pinForm = document.querySelector('#view form.sk-form');
type(labelInput(pinForm, 'Owner PIN'), '1234');
type(labelInput(pinForm, 'Confirm PIN'), '1234');
submitForm(pinForm);
await until(() => btnByText('Save All'), 'owner goods bulk table');
report('no paste goods format in Owner', !view.textContent.includes('Paste or import many goods') && !btnByText('Add Good'));
let goodsForm = view.querySelector('form.sk-goods-bulk');
report('goods table boxes name selling cost low',
  ['Good', 'Selling price', 'Cost price', 'Low at'].every(h => goodsForm.textContent.includes(h)));
let goodsRows = () => $$('tbody tr', goodsForm);
report('blank rows ready to fill', goodsRows().length === 10, goodsRows().length + ' rows');
// A half-filled row is refused by row number, nothing saves.
type($$('input', goodsRows()[0])[0], 'Rice');
submitForm(goodsForm);
await sleep(100);
report('half-filled row refused, nothing saved',
  goodsForm.textContent.includes('Row 1 (Rice): selling price') && (await db.Good.list()).length === 0);
// Add rows up to 40, fill 35 goods box by box, Save All once.
click(btnByText('Add 10 Rows', goodsForm));
click(btnByText('Add 10 Rows', goodsForm));
click(btnByText('Add 10 Rows', goodsForm));
report('add 10 rows grows the table', goodsRows().length === 40, goodsRows().length + ' rows');
const goodsData = [['Rice', '5000', '4000', '3'], ['Beans', '4200', '', '']];
for (let i = 3; i <= 35; i++) goodsData.push(['Good ' + i, String(1000 + i), '', '']);
goodsData.forEach(([name, sell, cost, low], i) => {
  const ins = $$('input', goodsRows()[i]);
  type(ins[0], name); type(ins[1], sell); type(ins[2], cost); type(ins[3], low);
});
submitForm(goodsForm);
await until(async () => (await db.Good.list()).length === 35, '35 goods saved');
report('35 goods saved in one Save All', true);
const riceGood = (await db.Good.list()).find(g => g.name === 'Rice');
report('cost and low level saved from boxes', riceGood.costPrice === 4000 && riceGood.lowStockAt === 3,
  JSON.stringify(riceGood));
await until(() => view.textContent.includes('Selling price: ₦5,000'), 'goods listed');
report('owner sees selling prices', view.textContent.includes('Rice') && view.textContent.includes('₦4,200'));
// Existing goods come back filled in; a duplicate row is refused.
goodsForm = view.querySelector('form.sk-goods-bulk');
const filledRice = $$('tbody tr', goodsForm).find(tr => tr.querySelector('input').value === 'Rice');
report('existing goods prefilled in table',
  $$('input', filledRice).map(i => i.value).join('|') === 'Rice|5000|4000|3',
  $$('input', filledRice).map(i => i.value).join('|'));
const blankRow = $$('tbody tr', goodsForm).find(tr => tr.querySelector('input').value === '');
type($$('input', blankRow)[0], 'rice');
type($$('input', blankRow)[1], '9999');
submitForm(goodsForm);
await sleep(100);
report('duplicate good row refused', goodsForm.textContent.includes('already in row')
  && (await db.Good.list()).find(g => g.name === 'Rice').sellingPrice === 5000);
type($$('input', blankRow)[0], '');
type($$('input', blankRow)[1], '');

// Add one / Add many options: switching keeps typed work, Add one saves.
report('Add one and Add many options present', !!btnByText('Add one') && !!btnByText('Add many'));
type($$('input', blankRow)[0], 'Typed But Unsaved');
click(btnByText('Add one'));
await sleep(50);
let singleForm = view.querySelector('form.sk-good-single');
report('Add one shows single boxes, many hidden',
  singleForm.style.display !== 'none' && view.querySelector('form.sk-goods-bulk').style.display === 'none'
  && ['Good', 'Selling price', 'Cost price'].every(t => singleForm.textContent.includes(t)));
click(btnByText('Add many'));
await sleep(50);
report('switching back keeps typed bulk row',
  $$('tbody tr', view.querySelector('form.sk-goods-bulk'))
    .some(tr => tr.querySelector('input').value === 'Typed But Unsaved'));
const typedRow = $$('tbody tr', view.querySelector('form.sk-goods-bulk'))
  .find(tr => tr.querySelector('input').value === 'Typed But Unsaved');
type($$('input', typedRow)[0], '');
click(btnByText('Add one'));
await sleep(50);
singleForm = view.querySelector('form.sk-good-single');
let singleIns = $$('input', singleForm);
type(singleIns[0], 'Rice'); type(singleIns[1], '9999');
submitForm(singleForm);
await sleep(100);
report('Add one duplicate refused', singleForm.textContent.includes('already in your goods')
  && (await db.Good.list()).length === 35);
type(singleIns[0], 'Palm Oil'); type(singleIns[1], '3200');
type(singleIns[2], '2600'); type(singleIns[3], '4');
report('Add one margin shown', singleForm.textContent.includes('Margin per unit: ₦600'));
submitForm(singleForm);
await until(async () => (await db.Good.list()).length === 36, 'add one saved');
const palm = (await db.Good.list()).find(g => g.name === 'Palm Oil');
report('Add one saved with cost and low', palm.sellingPrice === 3200 && palm.costPrice === 2600 && palm.lowStockAt === 4,
  JSON.stringify(palm));
await until(() => btnByText('Add many'), 'owner rerendered');
report('mode stays on Add one after save',
  view.querySelector('form.sk-good-single').style.display !== 'none');
click(btnByText('Add many'));
await sleep(50);

// Bulk stock table: all goods one screen, locked names, boxes only.
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home 2');
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(() => btnByText('Stock Take'), 'stock view');
report('no Add One Item in stock book', !btnByText('Add One Item'));
click(btnByText('Stock Take'));
await until(() => view.querySelector('table'), 'bulk table');
let form = document.querySelector('#view form.sk-form');
let rows = $$('tbody tr', form);
report('bulk table has every good on one screen', rows.length >= 35, rows.length + ' rows');
const rowFor = (name) => $$('tbody tr', form).find(tr => tr.querySelector('.sk-stock-name')?.textContent === name);
const inputs = (tr) => $$('input', tr); // opening, brought in, closing (name + price locked from Owner)
let rice = rowFor('Rice');
report('item name locked read-only from Owner, no name box', !!rice && !$$('input', rice).some(i => i.value === 'Rice'));
report('selling price fetched read-only from goods list, no price column', rice.textContent.includes('₦5,000 each') && inputs(rice).length === 3 && !form.textContent.includes('Price'));
report('no paste/import in stock, boxes only', !form.querySelector('textarea') && !form.textContent.includes('Paste'));
report('stock take starts as opening stock, closing hidden', form.textContent.includes('Opening stock')
  && $$('.sk-closing-col', form).every(c => c.style.display === 'none')
  && !!btnByText('Save Opening Stock', form));
const restockSwitch = form.querySelector('[role="switch"][aria-label="Restock today"]');
report('brought in hidden behind Restock today', !!restockSwitch && restockSwitch.getAttribute('aria-checked') === 'false' && $$('.sk-restock-col', form).every(c => c.style.display === 'none'));
click(restockSwitch);
report('Restock today toggle reveals brought in column', restockSwitch.getAttribute('aria-checked') === 'true' && $$('.sk-restock-col', form).every(c => c.style.display !== 'none') && form.textContent.includes('Brought in') && !form.textContent.includes('Additions'));
report('opening carried from last closing count', inputs(rice)[0].value === '10', inputs(rice)[0].value);
type(inputs(rice)[0], '50'); type(inputs(rice)[1], '10');
let beans = rowFor('Beans');
type(inputs(beans)[0], '30');
const good3 = rowFor('Good 3');
type(inputs(good3)[0], '20'); type(inputs(good3)[1], '5');
submitForm(form);
await until(async () => (await db.StockDay.list({ date: today })).length === 3, 'opening saved');
let saved = await db.StockDay.list({ date: today });
report('opening saved, closing still empty', saved.every(r => r.eveningStock == null && r.sold == null),
  JSON.stringify(saved));
report('untouched catalogue rows skipped', saved.length === 3);
// After opening save the button becomes Take Closing Stock.
await until(() => btnByText('Take Closing Stock'), 'closing button');
click(btnByText('Take Closing Stock'));
await until(() => view.querySelector('table'), 'closing table');
form = document.querySelector('#view form.sk-form');
rice = rowFor('Rice');
report('closing phase: opening locked, closing shown', form.textContent.includes('Closing stock')
  && inputs(rice)[0].value === '50' && inputs(rice)[0].disabled
  && $$('.sk-closing-col', form).every(c => c.style.display !== 'none')
  && !!btnByText('Save Closing Stock', form));
report('edit opening stock option present', !!btnByText('Edit opening stock', form));
click(btnByText('Edit opening stock', form));
report('edit opening unlocks opening column', !inputs(rice)[0].disabled);
type(inputs(rice)[0], '52');
click(btnByText('Done editing opening', form));
report('opening relocked after editing', inputs(rice)[0].disabled && inputs(rice)[0].value === '52');
type(inputs(rice)[0], '52'); // disabled value stays
// restore opening to 50 through edit, so sold maths below stays 12
click(btnByText('Edit opening stock', form));
type(inputs(rice)[0], '50');
click(btnByText('Done editing opening', form));
type(inputs(rice)[2], '48');
beans = rowFor('Beans');
type(inputs(beans)[2], '25');
const good3b = rowFor('Good 3');
type(inputs(good3b)[2], '20');
report('sold/sales auto in table', rice.textContent.includes('12') && rice.textContent.includes('₦60,000'), rice.textContent);
report('totals line live', form.textContent.includes('Totals'));
submitForm(form);
await until(async () => {
  const r = (await db.StockDay.list({ date: today })).find(x => x.item === 'Rice');
  return r && r.eveningStock === 48;
}, 'closing saved');
saved = await db.StockDay.list({ date: today });
const riceRec = saved.find(r => r.item === 'Rice');
report('closing rows saved with auto sold/sales', riceRec.sold === 12 && riceRec.salesAmount === 60000, JSON.stringify(riceRec));
const beansAvail = $$('.sk-avail-row').find(r => r.textContent.includes('Beans'));
report('blank low means no low warning, global ignored', !!beansAvail && beansAvail.textContent.includes('Available') && !beansAvail.textContent.includes('low at'), beansAvail && beansAvail.textContent);

// Closing above opening+additions refused in bulk.
await until(() => btnByText('Take Closing Stock'), 'stock again');
click(btnByText('Take Closing Stock'));
await until(() => view.querySelector('table'), 'bulk table 2');
form = document.querySelector('#view form.sk-form');
rice = rowFor('Rice');
type(inputs(rice)[2], '999');
submitForm(form);
await sleep(150);
report('bulk closing>opening refused', form.textContent.includes('closing is more than opening'));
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
report('no global low-stock tab in Owner', !view.textContent.includes('Warn me at or below') && !btnByText('Save Level') && !/global/i.test(view.textContent));
report('old global level cleared from device', localStorage.getItem('konto-low-stock-global') === null);
report('low warning is per good in Owner cards', view.textContent.includes('Low warning') && view.textContent.includes('At or below 3') && view.textContent.includes('Not set'));
report('owner report is figure cards, not text clump', !!view.querySelector('.sk-reconciliation .sk-figure-group') && view.querySelectorAll('.sk-figure-row').length >= 10 && !!view.querySelector('.sk-good-card .sk-stats'));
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


// Siblings: no paste/import anywhere, boxes only.
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home siblings');
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => btnByText('Add Customer'), 'customers view');
report('no paste/import customers, boxes only', !view.querySelector('textarea') && !view.textContent.includes('Paste'));
await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '0803 123 4567' });
await db.Customer.add({ firstName: 'Musa', lastName: 'Bello', phone: '0705 987 6543' });
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home pay');
click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => btnByText('Record Payment'), 'entries');
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form.sk-form'), 'payment view');
report('no paste payments, boxes only', !view.querySelector('textarea') && !view.textContent.includes('Paste'));
click($$('button').find(b => /Back|Home/.test(b.textContent)));
await until(() => btnByText('← Home'), 'entries after payment');
click(btnByText('← Home'));
await until(() => view.querySelector('.sk-home'), 'home records');
click(view.querySelector('.sk-home-pivot[data-view-target="records"]'));
await until(() => view.textContent.includes('Net credit given'), 'reports wording');
report('reports says Net credit given, not Goods out', !view.textContent.includes('Goods out'));
click($$('button').find(b => /Home/.test(b.textContent)));
await until(() => view.querySelector('.sk-home'), 'home entries');
click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => btnByText('Add Entries'), 'entries');
click(btnByText('Add Entries'));
await until(() => view.querySelector('.sk-batch-row input'), 'add entries');
await sleep(200);
const itemIn = view.querySelector('.sk-batch-row input');
type(itemIn, 'Rice');
await sleep(100);
const priceIn = $$('.sk-batch-row input', view)[2];
report('add entries price autofills from goods', priceIn.value === '5000', priceIn.value);

console.log(`\nbulk-goods: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
