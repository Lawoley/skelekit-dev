// kit/pagehead.js — the one page-head pattern for every view of every app.
//
// App-agnostic. A page head is as short as its content allows: the quiet back link and the
// title share one row, and the page's own controls (a period chooser, a date, a pill, a
// pair of buttons) sit in a single wrapping control row directly under it rather than
// stacking one full-width control per line. Nothing here reads a scroll position or moves one.

function node(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * The page head: [back link] [title] on one row. `backLabel` is the quiet text button's
 * words. `controls` (optional) is an element or array placed in the same head after the title.
 */
export function viewHeader(title, onBack, backLabel = '← Back', controls = null) {
  const box = node('div', 'sk-view-head');
  const row = node('div', 'sk-view-head__row');
  if (onBack) {
    const back = node('button', 'btn-text back-btn', backLabel);
    back.addEventListener('click', onBack);
    row.appendChild(back);
  }
  row.appendChild(node('h1', null, title));
  box.appendChild(row);
  const list = (Array.isArray(controls) ? controls : [controls]).filter(Boolean);
  if (list.length) box.appendChild(headRow(...list));
  return box;
}

/** One wrapping row of controls; every control keeps its whole label and takes its share of the width. */
export function headRow(...controls) {
  const row = node('div', 'sk-head-row');
  for (const c of controls) if (c) row.appendChild(c);
  return row;
}
