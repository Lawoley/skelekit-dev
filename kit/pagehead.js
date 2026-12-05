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

/**
 * The section switch: the one control for a page that holds two sections. Both section
 * names show at once as two equal halves of one control, the current one marked
 * (aria-current, tint and a bar), so one tap on the other switches. It is a page control
 * and does not print. The caller supplies the two sections and, for each, the pane element
 * that holds it; the switch shows the current pane, hides the other (both stay built, so
 * a section's search, sort and shown count survive a switch) and returns the page to its
 * top so the section shown starts at its own top. Nothing here reads a scroll position.
 *
 * @param {Array<{key:string,label:string}>} options.sections  exactly the page's sections, in order
 * @param {string}   [options.current]  key shown first (default: the first section)
 * @param {object}   [options.panes]    { key: element } — shown or hidden by the switch
 * @param {function} [options.onChange] called with the new key after the panes change
 * @param {string}   [options.ariaLabel]
 */
export function createSectionSwitch({ sections, current, panes = {}, onChange = null, ariaLabel = 'Section' }) {
  const root = node('div', 'sk-section-switch sk-no-print');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', ariaLabel);
  const buttons = new Map();
  let value = current !== undefined ? current : sections[0].key;
  function paint() {
    for (const [key, b] of buttons) {
      const on = key === value;
      b.classList.toggle('sk-section-switch__option--current', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
    for (const [key, pane] of Object.entries(panes)) {
      if (!pane) continue;
      pane.classList.add('sk-section-pane');
      pane.hidden = key !== value;
    }
  }
  for (const s of sections) {
    const b = node('button', 'sk-section-switch__option', s.label);
    b.type = 'button';
    b.dataset.section = s.key;
    b.addEventListener('click', () => {
      if (s.key === value) return;
      value = s.key;
      paint();
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, 0);
      if (onChange) onChange(value);
    });
    buttons.set(s.key, b);
    root.appendChild(b);
  }
  root.current = () => value;
  paint();
  return root;
}
