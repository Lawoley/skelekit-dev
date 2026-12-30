/** Live available stock + discreet Home price sheet (selling only). */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM; try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const dom = new JSDOM(readFileSync(join(appDir, 'index.html'), 'utf8'), { url: 'http://localhost/apps/konto/', pretendToBeVisual: true });
globalThis.window = dom.window; globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option; globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement; globalThis.localStorage = dom.window.localStorage;
globalThis.Event = dom.window.Event; globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.confirm = () => true; globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm; dom.window.alert = globalThis.alert;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
let passed = 0, failed = 0;
const report = (n, ok, d='') => { ok ? passed++ : failed++; console.log(`${ok?'PASS':'FAIL'} ${n}${d?' — '+d:''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what) { const t=Date.now(); while(Date.now()-t<6000){ if(await fn()) return; await sleep(25);} throw new Error('timeout '+what); }
const $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const click = e => e.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,cancelable:true}));
const type = (i,v)=>{i.value=v;i.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
const view = document.getElementById('view');
const { db } = await import('../generated/db.js');
const d=new Date(), today=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const cust = await db.Customer.add({firstName:'Ada',lastName:'Buyer',phone:'0803'});
await db.Good.add({name:'Heineken crate',costPrice:15000,sellingPrice:20000,lowStockAt:2});
await db.Good.add({name:'Malt crate',costPrice:6000,sellingPrice:10000,lowStockAt:2});
const stockId = await db.StockDay.add({date:today,item:'Heineken crate',morningStock:10,additions:2,eveningStock:null,sold:null,unitPrice:20000,salesAmount:null});
await db.Entry.add({customer:cust,kind:'credit',item:'Heineken crate',quantity:3,unitPrice:20000,amount:60000,grossAmount:60000,discountAmount:0,discountPerUnit:0,date:today});
await import('../app.js');
await until(()=>view.querySelector('.sk-home'),'home');
// Price check is collapsed by default: no Home card/list, one button.
const priceButton = view.querySelector('.sk-price-check-button');
const sheet = document.querySelector('.sk-price-sheet');
report('home has discreet price button, no price card/list',
  !!priceButton && priceButton.textContent.includes('Check price') &&
  !view.querySelector('.sk-price-check') && !!sheet && sheet.hidden &&
  !view.textContent.includes('Heineken crate') && !view.textContent.includes('₦20,000'));
click(priceButton);
report('price sheet opens with prompt, no goods listed before search',
  !sheet.hidden && priceButton.getAttribute('aria-expanded') === 'true' &&
  sheet.textContent.includes('Type a good') && !sheet.textContent.includes('Heineken crate'));
type(sheet.querySelector('input'), 'heineken');
report('price sheet search shows selling only',
  sheet.textContent.includes('Heineken crate') && sheet.textContent.includes('₦20,000') &&
  !sheet.textContent.includes('15,000') && !/cost/i.test(sheet.textContent), sheet.textContent);
type(sheet.querySelector('input'), 'malt');
report('price search filters', sheet.textContent.includes('Malt crate') && sheet.textContent.includes('₦10,000') && !sheet.textContent.includes('Heineken'));
type(sheet.querySelector('input'), 'zzz');
report('price search no match stated', sheet.textContent.includes('No good matches'));
click(sheet.querySelector('.sk-price-sheet__close'));
report('price sheet closes and collapses', sheet.hidden && priceButton.getAttribute('aria-expanded') === 'false');
click(priceButton);
document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
report('price sheet closes with Escape', sheet.hidden);
// Live stock morning+brought-entries = 9
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(()=>view.querySelector('table.sk-stock-table'),'stock');
report('table auto-updates: sold from entries, closing placeholder is expected on hand',
  view.querySelector('input[aria-label$="closing"]').placeholder === '9'
  && view.textContent.includes('Gross sales'), view.textContent.replace(/\s+/g,' ').slice(0,500));
// Evening overrides, variance stated
await db.StockDay.update(stockId,{eveningStock:8,sold:4,salesAmount:80000});
click($$('button').find(b=>/Home/.test(b.textContent)));
await until(()=>view.querySelector('.sk-home'),'home2');
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(()=>view.textContent.includes('Difference'),'closing override');
report('manual closing overrides, difference traces the good',
  view.textContent.includes('+1') && view.querySelector('.sk-stock-row--diff'),
  view.textContent.replace(/\s+/g,' ').slice(0,500));
// A confirmed closing count is corrected by typing straight over it.
const closingInput = view.querySelector('input[aria-label="Heineken crate closing"]');
report('confirmed closing typeable in place',
  !!closingInput && !closingInput.disabled && closingInput.value === '8'
  && !$$('button').some(b => b.textContent.trim() === 'Edit closing'));
type(closingInput, '7');
report('correction updates difference at once', view.textContent.includes('+2'));
click($$('button').find(b => b.textContent.trim() === 'Confirm closing'));
await until(async () => (await db.StockDay.list())[0].eveningStock === 7, 'closing correction saved');
report('closing correction saves sold and sales',
  (await db.StockDay.list())[0].sold === 5 && (await db.StockDay.list())[0].salesAmount === 100000);
console.log(`\nlive-stock-price: ${passed} passed, ${failed} failed`);
process.exit(failed?1:0);
