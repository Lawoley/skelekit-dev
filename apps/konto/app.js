/**
 * Konto — app wiring (hand-written).
 *
 * All data access flows through generated/db.js and generated/forms.js.
 * Reports render through kit/reports.js. No direct Dexie imports.
 * Fully offline: IndexedDB only, no fetch of app data.
 */

import { db } from './generated/db.js';
import { formFor, listFor, forms } from './generated/forms.js';
import { schema } from './generated/schema.js';
import { createBackup } from '../../kit/backup.js';
import { createReportEngine, formatMoney as kitFormatMoney, formatDateDisplay, formatBalance, formatRunningBalance, fillMoney } from '../../kit/reports.js';
import { createProfile } from '../../kit/profile.js';
import { createTheme } from '../../kit/theme.js';
import { createSettings } from '../../kit/settings.js';
import { createAutoBackup } from '../../kit/autobackup.js';
import { createDrive } from '../../kit/drive.js';
import { createLock, renderLockScreen } from '../../kit/lock.js';
import { DRIVE_CLIENT_ID } from './config.js';
import { setCurrency } from '../../kit/money.js';
import { createNav, confirmDiscard, scrollToTop } from '../../kit/nav.js';
import { attachAutosave, attachFieldDraft, loadDraft } from '../../kit/drafts.js';
import { composePersonName, migratePersonNames } from '../../kit/person.js';
import { renderHome, setHeroHeadline, clearHeroHeadline } from '../../kit/home.js';
import { createRecordPicture } from '../../kit/record-picture.js';
import { viewHeader, headRow, createSectionSwitch } from '../../kit/pagehead.js';
import { completeActionRows } from '../../kit/actions.js';
import { printWithState, createPreparedPrint } from '../../kit/printnow.js';
import { statStrip, factList } from '../../kit/structured.js';
import { createListCap } from '../../kit/listcap.js';
import { buildPrintDoc, printTable, printTotals, printFoot } from '../../kit/printdoc.js';


// Ask the browser to keep this phone's data after the first successful save.
(function requestPersistOnFirstSave() {
  try {
    let asked = false;
    const askOnce = () => {
      if (asked) return;
      asked = true;
      try {
        if (navigator.storage && navigator.storage.persist) {
          Promise.resolve(navigator.storage.persist()).catch(() => {});
        }
      } catch (e) { /* never break the app */ }
    };
    for (const entity of schema.entities) {
      const accessor = db[entity.name];
      if (!accessor) continue;
      for (const method of ['add', 'update']) {
        const original = accessor[method];
        if (typeof original !== 'function') continue;
        accessor[method] = async (...args) => {
          const result = await original.apply(accessor, args);
          askOnce();
          return result;
        };
      }
    }
  } catch (e) { /* never break the app */ }
})();

const BUILD = 'v2.26 · 30 Dec 2026';

const reports = createReportEngine(db);
const profile = createProfile(schema);

const viewEl = document.getElementById('view');
const indicatorEl = document.getElementById('offlineIndicator');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatMoney(value) {
  if (value === undefined || value === null) return '—';
  return kitFormatMoney(value);
}

/** A fresh order id, shared by every entry written in one save. */
function newOrderId() {
  return 'ord-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

/**
 * The order stamp for a customer's next save: a new orderId, and orderNo =
 * (the number of distinct orderIds already on that customer's entries) + 1.
 * Entries saved before orders existed carry no orderId and do not count, so
 * a customer's first stamped order is Order #1.
 */
async function nextOrderStamp(customerId) {
  const entries = await db.Entry.list({ customer: customerId });
  const seen = new Set();
  for (const e of entries) { if (e.orderId) seen.add(e.orderId); }
  return { orderId: newOrderId(), orderNo: seen.size + 1 };
}

const looseNum = (s) => { const c = String(s ?? '').replace(/[,\s]/g, ''); return c === '' ? NaN : Number(c); };

/**
 * The one cash/transfer split, used by Home, Entries, Reports, History,
 * Owner and the edit forms so no surface can disagree. Payments saved
 * before the split existed carry no cash/transfer amounts; the edit
 * forms have always treated those as cash, so every total does too.
 * A partial split stays partial: the remainder is unsplit, never invented.
 */
function paymentSplitParts(record) {
  const amount = Number(record?.amount) || 0;
  let cash = Number(record?.cashAmount) || 0, transfer = Number(record?.transferAmount) || 0;
  if (!cash && !transfer && amount > 0) cash = amount;
  return { amount, cash, transfer, unsplit: Math.max(0, amount - cash - transfer) };
}
/** The day an entry belongs to: its recorded date, else when it was saved. */
function entryDay(e) {
  return String(e?.date || (e?.createdAt ? String(e.createdAt).slice(0, 10) : '')).slice(0, 10);
}
/** Colour flag by money direction: in is green, out is red, zero plain. */
const moneyTone = (x) => (Number(x) > 0 ? 'positive' : Number(x) < 0 ? 'negative' : '');
/** A walk-in may carry a name for tracing; never required, never a customer. */
const walkInNameOf = (r) => {
  const rec = Array.isArray(r) ? r.find(x => x && x.walkInName && String(x.walkInName).trim()) : r;
  return rec && rec.walkInName ? String(rec.walkInName).trim() : '';
};
/** Who an entry belongs to on screen: the customer, else the walk-in name. */
const entryWho = (r, nameById) => r && r.customer
  ? ((nameById && nameById.get(r.customer)) || 'Unknown customer')
  : (walkInNameOf(r) || 'Walk-in sale');
/** Cash/transfer split of a payment, for display. */
function paymentSplitText(record) {
  if (!record || record.kind !== 'payment') return null;
  const { cash, transfer } = paymentSplitParts(record);
  if (!cash && !transfer) return null;
  const parts = [];
  if (cash) parts.push('Cash ' + formatMoney(cash));
  if (transfer) parts.push('Transfer ' + formatMoney(transfer));
  return parts.join(' · ');
}

/** The one sales identity, used on Home, Stock Book, Reports, History and
 * Owner so no surface can disagree:
 *   recorded sales = goods on today's entries (credit lines, delivery
 *     excluded), net of discount per unit. Live the moment an entry saves,
 *     paid or credit — Paid Now never reduces it.
 *   counted sales = evening stock movement x selling price, less the same
 *     discounts. Only exists once an evening count is entered, and it is
 *     the only place walk-in sales with no entry show up.
 *   sales (net) = the greater of the two. The counted figure can only
 *     raise the recorded floor, never erase sales already recorded, and
 *     the two are never added together (that would double-count entries).
 *   gross sales = net sales + discounts given, so gross / discount / net
 *     always reconcile on every surface that shows them.
 *   Sales is one figure: customer and walk-in goods together, never split
 *   into sections on screen.
 * A counted figure below recorded sales is a variance (evening count,
 * prices or entries need checking), stated openly, never hidden. */
function salesIdentity({ entries = [], stock = [], from, to }) {
  const inRange = (d) => { const x = String(d || '').slice(0, 10); return x && x >= from && x <= to; };
  let recordedGross = 0, discount = 0, recordedNet = 0, recordedUnits = 0, deliveryCharges = 0;
  let creditGross = 0, creditNet = 0, walkInNet = 0, creditDeliveryCharges = 0;
  for (const e of entries) {
    if (!isGoodsLine(e)) continue;
    if (!inRange(entryDay(e))) continue;
    const delivery = entryDelivery(e);
    deliveryCharges += delivery;
    if (e.kind === 'credit') creditDeliveryCharges += delivery;
    if (delivery > 0) continue;
    recordedGross += entryGross(e);
    discount += entryDiscount(e);
    recordedNet += Number(e.amount) || 0;
    if (e.kind === 'credit') { creditGross += entryGross(e); creditNet += Number(e.amount) || 0; }
    else walkInNet += Number(e.amount) || 0;
    const qty = Number(e.quantity);
    recordedUnits += Number.isFinite(qty) && qty > 0 ? qty : 1;
  }
  let countedGross = 0, countedUnits = 0, hasCounted = false, stockChecksFlagged = 0;
  for (const r of stock) {
    if (!inRange(r.date)) continue;
    const checks = stockChecks(r);
    if (!checks.ok) stockChecksFlagged++;
    // Counted sales exist only once an evening count (or a sold figure)
    // exists. A morning-only row, even a legacy one storing sales 0, is
    // not a count and must not trigger a mismatch warning.
    if (r.eveningStock == null && r.sold == null) continue;
    const gross = checks.expectedSales ?? (r.salesAmount == null ? null : Number(r.salesAmount));
    if (gross == null || !Number.isFinite(gross)) continue;
    hasCounted = true;
    countedGross += gross;
    countedUnits += checks.expectedSold ?? Number(r.sold) ?? 0;
  }
  const countedNet = hasCounted ? countedGross - discount : null;
  const netSales = Math.max(0, recordedNet, countedNet ?? 0);
  return {
    recordedGross, discount, recordedNet, recordedUnits, deliveryCharges,
    creditGross, creditNet, walkInNet, creditDeliveryCharges,
    countedGross: hasCounted ? countedGross : null, countedNet, countedUnits, hasCounted,
    grossSales: netSales + discount, netSales,
    // Internal only, never a displayed section: sales not on credit.
    immediateSales: netSales - creditNet,
    unrecordedSales: netSales - recordedNet,
    unitsSold: Math.max(recordedUnits, countedUnits),
    // Gross-basis shortfall: discount belongs to the entries, so a counted
    // gross of 0 against recorded gross G is a G mismatch, never G+discount.
    countedShortfall: hasCounted && recordedGross > countedGross ? recordedGross - countedGross : 0,
    stockChecksFlagged,
  };
}

/**
 * Stock checks, computed at read time, never stored. Expected sold is
 * morning minus evening; expected sales is sold x unit price. A difference
 * is flagged with its size, never silently corrected.
 */
function stockChecks(r) {
  const morning = Number(r.morningStock), evening = r.eveningStock == null ? null : Number(r.eveningStock);
  const sold = r.sold == null ? null : Number(r.sold);
  const price = r.unitPrice == null ? null : Number(r.unitPrice);
  const sales = r.salesAmount == null ? null : Number(r.salesAmount);
  const additions = Number(r.additions) || 0;
  const expectedSold = (Number.isFinite(morning) && evening != null) ? morning + additions - evening : null;
  const soldDiff = (expectedSold != null && sold != null) ? sold - expectedSold : null;
  const expectedSales = (sold != null && price != null) ? sold * price : null;
  const salesDiff = (expectedSales != null && sales != null) ? sales - expectedSales : null;
  return { expectedSold, soldDiff, expectedSales, salesDiff,
    ok: (soldDiff == null || soldDiff === 0) && (salesDiff == null || salesDiff === 0) };
}

/** Proper reconciliation for a period, one identity used on Stock, History,
 * Reports and Owner so the pages cannot disagree:
 *   gross sales (recorded entries live; evening stock count can raise it)
 *   - discounts given on credit orders
 *   = net sales
 *   Sales is one figure on every surface; walk-in and customer goods are
 *   never split into sections.
 * Money that should have come in over the period:
 *   sales the count revealed + payments received (cash/transfer, incl.
 *   old debts and Paid Now) + bottle deposits taken - refunds - expenses.
 * Delivery charges are not stock: they sit on the order as their own
 * credit line, owed by the customer, stated separately and kept out of
 * goods credit so the stock identity still balances. Expenses are money
 * taken out of the register, stated by category.
 * Deposits held are a liability, never income or profit. Only recorded
 * payment/deposit splits are stated. Credit exceeding net stock sales is
 * flagged, never hidden. */
function computeReconciliation({ entries = [], stock = [], deposits = [], expenses = [], from, to }) {
  const inRange = (d) => { const s = String(d || '').slice(0, 10); return s && s >= from && s <= to; };
  const identity = salesIdentity({ entries, stock, from, to });
  const grossCredit = identity.creditGross, discount = identity.discount;
  const netCredit = identity.creditNet, deliveryCharges = identity.deliveryCharges;
  let paymentsCash = 0, paymentsTransfer = 0, paymentsTotal = 0, paymentsUnsplit = 0, walkInPayments = 0;
  for (const e of entries) {
    if (!inRange(entryDay(e))) continue;
    if (e.kind === 'payment') {
      const { amount, cash, transfer, unsplit } = paymentSplitParts(e);
      paymentsCash += cash; paymentsTransfer += transfer; paymentsTotal += amount;
      paymentsUnsplit += unsplit;
      if (!e.customer) walkInPayments += amount;
    }
  }
  let depositsTakenCash = 0, depositsTakenTransfer = 0, refundsCash = 0, refundsTransfer = 0;
  for (const d of deposits) {
    if (inRange(d.date)) {
      depositsTakenCash += Number(d.depositCash) || 0;
      depositsTakenTransfer += Number(d.depositTransfer) || 0;
    }
    const log = bottleReturnLog(d);
    if (log.length) {
      for (const x of log) {
        if (!inRange(x.date)) continue;
        refundsCash += Number(x.cash) || 0;
        refundsTransfer += Number(x.transfer) || 0;
      }
    } else if (inRange(d.returnedDate)) {
      refundsCash += Number(d.refundCash) || 0;
      refundsTransfer += Number(d.refundTransfer) || 0;
    }
  }
  const depositsTaken = depositsTakenCash + depositsTakenTransfer;
  const refunds = refundsCash + refundsTransfer;
  let expensesCash = 0, expensesTransfer = 0, expensesTotal = 0, expensesUnsplit = 0;
  const expenseByCategory = new Map();
  for (const x of expenses) {
    if (!inRange(x.date || (x.createdAt ? String(x.createdAt).slice(0, 10) : ''))) continue;
    const cash = Number(x.cashAmount) || 0, transfer = Number(x.transferAmount) || 0;
    const amount = Number(x.amount) || 0;
    expensesCash += cash; expensesTransfer += transfer; expensesTotal += amount;
    if (cash + transfer < amount) expensesUnsplit += amount - cash - transfer;
    const cat = String(x.category || 'Other').trim() || 'Other';
    expenseByCategory.set(cat, (expenseByCategory.get(cat) || 0) + amount);
  }
  const expensesByCategory = [...expenseByCategory.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  const netSales = identity.netSales;
  const immediateSales = identity.immediateSales;
  const expectedMoneyIn = identity.unrecordedSales + paymentsTotal + depositsTaken - refunds - expensesTotal;
  const held = bottleTotalsAsOf(deposits, to);
  return {
    from, to, grossSales: identity.grossSales, netSales,
    recordedNet: identity.recordedNet, countedNet: identity.countedNet,
    countedShortfall: identity.countedShortfall, hasCounted: identity.hasCounted,
    unitsSold: identity.unitsSold, stockChecksFlagged: identity.stockChecksFlagged,
    grossCredit, discount, netCredit, deliveryCharges, immediateSales,
    walkInNet: identity.walkInNet, walkInPayments, unrecordedSales: identity.unrecordedSales,
    expensesCash, expensesTransfer, expensesTotal, expensesUnsplit, expensesByCategory,
    paymentsCash, paymentsTransfer, paymentsTotal, paymentsUnsplit,
    depositsTakenCash, depositsTakenTransfer, depositsTaken,
    refundsCash, refundsTransfer, refunds,
    expectedMoneyIn,
    netCash: paymentsCash + depositsTakenCash - refundsCash - expensesCash,
    netTransfer: paymentsTransfer + depositsTakenTransfer - refundsTransfer - expensesTransfer,
    receivablesChange: netCredit + identity.creditDeliveryCharges - (paymentsTotal - walkInPayments),
    bottlesOwed: held.bottlesOwed, cratesOwed: held.cratesOwed || 0,
    depositsHeld: held.depositsHeld, overdueBottles: held.overdue || 0,
    overdueCrates: held.overdueCrates || 0,
    creditExceedsNetSales: identity.countedShortfall,
  };
}
async function reconcilePeriod(from, to) {
  const [entries, stock, deposits, expenses] = await Promise.all([
    db.Entry.list(), db.StockDay.list(), db.BottleDeposit.list(),
    db.Expense ? db.Expense.list() : Promise.resolve([])]);
  return computeReconciliation({ entries, stock, deposits, expenses, from, to });
}
/** Reconciliation lines shared by History / Reports / Owner / Stock. */
function reconciliationLines(r, { profit = null } = {}) {
  const lines = [
    'Gross sales: ' + formatMoney(r.grossSales) + ' (' + r.unitsSold + ' units)',
    'Discounts given: −' + formatMoney(r.discount),
    'Net sales: ' + formatMoney(r.netSales),
    'Net credit given: ' + formatMoney(r.netCredit)
      + (r.discount > 0 ? ' (gross ' + formatMoney(r.grossCredit) + ')' : ''),
    'Delivery charges: ' + formatMoney(r.deliveryCharges || 0),
    ...(r.countedShortfall > 0
      ? ['⚠ Counted stock sales are ' + formatMoney(r.countedShortfall)
        + ' below recorded entry sales — closing count, prices or entries need checking'] : []),
    'Payments received, cash: ' + formatMoney(r.paymentsCash),
    'Payments received, transfer: ' + formatMoney(r.paymentsTransfer),
    ...(r.paymentsUnsplit > 0 ? ['Payments received, unsplit: ' + formatMoney(r.paymentsUnsplit)] : []),
    'Payments received, total: ' + formatMoney(r.paymentsTotal),
    'Bottle deposits taken, cash: ' + formatMoney(r.depositsTakenCash),
    'Bottle deposits taken, transfer: ' + formatMoney(r.depositsTakenTransfer),
    'Bottle deposits taken, total: ' + formatMoney(r.depositsTaken),
    'Bottle refunds paid, cash: −' + formatMoney(r.refundsCash),
    'Bottle refunds paid, transfer: −' + formatMoney(r.refundsTransfer),
    'Bottle refunds paid, total: −' + formatMoney(r.refunds),
    ...((r.expensesByCategory || []).map(x => 'Expense — ' + x.category + ': −' + formatMoney(x.amount))),
    'Expenses paid out, cash: −' + formatMoney(r.expensesCash || 0),
    'Expenses paid out, transfer: −' + formatMoney(r.expensesTransfer || 0),
    ...((r.expensesUnsplit || 0) > 0 ? ['Expenses paid out, unsplit: −' + formatMoney(r.expensesUnsplit)] : []),
    'Expenses paid out, total: −' + formatMoney(r.expensesTotal || 0),
    'Net cash (payments + deposits − refunds − expenses, cash): ' + formatMoney(r.netCash),
    'Net transfer (payments + deposits − refunds − expenses, transfer): ' + formatMoney(r.netTransfer),
    'Expected money in (sales the count revealed + payments + deposits − refunds − expenses): ' + formatMoney(r.expectedMoneyIn),
    'Bottles owed: ' + r.bottlesOwed + (r.overdueBottles ? ' (' + r.overdueBottles + ' overdue)' : ''),
    'Crates owed: ' + r.cratesOwed + (r.overdueCrates ? ' (' + r.overdueCrates + ' overdue)' : ''),
    'Deposits held: ' + formatMoney(r.depositsHeld) + ' (held for customers, not income)',
  ];
  if (r.stockChecksFlagged) lines.push('⚠ Stock checks flagged: ' + r.stockChecksFlagged + ' record(s) disagree with stock movement or sold × price');
  if (profit) lines.push(...profit);
  return lines;
}
/** One figure row: label left, value right, tabular. kind: total|hero|warn|note */
function figureRow(label, value, kind = '') {
  const row = el('div', 'sk-figure-row' + String(kind).split(' ').filter(Boolean).map(k => ' sk-figure-row--' + k).join(''));
  row.appendChild(el('span', 'sk-figure-row__label', label));
  if (value != null && value !== '') {
    row.appendChild(el('span', 'sk-sep', ': '));
    // A trailing parenthetical is a sub-figure, never part of the value:
    // "2,372,000 (gross 2,402,700)" stacks gross under the net figure
    // instead of squeezing the label into a wrapped clump.
    const text = String(value);
    const m = text.match(/^(.*?)\s*\(([^()]+)\)$/);
    const valueEl = el('span', 'sk-figure-row__value');
    valueEl.appendChild(el('span', 'sk-figure-row__main', m ? m[1] : text));
    if (m) valueEl.appendChild(el('span', 'sk-figure-row__sub', m[2]));
    row.appendChild(valueEl);
  }
  return row;
}
function figureGroup(title, rows) {
  const group = el('div', 'sk-figure-group');
  group.appendChild(el('div', 'sk-figure-group__title', title));
  for (const row of rows) if (row) group.appendChild(row);
  return group;
}
/** One time-range control everywhere (Owner, Reports, History): equal
 * segments in one track, current raised, wrapping to a second row when
 * there are too many to sit comfortably. No dropdowns, no half-width
 * period buttons. */
function makeRangeControl(options, current, onPick, ariaLabel) {
  const row = el('div', 'sk-segmented sk-range-control');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', ariaLabel);
  row.style.setProperty('--range-cols', String(Math.min(options.length, 4)));
  const paint = (key) => {
    row.innerHTML = '';
    for (const o of options) {
      const b = el('button', 'sk-segmented__option' + (o.key === key ? ' sk-segmented__option--current' : ''), o.short || o.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', o.key === key ? 'true' : 'false');
      b.addEventListener('click', () => { paint(o.key); onPick(o.key); });
      row.appendChild(b);
    }
  };
  paint(current);
  row.setCurrent = paint;
  return row;
}
/** Range + date + print grouped in one card, same order on every page. */
function controlsCard(...children) {
  const card = el('section', 'sk-controls-card sk-no-print');
  for (const c of children) if (c) card.appendChild(c);
  return card;
}
/** Reconciliation as grouped figure cards, not a wall of text. Same figures
 *  as reconciliationLines (print), one identity everywhere. */
function reconciliationCard(r, title, opts = {}) {
  const card = el('section', 'sk-detail-notes sk-reconciliation');
  card.appendChild(el('div', 'sk-detail-title', title));
  card.appendChild(figureGroup('Sales', [
    figureRow('Gross sales', formatMoney(r.grossSales) + ' (' + r.unitsSold + ' units)'),
    figureRow('Discounts given', '−' + formatMoney(r.discount), r.discount > 0 ? 'negative' : ''),
    figureRow('Net sales', formatMoney(r.netSales), 'total'),
    figureRow('Net credit given', formatMoney(r.netCredit)
      + (r.discount > 0 ? ' (gross ' + formatMoney(r.grossCredit) + ')' : ''),
      r.netCredit > 0 ? 'negative' : ''),
    figureRow('Delivery charges', formatMoney(r.deliveryCharges || 0), (r.deliveryCharges || 0) > 0 ? 'positive' : ''),
    r.countedShortfall > 0
      ? figureRow('⚠ Counted stock sales are ' + formatMoney(r.countedShortfall)
          + ' below recorded entry sales — closing count, prices or entries need checking', null, 'warn')
      : null,
  ]));
  card.appendChild(figureGroup('Money in', [
    figureRow('Payments, cash', formatMoney(r.paymentsCash), r.paymentsCash > 0 ? 'positive' : ''),
    figureRow('Payments, transfer', formatMoney(r.paymentsTransfer), r.paymentsTransfer > 0 ? 'positive' : ''),
    r.paymentsUnsplit > 0 ? figureRow('Payments, unsplit', formatMoney(r.paymentsUnsplit)) : null,
    figureRow('Payments received', formatMoney(r.paymentsTotal), 'total' + (r.paymentsTotal > 0 ? ' positive' : '')),
    figureRow('Deposits taken, cash', formatMoney(r.depositsTakenCash), r.depositsTakenCash > 0 ? 'positive' : ''),
    figureRow('Deposits taken, transfer', formatMoney(r.depositsTakenTransfer), r.depositsTakenTransfer > 0 ? 'positive' : ''),
    figureRow('Deposits taken', formatMoney(r.depositsTaken), 'total' + (r.depositsTaken > 0 ? ' positive' : '')),
    figureRow('Refunds paid, cash', '−' + formatMoney(r.refundsCash), r.refundsCash > 0 ? 'negative' : ''),
    figureRow('Refunds paid, transfer', '−' + formatMoney(r.refundsTransfer), r.refundsTransfer > 0 ? 'negative' : ''),
    figureRow('Refunds paid', '−' + formatMoney(r.refunds), 'total' + (r.refunds > 0 ? ' negative' : '')),
    figureRow('Net cash', formatMoney(r.netCash), moneyTone(r.netCash)),
    figureRow('Net transfer', formatMoney(r.netTransfer), moneyTone(r.netTransfer)),
    figureRow('Expected money in', formatMoney(r.expectedMoneyIn), 'hero ' + moneyTone(r.expectedMoneyIn)),
    el('div', 'sk-figure-note', 'Sales the count revealed + payments + deposits taken − refunds − expenses. Net cash and net transfer are the register movement.'),
  ]));
  card.appendChild(figureGroup('Expenses', [
    ...((r.expensesByCategory || []).map(x => figureRow(x.category, '−' + formatMoney(x.amount), 'negative'))),
    figureRow('Paid out, cash', '−' + formatMoney(r.expensesCash || 0), (r.expensesCash || 0) > 0 ? 'negative' : ''),
    figureRow('Paid out, transfer', '−' + formatMoney(r.expensesTransfer || 0), (r.expensesTransfer || 0) > 0 ? 'negative' : ''),
    (r.expensesUnsplit || 0) > 0 ? figureRow('Paid out, unsplit', '−' + formatMoney(r.expensesUnsplit)) : null,
    figureRow('Expenses total', '−' + formatMoney(r.expensesTotal || 0), 'total' + ((r.expensesTotal || 0) > 0 ? ' negative' : '')),
    el('div', 'sk-figure-note', 'Money taken out of the register.'),
  ]));
  card.appendChild(figureGroup('Bottles and deposits', [
    figureRow('Bottles owed', String(r.bottlesOwed) + (r.overdueBottles ? ' (' + r.overdueBottles + ' overdue)' : '')),
    figureRow('Crates owed', String(r.cratesOwed) + (r.overdueCrates ? ' (' + r.overdueCrates + ' overdue)' : '')),
    figureRow('Deposits held', formatMoney(r.depositsHeld), 'total'),
    el('div', 'sk-figure-note', 'Held for customers, not income.'),
  ]));
  if (r.stockChecksFlagged) {
    card.appendChild(figureRow('⚠ Stock checks flagged: ' + r.stockChecksFlagged
      + ' record(s) disagree with stock movement or sold × price', null, 'warn'));
  }
  if (opts.profit) {
    const p = opts.profit;
    if (Array.isArray(p)) {
      card.appendChild(figureGroup('Profit', p.map(line => {
        const at = line.indexOf(': ');
        return at > 0 ? figureRow(line.slice(0, at), line.slice(at + 2)) : el('div', 'sk-figure-note', line);
      })));
    } else {
      card.appendChild(figureGroup('Profit', [
        figureRow('Cost of goods sold', '−' + formatMoney(p.cost), p.cost > 0 ? 'negative' : ''),
        figureRow('Profit after discounts', formatMoney(p.profit), 'total ' + moneyTone(p.profit)),
        figureRow('Delivery charges', '+' + formatMoney(p.delivery || 0), (p.delivery || 0) > 0 ? 'positive' : ''),
        figureRow('Expenses', '−' + formatMoney(p.expenses || 0), (p.expenses || 0) > 0 ? 'negative' : ''),
        figureRow('Profit after expenses', formatMoney(p.profit + (p.delivery || 0) - (p.expenses || 0)), 'hero ' + moneyTone(p.profit + (p.delivery || 0) - (p.expenses || 0))),
        p.excludedSales > 0
          ? el('div', 'sk-figure-note', 'Only goods with cost set. Sales without cost '
              + formatMoney(p.excludedSales) + ' excluded.')
          : null,
        el('div', 'sk-figure-note', 'Deposits held are not profit. Discounts are those recorded on entries.'),
      ]));
    }
  }
  return card;
}

// Low / out of stock: the warning level is per good (Good.lowStockAt),
// set in Owner, because it is relative among goods. No global level.
// Blank means no low warning for that good; out of stock still flags at zero.
try { window.localStorage.removeItem('konto-low-stock-global'); } catch (_) { /* old global level, gone */ }
function lowBenchmark(good) {
  const own = good && good.lowStockAt != null && good.lowStockAt !== '' ? Number(good.lowStockAt) : null;
  return own != null && Number.isFinite(own) && own >= 0 ? own : null;
}
function stockStatus(onHand, benchmark) {
  if (onHand == null || !Number.isFinite(Number(onHand))) return { key: 'uncounted', label: 'Not counted' };
  const n = Number(onHand);
  if (n <= 0) return { key: 'out', label: 'Out of stock' };
  if (benchmark != null && n <= benchmark) return { key: 'low', label: 'Low stock' };
  return { key: 'available', label: 'Available' };
}
/** Entries sold for one item on/after (or after) a date: credit quantity. */
function entriesSoldSince(entries, itemName, fromDate, inclusive = true) {
  const key = String(itemName || '').trim().toLowerCase();
  let sold = 0;
  for (const e of entries || []) {
    if (!isGoodsLine(e) || entryDelivery(e) > 0) continue;
    if (String(e.item || '').trim().toLowerCase() !== key) continue;
    const d = String(e.date || (e.createdAt ? String(e.createdAt).slice(0, 10) : '')).slice(0, 10);
    if (!d || (inclusive ? d < fromDate : d <= fromDate)) continue;
    const qty = Number(e.quantity);
    sold += Number.isFinite(qty) && qty > 0 ? qty : 1;
  }
  return sold;
}
/**
 * Live on-hand per good. Latest morning + brought in, minus entries sold
 * since that morning. An evening count overrides the entry maths and
 * reconciles against it: variance is stated, never hidden. An evening
 * count from an earlier day then loses only later entries.
 */
function latestOnHand(records, entries = []) {
  const map = new Map();
  const sorted = records.slice().sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id));
  for (const r of sorted) {
    const key = String(r.item || '').trim().toLowerCase();
    if (!key || map.has(key)) continue;
    const morning = r.morningStock != null && r.morningStock !== '' && Number.isFinite(Number(r.morningStock))
      ? Number(r.morningStock) : null;
    const brought = Number(r.additions) || 0;
    const evening = r.eveningStock != null && r.eveningStock !== '' && Number.isFinite(Number(r.eveningStock))
      ? Number(r.eveningStock) : null;
    if (morning == null && evening == null) continue;
    let onHand, detail, entriesSold = 0, expected = null, variance = null;
    if (evening != null) {
      entriesSold = entriesSoldSince(entries, r.item, String(r.date || ''), false);
      onHand = evening - entriesSold;
      if (morning != null) {
        const soldThatDay = entriesSoldSince(entries, r.item, String(r.date || ''), true) - entriesSold;
        expected = morning + brought - soldThatDay;
        variance = evening - expected;
      }
      detail = onHand + ' on hand · closing count ' + evening
        + (entriesSold ? ' − entries sold since ' + entriesSold : '')
        + (variance == null ? '' : variance === 0
          ? ' · reconciles with entries'
          : ' · entries expected ' + expected + ', difference ' + (variance > 0 ? '+' : '') + variance);
    } else {
      entriesSold = entriesSoldSince(entries, r.item, String(r.date || ''), true);
      onHand = morning + brought - entriesSold;
      detail = onHand + ' on hand · opening ' + morning
        + (brought ? ' + brought in ' + brought : '')
        + ' − entries sold ' + entriesSold;
    }
    map.set(key, { onHand, date: r.date, detail, entriesSold, expected, variance });
  }
  return map;
}

function todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');
}

/** Tiny string hash (djb2) — enough to detect schema changes. */
function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return String(h >>> 0);
}

function clearView() {
  scrollToTop();
  viewEl.innerHTML = '';
  viewEl.classList.remove('view-enter');
  // force reflow so the animation replays
  void viewEl.offsetWidth;
  viewEl.classList.add('view-enter');
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}


// ---------------------------------------------------------------------------
// Offline indicator — always visible, never scary
// ---------------------------------------------------------------------------

function updateIndicator() {
  if (navigator.onLine) {
    indicatorEl.className = 'offline-indicator is-online';
    indicatorEl.textContent = 'Online';
  } else {
    indicatorEl.className = 'offline-indicator is-offline';
    indicatorEl.textContent = 'Offline — records are saved in this browser';
  }
}
window.addEventListener('online', updateIndicator);
window.addEventListener('offline', updateIndicator);
updateIndicator();

// ---------------------------------------------------------------------------
// Schema hash — the regeneration shimmer
// ---------------------------------------------------------------------------

const SCHEMA_HASH_KEY = 'konto-schema-hash';

function readStoredHash() {
  try { return window.localStorage.getItem(SCHEMA_HASH_KEY); }
  catch (_) { return null; }
}

function storeHash(h) {
  try { window.localStorage.setItem(SCHEMA_HASH_KEY, h); }
  catch (_) { /* private mode must never break the app */ }
}

function showRegenerationShimmer() {
  clearView();
  const line = el('p', 'sk-shimmer-line', 'Rebuilt from its schema');
  viewEl.appendChild(line);
  for (let i = 0; i < 3; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }
}

// ---------------------------------------------------------------------------
// Tab bar / view router
// ---------------------------------------------------------------------------

let currentView = 'home';

// Owner section: separate PIN, salted hash on this device only (kit/lock.js),
// never in the backup. Unlocked state lives in memory only and locks the
// moment the owner section is left or the app is hidden.
const ownerLock = createLock({ app: 'konto-owner' });
let ownerUnlocked = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) ownerUnlocked = false;
});

async function renderView(viewName, params = {}) {
  if (viewName !== 'owner') ownerUnlocked = false; // owner section locks on leave
  currentView = viewName;
  clearHeroHeadline();
  clearView();

  switch (viewName) {
    case 'home':        return renderHomeView();
    case 'profile':     return renderProfileView();
    case 'settings':    return renderSettingsView();
    case 'setup':       return renderSetupView();
    case 'customers':   return renderCustomersView();
    case 'customer':    return renderCustomerDetailView(params.customerId, params);
    case 'entries':     return renderEntriesView(params);
    case 'addEntries':  return renderAddEntriesView(params);
    case 'recordPayment': return renderRecordPaymentView(params);
    case 'owing':       return renderOwingView();
    case 'reports':     return renderReportsView(params);
    case 'history':     return renderHistoryView();
    case 'stock':       return renderStockView(params);
    case 'expenses':    return renderExpensesView(params);
    case 'cashTrace':   return renderCashTraceView(params);
    case 'goods':       return renderOwnerView(params); // goods and prices live in Owner only
    case 'owner':       return renderOwnerView(params);
    default:            return renderHomeView();
  }
}

// Logical hierarchy: back (button, browser, iPhone edge-swipe) lands on
// the parent of the page on screen, never on the previously visited page.
function kontoParentOf(view, params = {}) {
  switch (view) {
    case 'home': return null;
    case 'customer': return { view: 'customers' };
    case 'addEntries':
    case 'recordPayment':
      if (params.from === 'customer' && params.customerId) {
        return { view: 'customer', params: { customerId: params.customerId } };
      }
      if (params.from === 'customers') return { view: 'customers' };
      if (params.from === 'entries') return { view: 'entries' };
      return { view: 'home' };
    case 'entries':
      return params.customerId
        ? { view: 'customer', params: { customerId: params.customerId } }
        : { view: 'home' };
    case 'cashTrace':
      return params.from === 'reports'
        ? { view: 'reports', params: { date: params.date } }
        : { view: 'home' };
    default:
      // customers, owing, reports, history, stock, expenses, owner,
      // profile, settings, setup: all sit directly under Home.
      return { view: 'home' };
  }
}
const nav = createNav({
  render: (view, params) => renderView(view, params),
  parentOf: kontoParentOf,
});
function navigate(viewName, params = {}) { nav.go(viewName, params); }

// ---------------------------------------------------------------------------
// Customers view
// ---------------------------------------------------------------------------

const personName = (r) => composePersonName(r);
const byPersonName = (a, b) => personName(a).localeCompare(personName(b), undefined, { sensitivity: 'base' });
const byLastName = (a, b) => String(a.lastName || '').localeCompare(String(b.lastName || ''), undefined, { sensitivity: 'base' })
  || String(a.firstName || '').localeCompare(String(b.firstName || ''), undefined, { sensitivity: 'base' });
const plural = (n, one, many) => (n === 1 ? one : many);
const byDateDesc = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id);
const byBalanceDesc = (a, b) => ((Number(b.balance) || 0) - (Number(a.balance) || 0)) || byPersonName(a, b);
const byRecentDesc = (a, b) => b.id - a.id;
const byDateAsc = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id);
const byAmountDesc = (a, b) => ((Number(b.amount) || 0) - (Number(a.amount) || 0)) || byDateDesc(a, b);

function totalsFromEnriched(enrichedCustomers) { let outstanding = 0, owingCount = 0, advanceTotal = 0, advanceCount = 0; for (const e of enrichedCustomers) { const b = Number(e.balance) || 0; if (b > 0) { outstanding += b; owingCount++; } if (b < 0) { advanceTotal += -b; advanceCount++; } } return { outstanding, owingCount, advanceTotal, advanceCount }; }

function reminderMessage(customer, balance) { const first = customer.firstName || composePersonName(customer).split(' ')[0] || ''; return 'Good day ' + first + ', this is a reminder that you have ' + formatMoney(balance) + ' outstanding for goods taken on credit. Thank you.'; }

function whatsAppUrl(customer, balance) { let digits = String(customer.phone || '').replace(/\D/g, ''); if (digits.startsWith('0')) digits = '234' + digits.slice(1); return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(reminderMessage(customer, balance)); }

function emailReminderUrl(customer, balance) { return 'mailto:' + customer.email + '?subject=' + encodeURIComponent('Your balance at ' + (profile.displayName() || 'Konto')) + '&body=' + encodeURIComponent(reminderMessage(customer, balance)); }

async function deleteCustomerWithEntries(customer) { try { const entries = await db.Entry.list({ customer: customer.id }); const deposits = await db.BottleDeposit.list({ customer: customer.id }); const name = composePersonName(customer); if (entries.length === 0) { if (!confirm('Delete "' + name + '"? This cannot be undone.')) return false; } else { const n = entries.length; if (!confirm(name + ' has ' + n + ' ' + (n === 1 ? 'entry' : 'entries') + '. Deleting this customer will also delete all ' + n + ' ' + (n === 1 ? 'entry' : 'entries') + '. This cannot be undone.')) return false; for (const entry of entries) await db.Entry.remove(entry.id); } for (const d of deposits) await db.BottleDeposit.remove(d.id); await db.Customer.remove(customer.id); return true; } catch (err) { alert('Delete failed: ' + err); return false; } }

/**
 * Advance money taken on one day: the net increase in the book's total advances
 * caused by that day's entries and payments, never below zero. Uses the same
 * entry data and the same totals function as Home's hero (totalsFromEnriched),
 * over every customer's balance at the day before and at the end of the day.
 */
async function advancesToday(day) {
  const entries = await db.Entry.list();
  const before = new Map(), after = new Map();
  for (const e of entries) {
    const d = e.date ? String(e.date) : (e.createdAt ? String(e.createdAt).slice(0, 10) : '');
    if (!d || d > day) continue;
    if (!e.customer || (e.kind !== 'credit' && e.kind !== 'payment')) continue;
    const amt = Number(e.amount) || 0, signed = e.kind === 'payment' ? -amt : amt;
    after.set(e.customer, (after.get(e.customer) || 0) + signed);
    if (d < day) before.set(e.customer, (before.get(e.customer) || 0) + signed);
  }
  const asList = (m) => [...m.values()].map((balance) => ({ balance }));
  return Math.max(0, totalsFromEnriched(asList(after)).advanceTotal - totalsFromEnriched(asList(before)).advanceTotal);
}


/**
 * Cash / Transfer Today trace: every record behind the Home figure, so a
 * book-versus-Konto difference can be found line by line. Headline is the
 * channel part of today's payment entries only. Deposits, refunds and
 * expenses move the register but are not payments, so they sit below it
 * and land on register net. Cash dated yesterday or tomorrow, the other
 * channel's part, and any unsplit remainder are named as not counted:
 * a payment saved with the wrong date or split shows up there, not lost.
 */
async function renderCashTraceView(params = {}) {
  const mode = params.mode === 'transfer' ? 'transfer' : 'cash';
  const other = mode === 'cash' ? 'transfer' : 'cash';
  const label = mode === 'cash' ? 'Cash' : 'Transfer';
  // Any day can be traced, not only today: the daily report opens the
  // trace for its own date, so yesterday's cash is as checkable as today's.
  const today = /^\d{4}-\d{2}-\d{2}$/.test(params.date || '') ? params.date : todayISO();
  const isToday = today === todayISO();
  const dayWord = isToday ? 'Today' : formatDateDisplay(today);
  viewEl.appendChild(viewHeader(label + ' trace',
    () => nav.backTo(params.from === 'reports' ? 'reports' : 'home',
      params.from === 'reports' ? { date: today } : {}),
    params.from === 'reports' ? '← Reports' : '← Home'));
  const shift = (days) => {
    const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
  };
  const [customers, entries, deposits, expenses] = await Promise.all([
    db.Customer.list(), db.Entry.list(), db.BottleDeposit.list(),
    db.Expense ? db.Expense.list() : Promise.resolve([])]);
  const nameById = new Map(customers.map((c) => [c.id, personName(c)]));
  const nameOf = (id) => nameById.get(id) || 'Walk-in sale';
  const money = computeReconciliation({ entries, deposits, expenses, from: today, to: today });
  const headline = mode === 'cash' ? money.paymentsCash : money.paymentsTransfer;
  const net = mode === 'cash' ? money.netCash : money.netTransfer;
  const depIn = mode === 'cash' ? money.depositsTakenCash : money.depositsTakenTransfer;
  const refunds = mode === 'cash' ? money.refundsCash : money.refundsTransfer;
  const expOut = mode === 'cash' ? money.expensesCash : money.expensesTransfer;

  const payRows = [], notCounted = [];
  for (const e of entries) {
    if (e.kind !== 'payment') continue;
    const day = entryDay(e), parts = paymentSplitParts(e);
    const mine = parts[mode], theirs = parts[other];
    const who = entryWho(e, nameById) + (e.orderNo ? ' · Order #' + e.orderNo : '');
    if (day === today) {
      if (mine > 0) payRows.push(figureRow(who, formatMoney(mine)
        + (theirs > 0 ? ' (' + other + ' ' + formatMoney(theirs) + ' counted under '
          + (other === 'cash' ? 'Cash' : 'Transfer') + ' ' + dayWord + ')' : ''), 'positive'));
      else if (theirs > 0) notCounted.push(figureRow(who + ' — paid by ' + other + ' that day',
        formatMoney(theirs)));
      if (parts.unsplit > 0) notCounted.push(figureRow(
        who + ' — no cash/transfer split recorded for this part', formatMoney(parts.unsplit), 'warn'));
    } else if ((day === shift(-1) || day === shift(1)) && mine > 0) {
      notCounted.push(figureRow(who + ' — dated ' + (day === shift(-1) ? 'the day before' : 'the day after')
        + ' (' + formatDateDisplay(day) + ')', formatMoney(mine), 'warn'));
    }
  }
  const depRows = deposits.filter((d) => String(d.date || '').slice(0, 10) === today
    && (Number(mode === 'cash' ? d.depositCash : d.depositTransfer) || 0) > 0)
    .map((d) => figureRow('Bottle deposit — ' + nameOf(d.customer),
      formatMoney(Number(mode === 'cash' ? d.depositCash : d.depositTransfer) || 0), 'positive'));
  const refundRows = [];
  for (const d of deposits) {
    const log = bottleReturnLog(d);
    const rows = log.length ? log.filter((x) => String(x.date || '').slice(0, 10) === today)
      : (String(d.returnedDate || '').slice(0, 10) === today
        ? [{ cash: d.refundCash, transfer: d.refundTransfer }] : []);
    for (const x of rows) {
      const amt = Number(x[mode]) || 0;
      if (amt > 0) refundRows.push(figureRow('Bottle refund — ' + nameOf(d.customer),
        '−' + formatMoney(amt), 'negative'));
    }
  }
  const expRows = expenses.filter((x) => String(x.date
    || (x.createdAt ? String(x.createdAt).slice(0, 10) : '')).slice(0, 10) === today
    && (Number(mode === 'cash' ? x.cashAmount : x.transferAmount) || 0) > 0)
    .map((x) => figureRow('Expense — ' + (x.category || 'Other'),
      '−' + formatMoney(Number(mode === 'cash' ? x.cashAmount : x.transferAmount) || 0), 'negative'));

  const card = el('section', 'sk-detail-notes sk-figure-card');
  card.appendChild(el('div', 'sk-detail-title', label + ' — ' + historyRangeLabel(today, today)));
  card.appendChild(figureGroup('Payments counted', [
    ...(payRows.length ? payRows : [el('div', 'sk-figure-note', 'No ' + mode + ' payments dated ' + formatDateDisplay(today) + '.')]),
    figureRow(label + (isToday ? ' Today' : ' that day'), formatMoney(headline), 'hero ' + moneyTone(headline)),
    el('div', 'sk-figure-note', 'Exactly the ' + mode + ' part of payment entries dated '
      + formatDateDisplay(today) + '. A payment dated another day, or split to '
      + other + ', is not in this figure.'),
  ]));
  card.appendChild(figureGroup('Register movement', [
    figureRow('Payments, ' + mode, formatMoney(headline), moneyTone(headline)),
    ...(depRows.length ? depRows : [figureRow('Bottle deposits taken, ' + mode, formatMoney(depIn))]),
    ...(refundRows.length ? refundRows : [figureRow('Bottle refunds paid, ' + mode, '−' + formatMoney(refunds))]),
    ...(expRows.length ? expRows : [figureRow('Expenses paid out, ' + mode, '−' + formatMoney(expOut))]),
    figureRow('Register net, ' + mode, formatMoney(net), 'total ' + moneyTone(net)),
    el('div', 'sk-figure-note', 'What the register should have gained in ' + mode
      + ' that day: payments + deposits − refunds − expenses.'),
  ]));
  if (notCounted.length) {
    card.appendChild(figureGroup('Not counted in ' + label + (isToday ? ' Today' : ' that day'), [
      ...notCounted,
      el('div', 'sk-figure-note', 'If the written book and Konto disagree, check these first: '
        + 'wrong date on the entry, or the split entered under the other channel.'),
    ]));
  }
  viewEl.appendChild(card);
}

async function renderHomeView() {
  const customers = await db.Customer.list();
  const enrichedAll = [];
  for (const c of customers) enrichedAll.push(await db.Customer.withComputed(c));
  const { outstanding, owingCount, advanceTotal } = totalsFromEnriched(enrichedAll);
  const today = todayISO();
  const allEntries = await db.Entry.list();
  const todays = allEntries.filter((e) => entryDay(e) === today);
  const advanceToday = await advancesToday(today);
  // Paid / Cash / Transfer Today come from the same reconciliation
  // identity as Reports and History, over today's entries only, so
  // Cash Today is exactly the cash on today's payment entries
  // (Paid Now, Record Payment and walk-in payments, legacy payments
  // counted as cash). Bottle deposits, refunds and expenses are not
  // entries, so they stay out of the headline and show as the
  // register net underneath when they move cash or transfer today.
  const money = computeReconciliation({
    entries: allEntries,
    deposits: await db.BottleDeposit.list(),
    expenses: db.Expense ? await db.Expense.list() : [],
    from: today, to: today });
  const paidToday = money.paymentsTotal;
  const cashToday = money.paymentsCash, transferToday = money.paymentsTransfer;
  const registerSub = (net, headline) =>
    (net !== headline ? 'register net ' + formatMoney(net) + ' · ' : '') + 'tap to trace';
  // Sales Today is net after discount, live from entries; the evening
  // stock count can only raise it (walk-in sales), never zero it.
  const identity = salesIdentity({
    entries: todays, stock: await db.StockDay.list({ date: today }), from: today, to: today });
  const salesToday = identity.netSales, creditToday = identity.creditNet;
  const moneyNode = (x) => { const v = document.createElement('span'); fillMoney(v, formatMoney(x)); return v; };
  setHeroHeadline({
    label: 'Total Outstanding',
    value: moneyNode(outstanding),
    amount: outstanding,
    glanceLabel: 'Outstanding',
    sub: owingCount ? `${owingCount} customer${owingCount === 1 ? '' : 's'} owing` : 'Nobody owes you',
    secondary: { label: 'Customer Advances', value: moneyNode(advanceTotal), amount: advanceTotal, glanceLabel: 'Advances' },
  });
  // Sales Today is all sales net after discount (paid or credit), live
  // from entries and raised by the evening count. Credit Today is the
  // recorded goods part. Advances Today sits last.
  const stats = [
    { label: 'Sales Today', value: moneyNode(salesToday) },
    { label: 'Credit Today', value: moneyNode(creditToday), tone: creditToday > 0 ? 'negative' : '' },
    { label: 'Paid Today', value: moneyNode(paidToday), tone: paidToday > 0 ? 'positive' : '' },
    { label: 'Cash Today', value: moneyNode(cashToday), tone: cashToday > 0 ? 'positive' : '',
      sub: registerSub(money.netCash, cashToday), subTone: moneyTone(money.netCash),
      onClick: () => navigate('cashTrace', { mode: 'cash' }) },
    { label: 'Transfer Today', value: moneyNode(transferToday), tone: transferToday > 0 ? 'positive' : '',
      sub: registerSub(money.netTransfer, transferToday), subTone: moneyTone(money.netTransfer),
      onClick: () => navigate('cashTrace', { mode: 'transfer' }) },
    { label: 'Advances Today', value: moneyNode(advanceToday), tone: advanceToday > 0 ? 'positive' : '' },
  ];
  const pivots = [
    { label: 'Customers', view: 'customers', icon: 'people', detail: `${customers.length} customer${customers.length === 1 ? '' : 's'} on your book` },
    { label: 'Add Entries', view: 'addEntries', icon: 'plus', detail: 'Goods out to a customer' },
    { label: 'Record Payment', view: 'recordPayment', icon: 'payment', detail: 'Money in' },
    { label: 'Entries', view: 'entries', icon: 'chart', detail: 'Every order and payment' },
    { label: 'Who Owes Me', view: 'owing', icon: 'owing', detail: owingCount ? `${owingCount} owing` : 'All settled' },
    { label: 'Reports', view: 'reports', icon: 'chart', detail: 'Statements and totals' },
    { label: 'History', view: 'history', icon: 'chart', detail: 'Day, week or month look-back' },
    { label: 'Stock Book', view: 'stock', icon: 'chart', detail: salesToday ? 'Sales today ' + formatMoney(salesToday) : 'Opening, closing, sold, sales' },
    { label: 'Expenses', view: 'expenses', icon: 'payment', detail: 'Money out of the register' },
    { label: 'Owner', view: 'owner', icon: 'chart', detail: 'Goods and prices · PIN required' },
  ];
  const homeEl = renderHome({
    identity: profile.displayName(),
    stats,
    pivots,
    notice: autoBackup.renderPrompt(),
    setupPrompt: profile.displayName() ? null : { label: 'Set up your shop profile', view: 'profile' },
    onNavigate: (v, params) => navigate(v, { ...(params || {}), ...((v === 'addEntries' || v === 'recordPayment') ? { from: 'home' } : {}) }),
  });
  viewEl.appendChild(homeEl);
  // Price check stays out of the way: one discreet button, then a sheet.
  // Selling price only. Cost never renders here, and no list shows until
  // the user actually searches.
  const goods = (await db.Good.list()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const priceBar = el('div', 'sk-price-check-bar');
  const priceButton = el('button', 'sk-price-check-button');
  priceButton.type = 'button';
  priceButton.setAttribute('aria-haspopup', 'dialog');
  priceButton.setAttribute('aria-expanded', 'false');
  priceButton.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg><span>Check price</span>';
  priceBar.appendChild(priceButton);

  const priceSheet = el('div', 'sk-price-sheet');
  priceSheet.hidden = true;
  const priceBackdrop = el('button', 'sk-price-sheet__backdrop');
  priceBackdrop.type = 'button';
  priceBackdrop.setAttribute('aria-label', 'Close price check');
  const pricePanel = el('section', 'sk-price-sheet__panel');
  pricePanel.setAttribute('role', 'dialog');
  pricePanel.setAttribute('aria-modal', 'true');
  pricePanel.setAttribute('aria-label', 'Check price');
  const priceHead = el('div', 'sk-price-sheet__head');
  priceHead.appendChild(el('div', 'sk-price-sheet__title', 'Check price'));
  const priceClose = el('button', 'sk-price-sheet__close', '×');
  priceClose.type = 'button';
  priceClose.setAttribute('aria-label', 'Close price check');
  priceHead.appendChild(priceClose);
  pricePanel.appendChild(priceHead);
  const priceSearch = document.createElement('input');
  priceSearch.type = 'search';
  priceSearch.className = 'sk-input sk-price-sheet__search';
  priceSearch.placeholder = 'Search a good…';
  priceSearch.setAttribute('aria-label', 'Price check search');
  priceSearch.autocomplete = 'off';
  pricePanel.appendChild(priceSearch);
  const priceResults = el('div', 'sk-price-sheet__results');
  priceResults.setAttribute('aria-live', 'polite');
  pricePanel.appendChild(priceResults);
  priceSheet.append(priceBackdrop, pricePanel);

  const paintPrices = () => {
    const q = priceSearch.value.trim().toLowerCase();
    priceResults.innerHTML = '';
    if (!goods.length) {
      priceResults.appendChild(el('div', 'sk-price-sheet__empty', 'No goods yet. Owner adds goods and selling prices.'));
      return;
    }
    if (!q) {
      priceResults.appendChild(el('div', 'sk-price-sheet__empty', 'Type a good to see its selling price.'));
      return;
    }
    const hits = goods.filter(g => String(g.name).toLowerCase().includes(q)).slice(0, 8);
    if (!hits.length) {
      priceResults.appendChild(el('div', 'sk-price-sheet__empty', 'No good matches that search.'));
      return;
    }
    for (const g of hits) {
      const row = el('div', 'sk-price-sheet__row');
      row.appendChild(el('span', 'sk-price-sheet__name', g.name));
      row.appendChild(el('span', 'sk-price-sheet__price', formatMoney(g.sellingPrice)));
      priceResults.appendChild(row);
    }
  };
  const closePriceSheet = () => {
    if (priceSheet.hidden) return;
    priceSheet.hidden = true;
    priceButton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onPriceKeydown);
    priceButton.focus();
  };
  const onPriceKeydown = (event) => {
    if (event.key === 'Escape') closePriceSheet();
  };
  const openPriceSheet = () => {
    priceSearch.value = '';
    paintPrices();
    priceSheet.hidden = false;
    priceButton.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onPriceKeydown);
    priceSearch.focus();
  };
  priceButton.addEventListener('click', openPriceSheet);
  priceClose.addEventListener('click', closePriceSheet);
  priceBackdrop.addEventListener('click', closePriceSheet);
  priceSearch.addEventListener('input', paintPrices);
  const pivotsEl = homeEl.querySelector('.sk-home-pivots');
  if (pivotsEl) pivotsEl.before(priceBar); else homeEl.appendChild(priceBar);
  document.querySelector('.sk-price-sheet')?.remove();
  document.body.appendChild(priceSheet);
}

function renderProfileView() {
  viewEl.appendChild(viewHeader('Profile', () => nav.backTo('home'), '← Home'));
  const profileHead = profile.renderProfileHeader();
  if (profileHead) viewEl.appendChild(profileHead);
  viewEl.appendChild(profile.renderProfileForm({
    onSaved: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('profile'); },
  }));
}

function renderSetupView() {
  viewEl.appendChild(profile.renderSetupView({
    onDone: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('home'); },
    restore: {
      label: 'Already have a backup? Restore your book',
      driveClientId: DRIVE_CLIENT_ID,
      downloadName: 'Konto Backup.json',
      backup,
      onRestored: () => {
        setCurrency(profile.load().currency || 'NGN');
        profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
        navigate('customers');
      },
    },
  }));
}

// Staged record picture for add/edit forms: sits at the top of the form and
// resets with the form's own Clear/Reset button. getValue() is merged into
// the saved values (add: via stamp, before db.add; edit: right after the
// kit form's update, since the kit form owns that call).
function attachFormPicture(formEl, name, initial) {
  let comp = createRecordPicture({ name, picture: initial || null });
  formEl.prepend(comp.el);
  formEl.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[type="button"]');
    if (!b || !/^(Reset|Clear Form)$/.test(b.textContent.trim())) return;
    const fresh = createRecordPicture({ name, picture: initial || null });
    comp.el.replaceWith(fresh.el);
    comp = fresh;
  });
  return { getValue: () => comp.getValue() };
}

// Create a customer from inside a customer picker. The entry or payment form
// stays in the page, hidden and untouched, while the same Customer form the
// Customers view uses is shown in its place; saving hands the new id back to
// the picker, cancelling hands back nothing and the form reappears as it was.
function newCustomerFromPicker(form) {
  return {
    label: 'Add new customer',
    onCreate: ({ done }) => {
      let addPic = null;
      let formEl = null;
      const finish = (id) => { formEl.remove(); form.style.display = ''; done(id); };
      formEl = formFor('Customer', {
        stamp: () => ({ picture: addPic.getValue() }),
        onSaved: (id) => finish(id),
        onCancel: () => finish(null),
      });
      formEl.classList.add('sk-new-customer-inline');
      addPic = attachFormPicture(formEl, 'New Customer', null);
      form.style.display = 'none';
      form.after(formEl);
    },
  };
}

async function renderCustomersView() {
  viewEl.appendChild(viewHeader('Customers', () => nav.backTo('home'), '← Home'));

  // --- Add customer form (toggle) ---
  let formEl = null;
  const addBtn = el('button', 'btn btn-primary', 'Add Customer');
  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Customer'; return; }
    addBtn.textContent = 'Close Form';
    const pics = new Map();
    formEl = forms.renderBatchForm(schema, 'Customer', {
      noun: 'customers',
      onCard: (card) => {
        const pic = createRecordPicture({ name: 'New Customer', picture: null });
        card.insertBefore(pic.el, card.children[1] || null);
        pics.set(card, pic);
      },
      stamp: (rec, it) => ({ picture: (it.row && pics.get(it.row.box)?.getValue()) ?? null }),
      onSaved: () => navigate('customers'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Customer'; },
    });
    headControls.after(formEl);
  });
  const headControls = headRow(addBtn);
  viewEl.append(headControls);

  // --- Customer list with computed balances ---
  const entryTotals = new Map();
  for (const e of await db.Entry.list()) { if (!e.customer) continue; const t = entryTotals.get(e.customer) || { taken: 0, paid: 0, last: '' }; if (e.kind === 'credit') t.taken += Number(e.amount) || 0; if (e.kind === 'payment') t.paid += Number(e.amount) || 0; if (String(e.date || '') > t.last) t.last = String(e.date || ''); entryTotals.set(e.customer, t); }
  const allCustomerTotals = totalsFromEnriched([...entryTotals.values()].map(t => ({ balance: t.taken - t.paid })));
  const balanceText = (b) => (Number(b) || 0) === 0 ? 'Settled' : formatBalance(b ?? 0);
  const list = listFor('Customer', {
    sorts: [
      { key: 'name', label: 'Name', compare: byPersonName },
      { key: 'lastName', label: 'Last Name', compare: byLastName },
      { key: 'balance', label: 'Biggest Outstanding', compare: byBalanceDesc },
      { key: 'recent', label: 'Recently Added', compare: byRecentDesc },
    ],
    defaultSort: 'name',
    searchFields: ['firstName', 'lastName', 'phone'],
    searchPlaceholder: 'Search customers…',
    onRemove: async (record, refresh) => { const ok = await deleteCustomerWithEntries(record); if (ok) await refresh(); return ok; },
    summary: (rows, { total, filtered }) => { const t = allCustomerTotals; const count = filtered ? rows.length + ' of ' + total : String(rows.length); return [{ value: count, label: plural(rows.length, 'customer', 'customers'), valueFirst: true }, { value: formatMoney(t.outstanding), label: 'outstanding', valueFirst: true, cls: t.outstanding > 0 ? 'sk-stat--negative' : '' }, { value: formatMoney(t.advanceTotal), label: 'advance', valueFirst: true, cls: t.advanceTotal > 0 ? 'sk-stat--positive' : '' }]; },
    expandContent: (record) => { const t = entryTotals.get(record.id); return factList([record.phone && 'Phone: ' + record.phone, record.email && 'Email: ' + record.email, balanceText(record.balance), t && 'Total taken: ' + formatMoney(t.taken), t && 'Total paid: ' + formatMoney(t.paid), t && t.last && 'Last activity: ' + formatDateDisplay(t.last), record.notes && 'Notes: ' + record.notes]); },
    onOpen: (record) => navigate('customer', { customerId: record.id }),
    rowActions: (record, helpers) => { const bal = Number(record.balance) || 0; const actions = [ { label: 'Open', handler: () => navigate('customer', { customerId: record.id }) }, { label: 'Add Entries', handler: () => navigate('addEntries', { customerId: record.id, from: 'customers' }) }, { label: 'Record Payment', handler: () => navigate('recordPayment', { customerId: record.id, from: 'customers' }) }, { label: 'Statement', handler: () => navigate('customer', { customerId: record.id, openForm: 'statement' }) } ]; if (bal > 0) { actions.push({ label: 'Remind on WhatsApp', handler: () => window.open(whatsAppUrl(record, bal), '_blank') }); if (record.email) actions.push({ label: 'Remind by Email', handler: () => { window.location.href = emailReminderUrl(record, bal); } }); } actions.push({ label: 'Edit Customer', handler: () => navigate('customer', { customerId: record.id, openForm: 'edit' }) }); actions.push({ label: 'Delete Customer', danger: true, handler: async () => { if (await deleteCustomerWithEntries(record)) await helpers.refresh(); } }); return actions; },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const title = el('div', 'sk-row-title', personName(record));
      const balanceLine = el('div', null, balanceText(record.balance));
      balanceLine.classList.add('money');
      // An advance renders in the payment green, like the page header.
      if ((Number(record.balance) || 0) < 0) balanceLine.classList.add('sk-kind--payment');
      wrapper.appendChild(title);
      wrapper.appendChild(balanceLine);
      if (typeof record.phone === 'string' && record.phone.trim() !== '') {
        const phoneLine = el('div', null, record.phone);
        wrapper.appendChild(phoneLine);
      }
      return wrapper;
    },
  });
  viewEl.appendChild(list);
}

// ---------------------------------------------------------------------------
// Customer detail view
// ---------------------------------------------------------------------------

async function renderCustomerDetailView(customerId, params = {}) {
  const customer = await db.Customer.get(customerId);
  if (!customer) {
    viewEl.appendChild(viewHeader('Customer not found', () => nav.backTo('customers')));
    return;
  }
  const enriched = await db.Customer.withComputed(customer);

  // --- Header: a quiet back link, then the name standing alone ---
  const backBtn = el('button', 'btn-text', '← Back');
  backBtn.addEventListener('click', () => nav.backTo('customers'));
  const topRow = el('div', 'sk-detail-top');
  topRow.appendChild(backBtn);
  viewEl.appendChild(topRow);
  const balN = Number(enriched.balance) || 0;
  let initials = ((customer.firstName || '')[0] || '') + ((customer.lastName || '')[0] || '');
  if (!initials) { const words = personName(customer).trim().split(/\s+/).filter(Boolean); initials = (words[0] ? words[0][0] : '') + (words[1] ? words[1][0] : ''); }
  const head = el('section', 'detail-head');
  const headTop = el('div', 'detail-head-top');
  const picture = createRecordPicture({
    name: personName(customer),
    picture: customer.picture || null,
    onCommit: async (pic) => { await db.Customer.update(customer.id, { picture: pic }); navigate('customer', { customerId }); },
  });
  headTop.appendChild(picture.el);
  const nameWrap = el('div');
  nameWrap.appendChild(el('h1', 'detail-name', personName(customer)));
  if (customer.phone) nameWrap.appendChild(el('p', 'detail-meta', customer.phone));
  if (customer.email) nameWrap.appendChild(el('p', 'detail-meta', customer.email));
  headTop.appendChild(nameWrap);
  head.appendChild(headTop);
  if (enriched.lastActivity) {
    head.appendChild(el('p', 'detail-meta',
      `Last activity: ${formatDateDisplay(enriched.lastActivity)}`));
  }
  const figClass = 'detail-figure' + (balN > 0 ? ' detail-figure--owed' : balN < 0 ? ' detail-figure--advance' : '');
  const fig = el('div', figClass); fillMoney(fig, balN === 0 ? 'Settled' : formatBalance(enriched.balance)); head.appendChild(fig);
  viewEl.appendChild(head);
  if (customer.notes) { const notes = el('section', 'sk-detail-notes'); notes.appendChild(el('div', 'sk-detail-notes__label', 'Notes')); notes.appendChild(el('div', null, customer.notes)); viewEl.appendChild(notes); }

  // --- Actions: one primary, one even row, one quiet management row ---
  const addEntriesBtn = el('button', 'btn btn-primary', 'Add Entries');
  const recordPaymentBtn = el('button', 'btn', 'Record Payment');

  const actionsRow = el('div', 'detail-actions');
  const statementBtn = el('button', 'btn', 'Statement');
  actionsRow.append(addEntriesBtn, recordPaymentBtn, statementBtn);
  if (balN > 0) {
    const remind = el('a', 'btn sk-whatsapp-remind', 'Remind on WhatsApp');
    remind.target = '_blank';
    remind.rel = 'noopener';
    remind.href = whatsAppUrl(customer, balN);
    remind.classList.add('action-full');
    actionsRow.appendChild(remind);
    if (customer.email) { const mail = el('a', 'btn', 'Remind by Email'); mail.href = emailReminderUrl(customer, balN); mail.classList.add('action-full'); actionsRow.appendChild(mail); }
  }
  completeActionRows(actionsRow);
  viewEl.appendChild(actionsRow);

  const manageRow = el('div', 'detail-manage');
  const editCustomerBtn = el('button', 'btn-text', 'Edit customer');
  const deleteCustomerBtn = el('button', 'btn-text btn-text-danger', 'Delete customer');
  manageRow.append(editCustomerBtn, deleteCustomerBtn);
  topRow.appendChild(manageRow); // back link and page management share one row

  // Forms open below the header block, above the entries list.
  const formAnchor = actionsRow;

  // --- Statement report (document presentation) ---
  statementBtn.addEventListener('click', async () => {
    clearView();
    viewEl.appendChild(viewHeader('Statement', () => navigate('customer', { customerId })));
    const printBtn = el('button', 'btn', 'Print');
    printBtn.style.margin = '0 0 16px 0';
    printBtn.addEventListener('click', () => window.print());
    viewEl.appendChild(printBtn);
    const doc = await renderStatementDocument(customerId, personName(customer));
    viewEl.appendChild(doc);
  });

  // --- Edit customer form ---
  let editForm = null;
  editCustomerBtn.addEventListener('click', () => {
    if (editForm) { editForm.remove(); editForm = null; return; }
    let editPic = null;
    editForm = formFor('Customer', {
      record: customer,
      onSaved: async () => {
        const pic = editPic.getValue();
        if (pic !== (customer.picture || null)) await db.Customer.update(customerId, { picture: pic });
        navigate('customer', { customerId });
      },
      onCancel: () => { editForm.remove(); editForm = null; },
    });
    editPic = attachFormPicture(editForm, personName(customer), customer.picture);
    formAnchor.after(editForm);
  });

  // --- Add Entries and Record Payment each open their own screen, with this customer in context ---
  addEntriesBtn.addEventListener('click', () => navigate('addEntries', { customerId, from: 'customer' }));
  recordPaymentBtn.addEventListener('click', () => navigate('recordPayment', { customerId, from: 'customer' }));

  // --- Delete customer ---
  deleteCustomerBtn.addEventListener('click', async () => {
    if (await deleteCustomerWithEntries(customer)) navigate('customers');
  });

  if (params.openForm === 'statement') statementBtn.click();
  else if (params.openForm === 'edit') editCustomerBtn.click();

  // --- Their entries, filtered by customer ---
  const editEntry = async (record) => {
    const records = record.orderId
      ? (await db.Entry.list({ customer: record.customer }))
          .filter(e => e.orderId === record.orderId)
      : [record];
    const title = record.orderNo != null ? `Edit Order #${record.orderNo}` : 'Edit Entry';
    const BACK = () => navigate('customer', { customerId });
    const SAVED = () => navigate('entries', { customerId });
    const closeOverlay = async () => { if (await confirmDiscard()) { nav.setOverlayCloser(null); BACK(); } };
    const wrapCb = (fn) => () => { nav.setOverlayCloser(null); fn(); };
    if (record.kind === 'payment') {
      clearView();
      viewEl.appendChild(viewHeader('Edit Payment', closeOverlay));
      viewEl.appendChild(makePaymentForm({
        editPayment: record,
        customerName: personName(customer),
        onCancel: wrapCb(BACK),
        onSaved: wrapCb(SAVED),
        onDeleted: wrapCb(SAVED),
      }));
      nav.setOverlayCloser(closeOverlay);
      return;
    }
    clearView();
    viewEl.appendChild(viewHeader(title, closeOverlay));
    viewEl.appendChild(makeBatchEntryForm({
      customerId: record.customer,
      editOrder: records,
      onCancel: wrapCb(BACK),
      onSaved: wrapCb(SAVED),
      onDeleted: wrapCb(SAVED),
    }));
    nav.setOverlayCloser(closeOverlay);
  };
  const entryList = listFor('Entry', {
    sorts: [
      { key: 'newest', label: 'Newest', compare: byDateDesc },
      { key: 'oldest', label: 'Oldest', compare: byDateAsc },
      { key: 'amount', label: 'Biggest Amount', compare: byAmountDesc },
    ],
    defaultSort: 'newest',
    filter: { customer: customerId },
    summary: entriesSummary,
    groupActions: (records, helpers) => { const credits = records.filter(r => isGoodsLine(r)); const payments = records.filter(r => r.kind === 'payment'); if (credits.length) return [ { label: 'Edit Order', handler: () => editEntry(records[0]) }, { label: 'Delete Order', danger: true, handler: async () => { if (await deleteOrderRecords(credits, payments)) await helpers.refresh(); } } ]; if (payments.length) return [ { label: 'Edit Payment', handler: () => editEntry(payments[0]) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(payments[0])) await helpers.refresh(); } } ]; return []; },
    rowActions: (record, helpers) => record.kind === 'payment' ? [ { label: 'Edit Payment', handler: () => editEntry(record) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(record)) await helpers.refresh(); } } ] : [ { label: 'Edit Entry', handler: () => editEntry(record) }, { label: record.orderId ? 'Delete Order' : 'Delete Entry', danger: true, handler: async () => { if (await deleteOrderRecords([record], [])) await helpers.refresh(); } } ],
    expandContent: (record) => factList([record.kind === 'payment' ? 'Payment: ' + formatDateDisplay(record.date) : ['Item', entryItemText(record, 'goods')], record.kind === 'payment' ? null : 'Date: ' + formatDateDisplay(record.date), 'Amount: ' + formatMoney(record.amount), discountText(record), paymentSplitText(record), record.note && String(record.note).trim() ? 'Note: ' + String(record.note).trim() : null]),
    onEdit: editEntry,
    groupBy: entryGroupBy,
    groupRepresentative: entryGroupRepresentative,
    renderGroup: (records, helpers) => entryGroupContent(records, helpers, null, { back: () => navigate('customer', { customerId }) }),
    renderItem: (record) => entryContent(record),
  });
  const timeline = await renderCustomerTimeline(customerId);
  if (timeline) viewEl.appendChild(timeline);
  const bottleSection = await renderBottleSection(customerId, () => navigate('customer', { customerId }));
  if (bottleSection) viewEl.appendChild(bottleSection);
  viewEl.appendChild(entryList);
}

/**
 * The customer's timeline: every goods, delivery and payment line in
 * order, with the balance after each one. Nothing disappears when a
 * debtor pays: the line that settles the balance reads Settled, with
 * its date, and the full history stays. Newest first on screen.
 */
async function renderCustomerTimeline(customerId) {
  const entries = (await db.Entry.list({ customer: customerId }))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id));
  if (!entries.length) return null;
  let balance = 0;
  let lastSettled = null;
  const rows = entries.map((e) => {
    const before = balance;
    const amount = Number(e.amount) || 0;
    balance += e.kind === 'payment' ? -amount : amount;
    const settledHere = before > 0 && balance === 0;
    if (settledHere) lastSettled = e.date;
    return { e, amount, balanceAfter: balance, settledHere };
  });
  const wrap = el('section', 'sk-detail-notes sk-timeline');
  wrap.appendChild(el('div', 'sk-detail-title', 'Timeline'));
  const finalBalance = rows[rows.length - 1].balanceAfter;
  wrap.appendChild(el('p', 'sk-muted-line',
    finalBalance === 0 && lastSettled
      ? 'Settled on ' + formatDateDisplay(lastSettled) + '. The full history stays below.'
      : finalBalance < 0
        ? 'In advance by ' + formatMoney(-finalBalance) + '. The full history stays below.'
        : 'Still owing ' + formatMoney(finalBalance)
          + (lastSettled ? '. Last settled on ' + formatDateDisplay(lastSettled) + '.' : '.')));
  for (const { e, amount, balanceAfter, settledHere } of rows.slice().reverse()) {
    const row = el('div', 'sk-timeline-row');
    const main = el('div', 'sk-timeline-main');
    const label = e.kind === 'payment'
      ? 'Payment' + (paymentSplitText(e) ? ' (' + paymentSplitText(e) + ')' : '')
      : (isDeliveryLine(e) ? 'Delivery charge' : entryItemText(e, 'goods'));
    const labelEl = el('div', 'sk-timeline-label');
    labelEl.appendChild(el('span', null, label));
    if (e.kind !== 'payment' && e.orderNo != null) {
      labelEl.appendChild(el('span', 'sk-timeline-sep', '·'));
      labelEl.appendChild(el('span', null, 'Order #' + e.orderNo));
    }
    main.appendChild(labelEl);
    const dateEl = el('div', 'sk-timeline-date');
    dateEl.appendChild(el('span', null, formatDateDisplay(e.date)));
    if (settledHere) {
      dateEl.appendChild(el('span', 'sk-timeline-sep', '·'));
      dateEl.appendChild(el('span', null, 'Settled'));
    }
    main.appendChild(dateEl);
    row.appendChild(main);
    const figures = el('div', 'sk-timeline-figures');
    figures.appendChild(el('div', 'sk-timeline-amount',
      (e.kind === 'payment' ? '−' : '+') + formatMoney(amount)));
    figures.appendChild(el('div', 'sk-timeline-balance',
      'Balance ' + (balanceAfter === 0 ? 'Settled'
        : balanceAfter > 0 ? formatMoney(balanceAfter) + ' owing'
        : formatMoney(-balanceAfter) + ' in advance')));
    row.appendChild(figures);
    if (settledHere) row.classList.add('sk-timeline-row--settled');
    wrap.appendChild(row);
  }
  return wrap;
}

// ---------------------------------------------------------------------------
// Statement document — business document presentation
// ---------------------------------------------------------------------------

/**
 * Render the customerStatement report as a document: the kit report element
 * with class 'statement', preceded by a .statement-head letterhead.
 */
async function renderStatementDocument(customerId, customerName) {
  const reportEl = await reports.renderReport(schema, 'customerStatement', { recordId: customerId });
  reportEl.querySelector('h2')?.remove();
  // Merge quantity × item @ unit price into the Item cell; drop the
  // separate Quantity and Unit Price columns on the statement only.
  try {
    const data = await reports.getReportData(schema, 'customerStatement', { recordId: customerId });
    if (data.rows.length > 0) {
      const headCells = [...reportEl.querySelectorAll('thead th')];
      const labels = headCells.map(th => th.textContent);
      const itemIdx = labels.indexOf('Item');
      const qtyIdx = labels.indexOf('Quantity');
      const priceIdx = labels.indexOf('Unit Price');
      if (itemIdx >= 0) {
        const bodyRows = reportEl.querySelectorAll('tbody tr');
        data.rows.forEach((row, i) => {
          const tr = bodyRows[i];
          if (!tr || row.quantity == null || row.unitPrice == null) return;
          const cells = tr.querySelectorAll('td');
          if (cells[itemIdx]) cells[itemIdx].textContent = entryItemText(row, 'goods');
        });
        const drop = [qtyIdx, priceIdx].filter(i => i >= 0).sort((a, b) => b - a);
        for (const idx of drop) {
          headCells[idx].remove();
          bodyRows.forEach(tr => { const c = tr.querySelectorAll('td'); if (c[idx]) c[idx].remove(); });
        }
      }
      // Signed amounts and a running balance column.
      const liveLabels = [...reportEl.querySelectorAll('thead th')].map(th => th.textContent);
      const amountIdx = liveLabels.indexOf('Amount');
      const rows = reportEl.querySelectorAll('tbody tr');
      if (amountIdx >= 0) {
        data.rows.forEach((row, i) => {
          const c = rows[i] && rows[i].querySelectorAll('td')[amountIdx];
          if (c) c.textContent = `${row.kind === 'payment' ? '−' : '+'} ${formatMoney(row.amount)}`;
        });
      }
      // Order reference column, just before Item: "Order #N" on each line,
      // so a printed line can be matched back to its order.
      const orderLabels = [...reportEl.querySelectorAll('thead th')].map(th => th.textContent);
      const itemCol = orderLabels.indexOf('Item');
      if (itemCol >= 0) {
        const hr = reportEl.querySelector('thead tr');
        if (hr) {
          const th = document.createElement('th');
          th.textContent = 'Order';
          th.className = 'col-order';
          hr.insertBefore(th, hr.children[itemCol] || null);
          data.rows.forEach((row, i) => {
            const tr = rows[i];
            if (!tr) return;
            const td = document.createElement('td');
            td.textContent = row.orderNo != null ? `Order #${row.orderNo}` : '—';
            td.className = 'col-order';
            td.dataset.label = 'Order';
            tr.insertBefore(td, tr.children[itemCol] || null);
          });
        }
      }
      const headRow = reportEl.querySelector('thead tr');
      if (headRow) {
        const th = document.createElement('th');
        th.textContent = 'Outstanding';
        th.className = 'col-money';
        headRow.appendChild(th);
      }
      let running = 0;
      data.rows.forEach((row, i) => {
        running += row.kind === 'payment' ? -row.amount : row.amount;
        const tr = rows[i];
        if (!tr) return;
        const td = document.createElement('td');
        td.textContent = formatRunningBalance(running);
        td.className = 'col-money';
        td.dataset.label = 'Outstanding';
        tr.appendChild(td);
      });
    }
  } catch (_) { /* the statement still renders without the merged format */ }
  reportEl.classList.add('statement');

  // Letterhead
  const head = el('div', 'statement-head');
  head.appendChild(el('div', 'statement-head__business', profile.displayName() || 'Konto'));
  const prof = profile.load();
  if (prof.shopAddress) head.appendChild(el('div', 'statement-head__meta', prof.shopAddress));
  if (prof.businessPhone) head.appendChild(el('div', 'statement-head__meta', prof.businessPhone));
  head.appendChild(el('div', 'statement-head__title', 'Customer Statement'));
  head.appendChild(el('div', 'statement-head__meta', 'Customer: ' + customerName));
  head.appendChild(el('div', 'statement-head__meta', 'Date: ' + formatDateDisplay(todayISO())));

  const wrap = el('div');
  wrap.className = 'statement-wrap';
  wrap.appendChild(head);
  wrap.appendChild(reportEl);
  const lh = profile.renderLetterhead();
  lh.classList.add('sk-letterhead--printonly');
  wrap.insertBefore(lh, wrap.firstChild);
  const pt = el('div', 'sk-print-title', 'Customer Statement');
  wrap.insertBefore(pt, lh.nextSibling);
  // Print standard: details block (customer, period covered, date), bordered
  // table, closing footer. Screen shows none of the three additions.
  let period = 'No entries yet';
  try {
    const data = await reports.getReportData(schema, 'customerStatement', { recordId: customerId });
    const dates = data.rows.map(r => String(r.date || '')).filter(Boolean).sort();
    if (dates.length) {
      period = dates[0] === dates[dates.length - 1]
        ? formatDateDisplay(dates[0])
        : formatDateDisplay(dates[0]) + ' – ' + formatDateDisplay(dates[dates.length - 1]);
    }
  } catch (_) { /* period stays at its plain default */ }
  const dl = el('dl', 'sk-pd-details');
  for (const [k, v] of [['Customer', customerName], ['Period Covered', period], ['Date', formatDateDisplay(todayISO())]]) {
    const row = el('div', 'sk-pd-details__row');
    row.append(el('dt', null, k), el('dd', null, v));
    dl.appendChild(row);
  }
  wrap.insertBefore(dl, pt.nextSibling);
  const tbl = reportEl.querySelector('table');
  if (tbl) {
    tbl.classList.add('sk-pd-table');
    // The customer is named once, in the details block: the printed table
    // does not repeat her name on every line (design rule 17).
    const custIdx = [...tbl.querySelectorAll('thead th')].findIndex(th => th.textContent === 'Customer');
    if (custIdx >= 0) for (const tr of tbl.querySelectorAll('tr')) tr.children[custIdx]?.classList.add('sk-pd-omit');
  }
  wrap.classList.add('sk-pd');
  try {
    const data = await reports.getReportData(schema, 'customerStatement', { recordId: customerId });
    const credits = data.rows.filter(r => r.kind === 'credit');
    const disc = orderDiscount(credits);
    const deliveryTotal = orderDelivery(credits);
    if (deliveryTotal > 0) {
      wrap.appendChild(el('p', 'sk-muted-line',
        'Delivery charges on this statement: ' + formatMoney(deliveryTotal)
        + ', shown separate from goods. The balance includes them.'));
    }
    if (disc > 0) {
      const net = credits.reduce((s, r) => s + (Number(r.amount) || 0), 0) - deliveryTotal;
      wrap.appendChild(el('p', 'sk-muted-line',
        'Discounts on this statement: gross ' + formatMoney(orderGross(credits) - deliveryTotal)
        + ', discount −' + formatMoney(disc) + ', net credit ' + formatMoney(net)
        + '. Amounts above are net; the balance is what is owed.'));
    }
  } catch (_) { /* statement stands without the discount note */ }
  wrap.appendChild(printFoot('Konto'));
  return wrap;
}

// ---------------------------------------------------------------------------
// Entries view
// ---------------------------------------------------------------------------

async function renderEntriesView(params = {}) {
  viewEl.appendChild(viewHeader('Entries', () => nav.backTo('home'), '← Home'));

  // --- Actions sit above the list: each opens its own screen ---
  const addBtn = el('button', 'btn btn-primary', 'Add Entries');
  const payBtn = el('button', 'btn', 'Record Payment');
  addBtn.addEventListener('click', () => navigate('addEntries', { from: 'entries' }));
  payBtn.addEventListener('click', () => navigate('recordPayment', { from: 'entries' }));
  viewEl.appendChild(headRow(addBtn, payBtn));

  // --- Customer filter select ---
  const selectRow = el('div');
  selectRow.className = 'sk-filter-row';
  selectRow.style.cssText = 'display:flex;gap:10px;margin-bottom:6px;flex-wrap:wrap;';

  const label = el('label', null, 'Show:');
  label.style.cssText = 'font-weight:600;align-self:center;';

  const picker = forms.createRefPicker({
    schema,
    target: 'Customer',
    placeholder: 'All customers',
    pinnedOption: { value: '', label: 'All customers' },
    recentsKey: 'konto.pickerRecents.entriesFilter',
    onChange: () => renderList(),
  });
  picker.style.cssText = 'flex:1;min-width:180px;';

  const customers = [...(await db.Customer.list())].sort(byPersonName);
  const customerNameById = new Map(customers.map((c) => [c.id, personName(c)]));
  if (params.customerId) picker.value = String(params.customerId);

  selectRow.appendChild(label);
  selectRow.appendChild(picker);
  viewEl.appendChild(selectRow);

  // Entries open on today: yesterday's entries do not show on a new day.
  // Pick another date to see that day, or All dates for the whole book.
  let selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(params.date || '') ? params.date : todayISO();
  let allDates = !!params.allDates;
  const dateRow = el('div', 'sk-filter-row');
  dateRow.style.cssText = 'display:flex;gap:10px;margin-bottom:6px;flex-wrap:wrap;align-items:center;';
  const dateLabel = el('label', null, 'Date:');
  dateLabel.style.cssText = 'font-weight:600;';
  const dateInput = el('input', 'sk-input');
  dateInput.type = 'date';
  dateInput.value = selectedDate;
  dateInput.setAttribute('aria-label', 'Entries date');
  dateInput.style.cssText = 'flex:1;min-width:160px;';
  const allBtn = el('button', 'btn', 'All dates');
  allBtn.type = 'button';
  const paintAllBtn = () => {
    allBtn.textContent = allDates ? 'Showing all dates' : 'All dates';
    allBtn.setAttribute('aria-pressed', allDates ? 'true' : 'false');
    dateInput.disabled = allDates;
  };
  dateInput.addEventListener('change', () => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) {
      selectedDate = dateInput.value; allDates = false; paintAllBtn(); renderList();
    }
  });
  allBtn.addEventListener('click', () => { allDates = !allDates; paintAllBtn(); renderList(); });
  paintAllBtn();
  dateRow.append(dateLabel, dateInput, allBtn);
  viewEl.appendChild(dateRow);

  // --- Entries list container (re-rendered on filter change) ---
  const listHolder = el('div');
  viewEl.appendChild(listHolder);

  function currentFilter() {
    const filter = {};
    if (picker.value) filter.customer = Number(picker.value);
    if (!allDates) filter.date = selectedDate;
    return Object.keys(filter).length ? filter : null;
  }

  function renderList() {
    listHolder.innerHTML = '';
    const editEntry = async (record) => {
      const records = record.orderId
        ? (record.customer
            ? (await db.Entry.list({ customer: record.customer })).filter(e => e.orderId === record.orderId)
            : (await db.Entry.list()).filter(e => e.orderId === record.orderId))
        : [record];
      const isWalkInOrder = records.some(r => r.kind === 'sale');
      const title = isWalkInOrder ? 'Edit Walk-in Sale' : record.orderNo != null ? `Edit Order #${record.orderNo}` : 'Edit Entry';
      const BACK = () => navigate('entries', { customerId: params.customerId, date: selectedDate, allDates });
      const SAVED = BACK;
      const closeOverlay = async () => { if (await confirmDiscard()) { nav.setOverlayCloser(null); BACK(); } };
      const wrapCb = (fn) => () => { nav.setOverlayCloser(null); fn(); };
      if (record.kind === 'payment' && !isWalkInOrder) {
        clearView();
        viewEl.appendChild(viewHeader('Edit Payment', closeOverlay));
        viewEl.appendChild(makePaymentForm({
          editPayment: record,
          customerName: customerNameById.get(record.customer),
          onCancel: wrapCb(BACK),
          onSaved: wrapCb(SAVED),
          onDeleted: wrapCb(SAVED),
        }));
        nav.setOverlayCloser(closeOverlay);
        return;
      }
      clearView();
      viewEl.appendChild(viewHeader(title, closeOverlay));
      viewEl.appendChild(makeBatchEntryForm({
        customerId: record.customer,
        editOrder: records,
        onCancel: wrapCb(BACK),
        onSaved: wrapCb(SAVED),
        onDeleted: wrapCb(SAVED),
      }));
      nav.setOverlayCloser(closeOverlay);
    };
    listHolder.appendChild(listFor('Entry', {
      summary: entriesSummary,
      searchFields: [
        (r) => entryWho(r, customerNameById), 'walkInName',
        'item', 'note', 'orderNo', 'date',
        (r) => r.kind === 'payment' ? 'payment paid' : r.kind === 'sale' ? 'walk-in sale' : 'credit order',
      ],
      searchPlaceholder: 'Search customer, item, note or order…',
      sorts: [
      { key: 'newest', label: 'Newest', compare: byDateDesc },
      { key: 'oldest', label: 'Oldest', compare: byDateAsc },
      { key: 'amount', label: 'Biggest Amount', compare: byAmountDesc },
    ],
    defaultSort: 'newest',
      filter: currentFilter(),
    groupActions: (records, helpers) => { const credits = records.filter(r => isGoodsLine(r)); const payments = records.filter(r => r.kind === 'payment'); if (credits.length) return [ { label: 'Edit Order', handler: () => editEntry(records[0]) }, { label: 'Delete Order', danger: true, handler: async () => { if (await deleteOrderRecords(credits, payments)) await helpers.refresh(); } } ]; if (payments.length) return [ { label: 'Edit Payment', handler: () => editEntry(payments[0]) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(payments[0])) await helpers.refresh(); } } ]; return []; },
    rowActions: (record, helpers) => record.kind === 'payment' ? [ { label: 'Edit Payment', handler: () => editEntry(record) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(record)) await helpers.refresh(); } } ] : [ { label: 'Edit Entry', handler: () => editEntry(record) }, { label: record.orderId ? 'Delete Order' : 'Delete Entry', danger: true, handler: async () => { if (await deleteOrderRecords([record], [])) await helpers.refresh(); } } ],
    expandContent: (record) => factList([record.customer ? (customerNameById.get(record.customer) && 'Customer: ' + customerNameById.get(record.customer)) : (walkInNameOf(record) ? 'Walk-in: ' + walkInNameOf(record) : 'Walk-in sale — no customer'), record.kind === 'payment' ? 'Payment: ' + formatDateDisplay(record.date) : ['Item', entryItemText(record, 'goods')], record.kind === 'payment' ? null : 'Date: ' + formatDateDisplay(record.date), 'Amount: ' + formatMoney(record.amount), discountText(record), paymentSplitText(record)]),
      onEdit: editEntry,
      groupBy: entryGroupBy,
      groupRepresentative: entryGroupRepresentative,
      renderGroup: (records, helpers) => entryGroupContent(records, helpers, entryWho(records[0], customerNameById), { back: () => navigate('entries', { date: selectedDate, allDates }) }),
      renderItem: (record) => entryContent(record, entryWho(record, customerNameById)),
    }));
  }
  renderList();

}

// ---------------------------------------------------------------------------
// Add Entries and Record Payment: two separate screens, each holding only its own kind's form
// ---------------------------------------------------------------------------

/** Where a standalone entry screen returns to, and where a save lands. */
function entryScreenExits(params) {
  const from = params && params.from;
  const customerId = params && params.customerId;
  if (from === 'customer' && customerId) return { back: () => nav.backTo('customer', { customerId }), backLabel: '← Back', saved: null };
  const savedToEntries = (savedCustomerId, savedDate) => navigate('entries', { customerId: savedCustomerId, date: savedDate || todayISO() });
  if (from === 'customers') return { back: () => nav.backTo('customers'), backLabel: '← Back', saved: savedToEntries };
  if (from === 'entries') return { back: () => nav.backTo('entries'), backLabel: '← Back', saved: savedToEntries };
  return { back: () => nav.backTo('home'), backLabel: '← Home', saved: savedToEntries };
}

async function renderAddEntriesView(params = {}) {
  const exits = entryScreenExits(params);
  viewEl.appendChild(viewHeader('Add Entries', exits.back, exits.backLabel));
  let customer = null;
  if (params.customerId) customer = await db.Customer.get(Number(params.customerId));
  const draftKey = customer ? 'add-entries-customer-' + customer.id : 'add-entries';
  // Walk-in lives inside Add Entries: one switch at the top, no separate
  // tab or pivot. The draft remembers which side was last used.
  const savedDraft = loadDraft(draftKey);
  let walkIn = params.walkIn != null ? !!params.walkIn
    : !!(savedDraft && savedDraft.walkIn);

  const switchRow = el('div', 'sk-segmented');
  switchRow.setAttribute('role', 'group');
  switchRow.setAttribute('aria-label', 'Customer sale or walk-in sale');
  const modeBtns = {};
  for (const [key, label] of [['customer', 'Customer'], ['walkin', 'Walk-in']]) {
    const b = el('button', 'sk-segmented__option', label);
    b.type = 'button';
    b.addEventListener('click', () => setMode(key === 'walkin'));
    modeBtns[key] = b;
    switchRow.appendChild(b);
  }
  viewEl.appendChild(switchRow);
  const modeNote = el('p', 'detail-meta', '');
  viewEl.appendChild(modeNote);
  const holder = el('div');
  viewEl.appendChild(holder);

  let form = null;
  function mount(state) {
    holder.innerHTML = '';
    form = makeBatchEntryForm({
      customerId: customer ? customer.id : null,
      customerName: customer ? personName(customer) : null,
      walkIn,
      onCancel: exits.back,
      onSaved: exits.saved,
      draftKey,
      initialState: state || null,
    });
    const dup = form.querySelector('.sk-form-heading'); if (dup) dup.remove();
    holder.appendChild(form);
    for (const [key, b] of Object.entries(modeBtns)) {
      const active = (key === 'walkin') === walkIn;
      b.classList.toggle('sk-segmented__option--current', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    modeNote.textContent = walkIn
      ? 'Walk-in sale: no customer needed. Add a name if you want to trace this sale later. Goods, discount if any, and the money paid in full.'
      : (customer ? 'Customer: ' + personName(customer) : 'Goods out to a customer, on credit or paid now.');
  }
  function setMode(nextWalkIn) {
    if (nextWalkIn === walkIn) return;
    // Typed lines, date, paid and delivery carry across the switch.
    const state = form && form._collectState ? form._collectState() : null;
    if (state) state.walkIn = nextWalkIn;
    walkIn = nextWalkIn;
    mount(state);
  }
  mount(null);
}

async function renderRecordPaymentView(params = {}) {
  const exits = entryScreenExits(params);
  viewEl.appendChild(viewHeader('Record Payment', exits.back, exits.backLabel));
  let customer = null;
  if (params.customerId) customer = await db.Customer.get(Number(params.customerId));
  const form = makePaymentForm({
    customerId: customer ? customer.id : null,
    customerName: customer ? personName(customer) : null,
    onCancel: exits.back,
    onSaved: exits.saved,
  });
  // The screen's own heading names the job; the form's duplicate heading is dropped.
  const dup = form.querySelector('.sk-form-heading'); if (dup) dup.remove();
  viewEl.appendChild(form);
}

/** Display text for an entry's item: '3 × Bags of Rice @ 50,000' when quantity and unit price are stored, else the plain item text (or the fallback). */
function entryItemText(record, fallback) {
  if (record.quantity != null && record.unitPrice != null) {
    return record.quantity + ' × ' + (record.item || fallback) + ' @ ' + formatMoney(record.unitPrice);
  }
  return record.item || fallback;
}

/** Discount helpers. A discounted order records normally at selling price:
 * each credit line keeps grossAmount, its share of the order discount in
 * discountAmount, and amount = net, so every balance and total that sums
 * amount already reads what the customer truly owes. Legacy lines have no
 * grossAmount: gross is amount plus any discount share. */
/** A goods line: credit to a customer, or a walk-in sale (kind 'sale',
 * no customer, paid in full at the counter). */
const isGoodsLine = (r) => !!r && (r.kind === 'credit' || r.kind === 'sale');
const entryDiscount = (r) => (isGoodsLine(r) ? Number(r.discountAmount) || 0 : 0);
const entryGross = (r) => (isGoodsLine(r)
  ? (r.grossAmount != null ? Number(r.grossAmount) || 0 : (Number(r.amount) || 0) + entryDiscount(r))
  : Number(r && r.amount) || 0);
const entryDiscountPerUnit = (r) => {
  if (!isGoodsLine(r) || entryDiscount(r) <= 0) return 0;
  if (r.discountPerUnit != null && Number(r.discountPerUnit) > 0) return Number(r.discountPerUnit);
  const qty = Number(r.quantity) || 0;
  return qty > 0 ? entryDiscount(r) / qty : 0;
};
const discountText = (r) => (entryDiscount(r) > 0
  ? 'Gross: ' + formatMoney(entryGross(r)) + ' · Discount: −' + formatMoney(entryDiscountPerUnit(r))
    + '/unit × ' + (Number(r.quantity) || 1) + ' = −' + formatMoney(entryDiscount(r))
    + ' · Net: ' + formatMoney(r.amount)
  : null);
const orderDiscount = (credits) => credits.reduce((s, r) => s + entryDiscount(r), 0);
const orderGross = (credits) => credits.reduce((s, r) => s + entryGross(r), 0);

/** Delivery charge on a credit line: its own line on the order, owed by
 *  the customer, shown separate from goods everywhere. Not stock. */
const entryDelivery = (r) => (isGoodsLine(r)
  ? Math.min(Number(r.amount) || 0, Number(r.deliveryAmount) || 0) : 0);
const isDeliveryLine = (r) => entryDelivery(r) > 0;
const orderDelivery = (credits) => credits.reduce((s, r) => s + entryDelivery(r), 0);
/** One short note per order, stored on its goods lines. */
const orderNote = (records) => {
  const hit = (records || []).find(r => r.note && String(r.note).trim());
  return hit ? String(hit.note).trim() : '';
};

/** The kind word — the only coloured text on an entry card. */
function kindWordEl(record) {
  const s = el('span', 'sk-entry-kind ' + (record.kind === 'credit' ? 'sk-kind--credit' : record.kind === 'sale' ? 'sk-kind--sale' : 'sk-kind--payment'), record.kind === 'credit' ? 'Credit' : record.kind === 'sale' ? 'Walk-in sale' : 'Payment');
  return s;
}

/**
 * One entry's card content: the kind word (coloured) with the date (muted),
 * the item detail on its own full-width line in plain ink, then the amount.
 * Nothing runs under the row's Delete button and nothing is truncated.
 */
function entryContent(record, customerName) {
  const wrapper = document.createElement('div');
  if (customerName) {
    const nameEl = el('div', 'sk-entry-customer', customerName);
    if (record.customer) nameEl.addEventListener('click', (event) => {
      event.stopPropagation();
      navigate('customer', { customerId: record.customer });
    });
    wrapper.appendChild(nameEl);
  }
  const meta = el('div', 'sk-entry-meta');
  meta.appendChild(kindWordEl(record));
  const dateSpan = el('span', 'sk-entry-date', ` · ${formatDateDisplay(record.date)}`);
  meta.appendChild(dateSpan);
  wrapper.appendChild(meta);
  if (isGoodsLine(record)) {
    wrapper.appendChild(el('div', 'sk-entry-detail', entryItemText(record, 'goods')));
  }
  wrapper.appendChild(el('div', 'money', formatMoney(record.amount)));
  const disc = discountText(record);
  if (disc) wrapper.appendChild(el('div', 'sk-entry-detail', disc));
  if (isDeliveryLine(record)) wrapper.appendChild(el('div', 'sk-entry-detail', 'Delivery charge'));
  const split = paymentSplitText(record);
  if (split) wrapper.appendChild(el('div', 'sk-entry-detail', split));
  if (record.note && String(record.note).trim()) {
    wrapper.appendChild(el('div', 'sk-entry-note', 'Note: ' + String(record.note).trim()));
  }
  return wrapper;
}


// ---------------------------------------------------------------------------
// Invoice — A5, in the format of the Martins Ayodele & Sons invoice book:
// letterhead, INVOICE No / Date, M____ / Tel, QTY | DESCRIPTION OF GOODS |
// UNIT PRICE | AMOUNT, delivery as its own line, total, amount in words,
// customer's sign and For: sign-off. Owner details come from the profile
// (editable in Settings); blank fields fall back to the book's own.
// ---------------------------------------------------------------------------

const INVOICE_DEFAULTS = {
  shopName: 'Martins Ayodele & Sons Nigeria Limited',
  businessType: 'General Merchants',
  shopAddress: '22, Oyenuga Street, Ijeshatedo, Lagos State',
  shopAddress2: '6, Idagba Street, Efon Alaaye, Ekiti State',
  businessPhone: '0806 039 0315, 0803 542 1554, 0903 275 1174',
  invoiceSignName: 'Martins Ayodele & Sons Nig. Ltd.',
};

function amountInWords(amount) {
  const ones = ['zero','one','two','three','four','five','six','seven','eight','nine','ten',
    'eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
  const tens = ['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
  const under1000 = (n) => {
    const parts = [];
    if (n >= 100) { parts.push(ones[Math.floor(n / 100)] + ' hundred'); n %= 100; }
    if (n >= 20) { parts.push(tens[Math.floor(n / 10)] + (n % 10 ? '-' + ones[n % 10] : '')); }
    else if (n > 0) parts.push(ones[n]);
    return parts.join(' and ');
  };
  let n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return 'Zero naira only';
  const scales = [[1000000000, 'billion'], [1000000, 'million'], [1000, 'thousand']];
  const parts = [];
  for (const [value, name] of scales) {
    if (n >= value) { parts.push(under1000(Math.floor(n / value)) + ' ' + name); n %= value; }
  }
  if (n > 0) parts.push(under1000(n));
  const words = parts.join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1) + ' naira only';
}

async function openInvoice(records, customerName, back) {
  const credits = records.filter(r => isGoodsLine(r)).sort((a, b) => a.id - b.id);
  if (!credits.length) return;
  const first = credits[0];
  let customer = null;
  if (first.customer) {
    customer = (await db.Customer.list()).find(c => c.id === first.customer) || null;
  }
  const prof = profile.load();
  const own = {};
  for (const [k, fallback] of Object.entries(INVOICE_DEFAULTS)) {
    own[k] = (prof[k] && String(prof[k]).trim()) || fallback;
  }
  const deliveryTotal = orderDelivery(credits);
  const discountTotal = orderDiscount(credits);
  const goodsGross = orderGross(credits) - deliveryTotal;
  const total = credits.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const date = credits.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '');
  const money2 = (v) => (Number(v) || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  clearView();
  viewEl.appendChild(viewHeader('Invoice', back, '← Back'));
  const printBtn = el('button', 'btn btn-primary sk-no-print', 'Print / Save PDF (A5)');
  printBtn.type = 'button';
  printBtn.addEventListener('click', () => window.print());
  viewEl.appendChild(printBtn);

  const doc = el('section', 'sk-invoice sk-print-doc');
  const head = el('div', 'sk-invoice-head');
  head.appendChild(el('div', 'sk-invoice-name', own.shopName.toUpperCase()));
  head.appendChild(el('div', 'sk-invoice-type', own.businessType.toUpperCase()));
  head.appendChild(el('div', 'sk-invoice-meta', own.shopAddress));
  if (own.shopAddress2) head.appendChild(el('div', 'sk-invoice-meta', own.shopAddress2));
  if (own.businessPhone) head.appendChild(el('div', 'sk-invoice-meta', 'Tel: ' + own.businessPhone));
  doc.appendChild(head);

  const titleRow = el('div', 'sk-invoice-title-row');
  titleRow.appendChild(el('span', 'sk-invoice-title', 'INVOICE'));
  titleRow.appendChild(el('span', 'sk-invoice-no',
    'No: ' + String(first.orderNo != null ? first.orderNo : first.id).padStart(7, '0')));
  titleRow.appendChild(el('span', 'sk-invoice-date', 'Date: ' + formatDateDisplay(date)));
  doc.appendChild(titleRow);

  const buyer = el('div', 'sk-invoice-buyer');
  buyer.appendChild(el('div', null, 'M: ' + (customerName || (customer ? (composePersonName(customer) || customer.name || '') : 'Walk-in customer'))));
  buyer.appendChild(el('div', null, 'Tel: ' + ((customer && customer.phone) || '')));
  doc.appendChild(buyer);

  const table = el('table', 'sk-invoice-table');
  const thead = el('thead');
  const hrow = el('tr');
  for (const h of ['QTY.', 'DESCRIPTION OF GOODS', 'UNIT PRICE', 'AMOUNT']) {
    hrow.appendChild(el('th', null, h));
  }
  thead.appendChild(hrow);
  table.appendChild(thead);
  const tbody = el('tbody');
  const addRow = (qty, desc, unit, amount, cls) => {
    const tr = el('tr', cls || null);
    tr.append(el('td', 'sk-inv-qty', qty), el('td', null, desc),
      el('td', 'sk-inv-num', unit), el('td', 'sk-inv-num', amount));
    tbody.appendChild(tr);
  };
  for (const r of credits) {
    if (entryDelivery(r) > 0 && r.item === 'Delivery charge') continue; // own line below
    const qty = Number(r.quantity) || 1;
    const unit = r.unitPrice != null ? Number(r.unitPrice) : entryGross(r) / qty;
    addRow(String(qty), r.item || 'Goods', money2(unit), money2(entryGross(r)));
  }
  if (discountTotal > 0) addRow('', 'Discount', '', '−' + money2(discountTotal));
  if (deliveryTotal > 0) addRow('', 'Delivery charge', '', money2(deliveryTotal));
  // Blank ruled rows, like the book, so the sheet keeps its shape.
  const ruled = Math.max(0, 8 - tbody.children.length);
  for (let i = 0; i < ruled; i++) addRow('', '', '', '');
  table.appendChild(tbody);
  const tfoot = el('tfoot');
  const trow = el('tr');
  const totalLabel = el('td', 'sk-inv-total-label', 'TOTAL');
  totalLabel.colSpan = 3;
  trow.append(totalLabel, el('td', 'sk-inv-num sk-inv-total', formatMoney(total)));
  tfoot.appendChild(trow);
  table.appendChild(tfoot);
  doc.appendChild(table);

  const paidTotal = records.filter(r => r.kind === 'payment')
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  if (paidTotal > 0) {
    const due = total - paidTotal;
    const payRow = el('div', 'sk-invoice-words');
    payRow.textContent = 'Paid: ' + formatMoney(paidTotal)
      + '    Balance due: ' + (due > 0 ? formatMoney(due) : due < 0 ? 'Advance ' + formatMoney(-due) : 'Settled');
    doc.appendChild(payRow);
  }
  const invNote = orderNote(credits);
  if (invNote) doc.appendChild(el('div', 'sk-invoice-words', 'Note: ' + invNote));
  doc.appendChild(el('div', 'sk-invoice-words', 'Amount in Words: ' + amountInWords(total)));
  const signs = el('div', 'sk-invoice-signs');
  const custSign = el('div', 'sk-invoice-sign');
  custSign.append(el('div', 'sk-invoice-sign-line'), el('div', null, "CUSTOMER'S SIGN"));
  const forSign = el('div', 'sk-invoice-sign');
  forSign.append(el('div', 'sk-invoice-sign-line'),
    el('div', null, 'For: ' + own.invoiceSignName.toUpperCase()));
  signs.append(custSign, forSign);
  doc.appendChild(signs);
  viewEl.appendChild(doc);
  scrollToTop();
}

/**
 * One order as ONE card, collapsed by default: at rest only the summary
 * shows — the header ("Order #N" and the date, with a ▾ that turns when
 * open), the total for goods, and one "Paid — money…" line per payment. The
 * summary owns the Paid line(s): each is tappable and opens its payment
 * entry (without toggling the card). Tapping the header opens the card in
 * place to reveal the item lines only, each reading
 * "5 × Beans @ 50,000 — 250,000" and opening its entry when tapped.
 * No Delete button ever sits on the face of the card: delete lives inside
 * the entry (rule 16).
 */
function entryGroupContent(records, helpers, customerName, opts = {}) {
  const wrapper = document.createElement('div');
  if (customerName) {
    const nameEl = el('div', 'sk-entry-customer', customerName);
    const custId = (records.find(r => r.customer) || {}).customer;
    if (custId) nameEl.addEventListener('click', (event) => {
      event.stopPropagation();
      navigate('customer', { customerId: custId });
    });
    wrapper.appendChild(nameEl);
  }
  const first = records[0];
  const date = records.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '');
  const head = el('div', 'sk-order-head');
  const ord = el('span', 'sk-order-name', first.orderNo != null ? `Order #${first.orderNo}` : 'Order');
  head.appendChild(ord);
  const dateSpan = el('span', 'sk-entry-date', ` · ${formatDateDisplay(date)}`);
  head.appendChild(dateSpan);
  const chevron = el('span', 'sk-order-chev', '▾');
  head.appendChild(chevron);
  wrapper.appendChild(head);

  const credits = records.filter(r => isGoodsLine(r)).sort((a, b) => a.id - b.id);
  const payments = records.filter(r => r.kind === 'payment').sort((a, b) => a.id - b.id);
  const deliveryTotal = orderDelivery(credits);
  const goodsTotal = credits.reduce((s, r) => s + (Number(r.amount) || 0), 0) - deliveryTotal;
  const grossTotal = orderGross(credits) - deliveryTotal;
  const discountTotal = orderDiscount(credits);

  const totals = el('div', 'sk-order-totals');
  if (discountTotal > 0) {
    totals.append(
      figureRow('Gross', formatMoney(grossTotal)),
      figureRow('Discount', '−' + formatMoney(discountTotal), 'negative'),
      figureRow('Net total', formatMoney(goodsTotal), 'total'));
  } else {
    totals.appendChild(figureRow('Total for goods', formatMoney(goodsTotal), 'total'));
  }
  if (deliveryTotal > 0) {
    totals.append(
      figureRow('Delivery charge', formatMoney(deliveryTotal), 'positive'),
      figureRow('Order total', formatMoney(goodsTotal + deliveryTotal), 'total'));
  }
  const paidTotal = payments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const orderTotal = goodsTotal + deliveryTotal;
  const due = orderTotal - paidTotal;
  totals.appendChild(due > 0.005
    ? figureRow('Payment due', formatMoney(due), 'hero negative')
    : due < -0.005
      ? figureRow('Advance', formatMoney(-due), 'hero positive')
      : figureRow('Payment due', 'Settled', 'hero'));
  wrapper.appendChild(totals);
  const note = orderNote(records);
  if (note) wrapper.appendChild(el('div', 'sk-entry-note', 'Note: ' + note));

  for (const pay of payments) {
    const paidLine = el('div', 'sk-order-paid');
    const paidWord = el('span', 'sk-kind sk-kind--payment', 'Paid');
    paidLine.appendChild(paidWord);
    paidLine.appendChild(document.createTextNode(` — ${formatMoney(pay.amount)}` + (paymentSplitText(pay) ? ` (${paymentSplitText(pay)})` : '')));
    wrapper.appendChild(paidLine);
  }

  const lines = el('div', 'sk-order-lines');
  lines.style.display = 'none';
  for (const rec of credits) {
    const line = el('div', 'sk-order-line');
    const text = el('div', 'sk-order-line-text');
    text.textContent = entryDiscount(rec) > 0
      ? `${entryItemText(rec, 'goods')} — ${formatMoney(entryGross(rec))} gross, ${formatMoney(rec.amount)} net`
      : `${entryItemText(rec, 'goods')} — ${formatMoney(rec.amount)}`;
    text.addEventListener('click', (event) => { event.stopPropagation(); openView(); });
    line.appendChild(text);
    lines.appendChild(line);
  }
  const editAction = el('span', 'sk-order-edit', 'Edit');
  editAction.addEventListener('click', (event) => { event.stopPropagation(); helpers.edit(credits.length ? credits[0] : records[0]); });
  lines.appendChild(editAction);
  const invoiceAction = el('span', 'sk-order-edit', 'Invoice');
  invoiceAction.addEventListener('click', (event) => {
    event.stopPropagation();
    openInvoice(records, customerName, opts.back || (() => navigate('entries')));
  });
  lines.appendChild(invoiceAction);
  wrapper.appendChild(lines);

  head.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = lines.style.display !== 'none';
    lines.style.display = open ? 'none' : '';
    chevron.style.transform = open ? '' : 'rotate(180deg)';
  });
  // Tapping the card reads it. Editing is its own explicit action.
  const openView = () => openEntryView(records, customerName, {
    back: opts.back || (() => navigate('entries')),
    edit: () => helpers.edit(credits.length ? credits[0] : records[0]),
    editPayment: (pay) => helpers.edit(pay),
  });
  wrapper.addEventListener('click', openView);
  return wrapper;
}

/** Read-only order view: every line and figure, nothing editable.
 *  Edit and Invoice are separate explicit actions. */
function openEntryView(records, customerName, { back, edit, editPayment }) {
  const credits = records.filter(r => isGoodsLine(r)).sort((a, b) => a.id - b.id);
  const payments = records.filter(r => r.kind === 'payment').sort((a, b) => a.id - b.id);
  const first = records[0];
  const date = records.reduce((max, r) => (entryDay(r) > max ? entryDay(r) : max), '');
  clearView();
  viewEl.appendChild(viewHeader(
    first.orderNo != null ? 'Order #' + first.orderNo : 'Entry', back, '← Back'));
  if (customerName) {
    const nameEl = el('div', 'sk-entry-customer', customerName);
    const custId = (records.find(r => r.customer) || {}).customer;
    if (custId) nameEl.addEventListener('click', () => navigate('customer', { customerId: custId }));
    viewEl.appendChild(nameEl);
  }
  viewEl.appendChild(el('div', 'sk-entry-date', formatDateDisplay(date)));
  const card = el('section', 'sk-detail-notes');
  const deliveryTotal = orderDelivery(credits);
  const goodsNet = credits.reduce((sum, r) => sum + (Number(r.amount) || 0), 0) - deliveryTotal;
  const goodsGross = orderGross(credits) - deliveryTotal;
  const discountTotal = orderDiscount(credits);
  const paidTotal = payments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const orderTotal = goodsNet + deliveryTotal;
  const due = orderTotal - paidTotal;
  const lineRows = credits.filter(r => !isDeliveryLine(r)).map(r =>
    figureRow(entryItemText(r, 'goods'),
      entryDiscount(r) > 0
        ? formatMoney(r.amount) + ' (gross ' + formatMoney(entryGross(r)) + ')'
        : formatMoney(r.amount)));
  card.append(
    figureGroup('Goods', lineRows.length ? lineRows : [el('div', 'sk-figure-note', 'No goods lines.')]),
    figureGroup('Totals', [
      discountTotal > 0 ? figureRow('Gross', formatMoney(goodsGross)) : null,
      discountTotal > 0 ? figureRow('Discount', '−' + formatMoney(discountTotal), 'negative') : null,
      figureRow('Net total', formatMoney(goodsNet), 'total'),
      deliveryTotal > 0 ? figureRow('Delivery charge', formatMoney(deliveryTotal), 'positive') : null,
      deliveryTotal > 0 ? figureRow('Order total', formatMoney(orderTotal), 'total') : null,
      ...payments.map(pay => figureRow('Paid ' + formatDateDisplay(entryDay(pay)),
        formatMoney(pay.amount) + (paymentSplitText(pay) ? ' (' + paymentSplitText(pay) + ')' : ''), 'positive')),
      due > 0.005 ? figureRow('Payment due', formatMoney(due), 'hero negative')
        : due < -0.005 ? figureRow('Advance', formatMoney(-due), 'hero positive')
        : figureRow('Payment due', 'Settled', 'hero'),
    ]));
  const note = orderNote(records);
  if (note) card.appendChild(el('div', 'sk-entry-note', 'Note: ' + note));
  viewEl.appendChild(card);
  const actions = el('div', 'sk-btn-row');
  const editBtn = el('button', 'btn btn-primary', credits.length ? 'Edit Order' : 'Edit Payment');
  editBtn.type = 'button';
  editBtn.addEventListener('click', edit);
  actions.appendChild(editBtn);
  for (const pay of credits.length ? payments : []) {
    const payBtn = el('button', 'btn',
      payments.length > 1 ? 'Edit Payment ' + formatMoney(pay.amount) : 'Edit Payment');
    payBtn.type = 'button';
    payBtn.addEventListener('click', () => editPayment && editPayment(pay));
    actions.appendChild(payBtn);
  }
  if (credits.length) {
    const invoiceBtn = el('button', 'btn', 'Invoice');
    invoiceBtn.type = 'button';
    invoiceBtn.addEventListener('click', () =>
      openInvoice(records, customerName, () => openEntryView(records, customerName, { back, edit, editPayment })));
    actions.appendChild(invoiceBtn);
  }
  viewEl.appendChild(actions);
  window.scrollTo(0, 0);
}

/** Entries group by their orderId; entries saved before orders existed have none and stay single. */
const entryGroupBy = (record) => record.orderId || null;

/**
 * The sort representative for an order: the entry that sorts first under the
 * active order (newest entry for Newest, oldest for Oldest), with amount
 * replaced by the order's total for goods so Biggest Amount ranks orders by
 * their whole purchase, not by one line.
 */
function entryGroupRepresentative(records, comparator) {
  let rep = records[0];
  if (comparator) {
    for (const r of records) { if (comparator(r, rep) < 0) rep = r; }
  } else {
    for (const r of records) { if (r.id > rep.id) rep = r; }
  }
  const goods = records.filter(r => isGoodsLine(r)).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  return { ...rep, amount: goods };
}

async function deletePaymentRecord(payment) { if (!confirm('Delete this payment of ' + formatMoney(payment.amount) + '? This cannot be undone.')) return false; try { await db.Entry.remove(payment.id); } catch (err) { alert('Delete failed: ' + err); return false; } return true; }
async function deleteOrderRecords(credits, payments) { const n = credits.length; const entriesWord = n === 1 ? 'entry' : 'entries'; const stampedRec = credits.find(r => r.orderId) || payments.find(r => r.orderId); let msg; if (payments.length) { const totalPayments = payments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0); const numPart = stampedRec ? ' #' + stampedRec.orderNo : ''; msg = 'Delete Order' + numPart + ' (' + n + ' ' + entriesWord + ')? Its payment of ' + formatMoney(totalPayments) + ' is not deleted — delete it from the payment itself. This cannot be undone.'; } else if (stampedRec || n > 1) { msg = 'Delete Order #' + (stampedRec ? stampedRec.orderNo : '') + ' (' + n + ' ' + entriesWord + ')? This cannot be undone.'; } else { msg = 'Delete this entry? This cannot be undone.'; } if (!confirm(msg)) return false; try { for (const r of credits) await db.Entry.remove(r.id); } catch (err) { alert('Delete failed: ' + err); return false; } return true; }

function entriesSummary(rows, { total, filtered }) {
  // Cash/transfer here cover every date shown in the list, which is
  // all dates unless a customer filter is on. Cash Today on Home is
  // today only, so when the list reaches beyond today the summary
  // states both: cash today (the Home figure) and cash shown.
  let credit = 0, gross = 0, discount = 0, delivery = 0;
  let payments = 0, cash = 0, transfer = 0, cashToday = 0, transferToday = 0;
  const today = todayISO();
  let beyondToday = false;
  for (const r of rows) {
    if (entryDay(r) !== today) beyondToday = true;
    if (isGoodsLine(r)) {
      if (r.kind === 'credit') credit += (Number(r.amount) || 0) - entryDelivery(r);
      gross += entryGross(r) - entryDelivery(r);
      discount += entryDiscount(r);
      delivery += entryDelivery(r);
    } else if (r.kind === 'payment') {
      const parts = paymentSplitParts(r);
      payments += parts.amount; cash += parts.cash; transfer += parts.transfer;
      if (entryDay(r) === today) { cashToday += parts.cash; transferToday += parts.transfer; }
    }
  }
  const groupKeys = new Set(rows.map(r => r.orderId || ('entry-' + r.id)));
  const groupCount = groupKeys.size;
  const out = [{ value: String(groupCount), label: plural(groupCount, 'entry', 'entries'), valueFirst: true }];
  const pos = (x) => x > 0 ? 'sk-stat--positive' : '';
  // Sales is one figure: customer and walk-in goods together.
  const netSales = gross - discount;
  if (discount > 0) out.push(
    { value: formatMoney(gross), label: 'gross sales', valueFirst: true },
    { value: '−' + formatMoney(discount), label: 'discount', valueFirst: true, cls: 'sk-stat--negative' });
  out.push({ value: formatMoney(netSales), label: discount > 0 ? 'net sales' : 'sales', valueFirst: true });
  if (delivery > 0) out.push({ value: formatMoney(delivery), label: 'delivery', valueFirst: true, cls: pos(delivery) });
  out.push({ value: formatMoney(credit), label: 'net credit', valueFirst: true,
    cls: credit > 0 ? 'sk-stat--negative' : '' });
  const daysShown = new Set(rows.map(r => entryDay(r)).filter(Boolean));
  const oneDay = daysShown.size <= 1;
  out.push({ value: formatMoney(payments), label: beyondToday && !oneDay ? 'payments shown' : 'payments',
    valueFirst: true, cls: pos(payments) });
  if (beyondToday && !oneDay) out.push(
    { value: formatMoney(cashToday), label: 'cash today', valueFirst: true, cls: pos(cashToday) },
    { value: formatMoney(transferToday), label: 'transfer today', valueFirst: true, cls: pos(transferToday) },
    { value: formatMoney(cash), label: 'cash shown', valueFirst: true, cls: pos(cash) },
    { value: formatMoney(transfer), label: 'transfer shown', valueFirst: true, cls: pos(transfer) });
  else out.push(
    { value: formatMoney(cash), label: 'cash', valueFirst: true, cls: pos(cash) },
    { value: formatMoney(transfer), label: 'transfer', valueFirst: true, cls: pos(transfer) });
  return out;
}

function makePaymentForm({ customerId = null, customerName = null, onCancel, onSaved = null, editPayment = null, onDeleted = null }) {
  const editing = editPayment != null;
  if (editing) customerId = editPayment.customer;
  const wrap = el('div');
  if (!editing) {
    const heading = el('h2', null, 'Record Payment');
    heading.className = 'sk-form-heading';
    wrap.appendChild(heading);
  }

  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  wrap.appendChild(form);

  const errorBox = el('div', 'sk-form-errors');
  errorBox.setAttribute('role', 'alert');
  errorBox.classList.add('sk-error-box');
  errorBox.style.display = 'none';
  form.appendChild(errorBox);

  let customerPicker = null;
  const pickerWrap = el('div');
  pickerWrap.style.cssText = 'display:flex;flex-direction:column;';
  const pickerTitle = el('span', null, 'Customer');
  pickerTitle.className = 'sk-picker-title';
  if (customerId) {
    pickerWrap.appendChild(pickerTitle);
    if (customerName) pickerWrap.appendChild(document.createTextNode(customerName));
  } else {
    customerPicker = forms.createRefPicker({ schema, target: 'Customer', createNew: newCustomerFromPicker(form) });
    pickerWrap.append(pickerTitle, customerPicker);
  }
  form.appendChild(pickerWrap);

  function labelledInput(labelText, input) {
    const label = document.createElement('label');
    label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    return label;
  }

  // Cash and transfer each have their own box; either or both may be used.
  // The payment total is always cash + transfer. A legacy payment with no
  // recorded split opens with its total in Cash, ready to be split properly.
  const legacyCash = editing && !(Number(editPayment.cashAmount) || Number(editPayment.transferAmount)) ? editPayment.amount : null;
  const cashInput = document.createElement('input');
  cashInput.type = 'text'; cashInput.setAttribute('inputmode', 'decimal'); cashInput.className = 'sk-input';
  if (editing) cashInput.value = String(legacyCash != null ? legacyCash : (editPayment.cashAmount || ''));
  form.appendChild(labelledInput('Cash', cashInput));

  const transferInput = document.createElement('input');
  transferInput.type = 'text'; transferInput.setAttribute('inputmode', 'decimal'); transferInput.className = 'sk-input';
  if (editing && editPayment.transferAmount) transferInput.value = String(editPayment.transferAmount);
  form.appendChild(labelledInput('Transfer', transferInput));

  const totalLine = el('div', 'sk-muted-line');
  form.appendChild(totalLine);
  const balanceLine = el('div', 'sk-muted-line');
  form.appendChild(balanceLine);

  const partValue = (input) => input.value.trim() === '' ? 0 : looseNum(input.value.trim());
  async function updateTotals() {
    const cash = partValue(cashInput), transfer = partValue(transferInput);
    const total = (Number.isNaN(cash) ? 0 : cash) + (Number.isNaN(transfer) ? 0 : transfer);
    totalLine.textContent = 'Total: ' + formatMoney(total);
    const targetId = customerId || (customerPicker && customerPicker.value ? Number(customerPicker.value) : null);
    if (!targetId) { balanceLine.textContent = ''; return; }
    const customer = await db.Customer.get(targetId);
    if (!customer) { balanceLine.textContent = ''; return; }
    const before = (await db.Customer.withComputed(customer)).balance;
    const base = editing ? before + (Number(editPayment.amount) || 0) : before;
    const after = base - total;
    balanceLine.textContent = 'Balance after this payment: ' + (after === 0 ? 'Settled' : formatBalance(after));
  }
  cashInput.addEventListener('input', updateTotals);
  transferInput.addEventListener('input', updateTotals);
  if (customerPicker) customerPicker.addEventListener('change', updateTotals);
  updateTotals();

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = editing ? editPayment.date : todayISO();
  dateInput.className = 'sk-input';
  const dateLabel = document.createElement('label');
  dateLabel.className = 'sk-date-label';
  dateLabel.appendChild(document.createTextNode('Date'));
  dateLabel.appendChild(dateInput);
  form.appendChild(dateLabel);
  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', 'Save Payment');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  const resetBtn = el('button', 'btn', editing ? 'Reset' : 'Clear');
  resetBtn.type = 'button';
  const initialCash = cashInput.value, initialTransfer = transferInput.value;
  resetBtn.addEventListener('click', () => {
    cashInput.value = editing ? initialCash : '';
    transferInput.value = editing ? initialTransfer : '';
    dateInput.value = editing ? editPayment.date : todayISO();
    if (customerPicker && !editing) customerPicker.value = '';
    showErrors([]);
    updateTotals();
    if (typeof draft !== 'undefined') { draft.clear(); draft.resume(); }
  });
  btns.append(saveBtn, resetBtn, cancelBtn);
  form.appendChild(btns);

  function showErrors(problems) {
    errorBox.innerHTML = '';
    problems.forEach((p) => errorBox.appendChild(el('div', null, p)));
    errorBox.style.display = problems.length ? '' : 'none';
  }

  const collectPay = () => ({
    cash: cashInput.value, transfer: transferInput.value, date: dateInput.value,
    customerId: customerPicker ? (customerPicker.value || null) : (customerId || null),
  });
  const initialPay = collectPay();
  const draft = attachAutosave(form, {
    key: editing ? 'edit-payment-' + editPayment.id
      : (customerId ? 'record-payment-customer-' + customerId : 'record-payment'),
    collect: collectPay,
    apply: (state) => {
      cashInput.value = state.cash || '';
      transferInput.value = state.transfer || '';
      if (state.date) dateInput.value = state.date;
      if (customerPicker && state.customerId) customerPicker.value = String(state.customerId);
      updateTotals();
    },
    isEmpty: (state) => JSON.stringify(state) === JSON.stringify(initialPay),
  });
  form.appendChild(draft.noteEl);

  let submittingPay = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submittingPay) return; // double tap / Enter cannot save twice
    submittingPay = true;
    saveBtn.disabled = true;
    showErrors([]);
    const targetCustomerId = customerId || (customerPicker && customerPicker.value ? Number(customerPicker.value) : null);
    const problems = [];
    if (!targetCustomerId) problems.push('Choose the customer first.');
    const cash = partValue(cashInput), transfer = partValue(transferInput);
    if (Number.isNaN(cash) || cash < 0) problems.push('Cash must be a number, 0 or more.');
    if (Number.isNaN(transfer) || transfer < 0) problems.push('Transfer must be a number, 0 or more.');
    const amount = (Number.isNaN(cash) ? 0 : cash) + (Number.isNaN(transfer) ? 0 : transfer);
    if (!problems.length && amount <= 0) problems.push('Enter cash, transfer, or both. The total must be above 0.');
    if (problems.length) { submittingPay = false; saveBtn.disabled = false; showErrors(problems); return; }
    try {
      const fields = { amount, cashAmount: cash, transferAmount: transfer, date: dateInput.value || todayISO() };
      if (editing) {
        await db.Entry.update(editPayment.id, fields);
      } else {
        const stamp = await nextOrderStamp(targetCustomerId);
        await db.Entry.add({ customer: targetCustomerId, kind: 'payment', ...fields, orderId: stamp.orderId, orderNo: stamp.orderNo });
      }
    } catch (err) {
      submittingPay = false;
      saveBtn.disabled = false;
      showErrors([String(err && err.message ? err.message : err)]);
      return;
    }
    draft.clear();
    if (onSaved) onSaved(targetCustomerId);
    else navigate('customer', { customerId: targetCustomerId });
  });

  if (editing) {
    const deletePayBtn = el('button', 'btn-text btn-text-danger', 'Delete payment');
    deletePayBtn.type = 'button';
    deletePayBtn.addEventListener('click', async () => {
      if (!(await deletePaymentRecord(editPayment))) return;
      draft.clear();
      if (onDeleted) onDeleted(customerId);
      else if (onSaved) onSaved(customerId);
      else navigate('customer', { customerId });
    });
    wrap.appendChild(deletePayBtn);
  }

  return wrap;
}

// ---------------------------------------------------------------------------
// Bottle deposit — no tab of its own. The Add Entries toggle reveals it;
// records live on the customer and in History; Reports fronts the totals.
// No ID is asked for and no return date is promised: bottles still out
// after BOTTLE_OVERDUE_DAYS read Overdue.
// ---------------------------------------------------------------------------

const BOTTLE_OVERDUE_DAYS = 7;

const bottleOutstanding = (r) => Math.max(0, (Number(r.bottlesOut) || 0) - (Number(r.bottlesReturned) || 0));
const crateOutstanding = (r) => Math.max(0, (Number(r.cratesOut) || 0) - (Number(r.cratesReturned) || 0));
const bottleDepositTotal = (r) => (Number(r.depositCash) || 0) + (Number(r.depositTransfer) || 0);
const bottleRefundTotal = (r) => (Number(r.refundCash) || 0) + (Number(r.refundTransfer) || 0);
const bottleDepositHeld = (r) => Math.max(0, bottleDepositTotal(r) - bottleRefundTotal(r));
const bottleSettled = (r) => bottleOutstanding(r) === 0 && crateOutstanding(r) === 0 && bottleDepositHeld(r) === 0
  && (!r.collateral || r.collateralReturned);

function bottleDaysOut(r, onISO = todayISO()) {
  const from = String(r.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return 0;
  const ms = Date.parse(onISO + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z');
  return Math.max(0, Math.round(ms / 86400000));
}
const bottleOverdue = (r, onISO = todayISO()) =>
  bottleOutstanding(r) > 0 && bottleDaysOut(r, onISO) > BOTTLE_OVERDUE_DAYS;
const crateOverdue = (r, onISO = todayISO()) =>
  crateOutstanding(r) > 0 && bottleDaysOut(r, onISO) > BOTTLE_OVERDUE_DAYS;

function bottleReturnLog(r) {
  try {
    const log = JSON.parse(r.returnLog || '[]');
    return Array.isArray(log) ? log : [];
  } catch (_) { return []; }
}

/** Bottles owed / deposits held / overdue count as of a date (inclusive),
 *  using the return log so a past period end reads as it stood then. */
function bottleTotalsAsOf(records, toISO) {
  let bottlesOwed = 0, cratesOwed = 0, depositsHeld = 0, overdue = 0, overdueCrates = 0;
  for (const r of records) {
    const date = String(r.date || '').slice(0, 10);
    if (!date || date > toISO) continue;
    const log = bottleReturnLog(r).filter((x) => String(x.date || '') <= toISO);
    const returned = log.length
      ? log.reduce((s, x) => s + (Number(x.bottles) || 0), 0)
      : (r.returnedDate && String(r.returnedDate) <= toISO ? (Number(r.bottlesReturned) || 0) : 0);
    const cratesReturned = log.length
      ? log.reduce((s, x) => s + (Number(x.crates) || 0), 0)
      : (r.returnedDate && String(r.returnedDate) <= toISO ? (Number(r.cratesReturned) || 0) : 0);
    const refunded = log.length
      ? log.reduce((s, x) => s + (Number(x.cash) || 0) + (Number(x.transfer) || 0), 0)
      : (r.returnedDate && String(r.returnedDate) <= toISO ? bottleRefundTotal(r) : 0);
    const owed = Math.max(0, (Number(r.bottlesOut) || 0) - returned);
    const cratesOwedRec = Math.max(0, (Number(r.cratesOut) || 0) - cratesReturned);
    bottlesOwed += owed;
    cratesOwed += cratesOwedRec;
    depositsHeld += Math.max(0, bottleDepositTotal(r) - refunded);
    if (owed > 0 && bottleDaysOut(r, toISO) > BOTTLE_OVERDUE_DAYS) overdue += owed;
    if (cratesOwedRec > 0 && bottleDaysOut(r, toISO) > BOTTLE_OVERDUE_DAYS) overdueCrates += cratesOwedRec;
  }
  return { bottlesOwed, cratesOwed, depositsHeld, overdue, overdueCrates };
}

/** One deposit record as a card, with its Return / refund action. */
function bottleDepositCard(record, { customerName = null, onChanged = null } = {}) {
  const card = el('section', 'sk-detail-notes sk-bottle-card');
  const out = bottleOutstanding(record);
  const cratesOutNow = crateOutstanding(record);
  const held = bottleDepositHeld(record);
  const days = bottleDaysOut(record);
  const overdue = bottleOverdue(record) || crateOverdue(record);
  const title = el('div', 'sk-detail-notes__label',
    (customerName ? customerName + ' — ' : '') + 'Bottle deposit'
    + (record.orderNo != null ? ' · Order #' + record.orderNo : ''));
  card.appendChild(title);
  const lines = [
    (Number(record.bottlesOut) || 0) + ' bottle' + (Number(record.bottlesOut) === 1 ? '' : 's') + ' out'
      + (Number(record.bottlesReturned) ? ' · ' + record.bottlesReturned + ' returned' : '')
      + ' · ' + out + ' still out',
    (Number(record.cratesOut) || 0) + ' crate' + (Number(record.cratesOut) === 1 ? '' : 's') + ' out'
      + (Number(record.cratesReturned) ? ' · ' + record.cratesReturned + ' returned' : '')
      + ' · ' + cratesOutNow + ' still out',
    'Out since ' + formatDateDisplay(record.date) + ' · ' + days + ' day' + (days === 1 ? '' : 's')
      + (overdue ? ' · Overdue' : ''),
  ];
  if (bottleDepositTotal(record) > 0) {
    lines.push('Deposit held: ' + formatMoney(held)
      + ' (cash ' + formatMoney(record.depositCash || 0)
      + ', transfer ' + formatMoney(record.depositTransfer || 0)
      + (bottleRefundTotal(record) ? ', refunded ' + formatMoney(bottleRefundTotal(record)) : '') + ')');
  }
  if (record.collateral) {
    lines.push('Collateral: ' + record.collateral + (record.collateralReturned ? ' (returned)' : ' (held)'));
  }
  if (bottleSettled(record)) lines.push('Settled: bottles and crates back, deposit refunded.');
  for (const line of lines) {
    const d = el('div', overdue && line.includes('Overdue') ? 'sk-bottle-overdue' : null, line);
    card.appendChild(d);
  }
  if (bottleSettled(record)) return card;

  const actions = el('div', 'sk-btn-row');
  const returnBtn = el('button', 'btn', 'Return / refund');
  returnBtn.type = 'button';
  const deleteBtn = el('button', 'btn-text btn-text-danger', 'Delete');
  deleteBtn.type = 'button';
  actions.append(returnBtn, deleteBtn);
  card.appendChild(actions);
  deleteBtn.addEventListener('click', async () => {
    if (!confirm('Delete this bottle deposit record? The order and its entries stay.')) return;
    await db.BottleDeposit.remove(record.id);
    if (onChanged) onChanged();
  });

  let form = null;
  returnBtn.addEventListener('click', () => {
    if (form) { form.remove(); form = null; return; }
    form = document.createElement('form');
    form.className = 'sk-form sk-bottle-return'; form.noValidate = true;
    const errorBox = el('div', 'sk-form-errors sk-error-box');
    errorBox.setAttribute('role', 'alert'); errorBox.style.display = 'none';
    form.appendChild(errorBox);
    const mk = (labelText, value, mode = 'decimal') => {
      const input = document.createElement('input');
      input.type = 'text'; input.setAttribute('inputmode', mode);
      input.className = 'sk-input'; input.value = value;
      const label = document.createElement('label'); label.className = 'sk-form-label';
      label.appendChild(document.createTextNode(labelText)); label.appendChild(input);
      form.appendChild(label);
      return input;
    };
    const bottlesIn = mk('Bottles returned now', out ? String(out) : '0', 'numeric');
    const cratesIn = mk('Crates returned now', cratesOutNow ? String(cratesOutNow) : '0', 'numeric');
    const cashIn = mk('Refund cash', '');
    const transferIn = mk('Refund transfer', '');
    let collateralIn = null;
    if (record.collateral && !record.collateralReturned) {
      const label = document.createElement('label'); label.className = 'sk-form-label sk-bottle-check';
      collateralIn = document.createElement('input');
      collateralIn.type = 'checkbox';
      label.append(collateralIn, document.createTextNode('Collateral returned'));
      form.appendChild(label);
    }
    const btns = el('div', 'sk-btn-row');
    const saveBtn = el('button', 'btn btn-primary', 'Save Return'); saveBtn.type = 'submit';
    const collectReturn = () => ({
      bottles: bottlesIn.value, crates: cratesIn.value,
      cash: cashIn.value, transfer: transferIn.value,
      collateral: !!(collateralIn && collateralIn.checked),
    });
    const initialReturn = collectReturn();
    const draft = attachAutosave(form, {
      key: 'bottle-return-' + record.id,
      collect: collectReturn,
      apply: (state) => {
        bottlesIn.value = state.bottles ?? bottlesIn.value;
        cratesIn.value = state.crates ?? cratesIn.value;
        cashIn.value = state.cash || '';
        transferIn.value = state.transfer || '';
        if (collateralIn) collateralIn.checked = !!state.collateral;
      },
      isEmpty: (state) => JSON.stringify(state) === JSON.stringify(initialReturn),
    });
    form.appendChild(draft.noteEl);
    const cancelBtn = el('button', 'btn', 'Cancel'); cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => { form.remove(); form = null; });
    btns.append(saveBtn, cancelBtn);
    form.appendChild(btns);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const problems = [];
      const bottles = bottlesIn.value.trim() === '' ? 0 : looseNum(bottlesIn.value.trim());
      const crates = cratesIn.value.trim() === '' ? 0 : looseNum(cratesIn.value.trim());
      const cash = cashIn.value.trim() === '' ? 0 : looseNum(cashIn.value.trim().replace(/[\u20A6#]/g, ''));
      const transfer = transferIn.value.trim() === '' ? 0 : looseNum(transferIn.value.trim().replace(/[\u20A6#]/g, ''));
      if (!Number.isInteger(bottles) || bottles < 0 || bottles > out) {
        problems.push('Bottles returned must be a whole number from 0 to ' + out + '.');
      }
      if (!Number.isInteger(crates) || crates < 0 || crates > cratesOutNow) {
        problems.push('Crates returned must be a whole number from 0 to ' + cratesOutNow + '.');
      }
      if (Number.isNaN(cash) || cash < 0 || Number.isNaN(transfer) || transfer < 0) {
        problems.push('Refund cash and transfer must be numbers, 0 or more.');
      } else if (cash + transfer > held) {
        problems.push('Refund is more than the deposit held (' + formatMoney(held) + ').');
      }
      const collateralBack = !!(collateralIn && collateralIn.checked);
      if (!problems.length && bottles === 0 && crates === 0 && cash + transfer === 0 && !collateralBack) {
        problems.push('Enter bottles or crates returned, a refund, or tick collateral returned.');
      }
      if (problems.length) {
        errorBox.innerHTML = '';
        problems.forEach((p) => errorBox.appendChild(el('div', null, p)));
        errorBox.style.display = '';
        return;
      }
      saveBtn.disabled = true;
      try {
        const log = bottleReturnLog(record);
        log.push({ date: todayISO(), bottles, crates, cash, transfer, collateralReturned: collateralBack });
        await db.BottleDeposit.update(record.id, {
          bottlesReturned: (Number(record.bottlesReturned) || 0) + bottles,
          cratesReturned: (Number(record.cratesReturned) || 0) + crates,
          refundCash: (Number(record.refundCash) || 0) + cash,
          refundTransfer: (Number(record.refundTransfer) || 0) + transfer,
          returnedDate: todayISO(),
          collateralReturned: !!(record.collateralReturned || collateralBack),
          returnLog: JSON.stringify(log),
        });
      } catch (err) {
        saveBtn.disabled = false;
        errorBox.innerHTML = '';
        errorBox.appendChild(el('div', null, String(err && err.message ? err.message : err)));
        errorBox.style.display = '';
        return;
      }
      draft.clear();
      if (onChanged) onChanged();
    });
    card.appendChild(form);
    bottlesIn.focus();
  });
  return card;
}

/** The customer's bottle deposits: unsettled first, overdue flagged. */
async function renderBottleSection(customerId, onChanged) {
  const records = (await db.BottleDeposit.list({ customer: customerId }))
    .sort((a, b) => (bottleSettled(a) - bottleSettled(b))
      || String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id));
  if (!records.length) return null;
  const wrap = el('div', 'sk-bottle-section');
  const owed = records.reduce((s, r) => s + bottleOutstanding(r), 0);
  const cratesOwed = records.reduce((s, r) => s + crateOutstanding(r), 0);
  const held = records.reduce((s, r) => s + bottleDepositHeld(r), 0);
  const overdueCount = records.filter((r) => bottleOverdue(r) || crateOverdue(r)).length;
  wrap.appendChild(el('h2', null, 'Bottles and crates'));
  wrap.appendChild(el('p', 'sk-muted-line',
    owed + ' bottle' + (owed === 1 ? '' : 's') + ' still out · '
    + cratesOwed + ' crate' + (cratesOwed === 1 ? '' : 's') + ' still out · deposits held ' + formatMoney(held)
    + (overdueCount ? ' · ' + overdueCount + ' overdue' : '')));
  for (const r of records) wrap.appendChild(bottleDepositCard(r, { onChanged }));
  return wrap;
}

/**
 * The invoice form. Goods lines plus the amount paid (cash/transfer boxes):
 * creating saves an optional Paid Now with the goods as one order; editing
 * prefills the order's payment so the amount paid can be corrected in place,
 * reconciled onto the order's first payment record (extras removed, a new
 * one added when the order had none).
 */
function makeBatchEntryForm({ customerId = null, customerName = null, walkIn = false, onCancel, onSaved = null, editOrder = null, onDeleted = null, draftKey = null, initialState = null }) {
  const editing = editOrder != null;
  // A walk-in sale: goods paid in full at the counter, no customer on the
  // book. Editing one keeps that shape; it never gains a customer.
  const isWalkIn = walkIn || (editing && editOrder.some(r => r.kind === 'sale'));
  const orderCustomerId = editing ? editOrder[0].customer : customerId;
  const wrap = el('div');
  if (!editing) {
    const heading = el('h2', null, isWalkIn ? 'Walk-in Sale' : 'Add Entries');
    heading.className = 'sk-form-heading';
    wrap.appendChild(heading);
  }

  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  wrap.appendChild(form);

  const errorBox = el('div', 'sk-error-summary');
  errorBox.setAttribute('role', 'alert');
  errorBox.classList.add('sk-error-box');
  errorBox.style.display = 'none';
  form.appendChild(errorBox);

  // No preset customer (the global Entries flow): pick the customer at the top.
  let customerPicker = null;
  if (!isWalkIn && (editing || !customerId)) {
    const pickerWrap = el('div');
    pickerWrap.style.cssText = 'display:flex;flex-direction:column;';
    const pickerTitle = el('span', null, 'Customer');
    pickerTitle.className = 'sk-picker-title';
    customerPicker = forms.createRefPicker({ schema, target: 'Customer', createNew: editing ? null : newCustomerFromPicker(form) });
    pickerWrap.append(pickerTitle, customerPicker);
    if (editing) {
      customerPicker.value = String(orderCustomerId);
      const toggle = customerPicker.querySelector('.sk-ref-picker-button');
      if (toggle) toggle.disabled = true;
      customerPicker.style.pointerEvents = 'none';
    }
    form.appendChild(pickerWrap);
  }

  // Walk-in name: one box, never required, so a walk-in can be traced
  // later without registering a customer.
  let walkInNameInput = null;
  if (isWalkIn) {
    walkInNameInput = document.createElement('input');
    walkInNameInput.type = 'text';
    walkInNameInput.className = 'sk-input sk-walkin-name-input';
    walkInNameInput.maxLength = 80;
    walkInNameInput.setAttribute('autocomplete', 'off');
    walkInNameInput.placeholder = 'Who is this walk-in?';
    if (editing) walkInNameInput.value = walkInNameOf(editOrder);
    const nameLabel = document.createElement('label');
    nameLabel.className = 'sk-form-label';
    nameLabel.appendChild(document.createTextNode('Name'));
    nameLabel.appendChild(walkInNameInput);
    form.appendChild(nameLabel);
  }

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = editing
    ? editOrder.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '')
    : todayISO();
  dateInput.className = 'sk-compact-input';
  const dateLabel = document.createElement('label');
  dateLabel.className = 'sk-date-label';
  dateLabel.appendChild(document.createTextNode('Date'));
  dateLabel.appendChild(dateInput);
  form.appendChild(dateLabel);

  // Payment due, sticky: sales total less what has been paid, always in
  // view while the form scrolls. Nobody scrolls to the bottom to learn
  // what is owed. Breakdown sits under the label, small.
  const dueBar = el('div', 'sk-due-bar');
  const dueLeft = el('div');
  const dueLabel = el('div', 'sk-due-bar__label', 'Payment due');
  const dueSub = el('div', 'sk-due-bar__sub');
  const dueSubSales = el('span', null, '');
  const dueSubPaid = el('span', null, '');
  dueSub.append(dueSubSales, el('span', 'sk-sep', ' · '), dueSubPaid);
  dueLeft.append(dueLabel, dueSub);
  const dueValue = el('div', 'sk-due-bar__value', formatMoney(0));
  dueBar.append(dueLeft, dueValue);
  form.appendChild(dueBar);

  const head = el('div', 'sk-batch-head');
  const headCell = (text, css) => { const s = el('span', null, text); s.style.cssText = css; return s; };
  head.append(
    headCell('Item', 'flex:1 1 auto;'),
    headCell('Qty', 'width:60px;flex:0 0 60px;'),
    headCell('Price', 'width:96px;flex:0 0 96px;'),
    headCell('Discount/unit', 'width:96px;flex:0 0 96px;'),
    headCell('Amount', 'width:110px;flex:0 0 110px;text-align:right;'),
    headCell('', 'width:28px;flex:0 0 28px;')
  );
  form.appendChild(head);

  // Item search is our own list, not <datalist>: iOS Safari does not show
  // datalist suggestions reliably, so typing looked dead on Joseph's phone.
  wrap._goods = [];
  db.Good.list().then((goods) => {
    wrap._goods = goods.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
    // Typing may have started before the goods arrived: refresh that search.
    const active = document.activeElement;
    if (active && form.contains(active) && active.closest('.sk-item-picker')) {
      active.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }).catch(() => {});
  const rowsHolder = el('div', 'sk-batch-rows');
  rowsHolder.style.cssText = 'display:flex;flex-direction:column;';
  form.appendChild(rowsHolder);

  const rows = [];

  function labelledInput(labelText, input) {
    const label = document.createElement('label');
    label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    return label;
  }

  function makeRow({ item = '', qty = '', price = '', discount = '', entryId = null } = {}) {
    const root = el('div', 'sk-batch-row');

    const itemWrap = el('div', 'sk-item-picker');
    const itemInput = document.createElement('input');
    itemInput.type = 'text';
    itemInput.className = 'sk-compact-input';
    itemInput.placeholder = 'Search item';
    itemInput.setAttribute('aria-label', 'Item');
    itemInput.setAttribute('autocomplete', 'off');
    itemInput.setAttribute('role', 'combobox');
    itemInput.setAttribute('aria-expanded', 'false');
    const suggestList = el('div', 'sk-item-suggest');
    suggestList.setAttribute('role', 'listbox');
    suggestList.hidden = true;
    itemWrap.append(itemInput, suggestList);

    const qtyInput = document.createElement('input');
    qtyInput.type = 'text';
    qtyInput.setAttribute('inputmode', 'numeric');
    qtyInput.className = 'sk-compact-input';
    qtyInput.style.cssText = 'width:60px;flex:0 0 60px;min-width:0;';

    const priceInput = document.createElement('input');
    priceInput.type = 'text';
    priceInput.setAttribute('inputmode', 'decimal');
    priceInput.className = 'sk-compact-input';
    priceInput.style.cssText = 'width:96px;flex:0 0 96px;min-width:0;';

    const discountInput = document.createElement('input');
    discountInput.type = 'text';
    discountInput.setAttribute('inputmode', 'decimal');
    discountInput.className = 'sk-compact-input sk-batch-discount';
    discountInput.style.cssText = 'width:96px;flex:0 0 96px;min-width:0;';
    discountInput.placeholder = '0';
    discountInput.setAttribute('aria-label', 'Discount per unit');
    const discountLabel = el('span', 'sk-batch-disc-label', 'Disc/unit');

    const totalEl = el('span', 'money', formatMoney(0));
    totalEl.style.cssText = 'width:110px;flex:0 0 110px;text-align:right;white-space:nowrap;';

    const removeBtn = el('button', null, '✕');
    removeBtn.type = 'button';
    removeBtn.className = 'sk-batch-remove';

    root.append(itemWrap, qtyInput, priceInput, discountLabel, discountInput, totalEl, removeBtn);

    const errorEl = el('div', 'sk-batch-row-error sk-inline-error');
    errorEl.style.display = 'none';

    itemInput.value = item;
    const hideSuggest = () => { suggestList.hidden = true; itemInput.setAttribute('aria-expanded', 'false'); };
    const pickGood = (good) => {
      itemInput.value = good.name;
      priceInput.value = String(good.sellingPrice);
      hideSuggest();
      updateSummary();
      if (!qtyInput.value.trim()) qtyInput.focus();
    };
    const showSuggest = () => {
      const q = normName(itemInput.value);
      const goods = wrap._goods || [];
      const hits = goods
        .filter(g => !q || normName(g.name).includes(q))
        .sort((a, b) => (normName(a.name).startsWith(q) ? 0 : 1) - (normName(b.name).startsWith(q) ? 0 : 1)
          || String(a.name).localeCompare(String(b.name)))
        .slice(0, 30);
      suggestList.innerHTML = '';
      if (!hits.length) { hideSuggest(); return; }
      for (const good of hits) {
        const opt = el('button', 'sk-item-suggest__option');
        opt.type = 'button';
        opt.setAttribute('role', 'option');
        opt.append(el('span', 'sk-item-suggest__name', good.name),
          el('span', 'sk-item-suggest__price', formatMoney(good.sellingPrice)));
        opt.addEventListener('pointerdown', (ev) => { ev.preventDefault(); pickGood(good); });
        suggestList.appendChild(opt);
      }
      suggestList.hidden = false;
      itemInput.setAttribute('aria-expanded', 'true');
    };
    itemInput.addEventListener('focus', showSuggest);
    itemInput.addEventListener('input', () => {
      showSuggest();
      const good = (wrap._goods || []).find(g => normName(g.name) === normName(itemInput.value));
      if (good) { priceInput.value = String(good.sellingPrice); updateSummary(); }
    });
    itemInput.addEventListener('blur', () => setTimeout(hideSuggest, 120));
    itemInput.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') hideSuggest(); });
    qtyInput.value = String(qty);
    priceInput.value = String(price);
    discountInput.value = discount === '' || discount == null ? '' : String(Math.round(Number(discount) * 10000) / 10000);
    const row = { root, itemInput, qtyInput, priceInput, discountInput, totalEl, errorEl, entryId };
    rows.push(row);
    const rowWrap = el('div');
    rowWrap.append(root, errorEl);
    row.wrap = rowWrap;
    rowsHolder.appendChild(rowWrap);

    const setRowError = (msg) => {
      errorEl.textContent = msg || '';
      errorEl.style.display = msg ? '' : 'none';
    };
    const onBlur = () => setRowError(checkRow(row));
    const onInput = () => { if (errorEl.textContent && !checkRow(row)) setRowError(null); };
    for (const inp of [itemInput, qtyInput, priceInput, discountInput]) {
      inp.addEventListener('blur', onBlur);
      inp.addEventListener('input', onInput);
    }

    itemInput.addEventListener('input', updateSummary);
    qtyInput.addEventListener('input', updateSummary);
    priceInput.addEventListener('input', updateSummary);
    discountInput.addEventListener('input', updateSummary);
    removeBtn.addEventListener('click', () => {
      const i = rows.indexOf(row);
      if (i !== -1) rows.splice(i, 1);
      rowWrap.remove();
      updateSummary();
    });
    return row;
  }

  const originalCredits = editing ? editOrder.filter(r => isGoodsLine(r)).sort((a, b) => a.id - b.id) : [];
  const originalDelivery = originalCredits.find(r => isDeliveryLine(r)) || null;
  const originalGoods = originalCredits.filter(r => !isDeliveryLine(r));
  const originalPayments = editing ? editOrder.filter(r => r.kind === 'payment').sort((a, b) => a.id - b.id) : [];
  if (originalGoods.length) {
    for (const entry of originalGoods) {
      makeRow({
        item: entry.item || '',
        qty: entry.quantity != null ? entry.quantity : 1,
        price: entry.unitPrice != null ? entry.unitPrice : entryGross(entry),
        discount: entryDiscountPerUnit(entry) || '',
        entryId: entry.id,
      });
    }
  } else {
    makeRow();
  }

  const addRowBtn = el('button', 'btn', '+ Add Item');
  addRowBtn.type = 'button';
  addRowBtn.addEventListener('click', () => makeRow());
  form.appendChild(addRowBtn);

  // Amount paid: cash and transfer each have their own box; either or both.
  // Creating: Paid Now, optional. Editing: the order's payment, prefilled
  // and changeable here (legacy unsplit payments open with the total in Cash).
  let paidCashInput = null, paidTransferInput = null, paidErrorEl = null, paidTotalEl = null;
  {
    const paidWord = isWalkIn ? 'Paid' : editing ? 'Amount Paid' : 'Paid Now';
    const makePaid = (labelText) => {
      const input = document.createElement('input');
      input.type = 'text';
      input.setAttribute('inputmode', 'decimal');
      input.className = 'sk-input';
      const label = document.createElement('label');
      label.className = 'sk-form-label';
      label.appendChild(document.createTextNode(labelText));
      label.appendChild(input);
      form.appendChild(label);
      return input;
    };
    paidCashInput = makePaid(paidWord + ' Cash');
    paidTransferInput = makePaid(paidWord + ' Transfer');
    if (editing && originalPayments.length) {
      let cash = 0, transfer = 0;
      for (const pay of originalPayments) {
        const parts = paymentSplitParts(pay);
        cash += parts.cash; transfer += parts.transfer;
      }
      if (cash) paidCashInput.value = String(cash);
      if (transfer) paidTransferInput.value = String(transfer);
    }
    paidTotalEl = el('div', 'sk-muted-line', '');
    form.appendChild(paidTotalEl);
    paidErrorEl = el('div', 'sk-inline-error');
    paidErrorEl.style.display = 'none';
    form.appendChild(paidErrorEl);
    const paidProblem = () => {
      for (const input of [paidCashInput, paidTransferInput]) {
        const raw = input.value.trim();
        if (raw === '') continue;
        const n = looseNum(raw);
        if (Number.isNaN(n) || n < 0) return paidWord + ' must be a number, 0 or more.';
      }
      return null;
    };
    const paidParts = () => ({
      cash: paidCashInput.value.trim() === '' ? 0 : looseNum(paidCashInput.value.trim()),
      transfer: paidTransferInput.value.trim() === '' ? 0 : looseNum(paidTransferInput.value.trim()),
    });
    const updatePaidTotal = () => {
      const { cash, transfer } = paidParts();
      paidTotalEl.textContent = paidWord + ' Total: ' + formatMoney((Number.isNaN(cash) ? 0 : cash) + (Number.isNaN(transfer) ? 0 : transfer));
    };
    for (const input of [paidCashInput, paidTransferInput]) {
      input.addEventListener('blur', () => { const m = paidProblem(); paidErrorEl.textContent = m || ''; paidErrorEl.style.display = m ? '' : 'none'; });
      input.addEventListener('input', () => { paidCashInput.dataset.touched = '1'; updatePaidTotal(); updateSummary(); if (!paidProblem()) { paidErrorEl.textContent = ''; paidErrorEl.style.display = 'none'; } });
    }
    paidCashInput.paidProblem = paidProblem;
    paidCashInput.paidParts = paidParts;
    paidCashInput.updatePaidTotal = updatePaidTotal;
    paidCashInput.initialCash = paidCashInput.value;
    paidCashInput.initialTransfer = paidTransferInput.value;
    updatePaidTotal();
  }

  // Bottle deposit: a toggle, no tab. The section appears only when on.
  // The deposit money itself is the collateral: tick Cash, Transfer or Both;
  // Both reveals the split boxes. No ID, no promised date.
  let bottleToggle = null, bottleSection = null;
  let bottleOutInput = null, crateOutInput = null, bottleAmountInput = null, bottleCashInput = null, bottleTransferInput = null;
  let bottleMode = 'cash';
  // No bottle deposit on a walk-in sale: a deposit needs a customer to
  // return the bottles against.
  if (!editing && !isWalkIn) {
    const toggleRow = el('div', 'sk-toggle-row');
    const toggleLabel = el('span', 'sk-toggle-label', 'Bottle deposit');
    bottleToggle = el('button', 'sk-toggle');
    bottleToggle.type = 'button';
    bottleToggle.setAttribute('role', 'switch');
    bottleToggle.setAttribute('aria-checked', 'false');
    bottleToggle.setAttribute('aria-label', 'Bottle deposit');
    bottleToggle.appendChild(el('span', 'sk-toggle-knob'));
    toggleRow.append(toggleLabel, bottleToggle);
    form.appendChild(toggleRow);

    bottleSection = el('section', 'sk-bottle-entry');
    bottleSection.style.display = 'none';
    bottleSection.appendChild(el('p', 'sk-muted-line',
      'Bottles and crates going out with this order, each in its own box — either or both. '
      + 'The deposit money is the collateral. Still out after ' + BOTTLE_OVERDUE_DAYS + ' days reads Overdue.'));
    const mkBottle = (labelText, mode, placeholder) => {
      const input = document.createElement('input');
      input.type = 'text'; input.setAttribute('inputmode', mode);
      input.className = 'sk-input'; input.placeholder = placeholder;
      const label = document.createElement('label'); label.className = 'sk-form-label';
      label.appendChild(document.createTextNode(labelText)); label.appendChild(input);
      bottleSection.appendChild(label);
      return input;
    };
    bottleOutInput = mkBottle('Bottles out', 'numeric', 'e.g. 12');
    crateOutInput = mkBottle('Crates out', 'numeric', 'e.g. 2');
    bottleSection.appendChild(el('div', 'sk-form-label', 'Deposit paid by'));
    const modeRow = el('div', 'sk-segmented');
    const modeBtns = {};
    for (const [key, label] of [['cash', 'Cash'], ['transfer', 'Transfer'], ['both', 'Both']]) {
      const b = el('button', 'sk-segmented__option' + (key === bottleMode ? ' sk-segmented__option--current' : ''), label);
      b.type = 'button';
      b.setAttribute('aria-pressed', key === bottleMode ? 'true' : 'false');
      b.addEventListener('click', () => setBottleMode(key));
      modeBtns[key] = b;
      modeRow.appendChild(b);
    }
    bottleSection.appendChild(modeRow);
    bottleAmountInput = mkBottle('Deposit amount', 'decimal', '');
    bottleCashInput = mkBottle('Deposit cash', 'decimal', '');
    bottleTransferInput = mkBottle('Deposit transfer', 'decimal', '');
    const setBottleMode = (key) => {
      bottleMode = key;
      for (const [k, b] of Object.entries(modeBtns)) {
        b.classList.toggle('sk-segmented__option--current', k === key);
        b.setAttribute('aria-pressed', k === key ? 'true' : 'false');
      }
      bottleAmountInput.parentElement.style.display = key === 'both' ? 'none' : '';
      bottleCashInput.parentElement.style.display = key === 'both' ? '' : 'none';
      bottleTransferInput.parentElement.style.display = key === 'both' ? '' : 'none';
    };
    setBottleMode('cash');
    bottleToggle.setBottleMode = setBottleMode;
    form.appendChild(bottleSection);

    bottleToggle.addEventListener('click', () => {
      const on = bottleToggle.getAttribute('aria-checked') !== 'true';
      bottleToggle.setAttribute('aria-checked', on ? 'true' : 'false');
      bottleToggle.classList.toggle('sk-toggle--on', on);
      bottleSection.style.display = on ? '' : 'none';
      if (on) bottleOutInput.focus();
    });
    bottleToggle.bottleOn = () => bottleToggle.getAttribute('aria-checked') === 'true';
    bottleToggle.bottleProblem = () => {
      if (!bottleToggle.bottleOn()) return null;
      const bottles = bottleOutInput.value.trim() === '' ? 0 : looseNum(bottleOutInput.value.trim());
      const crates = crateOutInput.value.trim() === '' ? 0 : looseNum(crateOutInput.value.trim());
      if (!Number.isInteger(bottles) || bottles < 0) return 'Bottle deposit: bottles out must be a whole number, 0 or more.';
      if (!Number.isInteger(crates) || crates < 0) return 'Bottle deposit: crates out must be a whole number, 0 or more.';
      if (bottles === 0 && crates === 0) return 'Bottle deposit: enter bottles out, crates out, or both.';
      const moneyInputs = bottleMode === 'both'
        ? [[bottleCashInput, 'deposit cash'], [bottleTransferInput, 'deposit transfer']]
        : [[bottleAmountInput, 'deposit amount']];
      for (const [input, label] of moneyInputs) {
        const raw = input.value.trim();
        if (raw === '') continue;
        const n = looseNum(raw.replace(/[\u20A6#]/g, ''));
        if (Number.isNaN(n) || n < 0) return 'Bottle deposit: ' + label + ' must be a number, 0 or more.';
      }
      return null;
    };
    bottleToggle.bottleData = () => {
      const num = (input) => input.value.trim() === '' ? 0 : looseNum(input.value.trim().replace(/[\u20A6#]/g, ''));
      return {
        bottlesOut: bottleOutInput.value.trim() === '' ? 0 : looseNum(bottleOutInput.value.trim()),
        cratesOut: crateOutInput.value.trim() === '' ? 0 : looseNum(crateOutInput.value.trim()),
        depositCash: bottleMode === 'both' ? num(bottleCashInput) : (bottleMode === 'cash' ? num(bottleAmountInput) : 0),
        depositTransfer: bottleMode === 'both' ? num(bottleTransferInput) : (bottleMode === 'transfer' ? num(bottleAmountInput) : 0),
        collateral: null,
      };
    };
    bottleToggle.bottleClear = () => {
      bottleToggle.setAttribute('aria-checked', 'false');
      bottleToggle.classList.remove('sk-toggle--on');
      bottleSection.style.display = 'none';
      for (const i of [bottleOutInput, crateOutInput, bottleAmountInput, bottleCashInput, bottleTransferInput]) i.value = '';
      setBottleMode('cash');
    };
  }


  // Delivery charge: a toggle, no tab. Some orders are deliveries and the
  // fuel charge varies, so it is typed per order and added to the total,
  // shown separate from goods on the receipt, reports and timeline.
  let deliveryToggle = null, deliverySection = null, deliveryInput = null;
  {
    const toggleRow = el('div', 'sk-toggle-row');
    const toggleLabel = el('span', 'sk-toggle-label', 'Delivery charge');
    deliveryToggle = el('button', 'sk-toggle');
    deliveryToggle.type = 'button';
    deliveryToggle.setAttribute('role', 'switch');
    deliveryToggle.setAttribute('aria-checked', originalDelivery ? 'true' : 'false');
    deliveryToggle.setAttribute('aria-label', 'Delivery charge');
    if (originalDelivery) deliveryToggle.classList.add('sk-toggle--on');
    deliveryToggle.appendChild(el('span', 'sk-toggle-knob'));
    toggleRow.append(toggleLabel, deliveryToggle);
    form.appendChild(toggleRow);

    deliverySection = el('section', 'sk-delivery-entry');
    deliverySection.style.display = originalDelivery ? '' : 'none';
    deliverySection.appendChild(el('p', 'sk-muted-line',
      'Fuel charge for this delivery, added to the order total and shown separate from goods.'));
    deliveryInput = document.createElement('input');
    deliveryInput.type = 'text'; deliveryInput.setAttribute('inputmode', 'decimal');
    deliveryInput.className = 'sk-input';
    if (originalDelivery) deliveryInput.value = String(entryDelivery(originalDelivery));
    const deliveryLabel = document.createElement('label'); deliveryLabel.className = 'sk-form-label';
    deliveryLabel.appendChild(document.createTextNode('Delivery charge'));
    deliveryLabel.appendChild(deliveryInput);
    deliverySection.appendChild(deliveryLabel);
    form.appendChild(deliverySection);

    deliveryToggle.addEventListener('click', () => {
      const on = deliveryToggle.getAttribute('aria-checked') !== 'true';
      deliveryToggle.setAttribute('aria-checked', on ? 'true' : 'false');
      deliveryToggle.classList.toggle('sk-toggle--on', on);
      deliverySection.style.display = on ? '' : 'none';
      if (on) deliveryInput.focus();
      updateSummary();
    });
    deliveryInput.addEventListener('input', () => updateSummary());
    deliveryToggle.deliveryOn = () => deliveryToggle.getAttribute('aria-checked') === 'true';
    deliveryToggle.deliveryProblem = () => {
      if (!deliveryToggle.deliveryOn()) return null;
      const raw = deliveryInput.value.trim();
      const n = raw === '' ? NaN : looseNum(raw.replace(/[\u20A6#]/g, ''));
      if (Number.isNaN(n) || n <= 0) return 'Delivery charge must be a number above 0, or turn the toggle off.';
      return null;
    };
    deliveryToggle.deliveryAmount = () => deliveryToggle.deliveryOn()
      ? looseNum(deliveryInput.value.trim().replace(/[\u20A6#]/g, '')) : 0;
    deliveryToggle.deliveryReset = () => {
      const on = !!originalDelivery;
      deliveryToggle.setAttribute('aria-checked', on ? 'true' : 'false');
      deliveryToggle.classList.toggle('sk-toggle--on', on);
      deliverySection.style.display = on ? '' : 'none';
      deliveryInput.value = originalDelivery ? String(entryDelivery(originalDelivery)) : '';
    };
  }

  // Note: one small box, never required, same for customer and walk-in.
  const noteInput = document.createElement('input');
  noteInput.type = 'text';
  noteInput.className = 'sk-input sk-note-input';
  noteInput.maxLength = 140;
  noteInput.setAttribute('autocomplete', 'off');
  if (editing) noteInput.value = orderNote(editOrder);
  const noteLabel = document.createElement('label');
  noteLabel.className = 'sk-form-label';
  noteLabel.appendChild(document.createTextNode('Note'));
  noteLabel.appendChild(noteInput);
  form.appendChild(noteLabel);

  const summary = el('div', 'sk-batch-summary');
  form.appendChild(summary);

  let orderEmptied = false;
  let warnEl = null;
  if (editing) {
    warnEl = el('div', 'sk-inline-error', 'Saving removes the goods in this order. Clear Amount Paid too if its payment should go.');
    warnEl.style.display = 'none';
    form.appendChild(warnEl);
  }

  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', editing ? 'Save Changes' : isWalkIn ? 'Save Sale' : 'Save Entries');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  const resetBtn = el('button', 'btn', editing ? 'Reset' : 'Clear Form');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    rows.length = 0;
    rowsHolder.innerHTML = '';
    if (editing && originalGoods.length) {
      for (const entry of originalGoods) {
        makeRow({
          item: entry.item || '',
          qty: entry.quantity != null ? entry.quantity : 1,
          price: entry.unitPrice != null ? entry.unitPrice : entryGross(entry),
        discount: entryDiscountPerUnit(entry) || '',
          entryId: entry.id,
        });
      }
    } else {
      makeRow();
    }
    dateInput.value = editing
      ? editOrder.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '')
      : todayISO();
    if (customerPicker && !editing) customerPicker.value = '';
    if (paidCashInput) { paidCashInput.value = paidCashInput.initialCash || ''; paidTransferInput.value = paidCashInput.initialTransfer || ''; paidCashInput.updatePaidTotal(); paidErrorEl.textContent = ''; paidErrorEl.style.display = 'none'; }
    if (bottleToggle) bottleToggle.bottleClear();
    if (deliveryToggle) deliveryToggle.deliveryReset();
    noteInput.value = editing ? orderNote(editOrder) : '';
    if (walkInNameInput) walkInNameInput.value = editing ? walkInNameOf(editOrder) : '';
    if (paidCashInput) delete paidCashInput.dataset.touched;
    showErrors([]);
    updateSummary();
    if (typeof draft !== 'undefined') { draft.clear(); draft.resume(); }
  });
  btns.append(saveBtn, resetBtn, cancelBtn);
  form.appendChild(btns);

  function updateSummary() {
    let goods = 0, discount = 0;
    rows.forEach((row) => {
      const q = looseNum(row.qtyInput.value.trim());
      const p = looseNum(row.priceInput.value.trim());
      const dRaw = row.discountInput.value.trim();
      const d = dRaw === '' ? 0 : looseNum(dRaw.replace(/[\u20A6#]/g, ''));
      const valid = row.qtyInput.value.trim() !== '' && row.priceInput.value.trim() !== ''
        && !Number.isNaN(q) && !Number.isNaN(p) && !Number.isNaN(d);
      const gross = valid ? q * p : 0;
      const lineDiscount = valid ? q * d : 0;
      row.totalEl.textContent = formatMoney(Math.max(0, gross - lineDiscount));
      goods += gross;
      discount += lineDiscount;
    });
    const noContent = rows.every(r => !r.itemInput.value.trim() && !r.qtyInput.value.trim() && !r.priceInput.value.trim() && !r.discountInput.value.trim());
    const delivery = deliveryToggle && deliveryToggle.deliveryOn()
      ? looseNum(deliveryInput.value.trim().replace(/[\u20A6#]/g, '')) : 0;
    const deliveryValid = Number.isFinite(delivery) && delivery > 0;
    orderEmptied = editing && noContent && !deliveryValid;
    if (warnEl) warnEl.style.display = orderEmptied ? '' : 'none';
    const netGoods = Math.max(0, goods - discount);
    const orderTotal = netGoods + (deliveryValid ? delivery : 0);
    let paid = 0;
    if (paidCashInput) {
      const parts = paidCashInput.paidParts();
      paid = (Number.isNaN(parts.cash) ? 0 : parts.cash)
        + (Number.isNaN(parts.transfer) ? 0 : parts.transfer);
    }
    const due = orderTotal - paid;
    dueLabel.textContent = due < -0.005 ? 'Advance' : 'Payment due';
    dueValue.textContent = orderTotal > 0 && Math.abs(due) <= 0.005
      ? 'Settled' : formatMoney(Math.abs(due));
    dueBar.classList.toggle('sk-due-bar--settled', orderTotal > 0 && Math.abs(due) <= 0.005);
    dueSubSales.textContent = 'Sales ' + formatMoney(orderTotal);
    dueSubPaid.textContent = 'Paid ' + formatMoney(paid);
    summary.innerHTML = '';
    summary.appendChild(figureRow('Total for goods', formatMoney(goods)));
    if (discount > 0) {
      summary.appendChild(figureRow('Discount', '−' + formatMoney(discount)));
      summary.appendChild(figureRow('Net total', formatMoney(netGoods), 'total'));
    }
    if (deliveryValid) {
      summary.appendChild(figureRow('Delivery charge', formatMoney(delivery)));
      summary.appendChild(figureRow('Order total', formatMoney(orderTotal), 'total'));
    }
    summary.appendChild(figureRow(isWalkIn ? 'Paid' : editing ? 'Amount paid' : 'Paid now', formatMoney(paid)));
    summary.appendChild(due < -0.005
      ? figureRow('Advance', formatMoney(-due), 'hero')
      : figureRow('Payment due', orderTotal > 0 && Math.abs(due) <= 0.005 ? 'Settled' : formatMoney(due), 'hero'));
  }
  updateSummary();
  // Draft autosave: every keystroke is kept on this device, so back,
  // swipe or closing the app loses nothing. Save deletes the draft.
  const carried = initialState || {};
  const collectState = () => ({
    walkIn: isWalkIn,
    customerId: customerPicker ? (customerPicker.value || null)
      : (customerId || carried.customerId || null),
    date: dateInput.value,
    rows: rows.map(r => ({
      item: r.itemInput.value, qty: r.qtyInput.value,
      price: r.priceInput.value, discount: r.discountInput.value,
      entryId: r.entryId || null,
    })),
    paidCash: paidCashInput ? paidCashInput.value : '',
    paidTransfer: paidTransferInput ? paidTransferInput.value : '',
    paidTouched: !!(paidCashInput && paidCashInput.dataset.touched),
    note: noteInput.value,
    walkInName: walkInNameInput ? walkInNameInput.value : (carried.walkInName || ''),
    deliveryOn: !!(deliveryToggle && deliveryToggle.deliveryOn()),
    delivery: deliveryInput ? deliveryInput.value : '',
    bottleOn: bottleToggle ? bottleToggle.bottleOn() : !!carried.bottleOn,
    bottleMode: bottleToggle ? bottleMode : (carried.bottleMode || 'cash'),
    bottle: bottleToggle ? {
      bottlesOut: bottleOutInput.value, cratesOut: crateOutInput.value,
      amount: bottleAmountInput.value, cash: bottleCashInput.value,
      transfer: bottleTransferInput.value,
    } : (carried.bottle || null),
  });
  const applyState = (state) => {
    if (!state) return;
    if (state.date) dateInput.value = state.date;
    if (customerPicker && state.customerId) customerPicker.value = String(state.customerId);
    if (Array.isArray(state.rows) && state.rows.length) {
      rows.length = 0;
      rowsHolder.innerHTML = '';
      for (const r of state.rows) makeRow(r);
    }
    if (paidCashInput) {
      paidCashInput.value = state.paidCash || '';
      paidTransferInput.value = state.paidTransfer || '';
      if (state.paidTouched) paidCashInput.dataset.touched = '1';
      else delete paidCashInput.dataset.touched;
      paidCashInput.updatePaidTotal();
    }
    noteInput.value = state.note || '';
    if (walkInNameInput) walkInNameInput.value = state.walkInName || '';
    if (deliveryToggle) {
      const on = !!state.deliveryOn;
      deliveryToggle.setAttribute('aria-checked', on ? 'true' : 'false');
      deliveryToggle.classList.toggle('sk-toggle--on', on);
      deliverySection.style.display = on ? '' : 'none';
      deliveryInput.value = state.delivery || '';
    }
    if (bottleToggle && state.bottle) {
      bottleOutInput.value = state.bottle.bottlesOut || '';
      crateOutInput.value = state.bottle.cratesOut || '';
      bottleAmountInput.value = state.bottle.amount || '';
      bottleCashInput.value = state.bottle.cash || '';
      bottleTransferInput.value = state.bottle.transfer || '';
      if (bottleToggle.setBottleMode) bottleToggle.setBottleMode(state.bottleMode || 'cash');
      const on = !!state.bottleOn;
      bottleToggle.setAttribute('aria-checked', on ? 'true' : 'false');
      bottleToggle.classList.toggle('sk-toggle--on', on);
      bottleSection.style.display = on ? '' : 'none';
    }
    updateSummary();
  };
  const initialCollected = collectState();
  const stateIsEmpty = (state) => {
    if (editing) return JSON.stringify(state) === JSON.stringify(initialCollected);
    const rowsBlank = (state.rows || []).every(r =>
      !String(r.item || '').trim() && !String(r.qty || '').trim()
      && !String(r.price || '').trim() && !String(r.discount || '').trim());
    return rowsBlank && !state.paidCash && !state.paidTransfer && !String(state.note || '').trim() && !String(state.walkInName || '').trim()
      && !state.deliveryOn && !state.bottleOn
      && String(state.customerId || '') === String(customerId || '')
      && state.date === initialCollected.date;
  };
  const resolvedDraftKey = draftKey || (editing
    ? 'edit-order-' + (editOrder.find(r => r.orderId)?.orderId || editOrder.map(r => r.id).join('-'))
    : 'add-entries');
  const draft = attachAutosave(form, {
    key: resolvedDraftKey,
    collect: collectState,
    apply: applyState,
    isEmpty: stateIsEmpty,
    skipRestore: !!initialState,
  });
  if (initialState) { applyState(initialState); draft.saveNow(); }
  form.appendChild(draft.noteEl);
  wrap._collectState = collectState;
  wrap._draft = draft;

  /** All problem messages for one row (empty array when it passes). */
  function rowProblemsFor(row, n) {
    const out = [];
    const item = row.itemInput.value.trim();
    const qtyRaw = row.qtyInput.value.trim();
    const priceRaw = row.priceInput.value.trim();
    const discountRaw = row.discountInput.value.trim();
    const qty = looseNum(qtyRaw);
    const price = looseNum(priceRaw);
    const discountPerUnit = discountRaw === '' ? 0 : looseNum(discountRaw.replace(/[\u20A6#]/g, ''));
    let ok = true;
    if (!item) { out.push('Row ' + n + ': give the item a name.'); ok = false; }
    if (qtyRaw === '' || !Number.isInteger(qty) || qty <= 0) { out.push('Row ' + n + ': Quantity must be a whole number above 0.'); ok = false; }
    if (priceRaw === '' || Number.isNaN(price) || price < 0) { out.push('Row ' + n + ': Unit Price must be a number, 0 or more.'); ok = false; }
    if (Number.isNaN(discountPerUnit) || discountPerUnit < 0) { out.push('Row ' + n + ': Discount per unit must be a number, 0 or more.'); ok = false; }
    if (ok && discountPerUnit > price) { out.push('Row ' + n + ': Discount per unit cannot be more than the price.'); ok = false; }
    if (ok && qty * (price - discountPerUnit) < 1) out.push('Row ' + n + ': the total for this row after discount must be at least ' + formatMoney(1) + '.');
    return out;
  }

  /** One row's check: its first message, or null. Empty rows pass. */
  function checkRow(row) {
    if (!row.itemInput.value.trim() && !row.qtyInput.value.trim() && !row.priceInput.value.trim() && !row.discountInput.value.trim()) return null;
    const list = rowProblemsFor(row, rows.indexOf(row) + 1);
    return list.length ? list.join(' ') : null;
  }

  function showErrors(problems) {
    errorBox.innerHTML = '';
    problems.forEach((p) => errorBox.appendChild(el('div', null, p)));
    errorBox.style.display = problems.length ? '' : 'none';
  }

  const originalPaid = (() => {
    let cash = 0, transfer = 0, total = 0;
    for (const pay of originalPayments) {
      const parts = paymentSplitParts(pay);
      total += parts.amount; cash += parts.cash; transfer += parts.transfer;
    }
    return { cash, transfer, total };
  })();
  let submittingBatch = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submittingBatch) return; // double tap / Enter cannot save twice
    submittingBatch = true;
    saveBtn.disabled = true;
    showErrors([]);
    if (editing && orderEmptied) {
      try {
        for (const r of originalCredits) await db.Entry.remove(r.id);
        const parts = paidCashInput ? paidCashInput.paidParts() : { cash: 0, transfer: 0 };
        const paidTotal = (Number.isNaN(parts.cash) ? 0 : parts.cash) + (Number.isNaN(parts.transfer) ? 0 : parts.transfer);
        const paidUnchanged = paidTotal === originalPaid.total
          && parts.cash === originalPaid.cash && parts.transfer === originalPaid.transfer;
        if (paidTotal > 0 && originalPayments.length && !paidUnchanged) {
          await db.Entry.update(originalPayments[0].id, { amount: paidTotal, cashAmount: parts.cash, transferAmount: parts.transfer });
          for (const extra of originalPayments.slice(1)) await db.Entry.remove(extra.id);
        } else if (paidTotal <= 0) {
          for (const pay of originalPayments) await db.Entry.remove(pay.id);
        }
      } catch (err) {
        submittingBatch = false;
        saveBtn.disabled = false;
        showErrors([String(err && err.message ? err.message : err)]);
        return;
      }
      draft.clear();
      if (onSaved) onSaved(orderCustomerId);
      else navigate('customer', { customerId: orderCustomerId });
      return;
    }
    const targetCustomerId = editing ? orderCustomerId : customerId || (customerPicker && customerPicker.value ? Number(customerPicker.value) : null);
    const completed = [];
    const problems = [];
    rows.forEach((row, idx) => {
      const n = idx + 1;
      const item = row.itemInput.value.trim();
      const qtyRaw = row.qtyInput.value.trim();
      const priceRaw = row.priceInput.value.trim();
      if (!item && !qtyRaw && !priceRaw && !row.discountInput.value.trim()) return; // completely empty row: ignored
      const rowProblems = rowProblemsFor(row, n);
      if (rowProblems.length) { problems.push(...rowProblems); return; }
      const qty = looseNum(qtyRaw);
      const price = looseNum(priceRaw);
      const discountRaw = row.discountInput.value.trim();
      const discountPerUnit = discountRaw === '' ? 0 : looseNum(discountRaw.replace(/[\u20A6#]/g, ''));
      const grossAmount = Math.round(qty * price * 100) / 100;
      const discountAmount = Math.round(qty * discountPerUnit * 100) / 100;
      completed.push({ item, quantity: qty, unitPrice: price, discountPerUnit,
        grossAmount, discountAmount,
        amount: Math.round((grossAmount - discountAmount) * 100) / 100,
        entryId: row.entryId || null });
    });
    const deliveryProblem = deliveryToggle ? deliveryToggle.deliveryProblem() : null;
    if (deliveryProblem) problems.push(deliveryProblem);
    const deliveryCharge = !deliveryProblem && deliveryToggle ? deliveryToggle.deliveryAmount() : 0;
    if (problems.length === 0 && completed.length === 0 && !(deliveryCharge > 0)) problems.push('Add at least one item before saving.');
    let paidNow = 0, paidCash = 0, paidTransfer = 0;
    if (paidCashInput) {
      const pp = paidCashInput.paidProblem();
      if (pp) problems.push(pp);
      else { const parts = paidCashInput.paidParts(); paidCash = parts.cash; paidTransfer = parts.transfer; paidNow = paidCash + paidTransfer; }
    }
    if (bottleToggle) { const bp = bottleToggle.bottleProblem(); if (bp) problems.push(bp); }
    if (!isWalkIn && !targetCustomerId) problems.unshift('Choose the customer first.');
    if (isWalkIn && problems.length === 0) {
      const netTotal = completed.reduce((s, c) => s + c.amount, 0) + deliveryCharge;
      if (Math.abs(paidNow - netTotal) > 0.005) {
        problems.push('A walk-in sale is paid in full: the net total is ' + formatMoney(netTotal)
          + ' and Paid is ' + formatMoney(paidNow) + '. Make them match, cash, transfer or both.');
      }
    }
    if (problems.length) { submittingBatch = false; saveBtn.disabled = false; showErrors(problems); return; }
    const date = dateInput.value || todayISO();
    try {
      let stamp;
      if (editing) {
        const stamped = editOrder.find(r => r.orderId);
        stamp = stamped ? { orderId: stamped.orderId, orderNo: stamped.orderNo } : await nextOrderStamp(targetCustomerId);
      } else {
        stamp = await nextOrderStamp(targetCustomerId);
      }
      for (const c of completed) {
        const fields = { customer: isWalkIn ? null : targetCustomerId, kind: isWalkIn ? 'sale' : 'credit', item: c.item, quantity: c.quantity, unitPrice: c.unitPrice, amount: c.amount, grossAmount: c.grossAmount, discountAmount: c.discountAmount, discountPerUnit: c.discountPerUnit, discountReason: null, note: noteInput.value.trim() || null, walkInName: isWalkIn && walkInNameInput ? (walkInNameInput.value.trim() || null) : null, date, orderId: stamp.orderId, orderNo: stamp.orderNo };
        if (editing && c.entryId) await db.Entry.update(c.entryId, fields);
        else await db.Entry.add(fields);
      }
      if (deliveryCharge > 0) {
        const fields = { customer: isWalkIn ? null : targetCustomerId, kind: isWalkIn ? 'sale' : 'credit', item: 'Delivery charge',
          quantity: 1, unitPrice: deliveryCharge, amount: deliveryCharge,
          grossAmount: deliveryCharge, discountAmount: 0, discountPerUnit: 0,
          discountReason: null, deliveryAmount: deliveryCharge, note: noteInput.value.trim() || null, walkInName: isWalkIn && walkInNameInput ? (walkInNameInput.value.trim() || null) : null,
          date, orderId: stamp.orderId, orderNo: stamp.orderNo };
        if (editing && originalDelivery) await db.Entry.update(originalDelivery.id, fields);
        else await db.Entry.add(fields);
      } else if (editing && originalDelivery) {
        await db.Entry.remove(originalDelivery.id);
      }
      if (editing) {
        const paidUnchanged = paidNow === originalPaid.total
          && paidCash === originalPaid.cash && paidTransfer === originalPaid.transfer;
        if (paidUnchanged && originalPayments.length) {
          // Goods-only edit: the payment record is not rewritten at all.
        } else if (paidNow > 0 && originalPayments.length) {
          const first = originalPayments[0];
          await db.Entry.update(first.id, { amount: paidNow, cashAmount: paidCash, transferAmount: paidTransfer, walkInName: isWalkIn && walkInNameInput ? (walkInNameInput.value.trim() || null) : null, date, orderId: stamp.orderId, orderNo: stamp.orderNo });
          for (const extra of originalPayments.slice(1)) await db.Entry.remove(extra.id);
        } else if (paidNow > 0) {
          await db.Entry.add({ customer: isWalkIn ? null : targetCustomerId, kind: 'payment', amount: paidNow, cashAmount: paidCash, transferAmount: paidTransfer, walkInName: isWalkIn && walkInNameInput ? (walkInNameInput.value.trim() || null) : null, date, orderId: stamp.orderId, orderNo: stamp.orderNo });
        } else {
          for (const pay of originalPayments) await db.Entry.remove(pay.id);
        }
      } else if (paidNow > 0) {
        await db.Entry.add({ customer: isWalkIn ? null : targetCustomerId, kind: 'payment', amount: paidNow, cashAmount: paidCash, transferAmount: paidTransfer, walkInName: isWalkIn && walkInNameInput ? (walkInNameInput.value.trim() || null) : null, date, orderId: stamp.orderId, orderNo: stamp.orderNo });
      }
      if (!editing && bottleToggle && bottleToggle.bottleOn()) {
        await db.BottleDeposit.add({ customer: targetCustomerId, date,
          ...bottleToggle.bottleData(),
          bottlesReturned: 0, cratesReturned: 0, refundCash: 0, refundTransfer: 0,
          returnedDate: null, collateralReturned: false, returnLog: '[]',
          orderId: stamp.orderId, orderNo: stamp.orderNo });
      }
      if (editing) {
        const keptIds = new Set(completed.map(c => c.entryId).filter(id => id != null));
        if (originalDelivery) keptIds.add(originalDelivery.id);
        for (const orig of originalCredits) {
          if (!keptIds.has(orig.id)) await db.Entry.remove(orig.id);
        }
      }
    } catch (err) {
      submittingBatch = false;
      saveBtn.disabled = false;
      showErrors([String(err && err.message ? err.message : err)]);
      return;
    }
    draft.clear();
    if (onSaved) onSaved(isWalkIn ? null : targetCustomerId, date);
    else if (isWalkIn) navigate('entries', { date });
    else navigate('customer', { customerId: targetCustomerId });
  });

  if (editing) {
    const stampedRec = editOrder.find(r => r.orderId);
    const label = isWalkIn ? 'Delete Walk-in Sale' : (stampedRec || originalCredits.length > 1) ? 'Delete Order' : 'Delete Entry';
    const deleteBtn = el('button', 'btn-text btn-text-danger', label);
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', async () => {
      if (!(await deleteOrderRecords(originalCredits, originalPayments))) return;
      draft.clear();
      if (onDeleted) onDeleted(orderCustomerId);
      else if (onSaved) onSaved(orderCustomerId);
      else navigate('customer', { customerId: orderCustomerId });
    });
    wrap.appendChild(deleteBtn);
  }

  return wrap;
}

// ---------------------------------------------------------------------------
// Stock book — daily records: morning, evening, sold, sales, with checks
// ---------------------------------------------------------------------------

async function renderStockView(params = {}) {
  viewEl.appendChild(viewHeader('Stock Book', () => nav.backTo('home'), '← Home'));

  const records = (await db.StockDay.list()).sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id));
  const entries = await db.Entry.list();
  const goods = (await db.Good.list()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const onHandMap = latestOnHand(records, entries);
  const catalogueNames = new Set(goods.map(g => String(g.name).trim().toLowerCase()));
  const uncatalogued = records
    .filter(r => r.item && !catalogueNames.has(String(r.item).trim().toLowerCase()))
    .reduce((acc, r) => { const k = String(r.item).trim().toLowerCase();
      if (!acc.has(k)) acc.set(k, { name: r.item, lowStockAt: null }); return acc; }, new Map());
  const availability = goods.concat([...uncatalogued.values()]).map((g) => {
    const hit = onHandMap.get(String(g.name).trim().toLowerCase());
    const benchmark = lowBenchmark(g);
    return { g, onHand: hit ? hit.onHand : null, date: hit ? hit.date : null,
      detail: hit ? hit.detail : null, benchmark,
      status: stockStatus(hit ? hit.onHand : null, benchmark) };
  }).sort((a, b) => {
    const rank = { out: 0, low: 1, uncounted: 2, available: 3 };
    return rank[a.status.key] - rank[b.status.key] || String(a.g.name).localeCompare(String(b.g.name));
  });
  const lowOutCount = availability.filter(a => a.status.key === 'out' || a.status.key === 'low').length;

  const today = todayISO();
  const identity = salesIdentity({ entries, stock: records, from: today, to: today });
  const salesToday = identity.netSales;
  const soldToday = identity.unitsSold;
  const flagged = records.filter(r => !stockChecks(r).ok).length;
  viewEl.appendChild(statStrip([
    { label: 'Sales today', value: formatMoney(salesToday), valueFirst: true },
    { label: 'Sold today', value: String(soldToday), valueFirst: true },
    { label: 'Low / out', value: String(lowOutCount), valueFirst: true },
    { label: 'Checks flagged', value: String(flagged), valueFirst: true },
  ]));

  let formEl = null;
  // Stock Take runs in two phases: opening stock first; once that is
  // saved the same button becomes Take Closing Stock.
  const openingTaken = records.some(r => r.date === today && r.morningStock != null);
  const takeLabel = openingTaken ? 'Take Closing Stock' : 'Stock Take';
  const bulkBtn = el('button', 'btn btn-primary', takeLabel);
  const closeForms = () => { if (formEl) formEl.remove(); formEl = null; bulkBtn.textContent = takeLabel; };
  const openForm = async (record, anchorEl) => {
    closeForms();
    formEl = await makeStockForm({
      record,
      onCancel: closeForms,
      onSaved: () => navigate('stock'),
    });
    // Edit opens under the card that was tapped, in view — never at the
    // top of the page where it looks like nothing happened.
    (anchorEl || stockBtnRow).after(formEl);
    window.scrollTo({ top: Math.max(0, formEl.getBoundingClientRect().top + window.scrollY - 96), behavior: 'smooth' });
  };
  bulkBtn.addEventListener('click', async () => {
    if (formEl) { closeForms(); return; }
    formEl = await makeBulkStockForm({ onCancel: closeForms, onSaved: () => navigate('stock') });
    stockBtnRow.after(formEl);
    bulkBtn.textContent = 'Close Stock Take';
  });
  const stockBtnRow = el('div', 'sk-btn-row');
  stockBtnRow.append(bulkBtn);
  viewEl.appendChild(stockBtnRow);
  viewEl.appendChild(el('p', 'sk-muted-line', openingTaken
    ? 'Opening stock is in. Take closing stock at the end of the day; sold and sales calculate themselves. Opening can still be edited inside.'
    : 'Stock Take starts with opening stock for every good on one screen. After saving, it becomes Take Closing Stock.'));

  if (availability.length) {
    viewEl.appendChild(el('h2', null, 'Available stock'));
    const list = el('div', 'sk-avail-list');
    for (const a of availability) {
      const row = el('div', 'sk-avail-row sk-avail-row--' + a.status.key);
      const main = el('div', 'sk-avail-main');
      main.appendChild(el('div', 'sk-avail-name', a.g.name));
      main.appendChild(el('div', 'sk-avail-sub',
        a.onHand == null ? 'No count yet'
          : (a.detail || (a.onHand + ' on hand'))
            + (a.date ? ' · ' + formatDateDisplay(a.date) : '')
            + (a.benchmark != null ? ' · low at ' + a.benchmark : '')));
      const badge = el('span', 'sk-stock-badge sk-stock-badge--' + a.status.key, a.status.label);
      row.append(main, badge);
      list.appendChild(row);
    }
    viewEl.appendChild(list);
  }

  if (!records.length) {
    viewEl.appendChild(el('p', 'sk-muted-line', 'No stock records yet. Use Stock Take: opening stock first, closing stock after, sold and sales calculate themselves.'));
    return;
  }

  // Proper reconciliation per day, same identity as Reports/History/Owner:
  // gross stock sales - discounts = net sales (one figure); expected
  // money in adds payments received
  // and deposits taken, less refunds. Payments for old debts are money in,
  // never counted as today's sales.
  const deposits = await db.BottleDeposit.list();
  const expenseRecords = db.Expense ? await db.Expense.list() : [];
  viewEl.appendChild(el('h2', null, 'Stock records'));
  let lastDate = null;
  for (const r of records) {
    if (r.date !== lastDate) {
      lastDate = r.date;
      const rec = computeReconciliation({ entries, stock: records, deposits, expenses: expenseRecords, from: r.date, to: r.date });
      const dayHead = el('div', 'sk-stock-day-head');
      dayHead.appendChild(el('span', 'sk-stock-day-date', formatDateDisplay(r.date)));
      dayHead.appendChild(el('span', 'sk-stock-day-gross', 'Gross sales ' + formatMoney(rec.grossSales)));
      viewEl.appendChild(dayHead);
      // The full reconciliation is one tap away, not a wall before the cards.
      const recToggle = el('button', 'btn sk-stock-rec-toggle', 'Reconciliation');
      recToggle.type = 'button';
      recToggle.setAttribute('aria-expanded', 'false');
      const recCard = reconciliationCard(rec, 'Reconciliation — ' + formatDateDisplay(r.date));
      recCard.style.display = 'none';
      recToggle.addEventListener('click', () => {
        const open = recCard.style.display === 'none';
        recCard.style.display = open ? '' : 'none';
        recToggle.setAttribute('aria-expanded', String(open));
        recToggle.textContent = open ? 'Hide reconciliation' : 'Reconciliation';
      });
      viewEl.append(recToggle, recCard);
    }
    const checks = stockChecks(r);
    const sold = checks.expectedSold != null ? checks.expectedSold : r.sold;
    const sales = checks.expectedSales != null ? checks.expectedSales : r.salesAmount;
    const card = el('section', 'sk-detail-notes sk-stock-card');
    // Collapsed at rest: item, movement, sold/sales. Tap for the detail.
    const head = el('button', 'sk-stock-card-head');
    head.type = 'button';
    head.setAttribute('aria-expanded', 'false');
    const headMain = el('span', 'sk-stock-card-main');
    headMain.appendChild(el('span', 'sk-stock-card-name', r.item));
    headMain.appendChild(el('span', 'sk-stock-card-sub',
      'Opening ' + r.morningStock
      + (Number(r.additions) ? ' + brought in ' + r.additions : '')
      + ' · Closing ' + (r.eveningStock == null ? '—' : r.eveningStock)
      + (checks.ok ? '' : ' · ⚠ check')));
    head.appendChild(headMain);
    head.appendChild(el('span', 'sk-stock-card-figure',
      sold == null ? '—' : sold + ' sold' + (sales != null ? ' · ' + formatMoney(sales) : '')));
    head.appendChild(el('span', 'sk-stock-card-chev', '›'));
    card.appendChild(head);
    const body = el('div', 'sk-stock-card-body');
    body.style.display = 'none';
    body.append(
      figureRow('Opening stock', String(r.morningStock)),
      ...(Number(r.additions) ? [figureRow('Brought in', String(r.additions))] : []),
      figureRow('Closing stock', r.eveningStock == null ? '—' : String(r.eveningStock)),
      figureRow('Sold', String(sold == null ? '—' : sold)),
      figureRow('Sales', sales == null ? '—' : formatMoney(sales), 'total'));
    if (checks.soldDiff) body.appendChild(figureRow('⚠ Sold check: ' + (checks.soldDiff > 0 ? checks.soldDiff + ' more sold than stock movement' : (-checks.soldDiff) + ' less sold than stock movement'), null, 'warn'));
    if (checks.salesDiff) body.appendChild(figureRow('⚠ Sales check: ' + formatMoney(Math.abs(checks.salesDiff)) + (checks.salesDiff > 0 ? ' more than sold × price' : ' less than sold × price'), null, 'warn'));
    if (r.notes) body.appendChild(el('div', 'sk-figure-note', 'Notes: ' + r.notes));
    const actions = el('div', 'sk-btn-row');
    const editBtn = el('button', 'btn', 'Edit');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openForm(r, card));
    const delBtn = el('button', 'btn-text btn-text-danger', 'Delete');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      if (!confirm('Delete the stock record for ' + r.item + ' on ' + formatDateDisplay(r.date) + '?')) return;
      await db.StockDay.remove(r.id);
      navigate('stock');
    });
    actions.append(editBtn, delBtn);
    body.appendChild(actions);
    card.appendChild(body);
    head.addEventListener('click', () => {
      const open = body.style.display === 'none';
      body.style.display = open ? '' : 'none';
      head.setAttribute('aria-expanded', String(open));
      card.classList.toggle('sk-stock-card--open', open);
    });
    viewEl.appendChild(card);
  }
}


/** A labelled on/off switch row. Returns the row and its state controls. */
function makeToggleRow(labelText, initialOn = false, onChange = null) {
  let on = !!initialOn;
  const row = el('div', 'sk-toggle-row');
  row.appendChild(el('span', 'sk-toggle-label', labelText));
  const button = el('button', 'sk-toggle' + (on ? ' sk-toggle--on' : ''));
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-checked', String(on));
  button.setAttribute('aria-label', labelText);
  button.appendChild(el('span', 'sk-toggle-knob'));
  const setOn = (v, fire = true) => {
    on = !!v;
    button.classList.toggle('sk-toggle--on', on);
    button.setAttribute('aria-checked', String(on));
    if (fire && onChange) onChange(on);
  };
  button.addEventListener('click', () => setOn(!on));
  row.appendChild(button);
  return { row, button, isOn: () => on, setOn };
}

async function makeStockForm({ record = null, onCancel, onSaved }) {
  const editing = record != null;
  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  const errorBox = el('div', 'sk-form-errors sk-error-box');
  errorBox.setAttribute('role', 'alert');
  errorBox.style.display = 'none';
  form.appendChild(errorBox);
  if (editing) form.appendChild(el('div', 'sk-detail-title', 'Edit stock record — ' + record.item));

  const fields = {};
  const addField = (key, labelText, type = 'text', inputmode = null) => {
    const input = document.createElement('input');
    input.type = type;
    if (inputmode) input.setAttribute('inputmode', inputmode);
    input.className = 'sk-input';
    const label = document.createElement('label');
    label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    form.appendChild(label);
    fields[key] = input;
    return input;
  };
  addField('date', 'Date', 'date').value = editing ? record.date : todayISO();
  // Item names are locked to the Owner goods list: choose, never type, so
  // stock can never mismatch the catalogue by a spelling edit.
  const goods = (await db.Good.list()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const itemLabel = el('label', 'sk-form-label');
  itemLabel.appendChild(document.createTextNode('Item'));
  const itemSelect = document.createElement('select');
  itemSelect.className = 'sk-input';
  const names = goods.map(g => g.name);
  if (editing && record.item && !names.includes(record.item)) names.unshift(record.item);
  itemSelect.appendChild(new Option(names.length ? 'Choose a good' : 'No goods yet', ''));
  for (const name of names) itemSelect.appendChild(new Option(name, name));
  itemSelect.value = editing ? record.item : '';
  itemLabel.appendChild(itemSelect);
  form.appendChild(itemLabel);
  fields.item = itemSelect;
  if (!goods.length && !editing) form.appendChild(el('p', 'sk-muted-line', 'No goods yet. Owner adds goods and prices first, then they appear here.'));
  addField('morningStock', 'Opening Stock', 'text', 'decimal').value = editing ? String(record.morningStock) : '';
  // Brought in is rare: hidden behind Restock today, morning/evening only
  // by default. Editing a record that has it starts with the toggle on.
  const restock = makeToggleRow('Restock today', editing && Number(record.additions) > 0, (on) => {
    fields.additions.closest('label').style.display = on ? '' : 'none';
    if (!on) fields.additions.value = '';
    refresh();
  });
  form.appendChild(restock.row);
  addField('additions', 'Brought in (new stock today)', 'text', 'decimal').value = editing && record.additions ? String(record.additions) : '';
  fields.additions.closest('label').style.display = restock.isOn() ? '' : 'none';
  addField('eveningStock', 'Closing Stock', 'text', 'decimal').value = editing && record.eveningStock != null ? String(record.eveningStock) : '';
  addField('unitPrice', 'Unit Price', 'text', 'decimal').value = editing && record.unitPrice != null ? String(record.unitPrice) : '';
  addField('notes', 'Notes').value = editing ? (record.notes || '') : '';

  // Sold and Sales are auto-calculated, never typed:
  //   sold  = morning stock + additions − evening stock
  //   sales = sold × unit price (price stays editable)
  const soldLine = el('div', 'sk-muted-line');
  const salesLine = el('div', 'sk-muted-line');
  form.append(soldLine, salesLine);
  const checkLine = el('div', 'sk-muted-line');
  form.appendChild(checkLine);

  const numOrNull = (input) => input.value.trim() === '' ? null : looseNum(input.value.trim());
  const computed = () => {
    const morning = numOrNull(fields.morningStock);
    const additions = numOrNull(fields.additions) || 0;
    const evening = numOrNull(fields.eveningStock);
    const price = numOrNull(fields.unitPrice);
    const sold = (morning != null && evening != null && !Number.isNaN(morning) && !Number.isNaN(evening) && !Number.isNaN(additions))
      ? morning + additions - evening : null;
    const sales = (sold != null && price != null && !Number.isNaN(price)) ? sold * price : null;
    return { morning, additions, evening, price, sold, sales };
  };
  function refresh() {
    const c = computed();
    soldLine.textContent = 'Sold: ' + (c.sold == null ? '— (enter opening and closing stock)' : c.sold);
    salesLine.textContent = 'Sales: ' + (c.sales == null ? '— (enter unit price)' : formatMoney(c.sales));
    checkLine.textContent = (c.sold != null && c.sold < 0)
      ? '⚠ Closing stock is more than opening. Check the counts, or turn on Restock today if new stock arrived.'
      : (c.sold != null && c.sales != null ? 'Balanced ✓' : '');
  }
  for (const input of Object.values(fields)) input.addEventListener('input', refresh);
  // Selling price fills from the owner's price list when the item matches a
  // good. Cost price is never read here: workers see stock and sales only.
  let priceTouched = editing && record.unitPrice != null;
  fields.unitPrice.addEventListener('input', () => { priceTouched = true; });
  fields.item.addEventListener('change', async () => {
    if (priceTouched) return;
    const name = fields.item.value.trim().toLowerCase();
    if (!name) return;
    const goods = await db.Good.list();
    const good = goods.find(g => String(g.name).trim().toLowerCase() === name);
    if (good && !priceTouched) { fields.unitPrice.value = String(good.sellingPrice); refresh(); }
  });
  refresh();

  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', editing ? 'Save Changes' : 'Save Stock Record');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  btns.append(saveBtn, cancelBtn);
  form.appendChild(btns);

  const collectStock = () => Object.fromEntries(
    Object.entries(fields).map(([k, i]) => [k, i.value]));
  const initialStock = collectStock();
  const draft = attachAutosave(form, {
    key: editing ? 'edit-stock-' + record.id : 'add-stock',
    collect: () => ({ ...collectStock(), restock: restock.isOn() }),
    apply: (state) => {
      for (const [k, input] of Object.entries(fields)) {
        if (state[k] != null) input.value = String(state[k]);
      }
      if (state.restock) {
        restock.setOn(true, false);
        fields.additions.closest('label').style.display = '';
      }
      priceTouched = !!fields.unitPrice.value;
      refresh();
    },
    isEmpty: (state) => {
      const { restock: _r, ...rest } = state;
      return JSON.stringify(rest) === JSON.stringify(initialStock) && !state.restock;
    },
  });
  form.appendChild(draft.noteEl);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const problems = [];
    const item = fields.item.value.trim();
    if (!item) problems.push('Choose a good from the Owner list.');
    const values = {};
    for (const key of ['morningStock', 'additions', 'eveningStock', 'unitPrice']) {
      const v = numOrNull(fields[key]);
      if (v != null && (Number.isNaN(v) || v < 0)) problems.push(key + ' must be a number, 0 or more.');
      values[key] = v;
    }
    if (values.morningStock == null) problems.push('Opening stock is required.');
    if (values.eveningStock != null && values.unitPrice == null) problems.push('Unit price is required so sales can be calculated.');
    const c = computed();
    if (c.sold != null && c.sold < 0) problems.push('Closing stock is more than opening. Check the counts, or turn on Restock today if new stock arrived.');
    if (problems.length) {
      errorBox.innerHTML = '';
      problems.forEach(p => errorBox.appendChild(el('div', null, p)));
      errorBox.style.display = '';
      return;
    }
    const data = {
      date: fields.date.value || todayISO(), item,
      morningStock: values.morningStock, additions: values.additions || 0, eveningStock: values.eveningStock,
      sold: c.sold, unitPrice: values.unitPrice, salesAmount: c.sales,
      notes: fields.notes.value.trim() || null,
    };
    saveBtn.disabled = true;
    try {
      if (editing) await db.StockDay.update(record.id, data);
      else await db.StockDay.add(data);
    } catch (err) {
      saveBtn.disabled = false;
      errorBox.innerHTML = '';
      errorBox.appendChild(el('div', null, String(err && err.message ? err.message : err)));
      errorBox.style.display = '';
      return;
    }
    draft.clear();
    onSaved();
  });
  return form;
}

// ---------------------------------------------------------------------------
// Owner section — cost price, selling price, profit audit. PIN-gated.
// Workers see stock and sales only; cost and profit render nowhere else.
// ---------------------------------------------------------------------------

let ownerRange = { preset: 'all', from: '', to: '' };
function ownerRangeBounds() {
  const today = todayISO();
  const d = new Date(today + 'T00:00:00');
  const iso = (x) => x.toISOString().slice(0, 10);
  if (ownerRange.preset === 'today') return { from: today, to: today, label: 'Today' };
  if (ownerRange.preset === 'week') {
    const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return { from: iso(monday), to: today, label: 'This week' };
  }
  if (ownerRange.preset === 'month') return { from: today.slice(0, 8) + '01', to: today, label: 'This month' };
  if (ownerRange.preset === 'custom' && ownerRange.from && ownerRange.to) {
    return { from: ownerRange.from, to: ownerRange.to, label: formatDateDisplay(ownerRange.from) + ' to ' + formatDateDisplay(ownerRange.to) };
  }
  return { from: '', to: '9999-12-31', label: 'All time' };
}

// ---------------------------------------------------------------------------
// Expenses — money taken out of the register: lunch, fuel, vehicle repair,
// anything typed. Category typed or picked, amount, Cash / Transfer / Both
// (Both reveals the split, which must add up), note. Shows in History,
// Reports and the reconciliation; Owner profit is after expenses.
// ---------------------------------------------------------------------------

async function renderExpensesView(params = {}) {
  viewEl.appendChild(viewHeader('Expenses', () => nav.backTo('home'), '← Home'));
  const expenses = (await db.Expense.list())
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id));
  const today = todayISO();
  const monthStart = today.slice(0, 8) + '01';
  const sumWhere = (fn) => expenses.filter(fn).reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
  viewEl.appendChild(statStrip([
    { label: 'Expenses today', value: formatMoney(sumWhere(x => String(x.date) === today)), valueFirst: true },
    { label: 'Expenses this month', value: formatMoney(sumWhere(x => String(x.date) >= monthStart)), valueFirst: true },
    { label: 'Expenses total', value: formatMoney(sumWhere(() => true)), valueFirst: true },
  ]));

  let editingExpense = null;
  const form = document.createElement('form');
  form.className = 'sk-form sk-expense-entry'; form.noValidate = true;
  form.appendChild(el('div', 'sk-detail-title', 'Record expense'));
  const errorBox = el('div', 'sk-form-errors sk-error-box');
  errorBox.setAttribute('role', 'alert'); errorBox.style.display = 'none';
  form.appendChild(errorBox);
  const mk = (labelText, mode = 'text', type = 'text') => {
    const input = document.createElement('input');
    input.type = type; input.setAttribute('inputmode', mode);
    input.className = 'sk-input';
    const label = document.createElement('label'); label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText)); label.appendChild(input);
    form.appendChild(label);
    return input;
  };
  const dateInput = mk('Date', 'text', 'date'); dateInput.value = today;
  const categoryInput = mk('Category');
  categoryInput.placeholder = 'Type it, or pick below';
  const chips = el('div', 'sk-expense-chips');
  const chipBtns = [];
  for (const name of ['Lunch', 'Fuel', 'Vehicle repair', 'Other']) {
    const chip = el('button', 'sk-expense-chip', name);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      categoryInput.value = name === 'Other' ? '' : name;
      paintChips();
      if (name === 'Other') categoryInput.focus();
    });
    chipBtns.push(chip); chips.appendChild(chip);
  }
  form.appendChild(chips);
  const paintChips = () => {
    for (const chip of chipBtns) {
      chip.classList.toggle('sk-expense-chip--current',
        chip.textContent !== 'Other' && categoryInput.value.trim().toLowerCase() === chip.textContent.toLowerCase());
    }
  };
  categoryInput.addEventListener('input', paintChips);
  const amountInput = mk('Amount', 'decimal');
  form.appendChild(el('div', 'sk-form-label', 'Paid by'));
  let mode = 'cash';
  const modeRow = el('div', 'sk-segmented');
  const modeBtns = {};
  for (const [key, label] of [['cash', 'Cash'], ['transfer', 'Transfer'], ['both', 'Both']]) {
    const b = el('button', 'sk-segmented__option', label);
    b.type = 'button';
    b.addEventListener('click', () => setMode(key));
    modeBtns[key] = b; modeRow.appendChild(b);
  }
  form.appendChild(modeRow);
  const cashInput = mk('Cash', 'decimal');
  const transferInput = mk('Transfer', 'decimal');
  const noteInput = mk('Note');
  function setMode(key) {
    mode = key;
    for (const [k, b] of Object.entries(modeBtns)) {
      b.classList.toggle('sk-segmented__option--current', k === key);
      b.setAttribute('aria-pressed', k === key ? 'true' : 'false');
    }
    cashInput.parentElement.style.display = key === 'both' ? '' : 'none';
    transferInput.parentElement.style.display = key === 'both' ? '' : 'none';
  }
  setMode('cash');
  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', 'Save Expense'); saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel'); cancelBtn.type = 'button';
  cancelBtn.style.display = 'none';
  btns.append(saveBtn, cancelBtn);
  form.appendChild(btns);
  viewEl.appendChild(form);

  const clearForm = () => {
    editingExpense = null;
    dateInput.value = today; categoryInput.value = ''; amountInput.value = '';
    cashInput.value = ''; transferInput.value = ''; noteInput.value = '';
    setMode('cash'); paintChips();
    saveBtn.textContent = 'Save Expense';
    cancelBtn.style.display = 'none';
    errorBox.style.display = 'none';
    if (typeof draft !== 'undefined') { draft.clear(); draft.resume(); }
  };
  cancelBtn.addEventListener('click', clearForm);
  const collectExpense = () => (editingExpense ? null : {
    date: dateInput.value, category: categoryInput.value, amount: amountInput.value,
    mode, cash: cashInput.value, transfer: transferInput.value, note: noteInput.value,
  });
  const initialExpense = collectExpense();
  const draft = attachAutosave(form, {
    key: 'record-expense',
    collect: collectExpense,
    apply: (state) => {
      if (state.date) dateInput.value = state.date;
      categoryInput.value = state.category || '';
      amountInput.value = state.amount || '';
      cashInput.value = state.cash || '';
      transferInput.value = state.transfer || '';
      noteInput.value = state.note || '';
      setMode(state.mode || 'cash');
      paintChips();
    },
    isEmpty: (state) => JSON.stringify(state) === JSON.stringify(initialExpense),
  });
  form.appendChild(draft.noteEl);

  let submittingExpense = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submittingExpense) return;
    const problems = [];
    const category = categoryInput.value.trim();
    if (!category) problems.push('Give the expense a category.');
    const num = (input) => input.value.trim() === '' ? NaN
      : looseNum(input.value.trim().replace(/[\u20A6#]/g, ''));
    const amount = num(amountInput);
    if (Number.isNaN(amount) || amount <= 0) problems.push('Amount must be a number above 0.');
    let cash = 0, transfer = 0;
    if (!problems.length) {
      if (mode === 'cash') cash = amount;
      else if (mode === 'transfer') transfer = amount;
      else {
        cash = cashInput.value.trim() === '' ? 0 : num(cashInput);
        transfer = transferInput.value.trim() === '' ? 0 : num(transferInput);
        if (Number.isNaN(cash) || cash < 0 || Number.isNaN(transfer) || transfer < 0) {
          problems.push('Cash and transfer must be numbers, 0 or more.');
        } else if (Math.abs(cash + transfer - amount) > 0.005) {
          problems.push('Cash plus transfer must add up to the amount (' + formatMoney(amount) + ').');
        }
      }
    }
    if (problems.length) {
      errorBox.innerHTML = '';
      problems.forEach(pr => errorBox.appendChild(el('div', null, pr)));
      errorBox.style.display = '';
      return;
    }
    submittingExpense = true;
    saveBtn.disabled = true;
    try {
      const fields = { date: dateInput.value || today, category, amount,
        cashAmount: cash, transferAmount: transfer,
        note: noteInput.value.trim() || null };
      if (editingExpense) await db.Expense.update(editingExpense.id, fields);
      else await db.Expense.add(fields);
    } catch (err) {
      submittingExpense = false;
      saveBtn.disabled = false;
      errorBox.innerHTML = '';
      errorBox.appendChild(el('div', null, String(err && err.message ? err.message : err)));
      errorBox.style.display = '';
      return;
    }
    if (!editingExpense) draft.clear();
    navigate('expenses');
  });

  if (!expenses.length) {
    viewEl.appendChild(el('p', 'sk-muted-line', 'No expenses recorded yet.'));
    return;
  }
  // The list opens on today, like Entries; pick a date or All dates.
  let expenseDate = /^\d{4}-\d{2}-\d{2}$/.test(params.date || '') ? params.date : today;
  let expenseAll = !!params.allDates;
  const expDateRow = el('div', 'sk-filter-row');
  expDateRow.style.cssText = 'display:flex;gap:10px;margin-bottom:6px;flex-wrap:wrap;align-items:center;';
  const expDateLabel = el('label', null, 'Date:');
  expDateLabel.style.cssText = 'font-weight:600;';
  const expDateInput = el('input', 'sk-input');
  expDateInput.type = 'date'; expDateInput.value = expenseDate;
  expDateInput.setAttribute('aria-label', 'Expenses date');
  expDateInput.style.cssText = 'flex:1;min-width:160px;';
  const expAllBtn = el('button', 'btn', 'All dates'); expAllBtn.type = 'button';
  const paintExpAll = () => {
    expAllBtn.textContent = expenseAll ? 'Showing all dates' : 'All dates';
    expAllBtn.setAttribute('aria-pressed', expenseAll ? 'true' : 'false');
    expDateInput.disabled = expenseAll;
  };
  expDateInput.addEventListener('change', () => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(expDateInput.value)) {
      navigate('expenses', { date: expDateInput.value });
    }
  });
  expAllBtn.addEventListener('click', () => navigate('expenses', { date: expenseDate, allDates: !expenseAll }));
  paintExpAll();
  expDateRow.append(expDateLabel, expDateInput, expAllBtn);
  viewEl.appendChild(expDateRow);
  viewEl.appendChild(el('h2', null, 'Recorded expenses'));
  const shownExpenses = expenseAll ? expenses
    : expenses.filter(x => String(x.date || '').slice(0, 10) === expenseDate);
  if (!shownExpenses.length) {
    viewEl.appendChild(el('p', 'sk-muted-line', 'No expenses on ' + formatDateDisplay(expenseDate) + '.'));
  }
  for (const x of shownExpenses) {
    const card = el('section', 'sk-detail-notes sk-expense-card');
    const head = el('div', 'sk-good-card__head');
    head.appendChild(el('div', 'sk-detail-notes__label', x.category));
    head.appendChild(el('span', 'sk-stock-badge', formatMoney(x.amount)));
    card.appendChild(head);
    const split = [];
    if (Number(x.cashAmount)) split.push('Cash ' + formatMoney(x.cashAmount));
    if (Number(x.transferAmount)) split.push('Transfer ' + formatMoney(x.transferAmount));
    card.appendChild(el('div', 'sk-figure-note',
      formatDateDisplay(x.date) + (split.length ? ' · ' + split.join(' · ') : '')
      + (x.note ? ' · ' + x.note : '')));
    const actions = el('div', 'sk-btn-row');
    const editBtn = el('button', 'btn', 'Edit'); editBtn.type = 'button';
    editBtn.addEventListener('click', () => {
      editingExpense = x;
      dateInput.value = String(x.date || today);
      categoryInput.value = x.category || '';
      amountInput.value = String(x.amount ?? '');
      cashInput.value = Number(x.cashAmount) ? String(x.cashAmount) : '';
      transferInput.value = Number(x.transferAmount) ? String(x.transferAmount) : '';
      noteInput.value = x.note || '';
      setMode(Number(x.cashAmount) && Number(x.transferAmount) ? 'both'
        : Number(x.transferAmount) ? 'transfer' : 'cash');
      paintChips();
      saveBtn.textContent = 'Save Changes';
      cancelBtn.style.display = '';
      form.scrollIntoView?.({ block: 'start' });
    });
    const delBtn = el('button', 'btn-text btn-text-danger', 'Delete'); delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      if (!confirm('Delete this expense (' + x.category + ', ' + formatMoney(x.amount) + ')?')) return;
      await db.Expense.remove(x.id);
      navigate('expenses');
    });
    actions.append(editBtn, delBtn);
    card.appendChild(actions);
    viewEl.appendChild(card);
  }
}

async function renderOwnerView() {
  viewEl.appendChild(viewHeader('Owner', () => nav.backTo('home'), '← Home'));

  if (!ownerLock.isSet()) {
    viewEl.appendChild(el('p', 'sk-muted-line', 'Set an owner PIN. Cost prices and profit will sit behind it. Workers will see stock and sales only.'));
    const form = document.createElement('form'); form.className = 'sk-form'; form.noValidate = true;
    const mk = (labelText) => {
      const input = document.createElement('input');
      input.type = 'password'; input.setAttribute('inputmode', 'numeric'); input.maxLength = 4;
      input.className = 'sk-input'; input.autocomplete = 'off';
      const label = document.createElement('label'); label.className = 'sk-form-label';
      label.appendChild(document.createTextNode(labelText)); label.appendChild(input);
      form.appendChild(label); return input;
    };
    const pin1 = mk('Owner PIN'), pin2 = mk('Confirm PIN');
    const err = el('div', 'sk-form-errors sk-error-box'); err.style.display = 'none'; form.appendChild(err);
    const btn = el('button', 'btn btn-primary', 'Set Owner PIN'); btn.type = 'submit'; form.appendChild(btn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fail = (m) => { err.innerHTML = ''; err.appendChild(el('div', null, m)); err.style.display = ''; };
      if (!/^\d{4}$/.test(pin1.value)) return fail('Enter a 4-digit PIN.');
      if (pin1.value !== pin2.value) return fail('PINs do not match.');
      const problem = ownerLock.setPin(pin1.value);
      if (problem) return fail(problem);
      ownerUnlocked = true;
      navigate('owner');
    });
    viewEl.appendChild(form);
    return;
  }

  if (!ownerUnlocked) {
    viewEl.appendChild(el('p', 'sk-muted-line', 'Owner PIN required.'));
    const form = document.createElement('form'); form.className = 'sk-form'; form.noValidate = true;
    const input = document.createElement('input');
    input.type = 'password'; input.setAttribute('inputmode', 'numeric'); input.maxLength = 4;
    input.className = 'sk-input'; input.autocomplete = 'off'; input.setAttribute('aria-label', 'Owner PIN');
    const label = document.createElement('label'); label.className = 'sk-form-label';
    label.appendChild(document.createTextNode('Owner PIN')); label.appendChild(input);
    form.appendChild(label);
    const err = el('div', 'sk-form-errors sk-error-box'); err.style.display = 'none'; form.appendChild(err);
    const btn = el('button', 'btn btn-primary', 'Unlock Owner Section'); btn.type = 'submit'; form.appendChild(btn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const r = ownerLock.tryUnlock(input.value);
      if (r.ok) { ownerUnlocked = true; navigate('owner'); return; }
      err.innerHTML = '';
      err.appendChild(el('div', null, r.reason === 'wait' ? `Too many tries. Wait ${r.seconds} seconds.` : 'Incorrect PIN'));
      err.style.display = '';
      input.value = '';
    });
    viewEl.appendChild(form);
    return;
  }

  // --- Unlocked: goods, prices, profit audit ---
  const lockBtn = el('button', 'btn-text', 'Lock Owner Section');
  lockBtn.type = 'button';
  lockBtn.addEventListener('click', () => { ownerUnlocked = false; navigate('home'); });
  const lockRow = el('div', 'sk-quiet-row');
  lockRow.appendChild(lockBtn);
  viewEl.appendChild(lockRow);

  const goods = (await db.Good.list()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const stock = await db.StockDay.list();
  const ownerEntries = await db.Entry.list();
  const ownerCustomers = await db.Customer.list();
  const norm = (x) => String(x || '').trim().toLowerCase();

  const range = ownerRangeBounds();
  const inRange = (r) => entryDay(r) >= range.from && entryDay(r) <= range.to;
  let totalSales = 0, totalCost = 0, totalSold = 0, knownSales = 0, catalogueDiscounts = 0, knownDiscounts = 0;
  const rows = goods.map((g) => {
    const allRecs = stock.filter(r => norm(r.item) === norm(g.name));
    const recs = allRecs.filter(inRange);
    // Same sales identity per good: recorded entries are the live floor,
    // the evening count can only raise sold/sales, never zero them.
    const goodEntries = ownerEntries.filter(e => isGoodsLine(e)
      && entryDelivery(e) === 0 && norm(e.item) === norm(g.name));
    const idn = salesIdentity({ entries: goodEntries, stock: recs, from: range.from, to: range.to });
    const sold = idn.unitsSold;
    const sales = idn.grossSales;
    const costKnown = Number(g.costPrice) > 0;
    const cost = costKnown ? sold * Number(g.costPrice) : null;
    const profit = costKnown ? sales - cost : null;
    const liveHit = latestOnHand(allRecs, ownerEntries).get(norm(g.name));
    const onHand = liveHit ? liveHit.onHand : null;
    totalSales += sales; totalSold += sold;
    catalogueDiscounts += idn.discount;
    if (costKnown) { totalCost += cost; knownSales += sales; knownDiscounts += idn.discount; }
    return { g, sold, sales, cost, profit, onHand, costKnown,
      margin: (profit != null && sales > 0) ? (profit / sales) * 100 : null,
      priceMismatch: recs.some(r => r.unitPrice != null && Number(r.unitPrice) !== Number(g.sellingPrice)) };
  });
  const noCostGoods = rows.filter(r => !r.costKnown && r.sold > 0).map(r => r.g.name);
  const unknownItems = [...new Set(stock.filter(inRange).map(r => r.item).filter(item => !goods.some(g => norm(g.name) === norm(item))))];

  // Stock value KPI: money sitting in goods right now, at cost and at
  // selling price, and the profit waiting on the shelf. Restocking is
  // driven by the per-good low warnings; this is the capital picture.
  {
    let unitsOnHand = 0, valueAtCost = 0, valueAtSelling = 0, sellingKnown = 0, counted = 0;
    for (const row of rows) {
      if (row.onHand == null) continue;
      counted++;
      const units = Math.max(0, row.onHand);
      unitsOnHand += units;
      valueAtSelling += units * (Number(row.g.sellingPrice) || 0);
      if (row.costKnown) {
        valueAtCost += units * Number(row.g.costPrice);
        sellingKnown += units * (Number(row.g.sellingPrice) || 0);
      }
    }
    viewEl.appendChild(el('h2', null, 'Stock value'));
    viewEl.appendChild(statStrip([
      { label: 'Value at cost', value: formatMoney(valueAtCost), valueFirst: true },
      { label: 'Value at selling price', value: formatMoney(valueAtSelling), valueFirst: true },
      { label: 'Profit on shelf', value: formatMoney(sellingKnown - valueAtCost), valueFirst: true, cls: 'sk-stat--hero' + (sellingKnown - valueAtCost > 0 ? ' sk-stat--positive' : sellingKnown - valueAtCost < 0 ? ' sk-stat--negative' : '') },
      { label: 'Units on hand', value: String(unitsOnHand), valueFirst: true },
      { label: 'Goods counted', value: counted + ' of ' + rows.length, valueFirst: true },
    ]));
    if (counted < rows.length) {
      viewEl.appendChild(el('p', 'sk-muted-line',
        'Counted goods only. Goods with no stock count yet are not in these figures.'));
    }
  }

  viewEl.appendChild(el('h2', null, 'Profit Audit — ' + range.label));
  const rangeRow = makeRangeControl(
    [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['custom', 'Custom'], ['all', 'All']]
      .map(([key, label]) => ({ key, label })),
    ownerRange.preset,
    (key) => { ownerRange.preset = key; navigate('owner'); },
    'Profit audit range');
  let customRow = null;
  if (ownerRange.preset === 'custom') {
    customRow = el('div', 'sk-btn-row');
    const mkDate = (labelText, value) => {
      const input = document.createElement('input');
      input.type = 'date'; input.className = 'sk-input'; input.value = value;
      input.setAttribute('aria-label', labelText);
      const label = el('label', 'sk-form-label');
      label.appendChild(document.createTextNode(labelText));
      label.appendChild(input);
      customRow.appendChild(label);
      return input;
    };
    const fromIn = mkDate('From', ownerRange.from || todayISO());
    const toIn = mkDate('To', ownerRange.to || todayISO());
    const applyBtn = el('button', 'btn btn-primary', 'Apply Dates'); applyBtn.type = 'button';
    applyBtn.addEventListener('click', () => {
      ownerRange.from = fromIn.value; ownerRange.to = toIn.value;
      if (ownerRange.from && ownerRange.to && ownerRange.from > ownerRange.to) {
        [ownerRange.from, ownerRange.to] = [ownerRange.to, ownerRange.from];
      }
      navigate('owner');
    });
    customRow.appendChild(applyBtn);
  }
  viewEl.appendChild(controlsCard(rangeRow, ownerRange.preset === 'custom' ? customRow : null));
  // Discounts recorded on credit orders in the range reconcile here:
  // stock sales are at selling price (gross), so net sales and profit
  // come after discounts given.
  const discountedEntries = ownerEntries.filter(r => isGoodsLine(r) && entryDiscount(r) > 0 && inRange(r));
  // Profit subtracts only discounts on sales counted in knownSales;
  // discounts on no-cost or uncatalogued goods are listed below but
  // never charged against profit they were not part of.
  const discountsGiven = catalogueDiscounts;
  const netSales = totalSales - discountsGiven;
  const profitAfterDiscount = knownSales - knownDiscounts - totalCost;
  const deliveryCharges = ownerEntries
    .filter(r => isGoodsLine(r) && inRange(r))
    .reduce((sum, r) => sum + entryDelivery(r), 0);
  const ownerExpenses = (db.Expense ? await db.Expense.list() : [])
    .filter(inRange)
    .reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
  const profitAfterExpenses = profitAfterDiscount + deliveryCharges - ownerExpenses;
  {
    const profitCard = el('section', 'sk-detail-notes');
    profitCard.appendChild(el('div', 'sk-detail-title', 'Profit — ' + range.label));
    profitCard.append(
      figureGroup('Sales', [
        figureRow('Gross sales', formatMoney(totalSales)),
        figureRow('Discounts given', '−' + formatMoney(discountsGiven), discountsGiven > 0 ? 'negative' : ''),
        figureRow('Net sales', formatMoney(netSales), 'total'),
        figureRow('Units sold', String(totalSold)),
      ]),
      figureGroup('Costs', [
        figureRow('Cost of goods sold', '−' + formatMoney(totalCost), totalCost > 0 ? 'negative' : ''),
        figureRow('Expenses', '−' + formatMoney(ownerExpenses), ownerExpenses > 0 ? 'negative' : ''),
      ]),
      figureGroup('Profit', [
        figureRow('Profit after discounts', formatMoney(profitAfterDiscount), moneyTone(profitAfterDiscount)),
        figureRow('Delivery charges', formatMoney(deliveryCharges), deliveryCharges > 0 ? 'positive' : ''),
        figureRow('Profit after expenses', formatMoney(profitAfterExpenses), 'hero ' + moneyTone(profitAfterExpenses)),
      ]));
    viewEl.appendChild(profitCard);
  }
  if (discountedEntries.length) {
    const nameById = new Map(ownerCustomers.map(c => [c.id, personName(c)]));
    const byOrder = new Map();
    for (const r of discountedEntries) {
      const key = r.orderId || ('entry-' + r.id);
      if (!byOrder.has(key)) byOrder.set(key, []);
      byOrder.get(key).push(r);
    }
    const discCard = el('section', 'sk-detail-notes');
    discCard.appendChild(el('div', 'sk-detail-title', 'Discounts given — ' + range.label));
    const orders = [...byOrder.values()].sort((a, b) =>
      String(b[0].date || '').localeCompare(String(a[0].date || '')) || (b[0].id - a[0].id));
    for (const lines of orders) {
      const first = lines[0];
      const net = lines.reduce((s, r) => s + (Number(r.amount) || 0), 0) - orderDelivery(lines);
      const order = el('div', 'sk-discount-order');
      order.appendChild(el('div', 'sk-discount-order__head',
        formatDateDisplay(first.date) + ' · ' + entryWho(first, nameById)
        + (first.orderNo != null ? ' · Order #' + first.orderNo : '')));
      order.appendChild(statStrip([
        { label: 'Gross', value: formatMoney(orderGross(lines) - orderDelivery(lines)), valueFirst: true },
        { label: 'Discount', value: '−' + formatMoney(orderDiscount(lines)), valueFirst: true, cls: 'sk-stat--negative' },
        { label: 'Net', value: formatMoney(net), valueFirst: true },
      ]));
      discCard.appendChild(order);
    }
    viewEl.appendChild(discCard);
  }
  {
    const rec = computeReconciliation({
      entries: ownerEntries, stock, deposits: await db.BottleDeposit.list(),
      expenses: db.Expense ? await db.Expense.list() : [],
      from: range.from, to: range.to,
    });
    viewEl.appendChild(reconciliationCard(rec, 'Reconciliation — ' + range.label, {
      profit: { cost: totalCost, profit: profitAfterDiscount,
        delivery: deliveryCharges, expenses: ownerExpenses,
        excludedSales: knownSales < totalSales ? totalSales - knownSales : 0 },
    }));
  }
  for (const warning of [
    unknownItems.length ? 'Stock items with no cost price yet: ' + unknownItems.join(', ') + '. Their profit is not counted.' : null,
    noCostGoods.length ? 'Goods with no cost price set yet: ' + noCostGoods.join(', ') + '. Set cost in the table below; their profit is not counted.' : null,
  ]) {
    if (!warning) continue;
    const alert = el('section', 'sk-detail-notes sk-alert-card');
    alert.appendChild(el('div', 'sk-alert-card__title', '⚠ Needs cost price'));
    alert.appendChild(el('div', 'sk-figure-note', warning));
    viewEl.appendChild(alert);
  }

  viewEl.appendChild(el('h2', null, 'Goods and prices'));
  // Goods and prices are managed here, behind the owner PIN, nowhere else.
  // Add one or Add many: boxes for name / selling / cost / low either way.
  viewEl.appendChild(makeOwnerGoodsEntry({ goods, onSaved: () => navigate('owner') }));

  if (!goods.length) viewEl.appendChild(el('p', 'sk-muted-line', 'No goods yet. Add your first good above. Stock entry will pick it up automatically.'));
  for (const row of rows) {
    const card = el('section', 'sk-detail-notes sk-good-card');
    const head = el('div', 'sk-good-card__head');
    head.appendChild(el('div', 'sk-detail-notes__label', row.g.name));
    if (row.onHand != null) {
      const status = stockStatus(row.onHand, lowBenchmark(row.g));
      head.appendChild(el('span', 'sk-stock-badge sk-stock-badge--' + status.key, status.label));
    }
    card.appendChild(head);
    const figures = [
      { label: 'Selling price', value: formatMoney(row.g.sellingPrice) },
      { label: 'Cost price', value: row.costKnown ? formatMoney(row.g.costPrice) : 'Not set yet' },
      { label: 'Margin per unit', value: row.costKnown
          ? formatMoney((Number(row.g.sellingPrice) || 0) - (Number(row.g.costPrice) || 0)) : '—' },
      { label: 'Sold', value: String(row.sold) },
      { label: 'Sales', value: formatMoney(row.sales) },
      { label: 'Cost of goods sold', value: row.costKnown ? formatMoney(row.cost) : '—' },
      { label: 'Profit', value: row.costKnown
          ? formatMoney(row.profit) + (row.margin != null ? ' (' + row.margin.toFixed(1) + '%)' : '')
          : 'Set cost to see it', cls: 'sk-stat--hero' },
      { label: 'Stock on hand', value: row.onHand != null ? String(row.onHand) : 'No count yet' },
      { label: 'Low warning', value: lowBenchmark(row.g) != null
          ? 'At or below ' + lowBenchmark(row.g) : 'Not set' },
    ];
    if (row.onHand != null) {
      if (row.costKnown) figures.push({ label: 'Value at cost', value: formatMoney(row.onHand * Number(row.g.costPrice)) });
      figures.push({ label: 'Value at selling price', value: formatMoney(row.onHand * (Number(row.g.sellingPrice) || 0)) });
    }
    card.appendChild(statStrip(figures));
    if (row.priceMismatch) card.appendChild(el('div', 'sk-figure-note sk-figure-note--warn',
      '⚠ Some stock records used a different unit price than the selling price.'));
    if (row.g.notes) card.appendChild(el('div', 'sk-figure-note', 'Notes: ' + row.g.notes));
    const actions = el('div', 'sk-btn-row');
    const delBtn = el('button', 'btn-text btn-text-danger', 'Delete');
    delBtn.addEventListener('click', async () => {
      if (!confirm('Delete ' + row.g.name + ' from the owner section? Stock records stay.')) return;
      await db.Good.remove(row.g.id);
      navigate('owner');
    });
    actions.append(delBtn);
    card.appendChild(actions);
    viewEl.appendChild(card);
  }

  // Change PIN — a quiet settings row at the bottom, collapsed.
  // Goods and profit are the screen; this is housekeeping.
  const pinDetails = document.createElement('details');
  pinDetails.style.cssText = 'margin-top:28px;border-top:1px solid var(--color-border,#d8dee6);padding-top:14px';
  const pinSummary = document.createElement('summary');
  pinSummary.textContent = 'Change Owner PIN';
  pinSummary.style.cssText = 'cursor:pointer;font-size:14px;font-weight:600;color:var(--color-text-secondary,#5b6b7c);padding:6px 2px';
  pinDetails.appendChild(pinSummary);
  const pinForm = document.createElement('form'); pinForm.className = 'sk-form'; pinForm.noValidate = true;
  pinForm.style.marginTop = '12px';
  const mkPin = (labelText) => {
    const input = document.createElement('input');
    input.type = 'password'; input.setAttribute('inputmode', 'numeric'); input.maxLength = 4;
    input.className = 'sk-input'; input.autocomplete = 'off';
    const label = document.createElement('label'); label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText)); label.appendChild(input);
    pinForm.appendChild(label); return input;
  };
  const curPin = mkPin('Current PIN'), newPin = mkPin('New PIN');
  const pinMsg = el('div', 'sk-muted-line'); pinForm.appendChild(pinMsg);
  const pinBtn = el('button', 'btn', 'Change PIN'); pinBtn.type = 'submit'; pinForm.appendChild(pinBtn);
  pinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const r = ownerLock.changePin(curPin.value, newPin.value);
    pinMsg.textContent = r.ok ? 'Owner PIN changed.' : r.error;
    curPin.value = ''; newPin.value = '';
  });
  pinDetails.appendChild(pinForm);
  viewEl.appendChild(pinDetails);
}

/** Owner goods entry, two options: Add one (single set of boxes) or
 *  Add many (bulk table). Switching keeps whatever was typed in either. */
let ownerGoodsMode = 'many';
function makeOwnerGoodsEntry({ goods = [], onSaved }) {
  const wrap = el('div', 'sk-goods-entry');
  const switchRow = el('div', 'sk-segmented');
  switchRow.setAttribute('role', 'group');
  switchRow.setAttribute('aria-label', 'How to add goods');
  const onePanel = makeGoodSingleForm({ goods, onSaved });
  const manyPanel = makeGoodsBulkTable({ goods, onSaved });
  const options = [['one', 'Add one', onePanel], ['many', 'Add many', manyPanel]];
  const buttons = new Map();
  const show = (mode) => {
    ownerGoodsMode = mode;
    for (const [key, , panel] of options) {
      panel.style.display = key === mode ? '' : 'none';
      const b = buttons.get(key);
      b.classList.toggle('sk-segmented__option--current', key === mode);
      b.setAttribute('aria-pressed', key === mode ? 'true' : 'false');
    }
  };
  for (const [key, label] of options) {
    const b = el('button', 'sk-segmented__option', label);
    b.type = 'button';
    b.addEventListener('click', () => show(key));
    buttons.set(key, b);
    switchRow.appendChild(b);
  }
  wrap.append(switchRow, onePanel, manyPanel);
  show(ownerGoodsMode);
  return wrap;
}

/** Add one good: boxes for name, selling price, cost price, low level. */
function makeGoodSingleForm({ goods = [], onSaved }) {
  const form = document.createElement('form');
  form.className = 'sk-form sk-good-single'; form.noValidate = true;
  form.appendChild(el('p', 'sk-muted-line',
    'One good, four boxes. Cost may be left blank until you know it. '
    + 'Low at is this good\'s own warning level; blank means no low warning.'));
  const errorBox = el('div', 'sk-form-errors sk-error-box');
  errorBox.setAttribute('role', 'alert'); errorBox.style.display = 'none';
  form.appendChild(errorBox);
  const fields = {};
  const addField = (key, labelText, mode, placeholder) => {
    const input = document.createElement('input');
    input.type = 'text'; input.setAttribute('inputmode', mode);
    input.className = 'sk-input'; input.placeholder = placeholder;
    input.dataset.key = key;
    const label = document.createElement('label'); label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText)); label.appendChild(input);
    form.appendChild(label); fields[key] = input; return input;
  };
  addField('name', 'Good', 'text', 'e.g. Heineken crate');
  addField('sellingPrice', 'Selling price', 'decimal', '18500');
  addField('costPrice', 'Cost price', 'decimal', '15200');
  addField('lowStockAt', 'Low at (blank = no warning)', 'decimal', 'e.g. 3');
  const marginLine = el('div', 'sk-muted-line'); form.appendChild(marginLine);
  const refresh = () => {
    const cost = looseNum(fields.costPrice.value.replace(/[\u20A6#]/g, ''));
    const sell = looseNum(fields.sellingPrice.value.replace(/[\u20A6#]/g, ''));
    marginLine.textContent = (fields.costPrice.value.trim() && fields.sellingPrice.value.trim()
      && !Number.isNaN(cost) && !Number.isNaN(sell))
      ? 'Margin per unit: ' + formatMoney(sell - cost)
        + (sell > 0 ? ' (' + (((sell - cost) / sell) * 100).toFixed(1) + '%)' : '')
      : '';
  };
  for (const input of Object.values(fields)) input.addEventListener('input', refresh);
  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', 'Save Good'); saveBtn.type = 'submit';
  btns.appendChild(saveBtn);
  form.appendChild(btns);
  const draft = attachFieldDraft(form, 'add-good-one');
  form.appendChild(draft.noteEl);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const problems = [];
    const name = fields.name.value.trim();
    if (!name) problems.push('Give the good a name.');
    else if (goods.some(g => normName(g.name) === normName(name))) {
      problems.push('"' + name + '" is already in your goods. Change its prices under Add many.');
    }
    const num = (raw) => looseNum(raw.replace(/[\u20A6#]/g, ''));
    const sellingPrice = fields.sellingPrice.value.trim() === '' ? NaN : num(fields.sellingPrice.value);
    const costPrice = fields.costPrice.value.trim() === '' ? 0 : num(fields.costPrice.value);
    const lowStockAt = fields.lowStockAt.value.trim() === '' ? null : num(fields.lowStockAt.value);
    if (Number.isNaN(sellingPrice) || sellingPrice < 0) problems.push('Selling price must be a number, 0 or more.');
    if (Number.isNaN(costPrice) || costPrice < 0) problems.push('Cost price must be a number, 0 or more, or blank.');
    if (lowStockAt != null && (Number.isNaN(lowStockAt) || lowStockAt < 0)) {
      problems.push('Low at must be a number, 0 or more, or blank for no low warning.');
    }
    if (problems.length) {
      errorBox.innerHTML = '';
      problems.forEach(p => errorBox.appendChild(el('div', null, p)));
      errorBox.style.display = '';
      return;
    }
    errorBox.style.display = 'none';
    saveBtn.disabled = true;
    try {
      await db.Good.add({ name, sellingPrice, costPrice, lowStockAt, notes: null });
    } catch (err) {
      saveBtn.disabled = false;
      errorBox.innerHTML = '';
      errorBox.appendChild(el('div', null, String(err && err.message ? err.message : err)));
      errorBox.style.display = '';
      return;
    }
    draft.clear();
    onSaved();
  });
  return form;
}

/** Owner bulk goods table: one row per good, boxes for name, selling price,
 *  cost price and low-stock level. Existing goods arrive filled in; blank
 *  rows wait for new ones. Add rows as needed, then Save All writes every
 *  row in one go. No paste format to get wrong. */
function makeGoodsBulkTable({ goods = [], onSaved }) {
  const form = document.createElement('form');
  form.className = 'sk-form sk-goods-bulk'; form.noValidate = true;
  form.appendChild(el('p', 'sk-muted-line',
    'One row per good. Fill the boxes, add rows for more, then Save All. '
    + 'Cost may be left blank until you know it. Low at is each good\'s own warning level; '
    + 'blank means no low warning. Stock entry picks these goods and prices up automatically.'));
  const errorBox = el('div', 'sk-form-errors sk-error-box');
  errorBox.setAttribute('role', 'alert'); errorBox.style.display = 'none';
  form.appendChild(errorBox);

  const scroll = el('div', 'sk-bulk-scroll');
  const table = document.createElement('table');
  table.className = 'sk-bulk-table sk-goods-table';
  const thead = document.createElement('thead');
  const headTr = document.createElement('tr');
  for (const h of ['Good', 'Selling price', 'Cost price', 'Low at', '']) {
    headTr.appendChild(el('th', null, h));
  }
  thead.appendChild(headTr);
  const tbody = document.createElement('tbody');
  table.append(thead, tbody);
  scroll.appendChild(table);
  form.appendChild(scroll);

  const status = el('div', 'sk-muted-line');
  status.setAttribute('aria-live', 'polite');

  const rowInputs = (tr) => [...tr.querySelectorAll('input')];
  const refreshStatus = () => {
    const filled = [...tbody.querySelectorAll('tr')]
      .filter(tr => rowInputs(tr).some(i => i.value.trim() !== '')).length;
    status.textContent = filled
      ? filled + (filled === 1 ? ' good' : ' goods') + ' in the table. Save All writes every row.'
      : 'Fill a row to begin.';
  };

  function addRow(good = null, showPlaceholder = false) {
    const tr = document.createElement('tr');
    if (good) tr.dataset.goodId = String(good.id);
    const cells = [
      { key: 'name', label: 'Good name', value: good ? good.name : '', mode: 'text', placeholder: showPlaceholder ? 'Heineken crate' : '' },
      { key: 'sellingPrice', label: 'Selling price', value: good ? String(good.sellingPrice ?? '') : '', mode: 'decimal', placeholder: showPlaceholder ? '18500' : '' },
      { key: 'costPrice', label: 'Cost price', value: good && Number(good.costPrice) > 0 ? String(good.costPrice) : '', mode: 'decimal', placeholder: showPlaceholder ? '15200' : '' },
      { key: 'lowStockAt', label: 'Low-stock level', value: good && good.lowStockAt != null && good.lowStockAt !== '' ? String(good.lowStockAt) : '', mode: 'decimal', placeholder: showPlaceholder ? '3' : '' },
    ];
    for (const c of cells) {
      const td = document.createElement('td');
      const input = document.createElement('input');
      input.type = 'text'; input.setAttribute('inputmode', c.mode);
      input.className = 'sk-input'; input.value = c.value;
      input.placeholder = c.placeholder;
      input.dataset.key = c.key;
      input.setAttribute('aria-label', c.label);
      input.addEventListener('input', refreshStatus);
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const all = [...tbody.querySelectorAll('input')];
        const next = all[all.indexOf(input) + 1];
        if (next) { next.focus(); next.select?.(); }
        else { const fresh = addRow(); rowInputs(fresh)[0].focus(); }
      });
      td.appendChild(input);
      tr.appendChild(td);
    }
    const td = document.createElement('td');
    if (!good) {
      const removeBtn = el('button', 'btn-text', '✕');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', 'Remove this row');
      removeBtn.addEventListener('click', () => { tr.remove(); refreshStatus(); });
      td.appendChild(removeBtn);
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
    refreshStatus();
    return tr;
  }

  for (const g of goods) addRow(g);
  const blankRows = goods.length ? 5 : 10;
  for (let i = 0; i < blankRows; i++) addRow(null, i === 0);

  const btns = el('div', 'sk-btn-row');
  const addOneBtn = el('button', 'btn', 'Add Row'); addOneBtn.type = 'button';
  addOneBtn.addEventListener('click', () => { rowInputs(addRow())[0].focus(); });
  const addTenBtn = el('button', 'btn', 'Add 10 Rows'); addTenBtn.type = 'button';
  addTenBtn.addEventListener('click', () => {
    let first = null;
    for (let i = 0; i < 10; i++) { const tr = addRow(); if (!first) first = tr; }
    rowInputs(first)[0].focus();
  });
  const saveBtn = el('button', 'btn btn-primary', 'Save All'); saveBtn.type = 'submit';
  btns.append(addOneBtn, addTenBtn, saveBtn);
  form.append(btns, status);

  const collectGoods = () => ({
    rows: [...tbody.querySelectorAll('tr')].map(tr => ({
      goodId: tr.dataset.goodId || null,
      values: rowInputs(tr).map(i => i.value),
    })),
  });
  const initialGoods = JSON.stringify(collectGoods());
  const draft = attachAutosave(form, {
    key: 'add-goods-many',
    collect: collectGoods,
    apply: (state) => {
      if (!Array.isArray(state.rows) || !state.rows.length) return;
      tbody.innerHTML = '';
      for (const saved of state.rows) {
        const good = saved.goodId
          ? goods.find(g => String(g.id) === String(saved.goodId)) : null;
        const tr = addRow(good);
        rowInputs(tr).forEach((input, i) => {
          if (saved.values && saved.values[i] != null) input.value = String(saved.values[i]);
        });
      }
      refreshStatus();
    },
    isEmpty: (state) => JSON.stringify(state) === initialGoods,
  });
  form.appendChild(draft.noteEl);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const problems = [];
    const seen = new Map();
    const toSave = [];
    [...tbody.querySelectorAll('tr')].forEach((tr, idx) => {
      const [nameIn, sellIn, costIn, lowIn] = rowInputs(tr);
      const values = [nameIn, sellIn, costIn, lowIn].map(i => i.value.trim());
      if (values.every(v => v === '')) return; // blank row, skip
      const rowNo = idx + 1;
      const name = values[0];
      if (!name) { problems.push('Row ' + rowNo + ': give the good a name.'); return; }
      const key = name.toLowerCase();
      if (seen.has(key)) {
        problems.push('Row ' + rowNo + ': "' + name + '" is already in row ' + seen.get(key) + '. Keep one row per good.');
        return;
      }
      seen.set(key, rowNo);
      const num = (raw) => looseNum(raw.replace(/[\u20A6#]/g, ''));
      const sellingPrice = values[1] === '' ? NaN : num(values[1]);
      const costPrice = values[2] === '' ? 0 : num(values[2]);
      const lowStockAt = values[3] === '' ? null : num(values[3]);
      if (Number.isNaN(sellingPrice) || sellingPrice < 0) {
        problems.push('Row ' + rowNo + ' (' + name + '): selling price must be a number, 0 or more.');
      }
      if (Number.isNaN(costPrice) || costPrice < 0) {
        problems.push('Row ' + rowNo + ' (' + name + '): cost price must be a number, 0 or more, or blank.');
      }
      if (lowStockAt != null && (Number.isNaN(lowStockAt) || lowStockAt < 0)) {
        problems.push('Row ' + rowNo + ' (' + name + '): Low at must be a number, 0 or more, or blank for no low warning.');
      }
      toSave.push({ id: tr.dataset.goodId ? Number(tr.dataset.goodId) : null,
        name, sellingPrice, costPrice, lowStockAt });
    });
    if (!toSave.length && !problems.length) problems.push('Fill at least one row, then Save All.');
    if (problems.length) {
      errorBox.innerHTML = '';
      problems.forEach(p => errorBox.appendChild(el('div', null, p)));
      errorBox.style.display = '';
      errorBox.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    errorBox.style.display = 'none';
    saveBtn.disabled = true;
    let added = 0, updated = 0;
    try {
      for (const r of toSave) {
        const data = { name: r.name, sellingPrice: r.sellingPrice,
          costPrice: r.costPrice, lowStockAt: r.lowStockAt };
        if (r.id != null) { await db.Good.update(r.id, data); updated++; }
        else { await db.Good.add({ ...data, notes: null }); added++; }
      }
    } catch (err) {
      saveBtn.disabled = false;
      errorBox.innerHTML = '';
      errorBox.appendChild(el('div', null, String(err && err.message ? err.message : err)));
      errorBox.style.display = '';
      return;
    }
    draft.clear();
    status.textContent = 'Saved: ' + added + ' added, ' + updated + ' updated.';
    onSaved();
  });
  refreshStatus();
  return form;
}


// ---------------------------------------------------------------------------
// Goods catalogue (worker-visible selling prices) + bulk entry.
// Cost price never renders here; it lives in the Owner section only.
// A good added by a worker carries costPrice 0 = "owner has not set it yet".
// ---------------------------------------------------------------------------

const normName = (x) => String(x || '').trim().toLowerCase();


/** Stock Take: every good on one screen for one date, in two phases.
 *  Opening stock first (carried from the last closing count); once saved,
 *  the take becomes closing stock with opening locked — editable again
 *  through Edit opening stock. Sold and sales calculate themselves.
 *  Names and prices locked from Owner; Save writes every row. */
async function makeBulkStockForm({ onCancel, onSaved }) {
  const goods = (await db.Good.list()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const allStock = await db.StockDay.list();
  const form = document.createElement('form');
  form.className = 'sk-form'; form.noValidate = true;
  const errorBox = el('div', 'sk-form-errors sk-error-box');
  errorBox.setAttribute('role', 'alert'); errorBox.style.display = 'none';
  form.appendChild(errorBox);

  const dateLabel = el('label', 'sk-form-label');
  dateLabel.appendChild(document.createTextNode('Date'));
  const dateIn = document.createElement('input');
  dateIn.type = 'date'; dateIn.className = 'sk-input';
  dateIn.value = todayISO();
  dateLabel.appendChild(dateIn);
  form.appendChild(dateLabel);
  const phaseTitle = el('div', 'sk-detail-title', 'Opening stock');
  form.appendChild(phaseTitle);
  const phaseNote = el('p', 'sk-muted-line', '');
  form.appendChild(phaseNote);
  const restock = makeToggleRow('Restock today', false, () => applyRestock());
  form.appendChild(restock.row);
  const editOpeningBtn = el('button', 'btn', 'Edit opening stock');
  editOpeningBtn.type = 'button';
  editOpeningBtn.style.display = 'none';
  form.appendChild(editOpeningBtn);
  let phase = 'opening'; // 'opening' until opening is saved, then 'closing'
  let editOpening = false;
  let saveBtn = null;

  const scroll = el('div', 'sk-bulk-scroll');
  const table = document.createElement('table');
  table.className = 'sk-bulk-table';
  const thead = document.createElement('thead');
  const hrow = document.createElement('tr');
  for (const h of ['Item', 'Opening', 'Brought in', 'Closing', 'Sold', 'Sales']) {
    const th = el('th', h === 'Brought in' ? 'sk-restock-col'
      : ['Closing', 'Sold', 'Sales'].includes(h) ? 'sk-closing-col' : null, h);
    hrow.appendChild(th);
  }
  thead.appendChild(hrow);
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  table.appendChild(tbody);
  scroll.appendChild(table);
  form.appendChild(scroll);

  const totalsLine = el('div', 'sk-muted-line');
  totalsLine.style.cssText = 'font-weight:700';
  form.appendChild(totalsLine);

  const rows = [];
  const numIn = (value, width) => {
    const input = document.createElement('input');
    input.type = 'text'; input.setAttribute('inputmode', 'decimal');
    input.className = 'sk-input';
    input.style.cssText = 'width:' + width + 'px';
    if (value != null && value !== '') input.value = String(value);
    return input;
  };
  const cell = (node) => {
    const td = document.createElement('td');
    td.appendChild(node);
    return td;
  };

  function refreshRow(r) {
    const morning = r.morning.value.trim() === '' ? null : looseNum(r.morning.value);
    const additions = r.additions.value.trim() === '' ? 0 : looseNum(r.additions.value);
    const evening = r.evening.value.trim() === '' ? null : looseNum(r.evening.value);
    const price = r.priceValue != null && !Number.isNaN(Number(r.priceValue)) ? Number(r.priceValue) : null;
    const sold = (morning != null && evening != null && !Number.isNaN(morning) && !Number.isNaN(additions) && !Number.isNaN(evening))
      ? morning + additions - evening : null;
    const sales = (sold != null && price != null && !Number.isNaN(price)) ? sold * price : null;
    r.soldCell.textContent = sold == null ? '—' : String(sold);
    r.salesCell.textContent = sales == null ? '—' : formatMoney(sales);
    r.tr.style.background = (sold != null && sold < 0) ? 'rgba(200,40,40,0.08)' : '';
    r.computed = { morning, additions, evening, price, sold, sales };
    let tSold = 0, tSales = 0;
    for (const x of rows) {
      if (x.computed && x.computed.sold != null && x.computed.sold > 0) tSold += x.computed.sold;
      if (x.computed && x.computed.sales != null && x.computed.sales > 0) tSales += x.computed.sales;
    }
    totalsLine.textContent = 'Totals — Sold: ' + tSold + ' · Sales: ' + formatMoney(tSales);
  }

  function applyRestock() {
    const on = restock.isOn();
    table.classList.toggle('sk-no-restock', !on);
    for (const c of form.querySelectorAll('.sk-restock-col')) c.style.display = on ? '' : 'none';
  }

  function addRow({ item = '', record = null, morning = null, price = null } = {}) {
    const tr = document.createElement('tr');
    // Names locked read-only from Owner: no typing, no mismatch.
    const itemName = record ? record.item : item;
    const nameEl = el('div', 'sk-stock-name', itemName);
    const cataloguePrice = () => {
      const g = goods.find(x => normName(x.name) === normName(itemName));
      return g ? Number(g.sellingPrice) : null;
    };
    const priceLine = el('div', 'sk-bulk-price');
    const itemWrap = el('div', 'sk-bulk-item');
    itemWrap.append(nameEl, priceLine);
    const r = {
      tr, recordId: record ? record.id : null, itemName, priceLine,
      morning: numIn(record ? record.morningStock : morning, 72),
      additions: numIn(record && record.additions ? record.additions : null, 72),
      evening: numIn(record ? record.eveningStock : null, 72),
      // Selling price is fetched from the Goods catalogue, never typed here.
      // An existing record keeps its saved price only if the good has left
      // the catalogue.
      priceValue: cataloguePrice() ?? (record && record.unitPrice != null ? Number(record.unitPrice) : price),
      soldCell: el('span', 'sk-bulk-figure', '—'), salesCell: el('span', 'sk-bulk-figure', '—'),
      computed: null,
    };
    const paintPrice = () => {
      const fromCatalogue = cataloguePrice();
      if (fromCatalogue != null) r.priceValue = fromCatalogue;
      const good = goods.find(x => normName(x.name) === normName(itemName));
      const eveningNow = r.evening && r.evening.value.trim() !== '' ? looseNum(r.evening.value) : null;
      const flag = eveningNow != null && !Number.isNaN(eveningNow)
        ? stockStatus(eveningNow, lowBenchmark(good)) : null;
      priceLine.textContent = (r.priceValue != null && !Number.isNaN(Number(r.priceValue))
        ? formatMoney(Number(r.priceValue)) + ' each'
        : 'No selling price in Owner goods')
        + (flag && flag.key !== 'available' ? ' · ' + flag.label : '');
      priceLine.className = 'sk-bulk-price' + (flag ? ' sk-bulk-price--' + flag.key : '');
    };
    r.paintPrice = paintPrice;
    const additionsCell = cell(r.additions);
    additionsCell.className = 'sk-restock-col';
    const eveningCell = cell(r.evening); eveningCell.className = 'sk-closing-col';
    const soldCell = cell(r.soldCell); soldCell.className = 'sk-closing-col';
    const salesCell = cell(r.salesCell); salesCell.className = 'sk-closing-col';
    tr.append(cell(itemWrap), cell(r.morning), additionsCell, eveningCell, soldCell, salesCell);
    tbody.appendChild(tr);
    rows.push(r);
    for (const input of [r.morning, r.additions, r.evening]) {
      input.addEventListener('input', () => { paintPrice(); refreshRow(r); });
    }
    paintPrice();
    refreshRow(r);
    return r;
  }

  function applyPhase() {
    const closing = phase === 'closing';
    phaseTitle.textContent = closing ? 'Closing stock' : 'Opening stock';
    phaseNote.textContent = closing
      ? 'Opening stock is locked from the take. Fill closing stock for every good; sold and sales calculate themselves.'
      : 'Fill opening stock for every good, then save. The take then becomes closing stock. Leave a row empty to skip it.';
    editOpeningBtn.style.display = closing ? '' : 'none';
    editOpeningBtn.textContent = editOpening ? 'Done editing opening' : 'Edit opening stock';
    for (const c of form.querySelectorAll('.sk-closing-col')) {
      c.style.display = closing ? '' : 'none';
    }
    table.classList.toggle('sk-opening-only', !closing);
    totalsLine.style.display = closing ? '' : 'none';
    for (const r of rows) {
      r.morning.disabled = closing && !editOpening;
      r.evening.disabled = !closing;
    }
    if (saveBtn) saveBtn.textContent = closing ? 'Save Closing Stock' : 'Save Opening Stock';
    applyRestock();
  }
  editOpeningBtn.addEventListener('click', () => {
    editOpening = !editOpening;
    applyPhase();
    if (editOpening && rows.length) rows[0].morning.focus();
  });

  function buildRows() {
    tbody.innerHTML = '';
    rows.length = 0;
    const date = dateIn.value || todayISO();
    const thatDay = allStock.filter(s => s.date === date);
    const seen = new Set();
    for (const g of goods) {
      seen.add(normName(g.name));
      const record = thatDay.find(s => normName(s.item) === normName(g.name)) || null;
      let morning = null;
      if (!record) {
        const prior = allStock
          .filter(s => normName(s.item) === normName(g.name) && String(s.date) < date && s.eveningStock != null)
          .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.id - a.id))[0];
        if (prior) morning = prior.eveningStock;
      }
      addRow({ item: g.name, record, morning, price: g.sellingPrice });
    }
    for (const s of thatDay) {
      if (!seen.has(normName(s.item))) addRow({ record: s });
    }
    if (!rows.length) {
      const tr = document.createElement('tr');
      const td = el('td', 'sk-muted-line', 'No goods yet. Owner adds goods and prices first, then stock names appear here locked.');
      td.colSpan = 6;
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    if (thatDay.some(s2 => Number(s2.additions) > 0)) restock.setOn(true, false);
    // Opening already saved for this date: this take is the closing one.
    phase = thatDay.some(s2 => s2.morningStock != null) ? 'closing' : 'opening';
    editOpening = false;
    applyPhase();
  }
  buildRows();
  // Draft autosave, kept per date: switching date and coming back, or
  // leaving mid-count, restores exactly what was typed for that date.
  const baselineByDate = {};
  const rowsSnapshot = () => Object.fromEntries(rows.map(r =>
    [r.itemName, [r.morning.value, r.additions.value, r.evening.value]]));
  baselineByDate[dateIn.value] = rowsSnapshot();
  let otherDates = {};
  const collectBulk = () => ({
    date: dateIn.value,
    byDate: {
      ...otherDates,
      [dateIn.value]: { restock: restock.isOn(), rows: rowsSnapshot() },
    },
  });
  const applyBulkDate = (dateState) => {
    if (!dateState) return;
    for (const r of rows) {
      const saved = dateState.rows && dateState.rows[r.itemName];
      if (!saved) continue;
      [r.morning, r.additions, r.evening].forEach((input, i) => {
        if (saved[i] != null) input.value = String(saved[i]);
      });
      r.paintPrice();
      refreshRow(r);
    }
    if (dateState.restock) { restock.setOn(true, false); applyRestock(); }
  };
  const draft = attachAutosave(form, {
    key: 'bulk-stock',
    collect: collectBulk,
    apply: (state) => {
      otherDates = { ...(state.byDate || {}) };
      if (state.date && state.date !== dateIn.value) {
        dateIn.value = state.date;
        buildRows();
        baselineByDate[dateIn.value] = rowsSnapshot();
      }
      applyBulkDate(otherDates[dateIn.value]);
      delete otherDates[dateIn.value];
    },
    isEmpty: (state) => Object.entries(state.byDate || {}).every(([date, ds]) =>
      baselineByDate[date]
      && JSON.stringify(ds.rows) === JSON.stringify(baselineByDate[date])
      && !ds.restock),
  });
  form.appendChild(draft.noteEl);
  dateIn.addEventListener('change', () => {
    draft.saveNow(); // keep the date being left
    const saved = loadDraft('bulk-stock');
    otherDates = { ...((saved && saved.byDate) || {}) };
    buildRows();
    if (!baselineByDate[dateIn.value]) baselineByDate[dateIn.value] = rowsSnapshot();
    applyBulkDate(otherDates[dateIn.value]);
    delete otherDates[dateIn.value];
  });


  const btns = el('div', 'sk-btn-row');
  saveBtn = el('button', 'btn btn-primary', 'Save Opening Stock'); saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel'); cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  btns.append(saveBtn, cancelBtn);
  form.appendChild(btns);
  applyPhase();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const date = dateIn.value || todayISO();
    const problems = [];
    const toSave = [];
    for (const r of rows) {
      const item = r.itemName;
      const c = r.computed || {};
      const touched = [r.morning, r.additions, r.evening].some(i => i.value.trim() !== '');
      if (!item && !touched) continue;
      if (!item) { problems.push('A row has counts but no item name.'); continue; }
      if (!touched && !r.recordId) continue; // catalogue row not counted today
      if (c.morning == null || Number.isNaN(c.morning) || c.morning < 0) { problems.push(item + ': opening stock is required.'); continue; }
      if ([c.additions, c.evening, c.price].some(v => v != null && (Number.isNaN(v) || v < 0))) { problems.push(item + ': counts must be numbers, 0 or more.'); continue; }
      if (phase === 'closing' && c.evening != null && c.price == null) { problems.push(item + ': no selling price in the Owner goods list, so sales cannot be calculated. Add it in Owner first.'); continue; }
      if (phase === 'closing' && c.sold != null && c.sold < 0) { problems.push(item + ': closing is more than opening. Check the counts, or turn on Restock today if new stock arrived.'); continue; }
      toSave.push({ r, data: phase === 'opening'
        ? { date, item, morningStock: c.morning, additions: c.additions || 0,
            eveningStock: null, sold: null, unitPrice: c.price, salesAmount: null,
            notes: null }
        : { date, item, morningStock: c.morning, additions: c.additions || 0,
            eveningStock: c.evening, sold: c.sold, unitPrice: c.price,
            salesAmount: c.sales, notes: null } });
    }
    if (!toSave.length && !problems.length) problems.push('Nothing to save yet. Fill opening stock for at least one good.');
    if (problems.length) {
      errorBox.innerHTML = '';
      problems.forEach(p => errorBox.appendChild(el('div', null, p)));
      errorBox.style.display = '';
      errorBox.scrollIntoView({ block: 'nearest' });
      return;
    }
    saveBtn.disabled = true;
    try {
      for (const { r, data } of toSave) {
        if (r.recordId) {
          const existing = allStock.find(s => s.id === r.recordId);
          await db.StockDay.update(r.recordId, { ...data, notes: existing ? existing.notes : null });
        } else {
          const dupe = (await db.StockDay.list({ date })).find(s => normName(s.item) === normName(data.item));
          if (dupe) await db.StockDay.update(dupe.id, { ...data, notes: dupe.notes });
          else await db.StockDay.add(data);
        }
      }
    } catch (err) {
      saveBtn.disabled = false;
      errorBox.innerHTML = '';
      errorBox.appendChild(el('div', null, String(err && err.message ? err.message : err)));
      errorBox.style.display = '';
      return;
    }
    draft.clear();
    onSaved();
  });
  return form;
}

// ---------------------------------------------------------------------------
// Who owes me — hero surface (balance cards, not a table)
// ---------------------------------------------------------------------------

/** Classify ageing for a debtor card. */
function ageingClass(daysOwing) {
  if (daysOwing === undefined || daysOwing === null) return 'age-fresh';
  if (daysOwing <= 7) return 'age-fresh';
  if (daysOwing <= 30) return 'age-warn';
  return 'age-danger';
}

function ageingBadge(daysOwing) {
  if (daysOwing === undefined || daysOwing === null) return el('span', 'age-badge age-fresh', 'New');
  if (daysOwing <= 7) return el('span', 'age-badge age-fresh', 'New');
  return el('span', `age-badge ${ageingClass(daysOwing)}`, `${daysOwing} days`);
}


async function renderOwingView() {
  viewEl.appendChild(viewHeader('Who Owes Me', () => nav.backTo('home'), '← Home'));

  // --- Skeleton shimmer while data loads ---
  for (let i = 0; i < 2; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }

  const data = await reports.getReportData(schema, 'defaulterList');

  // Remove the shimmer before showing real content
  viewEl.querySelectorAll('.sk-skeleton-card').forEach(s => s.remove());

  // --- Customers who are ahead (balance below zero) and since when ---
  const allCustomers = await db.Customer.list();
  const aheadRows = [];
  for (const c of allCustomers) {
    const e = await db.Customer.withComputed(c);
    if ((Number(e.balance) || 0) < 0) aheadRows.push(e);
  }
  for (const e of aheadRows) {
    const entries = await db.Entry.list({ customer: e.id });
    entries.sort((a, b) => (String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
    let creditLots = [];
    let aheadLots = [];
    const consume = (lots, amt) => {
      while (amt > 0 && lots.length) {
        const lot = lots[0];
        const take = Math.min(lot.remaining, amt);
        lot.remaining -= take;
        amt -= take;
        if (lot.remaining <= 0) lots.shift();
      }
      return amt;
    };
    for (const en of entries) {
      const amount = Number(en.amount) || 0;
      if (en.kind === 'credit') {
        const left = consume(aheadLots, amount);
        if (left > 0) creditLots.push({ date: en.date, remaining: left });
      } else if (en.kind === 'payment') {
        const left = consume(creditLots, amount);
        if (left > 0) aheadLots.push({ date: en.date, remaining: left });
      }
    }
    const oldest = aheadLots.find(l => l.remaining > 0);
    e.aheadSince = oldest ? oldest.date : undefined;
  }

  // --- Two sections, one switch (kit/pagehead.js createSectionSwitch): Who Owes Me and
  // Advance Payments each carry their own search, sort and 50-at-a-time list. Both are
  // built once and stay in the page, so a section keeps its search text, sort and shown
  // count while the other is showing. An empty section says so; the switch always lists both.
  const searchInput = el('input', 'sk-owing-search');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search who owes you…';
  searchInput.setAttribute('aria-label', 'Search who owes you');
  searchInput.classList.add('sk-input', 'sk-search-input');
  const advanceSearch = el('input', 'sk-advance-search');
  advanceSearch.type = 'search';
  advanceSearch.placeholder = 'Search advance payments…';
  advanceSearch.setAttribute('aria-label', 'Search advance payments');
  advanceSearch.classList.add('sk-input', 'sk-search-input');
  const cardsHolder = el('div', 'sk-list-rows');

  let advanceQuery = '';
  let owingQuery = '';
  let owingSort = 'biggest';
  let owingShown = 50;
  function orderOwing(rows) {
    if (owingSort === 'biggest') return [...rows].sort((a, b) => ((Number(b.balance) || 0) - (Number(a.balance) || 0)) || ((b.daysOwing ?? 0) - (a.daysOwing ?? 0)));
    if (owingSort === 'name') return [...rows].sort(byPersonName);
    return rows; // 'oldest' = engine order untouched
  }

  // One sort control, built twice: each section owns its own choice and its own
  // menu state, so changing one never disturbs the other.
  const sortOrders = [['biggest', 'Biggest'], ['oldest', 'Oldest Debt'], ['name', 'Name']];
  const sortClosers = [];
  function makeSortControl(getKey, setKey, onChange) {
    const box = el('div', 'sk-sort-control');
    box.style.cssText = 'margin-bottom:12px;';
    const btn = el('button', 'sk-sort-button');
    btn.type = 'button';
    const menu = el('div', 'sk-sort-menu');
    menu.style.display = 'none';
    let open = false;
    const closeOnOutside = () => setMenu(false);
    function setMenu(on) {
      if (on) sortClosers.forEach(c => c());
      open = on;
      menu.style.display = on ? 'block' : 'none';
      document.removeEventListener('click', closeOnOutside);
      if (on) document.addEventListener('click', closeOnOutside);
    }
    sortClosers.push(() => { if (open) setMenu(false); });
    function render() {
      const active = sortOrders.find(o => o[0] === getKey()) || sortOrders[0];
      btn.textContent = `Sort by: ${active[1]} ▾`;
      menu.innerHTML = '';
      for (const [key, label] of sortOrders) {
        const isActive = key === active[0];
        const opt = el('button', isActive ? 'sk-sort-option sk-sort-option--active' : 'sk-sort-option');
        opt.type = 'button';
        opt.textContent = isActive ? `✓ ${label}` : label;
        opt.addEventListener('click', () => {
          setKey(key);
          setMenu(false);
          render();
          onChange();
        });
        menu.appendChild(opt);
      }
    }
    btn.addEventListener('click', () => setMenu(!open));
    box.addEventListener('click', (e) => e.stopPropagation());
    box.appendChild(btn);
    box.appendChild(menu);
    render();
    return box;
  }
  const wrap = makeSortControl(() => owingSort, (k) => { owingSort = k; owingShown = 50; }, () => paintOwing());
  let advanceSort = 'biggest';
  const advanceFooter = el('div');
  const advanceCap = createListCap({ footer: advanceFooter, repaint: () => paintAdvance(), countClass: 'sk-advance-count', moreClass: 'sk-advance-more' });
  const advanceWrap = makeSortControl(() => advanceSort, (k) => { advanceSort = k; advanceCap.reset(); }, () => paintAdvance());

  wrap.style.marginBottom = '0';
  advanceWrap.style.marginBottom = '0';

  // Headline figures stay above the switch whichever section is showing; both are
  // sums over the full lists, never over a search's matches.
  const totalsBox = el('div', 'sk-section-totals');
  viewEl.appendChild(totalsBox);
  const paintTotals = () => {
    totalsBox.innerHTML = '';
    totalsBox.appendChild(statStrip([
      { label: 'Total owed', value: formatMoney((data.rows || []).reduce((sum, r) => sum + (Number(r.balance) || 0), 0)) },
      { label: 'Total in advance', value: formatMoney(aheadRows.reduce((sum, r) => sum - (Number(r.balance) || 0), 0)) },
    ]));
  };

  // --- Section 1 of 2: Who Owes Me — the debts, in red ---
  const owingPane = el('div', 'sk-owing-pane');
  const owingTools = headRow(searchInput, wrap);
  const owingEmpty = el('div', 'sk-list-empty', 'Nobody owes you. Every debt is settled.');
  const owingFooter = el('div');
  owingPane.append(owingTools, owingEmpty, cardsHolder, owingFooter);

  // --- Section 2 of 2: Advance Payments — money paid ahead, in the payment green ---
  const advancePane = el('div', 'sk-advance-pane');
  const advanceTools = headRow(advanceSearch, advanceWrap);
  const advanceEmpty = el('div', 'sk-list-empty', 'Nobody is ahead. No customer has paid in advance.');
  const advanceHolder = el('div', 'sk-advance-cards sk-list-rows');
  advancePane.append(advanceTools, advanceEmpty, advanceHolder, advanceFooter);

  viewEl.appendChild(createSectionSwitch({
    sections: [{ key: 'owing', label: 'Who Owes Me' }, { key: 'advance', label: 'Advance Payments' }],
    current: 'owing',
    panes: { owing: owingPane, advance: advancePane },
    ariaLabel: 'Section',
  }));
  viewEl.append(owingPane, advancePane);

  function paintAdvance() {
    // The total is the sum over every advance, not just the search's matches.
    paintTotals();
    const hasAdvance = aheadRows.length > 0;
    advanceTools.style.display = hasAdvance ? '' : 'none';
    advanceEmpty.style.display = hasAdvance ? 'none' : '';
    advanceHolder.style.display = hasAdvance ? '' : 'none';
    if (!hasAdvance) { advanceFooter.innerHTML = ''; advanceHolder.innerHTML = ''; return; }
    const list = advanceQuery ? aheadRows.filter(r => personName(r).toLowerCase().includes(advanceQuery)) : [...aheadRows];
    // Biggest = largest advance; Oldest Debt = longest-standing advance
    // (earliest "advance since" first, ties by larger advance); Name = by name.
    const biggestAdvance = (a, b) => (Number(a.balance) || 0) - (Number(b.balance) || 0);
    if (advanceSort === 'name') list.sort(byPersonName);
    else if (advanceSort === 'oldest') list.sort((a, b) => (String(a.aheadSince || '9999') < String(b.aheadSince || '9999') ? -1 : String(a.aheadSince || '9999') > String(b.aheadSince || '9999') ? 1 : biggestAdvance(a, b)));
    else list.sort(biggestAdvance);
    advanceHolder.innerHTML = '';
    // Search and sort ran over every advance above; the cap only slices the result.
    const shownRows = advanceCap.apply(list);
    if (list.length === 0) {
      advanceHolder.appendChild(el('div', 'sk-list-empty', 'No matches for your search.'));
      return;
    }
    for (const row of shownRows) {
      const card = el('div', 'balance-card balance-card--advance sk-advance-card');
      card.style.cursor = 'pointer';
      card.appendChild(el('div', 'balance-card__name', personName(row)));
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(-row.balance)); card.appendChild(amt);
      card.appendChild(el('div', 'balance-card__sub', row.aheadSince ? `Advance since ${formatDateDisplay(row.aheadSince)}` : ''));
      card.addEventListener('click', () => navigate('customer', { customerId: row.id }));
      advanceHolder.appendChild(card);
    }
  }

  function paintCards(rowsToShow) {
    cardsHolder.innerHTML = '';
    owingFooter.innerHTML = '';
    const totalRows = rowsToShow.length;
    rowsToShow = rowsToShow.slice(0, owingShown);
    if (rowsToShow.length === 0) {
      cardsHolder.appendChild(el('div', 'sk-list-empty', 'No matches for your search.'));
      return;
    }
    for (const row of rowsToShow) {
      const ageClass = ageingClass(row.daysOwing);
      const card = el('div', `balance-card ${ageClass}`);
      card.style.cursor = 'pointer';

      // Name row with ageing badge
      const nameRow = el('div');
      nameRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
      nameRow.appendChild(el('div', 'balance-card__name', personName(row)));
      nameRow.appendChild(ageingBadge(row.daysOwing));
      card.appendChild(nameRow);

      // Very large balance
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(row.balance)); card.appendChild(amt);

      // Sub-line: owing since + days
      if (row.owingSince) card.appendChild(el('div', 'balance-card__sub', `Owing since ${formatDateDisplay(row.owingSince)}`));
      if (row.daysOwing != null) card.appendChild(el('div', 'balance-card__sub', `${row.daysOwing} day${row.daysOwing === 1 ? '' : 's'} owing`));

      // Tap opens the customer detail view
      card.addEventListener('click', () => navigate('customer', { customerId: row.id }));
      cardsHolder.appendChild(card);
    }
    if (totalRows > rowsToShow.length) {
      const count = el('p', 'sk-owing-count sk-list-count', `Showing ${rowsToShow.length} of ${totalRows}`);
      const more = el('button', 'sk-owing-more btn sk-list-more', 'Show More');
      more.type = 'button';
      more.addEventListener('click', () => { owingShown += 50; paintOwing(); });
      owingFooter.appendChild(count);
      owingFooter.appendChild(more);
    }
  }

  function paintOwing() {
    // Its total is the sum over every debtor, not just the ones the search leaves visible.
    const allRows = data.rows || [];
    const hasOwing = allRows.length > 0;
    owingTools.style.display = hasOwing ? '' : 'none';
    owingEmpty.style.display = hasOwing ? 'none' : '';
    paintTotals();
    if (hasOwing) {
      const filtered = owingQuery ? allRows.filter(r => personName(r).toLowerCase().includes(owingQuery)) : allRows;
      paintCards(orderOwing(filtered));
    } else {
      cardsHolder.innerHTML = '';
      owingFooter.innerHTML = '';
    }
  }

  paintOwing();
  paintAdvance();
  searchInput.addEventListener('input', () => {
    owingQuery = searchInput.value.trim().toLowerCase();
    owingShown = 50;
    paintOwing();
  });
  advanceSearch.addEventListener('input', () => {
    advanceQuery = advanceSearch.value.trim().toLowerCase();
    advanceCap.reset();
    paintAdvance();
  });
}

// ---------------------------------------------------------------------------
// History view — the book-wide look-back by date (day / week / month)
// ---------------------------------------------------------------------------

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** ISO date string + n days, in UTC (the app stores dates as UTC calendar days). */
function addDaysISO(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** { from, to } (inclusive ISO dates) of the day / Monday–Sunday week / calendar month holding `iso`. */
function historyRange(period, iso) {
  if (period === 'week') {
    const dow = new Date(iso + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
    const from = addDaysISO(iso, -((dow + 6) % 7));
    return { from, to: addDaysISO(from, 6) };
  }
  if (period === 'month') {
    const [y, m] = iso.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
  }
  return { from: iso, to: iso };
}

/** 'Mon 1 Dec – Sun 7 Dec 2026'; the start keeps its year only when the range crosses a year. */
function historyRangeLabel(from, to) {
  const withDay = (iso) => WEEKDAYS_SHORT[new Date(iso + 'T00:00:00Z').getUTCDay()] + ' ' + formatDateDisplay(iso);
  if (from === to) return withDay(from);
  const start = from.slice(0, 4) === to.slice(0, 4) ? withDay(from).replace(/ \d{4}$/, '') : withDay(from);
  return start + ' – ' + withDay(to);
}

/**
 * An entry's date as the History view reads it. Entry.date is required and
 * validated (YYYY-MM-DD) by the data layer and both forms collect one, but a
 * record that arrived by restore could lack it: such a record falls back to the
 * day it was created (createdAt, ISO timestamp → its calendar day).
 */
function historyDateOf(e) {
  if (e.date) return String(e.date);
  return e.createdAt ? String(e.createdAt).slice(0, 10) : '';
}

/**
 * The period's rows in chronological order (date, then creation order). Credit
 * entries group through the app's own entryGroupBy (one row per order, its
 * total for goods); ungrouped credits stay single; every payment is its own row.
 */
async function historyRows(from, to) {
  const [all, customers, deposits, expenseRecords] = await Promise.all([
    db.Entry.list(), db.Customer.list(), db.BottleDeposit.list(),
    db.Expense ? db.Expense.list() : Promise.resolve([])]);
  const nameById = new Map(customers.map((c) => [c.id, personName(c)]));
  const inRange = all
    .map((e) => ({ e, date: historyDateOf(e) }))
    .filter((x) => x.date && x.date >= from && x.date <= to);
  let credit = 0, walkIn = 0, paid = 0, gross = 0, discount = 0, delivery = 0, expensesTotal = 0;
  const rows = [];
  const groups = new Map();
  for (const { e, date } of inRange) {
    const amount = Number(e.amount) || 0;
    if (e.kind === 'payment') {
      paid += amount;
      rows.push({ type: 'payment', date, id: e.id, customer: e.customer, name: entryWho(e, nameById), amount, details: 'Payment' });
      continue;
    }
    if (e.kind === 'sale') walkIn += amount; else credit += amount;
    gross += entryGross(e) - entryDelivery(e);
    discount += entryDiscount(e);
    delivery += entryDelivery(e);
    const key = entryGroupBy(e);
    if (key) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ e, date });
    } else {
      rows.push({ type: 'entry', date, id: e.id, customer: e.customer, name: entryWho(e, nameById), amount, details: entryItemText(e, 'goods') + (entryDiscount(e) > 0 ? ' · gross ' + formatMoney(entryGross(e)) + ', discount −' + formatMoney(entryDiscount(e)) + ', net ' + formatMoney(amount) : '') });
    }
  }
  for (const list of groups.values()) {
    const first = list[0].e;
    rows.push({
      type: 'order',
      date: list.reduce((m, x) => (x.date > m ? x.date : m), ''),
      id: Math.min(...list.map((x) => x.e.id)),
      customer: first.customer,
      name: entryWho(first, nameById),
      amount: list.reduce((s, x) => s + (Number(x.e.amount) || 0), 0),
      details: (first.orderNo != null ? 'Order #' + first.orderNo + ': ' : '') + list.slice().sort((a, b) => a.e.id - b.e.id).map((x) => entryItemText(x.e, 'goods')).join(', ')
        + (orderDiscount(list.map(x => x.e)) > 0
          ? ' · gross ' + formatMoney(orderGross(list.map(x => x.e)) - orderDelivery(list.map(x => x.e)))
            + ', discount −' + formatMoney(orderDiscount(list.map(x => x.e)))
            + ', net ' + formatMoney(list.reduce((s, x) => s + (Number(x.e.amount) || 0), 0))
          : ''),
    });
  }
  // Bottle deposits ride along: out on the order date, returns on theirs.
  for (const d of deposits) {
    const name = nameById.get(d.customer) || 'Unknown customer';
    const date = String(d.date || '').slice(0, 10);
    if (date && date >= from && date <= to) {
      const overdue = bottleOverdue(d) || crateOverdue(d);
      rows.push({ type: 'bottle', date, id: d.id, customer: d.customer, name,
        amount: bottleDepositTotal(d),
        label: 'Bottle deposit — ' + name,
        details: (Number(d.bottlesOut) || 0) + ' bottles out, ' + (Number(d.cratesOut) || 0) + ' crates out'
          + (bottleDepositTotal(d) ? ', deposit ' + formatMoney(bottleDepositTotal(d)) : '')
          + (d.collateral ? ', collateral: ' + d.collateral : '')
          + ' · ' + bottleOutstanding(d) + ' bottles still out, ' + crateOutstanding(d) + ' crates still out' + (overdue ? ' · Overdue' : ''),
        overdue });
    }
    for (const x of bottleReturnLog(d)) {
      const rdate = String(x.date || '').slice(0, 10);
      if (!rdate || rdate < from || rdate > to) continue;
      const refund = (Number(x.cash) || 0) + (Number(x.transfer) || 0);
      rows.push({ type: 'bottle-return', date: rdate, id: d.id, customer: d.customer, name,
        amount: refund,
        label: 'Bottles/crates returned — ' + name,
        details: (Number(x.bottles) || 0) + ' bottles returned, ' + (Number(x.crates) || 0) + ' crates returned'
          + (refund ? ', refund ' + formatMoney(refund) : '')
          + (x.collateralReturned ? ', collateral returned' : ''),
        overdue: false });
    }
  }
  for (const x of expenseRecords) {
    const date = String(x.date || '').slice(0, 10);
    if (!date || date < from || date > to) continue;
    const amount = Number(x.amount) || 0;
    expensesTotal += amount;
    const split = [];
    if (Number(x.cashAmount)) split.push('cash ' + formatMoney(x.cashAmount));
    if (Number(x.transferAmount)) split.push('transfer ' + formatMoney(x.transferAmount));
    rows.push({ type: 'expense', date, id: x.id, customer: null, name: 'Expense',
      amount, label: 'Expense — ' + (x.category || 'Other'),
      details: 'Expense: ' + (x.category || 'Other')
        + (split.length ? ' (' + split.join(', ') + ')' : '')
        + (x.note ? ' · ' + x.note : ''),
      overdue: false });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  return { rows, credit, walkIn, paid, gross, discount, delivery, expenses: expensesTotal };
}

async function renderHistoryView() {
  viewEl.appendChild(viewHeader('History', () => nav.backTo('home'), '← Home'));

  let period = 'day';
  const dateInput = el('input', 'sk-input');
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.setAttribute('aria-label', 'Date');

  const dateRow = el('div', 'sk-no-print sk-date-row');
  dateRow.appendChild(dateInput);
  // One control showing the current period; the options open on tap (the Reports period menu's family).
  const HISTORY_PERIODS = [{ key: 'day', label: 'Day' }, { key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }, { key: 'custom', label: 'Custom' }];
  const periodList = makeRangeControl(HISTORY_PERIODS, period,
    (key) => { period = key; paint(); }, 'Period');
  const customRow = el('div', 'sk-btn-row sk-no-print');
  customRow.style.display = 'none';
  const mkHistDate = (labelText) => {
    const input = el('input', 'sk-input'); input.type = 'date'; input.value = todayISO();
    input.setAttribute('aria-label', labelText);
    const label = el('label', 'sk-form-label');
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    customRow.appendChild(label);
    return input;
  };
  const histFrom = mkHistDate('From'), histTo = mkHistDate('To');
  histFrom.addEventListener('change', () => paint());
  histTo.addEventListener('change', () => paint());
  // The period, its totals and nothing else: one strip.
  const totalsLine = el('div', 'sk-list-summary');
  const reconHolder = el('div');
  const listEl = el('div');
  const listFooter = el('div');
  // The period's rows show 50 at a time; the totals, the entry count and the
  // printed document always cover the whole period.
  const historyCap = createListCap({ footer: listFooter, repaint: () => paintRows() });
  const printBtn = el('button', 'btn', 'Print History');
  printBtn.type = 'button';
  viewEl.append(controlsCard(periodList, dateRow, customRow, printBtn), totalsLine, reconHolder, listEl, listFooter);

  let current = null; // the last painted { title, rows, credit, paid }
  let prepareHistoryPrint = async () => {};

  async function paint() {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value) ? dateInput.value : todayISO();
    periodList.setCurrent(period);
    customRow.style.display = period === 'custom' ? '' : 'none';
    dateRow.style.display = period === 'custom' ? 'none' : '';
    let { from, to } = historyRange(period === 'custom' ? 'day' : period, iso);
    if (period === 'custom') {
      from = /^\d{4}-\d{2}-\d{2}$/.test(histFrom.value) ? histFrom.value : iso;
      to = /^\d{4}-\d{2}-\d{2}$/.test(histTo.value) ? histTo.value : iso;
      if (from > to) [from, to] = [to, from];
    }
    const title = historyRangeLabel(from, to);
    const { rows, credit, walkIn, paid, gross, discount, delivery, expenses } = await historyRows(from, to);
    current = { title, rows, credit, walkIn, paid, gross, discount, delivery, expenses, recon: await reconcilePeriod(from, to) };
    historyCap.reset();
    await prepareHistoryPrint();
    totalsLine.textContent = '';
    totalsLine.appendChild(el('h2', 'sk-period-title', title));
    const histStats = [];
    if (discount > 0) histStats.push({ label: 'Gross sales', value: formatMoney(gross) }, { label: 'Discounts given', value: formatMoney(discount) });
    histStats.push({ label: discount > 0 ? 'Net sales' : 'Sales', value: formatMoney(gross - discount) },
      { label: 'Net credit given', value: formatMoney(credit) }, { label: 'Payments received', value: formatMoney(paid) });
    if (delivery > 0) histStats.push({ label: 'Delivery charges', value: formatMoney(delivery) });
    if (expenses > 0) histStats.push({ label: 'Expenses', value: formatMoney(expenses) });
    totalsLine.appendChild(statStrip(histStats));
    reconHolder.innerHTML = '';
    reconHolder.appendChild(reconciliationCard(current.recon, 'Reconciliation — ' + title));
    printBtn.style.display = rows.length ? '' : 'none';
    paintRows();
  }

  function paintRows() {
    const rows = current.rows;
    listEl.innerHTML = '';
    const shownRows = historyCap.apply(rows);
    if (rows.length === 0) { listEl.appendChild(el('div', 'sk-list-empty', 'Nothing recorded in this period.')); return; }
    for (const r of shownRows) {
      const card = el('div', 'balance-card');
      card.style.cursor = 'pointer';
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      const label = r.label || ((r.type === 'payment' ? 'Payment' : 'Order') + ' — ' + r.name);
      card.appendChild(el('div', 'balance-card__name', label));
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(r.amount)); card.appendChild(amt);
      card.appendChild(el('div', 'balance-card__sub', formatDateDisplay(r.date)
        + (r.details && (r.type.startsWith('bottle') || r.type === 'expense') ? ' · ' + r.details : '')));
      if (r.overdue) card.classList.add('sk-bottle-overdue-card');
      const open = () => r.type === 'expense'
        ? navigate('expenses')
        : r.customer ? navigate('customer', { customerId: r.customer }) : navigate('entries', { date: r.date });
      card.addEventListener('click', open);
      card.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
      listEl.appendChild(card);
    }
  }

  dateInput.addEventListener('change', paint);

  const historyPrint = createPreparedPrint({
    host: viewEl,
    anchor: printBtn,
    build: async () => buildPrintDoc(profile, 'Konto', 'History', [
      ['Period', current.title],
      ['Entries', String(current.rows.length)],
      ['Date', formatDateDisplay(todayISO())],
    ], [
      printTable(['Date', 'Customer', 'Details', 'Amount'],
        current.rows.map(r => [formatDateDisplay(r.date), r.name, r.details, formatMoney(r.amount)]),
        { numeric: [3] }),
      printTable(['Reconciliation', ''], reconciliationLines(current.recon).map(l => [l, ''])),
      printTotals([...(current.discount > 0 ? [['Gross sales', formatMoney(current.gross)], ['Discounts given', formatMoney(current.discount)]] : []),
        [current.discount > 0 ? 'Net sales' : 'Sales', formatMoney(current.gross - current.discount)],
        ['Net credit given', formatMoney(current.credit)],
        ['Payments received', formatMoney(current.paid)],
        ...(current.delivery > 0 ? [['Delivery charges', formatMoney(current.delivery)]] : []),
        ...(current.expenses > 0 ? [['Expenses', formatMoney(current.expenses)]] : [])]),
    ]),
  });
  // The document is prepared as the list is painted; the tap only calls window.print().
  printBtn.addEventListener('click', () => { if (current) historyPrint.print(); });
  prepareHistoryPrint = () => historyPrint.prepare().catch((err) => { console.error('Print preparation failed', err); });

  await paint();
}

// ---------------------------------------------------------------------------
// Reports view
// ---------------------------------------------------------------------------

const REPORT_PERIODS = [
  { key: 'day', label: 'Daily' },
  { key: 'week', label: 'Weekly' },
  { key: 'month', label: 'Monthly' },
  { key: 'quarter', label: 'Quarterly' },
  { key: 'ytd', label: 'Year to Date', short: 'YTD' },
  { key: 'year', label: 'Yearly' },
  { key: 'custom', label: 'Custom' },
];

/** Inclusive { from, to } of a Reports period holding `iso` (extends History's day / week / month ranges). */
function reportRange(period, iso) {
  const [y, m] = iso.split('-').map(Number);
  if (period === 'quarter') {
    const q0 = Math.floor((m - 1) / 3) * 3 + 1;
    const last = new Date(Date.UTC(y, q0 + 2, 0)).getUTCDate();
    return { from: `${y}-${String(q0).padStart(2, '0')}-01`, to: `${y}-${String(q0 + 2).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
  }
  if (period === 'ytd') return { from: `${y}-01-01`, to: iso };
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  return historyRange(period, iso);
}

/**
 * The period's summary, from the same rows History lists (historyRows) so the
 * two views agree: goods out and payments in are History's own totals. The
 * outstanding and advance figures use totalsFromEnriched, the function Home
 * uses, over each customer's balance at the day before the period and at its
 * end; advances given is the growth of each customer's advance in the period.
 */
async function periodSummary(from, to) {
  const { rows, credit, paid, gross, discount, delivery, expenses } = await historyRows(from, to);
  const entries = await db.Entry.list();
  const dayBefore = addDaysISO(from, -1);
  const balancesAt = (bound) => {
    const bal = new Map();
    for (const e of entries) {
      const d = historyDateOf(e);
      if (!d || d > bound) continue;
      if (!e.customer || (e.kind !== 'credit' && e.kind !== 'payment')) continue;
      const amt = Number(e.amount) || 0;
      bal.set(e.customer, (bal.get(e.customer) || 0) + (e.kind === 'payment' ? -amt : amt));
    }
    return bal;
  };
  const before = balancesAt(dayBefore), after = balancesAt(to);
  const asList = (m) => [...m.values()].map((balance) => ({ balance }));
  const outBefore = totalsFromEnriched(asList(before)).outstanding;
  const outAfter = totalsFromEnriched(asList(after)).outstanding;
  let advances = 0;
  for (const [id, bal] of after) {
    const adv = Math.max(0, -bal), prev = Math.max(0, -(before.get(id) || 0));
    if (adv > prev) advances += adv - prev;
  }
  const bottles = bottleTotalsAsOf(await db.BottleDeposit.list(), to);
  const recon = await reconcilePeriod(from, to);
  return { rows, credit, paid, gross, discount, delivery, expenses, change: outAfter - outBefore, advances, outAfter, bottles, recon };
}

const signedMoney = (n) => (n < 0 ? '−' : n > 0 ? '+' : '') + formatMoney(Math.abs(n));


/**
 * The daily report for one picked date: that day's entries, that day's
 * stock, and who owed what at the end of that day. Cash and transfer for
 * the day trace line by line from here, yesterday included.
 */
async function dailyReportSections(iso, rows) {
  const [customers, entries, stock] = await Promise.all([
    db.Customer.list(), db.Entry.list(), db.StockDay.list({ date: iso })]);
  const nameById = new Map(customers.map((c) => [c.id, personName(c)]));
  const nodes = [], printTables = [];
  const dayLabel = historyRangeLabel(iso, iso);

  const traceRow = el('div', 'sk-btn-row sk-no-print');
  for (const mode of ['cash', 'transfer']) {
    const b = el('button', 'btn', 'Trace ' + mode + ' — ' + formatDateDisplay(iso));
    b.type = 'button';
    b.addEventListener('click', () => navigate('cashTrace', { mode, date: iso, from: 'reports' }));
    traceRow.appendChild(b);
  }
  nodes.push(traceRow);

  const entryRows = rows.filter(r => r.type === 'order' || r.type === 'entry' || r.type === 'payment');
  const entriesCard = el('section', 'sk-detail-notes sk-figure-card');
  entriesCard.appendChild(el('div', 'sk-detail-title', 'Entries — ' + dayLabel));
  if (!entryRows.length) {
    entriesCard.appendChild(el('div', 'sk-figure-note', 'No entries that day.'));
  } else {
    for (const r of entryRows) {
      const row = figureRow(r.name + (r.details ? ' — ' + r.details : ''),
        formatMoney(r.amount), r.type === 'payment' ? 'positive' : '');
      row.style.cursor = 'pointer';
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      const open = () => r.customer
        ? navigate('customer', { customerId: r.customer })
        : navigate('entries', { date: iso });
      row.addEventListener('click', open);
      row.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
      entriesCard.appendChild(row);
    }
  }
  nodes.push(entriesCard);
  printTables.push(printTable(['Entries — ' + dayLabel, 'Details', 'Amount'],
    entryRows.map(r => [r.name, r.details, formatMoney(r.amount)]), { numeric: [2] }));

  const stockCard = el('section', 'sk-detail-notes sk-figure-card');
  stockCard.appendChild(el('div', 'sk-detail-title', 'Stock — ' + dayLabel));
  const stockRows = [...stock].sort((a, b) => String(a.item).localeCompare(String(b.item)));
  if (!stockRows.length) {
    stockCard.appendChild(el('div', 'sk-figure-note', 'No stock taken that day.'));
  } else {
    for (const r of stockRows) {
      const checks = stockChecks(r);
      const sold = checks.expectedSold != null ? checks.expectedSold : r.sold;
      const sales = checks.expectedSales != null ? checks.expectedSales : r.salesAmount;
      const parts = ['Opening ' + r.morningStock];
      if (Number(r.additions) > 0) parts.push('brought in ' + r.additions);
      parts.push(r.eveningStock == null ? 'closing not taken' : 'Closing ' + r.eveningStock);
      if (sold != null) parts.push('Sold ' + sold);
      stockCard.appendChild(figureRow(r.item + ' — ' + parts.join(' · '),
        sales != null ? formatMoney(sales) : null));
    }
  }
  nodes.push(stockCard);
  printTables.push(printTable(['Stock — ' + dayLabel, 'Opening', 'Brought in', 'Closing', 'Sold', 'Sales'],
    stockRows.map(r => {
      const checks = stockChecks(r);
      const sold = checks.expectedSold != null ? checks.expectedSold : r.sold;
      const sales = checks.expectedSales != null ? checks.expectedSales : r.salesAmount;
      return [r.item, String(r.morningStock), String(Number(r.additions) || 0),
        r.eveningStock == null ? 'not taken' : String(r.eveningStock),
        sold == null ? '' : String(sold), sales == null ? '' : formatMoney(sales)];
    }), { numeric: [1, 2, 3, 4, 5] }));

  const balances = new Map();
  for (const e of entries) {
    if (!e.customer || (e.kind !== 'credit' && e.kind !== 'payment')) continue;
    if (entryDay(e) > iso) continue;
    const amt = Number(e.amount) || 0;
    balances.set(e.customer, (balances.get(e.customer) || 0) + (e.kind === 'payment' ? -amt : amt));
  }
  const debtors = [...balances.entries()]
    .filter(([, bal]) => bal > 0)
    .map(([id, bal]) => ({ id, name: nameById.get(id) || 'Unknown customer', bal }))
    .sort((a, b) => b.bal - a.bal || a.name.localeCompare(b.name));
  const debtorsCard = el('section', 'sk-detail-notes sk-figure-card');
  debtorsCard.appendChild(el('div', 'sk-detail-title', 'Debtors at end of ' + dayLabel));
  if (!debtors.length) {
    debtorsCard.appendChild(el('div', 'sk-figure-note', 'Nobody owed anything at the end of that day.'));
  } else {
    for (const d of debtors) {
      const row = figureRow(d.name, formatMoney(d.bal), 'negative');
      row.style.cursor = 'pointer';
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      const open = () => navigate('customer', { customerId: d.id });
      row.addEventListener('click', open);
      row.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
      debtorsCard.appendChild(row);
    }
    debtorsCard.appendChild(figureRow('Total owed', formatMoney(debtors.reduce((sum, d) => sum + d.bal, 0)), 'total negative'));
  }
  nodes.push(debtorsCard);
  printTables.push(printTable(['Debtors at end of ' + dayLabel, 'Owed'],
    debtors.map(d => [d.name, formatMoney(d.bal)]), { numeric: [1] }));
  return { nodes, printTables };
}

async function renderReportsView(params = {}) {
  const reportsHeader = viewHeader('Reports', () => nav.backTo('home'), '← Home');
  reportsHeader.classList.add('sk-no-print');
  viewEl.appendChild(reportsHeader);

  // Front of Reports: bottles owed and deposits held beside money owed.
  {
    const customers = await db.Customer.list();
    const enriched = [];
    for (const c of customers) enriched.push(await db.Customer.withComputed(c));
    const moneyOwed = totalsFromEnriched(enriched).outstanding;
    const bottlesNow = bottleTotalsAsOf(await db.BottleDeposit.list(), todayISO());
    const front = statStrip([
      { label: 'Money owed', value: formatMoney(moneyOwed), valueFirst: true },
      { label: 'Bottles owed', value: String(bottlesNow.bottlesOwed)
          + (bottlesNow.overdue ? ' (' + bottlesNow.overdue + ' overdue)' : ''), valueFirst: true },
      { label: 'Crates owed', value: String(bottlesNow.cratesOwed || 0)
          + (bottlesNow.overdueCrates ? ' (' + bottlesNow.overdueCrates + ' overdue)' : ''), valueFirst: true },
      { label: 'Deposits held', value: formatMoney(bottlesNow.depositsHeld), valueFirst: true },
    ]);
    front.classList.add('sk-no-print', 'sk-reports-front');
    viewEl.appendChild(front);
  }

  // --- Period summary: needs no customer ---
  let period = 'day';
  const dateInput = el('input', 'sk-input');
  dateInput.type = 'date';
  dateInput.value = /^\d{4}-\d{2}-\d{2}$/.test(params.date || '') ? params.date : todayISO();
  dateInput.setAttribute('aria-label', 'Date');

  const periodWrap = makeRangeControl(REPORT_PERIODS, period,
    (key) => { period = key; paintSummary(); }, 'Period');
  const dateRow = el('div', 'sk-no-print sk-date-row');
  dateRow.appendChild(dateInput);
  const customRow = el('div', 'sk-btn-row sk-no-print');
  customRow.style.display = 'none';
  const mkRepDate = (labelText) => {
    const input = el('input', 'sk-input'); input.type = 'date'; input.value = todayISO();
    input.setAttribute('aria-label', labelText);
    const label = el('label', 'sk-form-label');
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    customRow.appendChild(label);
    return input;
  };
  const repFrom = mkRepDate('From'), repTo = mkRepDate('To');
  repFrom.addEventListener('change', () => paintSummary());
  repTo.addEventListener('change', () => paintSummary());

  const summaryPrintBtn = el('button', 'btn', 'Print Summary');
  summaryPrintBtn.type = 'button';
  summaryPrintBtn.classList.add('sk-no-print');
  const summaryHolder = el('div', 'sk-report-summary');
  const summarySection = el('div', 'sk-report-summary-section');
  summarySection.append(summaryHolder);

  let paintSeq = 0;
  async function paintSummary() {
    const seq = ++paintSeq;
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value) ? dateInput.value : todayISO();
    customRow.style.display = period === 'custom' ? '' : 'none';
    dateRow.style.display = period === 'custom' ? 'none' : '';
    let { from, to } = reportRange(period === 'custom' ? 'day' : period, iso);
    if (period === 'custom') {
      from = /^\d{4}-\d{2}-\d{2}$/.test(repFrom.value) ? repFrom.value : iso;
      to = /^\d{4}-\d{2}-\d{2}$/.test(repTo.value) ? repTo.value : iso;
      if (from > to) [from, to] = [to, from];
    }
    const label = REPORT_PERIODS.find((p) => p.key === period).label;
    const s = await periodSummary(from, to);
    if (seq !== paintSeq) return; // a newer date/period paint superseded this one
    const periodText = historyRangeLabel(from, to);
    const r = s.recon;
    const tbl = printTable(['Measure', 'Amount'], [
      ['Gross sales', formatMoney(r.grossSales)],
      ['Discounts given', '−' + formatMoney(r.discount)],
      ['Net sales', formatMoney(r.netSales)],
      ['Net credit given', formatMoney(r.netCredit)],
      ['Delivery charges', formatMoney(r.deliveryCharges || 0)],
      ...(r.countedShortfall > 0
        ? [['⚠ Counted stock below recorded entry sales by', formatMoney(r.countedShortfall)]] : []),
      ['Payments received — cash', formatMoney(r.paymentsCash)],
      ['Payments received — transfer', formatMoney(r.paymentsTransfer)],
      ...(r.paymentsUnsplit > 0 ? [['Payments received — unsplit', formatMoney(r.paymentsUnsplit)]] : []),
      ['Payments received', formatMoney(s.paid)],
      ['Bottle deposits taken — cash', formatMoney(r.depositsTakenCash)],
      ['Bottle deposits taken — transfer', formatMoney(r.depositsTakenTransfer)],
      ['Bottle deposits taken', formatMoney(r.depositsTaken)],
      ['Bottle refunds paid — cash', '−' + formatMoney(r.refundsCash)],
      ['Bottle refunds paid — transfer', '−' + formatMoney(r.refundsTransfer)],
      ['Bottle refunds paid', '−' + formatMoney(r.refunds)],
      ...((r.expensesByCategory || []).map(x => ['Expense — ' + x.category, '−' + formatMoney(x.amount)])),
      ['Expenses paid out — cash', '−' + formatMoney(r.expensesCash || 0)],
      ['Expenses paid out — transfer', '−' + formatMoney(r.expensesTransfer || 0)],
      ...((r.expensesUnsplit || 0) > 0 ? [['Expenses paid out — unsplit', '−' + formatMoney(r.expensesUnsplit)]] : []),
      ['Expenses paid out', '−' + formatMoney(r.expensesTotal || 0)],
      ['Net cash', formatMoney(r.netCash)],
      ['Net transfer', formatMoney(r.netTransfer)],
      ['Expected money in', formatMoney(r.expectedMoneyIn)],
      ['Change in total outstanding', signedMoney(s.change)],
      ['Advances given', formatMoney(s.advances)],
      ['Bottles owed at period end', String(s.bottles.bottlesOwed)
        + (s.bottles.overdue ? ' (' + s.bottles.overdue + ' overdue)' : '')],
      ['Crates owed at period end', String(s.bottles.cratesOwed || 0)
        + (s.bottles.overdueCrates ? ' (' + s.bottles.overdueCrates + ' overdue)' : '')],
      ['Deposits held at period end (not income)', formatMoney(s.bottles.depositsHeld)],
      ...(r.stockChecksFlagged ? [['⚠ Stock checks flagged', String(r.stockChecksFlagged)]] : []),
    ], { numeric: [1] });
    tbl.classList.add('sk-report-summary-table');
    summaryHolder.innerHTML = '';
    const card = el('section', 'sk-detail-notes sk-report-card');
    card.appendChild(el('div', 'sk-detail-title', label + ' Summary — ' + periodText));
    card.append(
      figureGroup('Sales', [
        figureRow('Gross sales', formatMoney(r.grossSales)),
        figureRow('Discounts given', '−' + formatMoney(r.discount), r.discount > 0 ? 'negative' : ''),
        figureRow('Net sales', formatMoney(r.netSales), 'total'),
        figureRow('Net credit given', formatMoney(r.netCredit), r.netCredit > 0 ? 'negative' : ''),
        figureRow('Delivery charges', formatMoney(r.deliveryCharges || 0), (r.deliveryCharges || 0) > 0 ? 'positive' : ''),
        r.countedShortfall > 0
          ? figureRow('⚠ Counted stock below recorded entry sales by ' + formatMoney(r.countedShortfall), null, 'warn') : null,
      ]),
      figureGroup('Money in', [
        figureRow('Payments, cash', formatMoney(r.paymentsCash), r.paymentsCash > 0 ? 'positive' : ''),
        figureRow('Payments, transfer', formatMoney(r.paymentsTransfer), r.paymentsTransfer > 0 ? 'positive' : ''),
        r.paymentsUnsplit > 0 ? figureRow('Payments, unsplit', formatMoney(r.paymentsUnsplit), 'positive') : null,
        figureRow('Payments received', formatMoney(s.paid), 'total' + (s.paid > 0 ? ' positive' : '')),
        figureRow('Deposits taken, cash', formatMoney(r.depositsTakenCash), r.depositsTakenCash > 0 ? 'positive' : ''),
        figureRow('Deposits taken, transfer', formatMoney(r.depositsTakenTransfer), r.depositsTakenTransfer > 0 ? 'positive' : ''),
        figureRow('Deposits taken', formatMoney(r.depositsTaken), 'total' + (r.depositsTaken > 0 ? ' positive' : '')),
        figureRow('Refunds paid, cash', '−' + formatMoney(r.refundsCash), r.refundsCash > 0 ? 'negative' : ''),
        figureRow('Refunds paid, transfer', '−' + formatMoney(r.refundsTransfer), r.refundsTransfer > 0 ? 'negative' : ''),
        figureRow('Refunds paid', '−' + formatMoney(r.refunds), 'total' + (r.refunds > 0 ? ' negative' : '')),
        figureRow('Net cash', formatMoney(r.netCash), moneyTone(r.netCash)),
        figureRow('Net transfer', formatMoney(r.netTransfer), moneyTone(r.netTransfer)),
        figureRow('Expected money in', formatMoney(r.expectedMoneyIn), 'hero ' + moneyTone(r.expectedMoneyIn)),
      ]),
      figureGroup('Expenses', [
        ...((r.expensesByCategory || []).map(x => figureRow(x.category, '−' + formatMoney(x.amount), 'negative'))),
        figureRow('Paid out — cash', '−' + formatMoney(r.expensesCash || 0), (r.expensesCash || 0) > 0 ? 'negative' : ''),
        figureRow('Paid out — transfer', '−' + formatMoney(r.expensesTransfer || 0), (r.expensesTransfer || 0) > 0 ? 'negative' : ''),
        (r.expensesUnsplit || 0) > 0 ? figureRow('Paid out — unsplit', '−' + formatMoney(r.expensesUnsplit)) : null,
        figureRow('Expenses paid out', '−' + formatMoney(r.expensesTotal || 0), 'total' + ((r.expensesTotal || 0) > 0 ? ' negative' : '')),
      ]),
      figureGroup('Outstanding and bottles', [
        figureRow('Change in total outstanding', signedMoney(s.change), s.change > 0 ? 'negative' : s.change < 0 ? 'positive' : ''),
        figureRow('Advances given', formatMoney(s.advances), s.advances > 0 ? 'positive' : ''),
        figureRow('Total outstanding at period end', formatMoney(s.outAfter), 'total' + (s.outAfter > 0 ? ' negative' : '')),
        figureRow('Bottles owed at period end', String(s.bottles.bottlesOwed)
          + (s.bottles.overdue ? ' (' + s.bottles.overdue + ' overdue)' : '')),
        figureRow('Crates owed at period end', String(s.bottles.cratesOwed || 0)
          + (s.bottles.overdueCrates ? ' (' + s.bottles.overdueCrates + ' overdue)' : '')),
        figureRow('Deposits held at period end (not income)', formatMoney(s.bottles.depositsHeld), 'total'),
        r.stockChecksFlagged ? figureRow('⚠ Stock checks flagged: ' + r.stockChecksFlagged, null, 'warn') : null,
      ]));
    summaryHolder.appendChild(card);
    let dailyPrint = [];
    if (period === 'day') {
      const daily = await dailyReportSections(iso, s.rows);
      if (seq !== paintSeq) return;
      for (const node of daily.nodes) summaryHolder.appendChild(node);
      dailyPrint = daily.printTables;
    }
    const printDoc = buildPrintDoc(profile, 'Konto', label + ' Summary', [
      ['Period', periodText],
      ['Entries', String(s.rows.length)],
      ['Date', formatDateDisplay(todayISO())],
    ], [tbl, ...dailyPrint, printTotals([['Total outstanding at period end', formatMoney(s.outAfter)],
        ['Bottles owed', String(s.bottles.bottlesOwed)],
        ['Crates owed', String(s.bottles.cratesOwed || 0)],
        ['Deposits held', formatMoney(s.bottles.depositsHeld)]])]);
    printDoc.classList.add('sk-print-only');
    summaryHolder.appendChild(printDoc);
  }
  dateInput.addEventListener('change', paintSummary);
  summaryPrintBtn.addEventListener('click', () => {
    // Each print states both sections, so a missed afterprint from an earlier print cannot hide this one.
    printWithState(() => { summarySection.classList.remove('sk-no-print'); statementSection.classList.add('sk-no-print'); }, () => statementSection.classList.remove('sk-no-print'));
  });

  // --- Customer statement: its own section, entered only on purpose ---
  const statementSection = el('div', 'sk-report-statement-section');
  const statementHead = el('h2', 'sk-picker-title', 'Customer statement');
  const pickerRow = el('div');
  pickerRow.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-bottom:16px;';
  pickerRow.classList.add('sk-no-print');

  const allEntries = await db.Entry.list();
  const lastByCustomer = new Map();
  for (const e of allEntries) { const cur = lastByCustomer.get(e.customer); if (!cur || String(e.date || '') > cur.date || (String(e.date || '') === cur.date && e.id > cur.id)) lastByCustomer.set(e.customer, { date: String(e.date || ''), id: e.id }); }
  // Every customer is listed: most recent activity first, the never-active last.
  const byActivity = (list) => list.sort((a, b) => { const la = lastByCustomer.get(a.id) || { date: '', id: 0 }, lb = lastByCustomer.get(b.id) || { date: '', id: 0 }; if (la.date !== lb.date) return la.date < lb.date ? 1 : -1; if (la.id !== lb.id) return lb.id - la.id; return byPersonName(a, b); });

  const holder = el('div');
  const printBtn = el('button', 'btn', 'Print');
  printBtn.style.margin = '0 0 16px 0';
  printBtn.classList.add('sk-no-print');
  printBtn.addEventListener('click', () => {
    printWithState(() => { statementSection.classList.remove('sk-no-print'); summarySection.classList.add('sk-no-print'); }, () => summarySection.classList.remove('sk-no-print'));
  });

  // One control showing the chosen customer; the names sit behind its search.
  const picker = forms.createRefPicker({
    schema, target: 'Customer',
    placeholder: 'Choose a customer…',
    recents: false,
    sortRows: byActivity,
    emptyText: 'No customers yet.',
    noMatchText: 'No one matches that name.',
    onChange: async (id) => {
      const c = (await db.Customer.get(Number(id)));
      if (!c) return;
      holder.innerHTML = '';
      holder.appendChild(printBtn);
      holder.appendChild(await renderStatementDocument(c.id, personName(c)));
    },
  });
  picker.setAttribute('aria-label', 'Customer');
  pickerRow.append(picker);

  statementSection.append(statementHead, pickerRow, holder);
  viewEl.append(controlsCard(periodWrap, dateRow, customRow, summaryPrintBtn), summarySection, statementSection);
  await paintSummary();
}

const backup = createBackup(db, schema, 'konto');
const autoBackup = createAutoBackup({
  schema, backup,
  drive: DRIVE_CLIENT_ID ? createDrive({ clientId: DRIVE_CLIENT_ID, fileName: 'Konto Backup.json' }) : null,
});
const theme = createTheme(schema);
const lock = createLock({ app: schema.app, db, schema });

function renderSettingsView() {
  viewEl.appendChild(viewHeader('Settings', () => nav.backTo('home'), '← Home'));
  viewEl.appendChild(el('h2', null, 'Owner details (invoice)'));
  viewEl.appendChild(el('p', 'sk-muted-line',
    'These print on invoices. Blank fields use the Martins Ayodele & Sons book details.'));
  viewEl.appendChild(profile.renderProfileForm({
    onSaved: () => {
      profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
      navigate('settings');
    },
  }));
  viewEl.appendChild(createSettings({
    schema, profile, backup, theme, lock,
    downloadName: 'Konto Backup.json',
    driveClientId: DRIVE_CLIENT_ID,
    appDisplayName: 'Konto',
    hasRecords: () => backup.hasData(),
    autoBackup,
    onRestored: () => {
      setCurrency(profile.load().currency || 'NGN');
      profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
      navigate('customers');
    },
    onCurrencyChanged: () => {
      profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
      navigate('settings');
    },
  }));
}

// ---------------------------------------------------------------------------
// Boot — with the regeneration shimmer when the schema changed
// ---------------------------------------------------------------------------

async function startApp(landOnSettings = false) {
  setCurrency(profile.load().currency || 'NGN');
  profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
  await migratePersonNames(db, schema);
  const hasRecords = (await db.Customer.list()).length > 0 || (await db.Entry.list()).length > 0;
  autoBackup.start();
  nav.start(landOnSettings ? 'settings' : (profile.shouldOfferSetup(hasRecords) ? 'setup' : 'home'));
}

async function boot() {
  const currentHash = hashString(JSON.stringify(schema));
  const storedHash = readStoredHash();

  if (storedHash !== null && storedHash !== currentHash) {
    // Schema changed since last run — show the regeneration shimmer
    showRegenerationShimmer();
    await new Promise(resolve => setTimeout(resolve, 900));
  }
  storeHash(currentHash);

  const footer = document.createElement('footer');
  footer.textContent = BUILD;
  footer.className = 'sk-footer-note';
  document.body.appendChild(footer);

  theme.apply();
  if (lock.isSet()) {
    // Nothing of the book renders behind the lock screen.
    viewEl.innerHTML = '';
    viewEl.appendChild(renderLockScreen({
      lock, appName: schema.app, displayName: profile.displayName(),
      onUnlock: () => { viewEl.innerHTML = ''; startApp(); },
      onErased: () => { viewEl.innerHTML = ''; startApp(true); },
    }));
    window.__kontoBooted = true;
    return;
  }
  await startApp();
  window.__kontoBooted = true;
}
// If the database upgrade is blocked by an older Konto tab still open,
// say so instead of hanging on a blank page.
try {
  db._dexie.on('blocked', () => {
    if (window.__kontoBooted) return;
    viewEl.innerHTML = '<div style="padding:32px 20px;text-align:center">'
      + '<p style="font-size:18px;font-weight:600">Konto is open in another tab.</p>'
      + '<p>Close the other Konto tab or window, then reload this page. Your records are safe.</p></div>';
  });
} catch (e) { /* never block boot on this */ }
boot().catch((err) => {
  console.error('Konto boot failed', err);
  window.__kontoBooted = true; // watchdog stands down; we show the way out
  viewEl.innerHTML = '<div style="padding:32px 20px;text-align:center">'
    + '<p style="font-size:18px;font-weight:600">Konto could not open.</p>'
    + '<p>Your records are safe on this phone. Reload to try again.</p>'
    + '<button id="kontoBootReload" style="padding:14px 28px;font-size:16px;border-radius:12px;border:0;background:#2563eb;color:#fff">Reload Konto</button></div>';
  const btn = document.getElementById('kontoBootReload');
  if (btn) btn.addEventListener('click', async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch (e) { /* reload anyway */ }
    location.replace(location.pathname + '?fresh=' + Date.now());
  });
});

// Register the service worker (app shell only; data is IndexedDB)
try {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js');
  }
} catch (err) {
  // Never block the app on SW registration failure
}
