/**
 * kit/slimbar.js — the hero bar's collapsing state.
 *
 * App-agnostic. ONE bar transforms. The hero (`.app-header`) is sticky with
 * a negative top offset of its own height minus the slim height, so as the
 * page scrolls its visible height shrinks continuously from the full hero
 * to the 56px slim bar, curved bottom edge rising with it, then pins. The
 * slim row lives inside the same header, along its bottom edge, and
 * crossfades in as the greeting and headline fade and shrink away; there
 * is no second bar stacked underneath, no stagnant under-bar cancelling
 * the curve, and no pop-in (owner direction, 7 Dec 2026). Scrolling back
 * up expands the same bar to the full hero.
 *
 * The geometry is native sticky, so the collapse itself needs no script.
 * A passive scroll listener, throttled by requestAnimationFrame, writes
 * only the --collapse progress (0..1) that drives the crossfade; it never
 * writes height, margin or transform on the header, so it cannot fight
 * iOS Safari's scrolling or cause layout thrash. Content is copied in
 * only when it changes (identity edited, headline set, online state).
 *
 * Layout (kit/shell.css): one row at every width, scale the only change: the name at the
 * left, the bordered figure blocks side by side, then the dot and the profile picture.
 * The bar mirrors four things from the hero: the identity line, the headline
 * figure(s), the online dot and the profile disc. Every figure is a block of its
 * own: the figure on the top line and its name set small directly beneath it. It is a visual duplicate, so
 * it is hidden from assistive technology and its disc is out of the tab order;
 * the hero's own controls remain the accessible ones.
 */

const BOUND = new WeakMap();

/** Fractions of the stylesheet size for the name, largest first. The name never goes below 0.8; a word longer than the bar can hold then breaks inside itself. */
const NAME_STEPS = [1, 0.95, 0.9, 0.85, 0.8];

/**
 * Make the name fit its share of the bar: no word cut, no line clipped. Steps the
 * type down through NAME_STEPS only as far as needed. Runs when content or width
 * changes, never on scroll. No layout engine (or a hidden bar): nothing to fit.
 */
export function fitSlimName() {
  const p = BOUND.get(document.querySelector('.app-header'));
  if (!p) return;
  const n = p.name;
  n.style.removeProperty('font-size');
  n.style.removeProperty('overflow-wrap');
  if (!n.isConnected || n.getClientRects().length === 0) return;
  const clips = () => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2; // scrollHeight rounds up; a real cut is a whole line
  if (!clips()) return;
  const base = parseFloat(getComputedStyle(n).fontSize);
  for (let i = 1; i < NAME_STEPS.length; i++) {
    n.style.fontSize = (base * NAME_STEPS[i]).toFixed(2) + 'px';
    if (!clips()) return;
  }
  // Still too wide at the smallest step: a single very long word. Let it break
  // inside the word so every letter stays visible instead of being cut off.
  n.style.overflowWrap = 'anywhere';
}

let fitQueued = false;
function scheduleFit() {
  if (fitQueued || typeof document === 'undefined') return;
  fitQueued = true;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16);
  raf(() => { fitQueued = false; try { fitSlimName(); } catch (e) { /* no layout engine */ } });
}

const SLIM_H = 56;

/**
 * Drive the crossfade. --hero-h is the header's own height (kept current
 * by a ResizeObserver, so headline changes re-measure); the stylesheet
 * pins the header at top: slim minus hero height. Progress is the share
 * of that travel scrolled. Writes are one custom property, only when it
 * moves, inside a rAF from a passive listener.
 */
function watchCollapse(header) {
  let heroH = 0;
  let last = -1;
  let queued = false;
  const measure = () => {
    const h = header.offsetHeight;
    if (h > SLIM_H && Math.abs(h - heroH) > 0.5) {
      heroH = h;
      header.style.setProperty('--hero-h', h + 'px');
    }
  };
  const apply = () => {
    queued = false;
    measure();
    const range = Math.max(1, heroH - SLIM_H);
    const y = typeof window !== 'undefined' ? (window.scrollY || 0) : 0;
    const p = Math.min(1, Math.max(0, y / range));
    if (Math.abs(p - last) < 0.001) return;
    last = p;
    header.style.setProperty('--collapse', p.toFixed(4));
    header.classList.toggle('is-collapsing', p > 0.001 && p < 0.999);
    header.classList.toggle('is-collapsed', p >= 0.999);
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16);
    raf(apply);
  };
  measure();
  apply();
  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(queue).observe(header);
}

function mk(tag, cls) {
  const n = document.createElement(tag);
  n.className = cls;
  return n;
}

/** Create (once) and return the slim bar parts. Null when there is no hero. */
export function ensureSlimBar() {
  const header = document.querySelector('.app-header');
  if (!header) return null;
  if (BOUND.has(header)) return BOUND.get(header);

  const bar = mk('div', 'app-slimbar');
  bar.setAttribute('aria-hidden', 'true');
  const name = mk('span', 'app-slimbar__name');
  const figures = mk('span', 'app-slimbar__figures');
  const dot = mk('span', 'offline-indicator app-slimbar__dot is-online');
  bar.append(name, figures, dot);
  header.appendChild(bar); // inside the one bar, along its bottom edge
  if (typeof window !== 'undefined') window.addEventListener('resize', scheduleFit);
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFit);

  // The dot follows the hero's indicator. A class change is a content change
  // (online/offline), not a scroll event.
  const src = header.querySelector('.offline-indicator');
  const sync = () => {
    if (!src) return;
    dot.className = src.className.replace(/\boffline-indicator\b/, '').trim();
    dot.classList.add('offline-indicator', 'app-slimbar__dot');
    dot.textContent = '';
  };
  sync();
  if (src && typeof MutationObserver !== 'undefined') {
    new MutationObserver(sync).observe(src, { attributes: true, attributeFilter: ['class'] });
  }

  const parts = { header, bar, name, figures, dot };
  BOUND.set(header, parts);
  watchCollapse(header);
  return parts;
}

/** Set the slim bar's identity line. */
export function setSlimName(text) {
  const p = ensureSlimBar();
  if (p) { p.name.textContent = text || ''; scheduleFit(); }
}

/**
 * Set the slim bar's figures. `blocks` is an array of { label, value }: value is
 * a string or a DOM node (copied), label is the figure's name. Each becomes one
 * block (figure over name). An empty array, or none, clears the bar's figures.
 */
export function setSlimFigures(blocks) {
  const p = ensureSlimBar();
  if (!p) return;
  p.figures.textContent = '';
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || b.value === undefined || b.value === null || String(b.value) === '') continue;
    const block = mk('span', 'app-slimbar__figure');
    const v = mk('span', 'app-slimbar__value');
    if (b.value.nodeType === 1) v.appendChild(b.value.cloneNode(true));
    else v.textContent = String(b.value);
    block.appendChild(v);
    if (b.label) {
      const l = mk('span', 'app-slimbar__label');
      l.textContent = String(b.label);
      block.appendChild(l);
    }
    p.figures.appendChild(block);
  }
  scheduleFit();
}
