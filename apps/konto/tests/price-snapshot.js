/** Price snapshots: yesterday sold at 4,500 (cost 3,500); today the good
 * is 5,000 (cost 4,000). Yesterday's stock sales, difference, re-confirm
 * and Owner profit must keep 4,500/3,500. Run: node tests/price-snapshot.js */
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
const btnByText = (t) => $$('button', view).find(b => b.textContent.trim() === t);
const { db } = await import('../generated/db.js');
const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const yesterday = iso(new Date(Date.now() - 86400000));
const cust = await db.Customer.add({firstName:'Ada',lastName:'Buyer',phone:'0803'});
// Today's prices in Owner: selling 5,000, cost 4,000.
await db.Good.add({name:'Trophy crate',costPrice:4000,sellingPrice:5000,lowStockAt:2});
// Yesterday: 2 entered at 4,500, count says 3 sold.
await db.Entry.add({customer:cust,kind:'credit',item:'Trophy crate',quantity:2,unitPrice:4500,costPrice:3500,amount:9000,grossAmount:9000,discountAmount:0,discountPerUnit:0,date:yesterday,orderId:'y1',orderNo:1});
const stockId = await db.StockDay.add({date:yesterday,item:'Trophy crate',morningStock:10,additions:0,eveningStock:7,sold:3,unitPrice:4500,costPrice:3500,salesAmount:13500});
await import('../app.js');
await until(()=>view.querySelector('.sk-home'),'home');
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(()=>view.querySelector('table.sk-stock-table'),'stock today');
const dateInput = view.querySelector('input[aria-label="Stock date"]');
dateInput.value = yesterday;
dateInput.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
await until(()=>view.querySelector('input[aria-label="Stock date"]')?.value===yesterday
  && view.textContent.includes('₦13,500'),'stock yesterday');
const stockText = view.textContent.replace(/\s+/g,' ');
report('yesterday stock sales keep 4,500 (3 x 4,500 = 13,500, not 15,000)',
  stockText.includes('₦13,500') && !stockText.includes('₦15,000'), stockText.slice(0,400));
report('difference valued at yesterday price (+1 · 4,500)',
  stockText.includes('+1') && stockText.includes('₦4,500') && !stockText.includes('₦5,000'), stockText.slice(0,400));
// Re-confirming yesterday's closing must not reprice the record.
click(btnByText('Confirm closing'));
await until(async () => (await db.StockDay.list()).find(r=>r.id===stockId)?.salesAmount===13500,'reconfirm');
const rec = (await db.StockDay.list()).find(r=>r.id===stockId);
report('re-confirm keeps saved unit price and cost',
  rec.unitPrice===4500 && rec.costPrice===3500 && rec.salesAmount===13500, JSON.stringify(rec));
// Owner profit for all time: gross 13,500, cost 3 x 3,500 = 10,500, profit 3,000.
click($$('button', view).find(b=>/Home/.test(b.textContent)));
await until(()=>view.querySelector('.sk-home'),'home2');
click(view.querySelector('.sk-home-pivot[data-view-target="owner"]'));
await until(()=>btnByText('Set Owner PIN'),'set pin');
const form = view.querySelector('form.sk-form');
const pinIns = $$('input', form);
type(pinIns[0],'1234'); type(pinIns[1],'1234');
form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
await until(()=>view.textContent.includes('Profit Audit'),'owner');
const own = view.textContent.replace(/\s+/g,' ');
report('owner profit keeps yesterday cost (13,500 - 10,500 = 3,000)',
  own.includes('₦13,500') && own.includes('₦10,500') && own.includes('₦3,000')
  && !own.includes('₦12,000'), own.slice(0,600));
console.log(`\nprice-snapshot: ${passed} passed, ${failed} failed`);
process.exit(failed?1:0);
