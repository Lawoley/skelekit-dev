/** Live available stock + Home price check (selling only). */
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
// Price check selling only
const card = view.querySelector('.sk-price-check');
report('home price check present, selling only', !!card && card.textContent.includes('Heineken crate') && card.textContent.includes('₦20,000') && !card.textContent.includes('15,000') && !/cost/i.test(card.textContent), card?.textContent);
type(card.querySelector('input'),'malt');
report('price search filters', card.textContent.includes('Malt crate') && card.textContent.includes('₦10,000') && !card.textContent.includes('Heineken'));
type(card.querySelector('input'),'zzz');
report('price search no match stated', card.textContent.includes('No good matches'));
// Live stock morning+brought-entries = 9
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(()=>view.textContent.includes('Available stock'),'stock');
report('live on hand morning+brought-entries', view.textContent.includes('9 on hand · morning 10 + brought in 2 − entries sold 3'), view.textContent.replace(/\s+/g,' ').slice(0,500));
// Evening overrides, variance stated
await db.StockDay.update(stockId,{eveningStock:8,sold:4,salesAmount:80000});
click($$('button').find(b=>/Home/.test(b.textContent)));
await until(()=>view.querySelector('.sk-home'),'home2');
click(view.querySelector('.sk-home-pivot[data-view-target="stock"]'));
await until(()=>view.textContent.includes('evening count 8'),'evening override');
report('evening overrides, difference reconciles stated',
  view.textContent.includes('8 on hand · evening count 8') && view.textContent.includes('entries expected 9, difference -1'),
  view.textContent.replace(/\s+/g,' ').slice(0,500));
console.log(`\nlive-stock-price: ${passed} passed, ${failed} failed`);
process.exit(failed?1:0);
