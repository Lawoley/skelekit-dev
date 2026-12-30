// kit/nav.js — browser-history integration for the shell's router.
//
// Back follows the LOGICAL HIERARCHY, not the visit history. Each view has
// a parent (Add Entries opened from a customer goes back to that customer;
// Reports goes back Home). The iPhone edge-swipe, the browser back button
// and the in-app back buttons all land on that parent — never on whatever
// page happened to be visited before, however many forward steps were
// taken to get here. History entries exist only so the swipe gesture has
// somewhere to land; their contents do not decide where back goes.
//
// Forms autosave their drafts (kit/drafts.js), so back never asks
// "Discard unsaved changes?" — a confirm() fired mid-gesture is what made
// swipe-back feel broken on iPhone, and the typing is safe in the draft.

export const DISCARD_MESSAGE = 'Discard unsaved changes?';

const dirtyChecks = new Set();

export function registerDirtyCheck(fn) {
  dirtyChecks.add(fn);
  return () => { dirtyChecks.delete(fn); };
}

export function anyDirtyForm() {
  for (const fn of dirtyChecks) {
    try { if (fn()) return true; } catch (_) {}
  }
  return false;
}

// Drafts autosave, so leaving a form discards nothing. Kept for callers
// that still ask; it always allows the move.
export function confirmDiscard() {
  return true;
}

/** Every opened view starts at the top; nothing carries a scroll
 *  position from the view before. Instant, never smooth: the shell's
 *  smooth scroll-behavior would glide through the middle of the new
 *  page. Manual restoration stops iOS putting the old position back
 *  after a swipe. */
export function scrollToTop() {
  try {
    if (typeof window === 'undefined' || !window.scrollTo) return;
    if (window.history) window.history.scrollRestoration = 'manual';
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (window.requestAnimationFrame) {
      window.requestAnimationFrame(() => {
        if (window.scrollY !== 0) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      });
    }
  } catch (_) {}
}
const toTop = scrollToTop;

/**
 * createNav({ render, parentOf })
 *   render(view, params) draws a view.
 *   parentOf(view, params) => { view, params } | null — the logical
 *   parent back should land on; null at the root. Without parentOf, back
 *   falls back to the previously visited view.
 */
export function createNav({ render: renderView, parentOf = null }) {
  const render = (view, params) => {
    toTop();
    const r = renderView(view, params);
    if (r && typeof r.then === 'function') return r.then((v) => { toTop(); return v; });
    toTop();
    return r;
  };

  let currentEntry = null;   // { view, params } on screen now
  let depth = 0;             // history depth token mirrored in state { sk }
  let visited = [];          // fallback stack when no parentOf is supplied
  let forwardEntry = null;   // where a forward swipe returns to
  let overlayCloser = null;  // edit forms opened over a view

  const same = (a, b) =>
    !!a && !!b && a.view === b.view &&
    JSON.stringify(a.params || {}) === JSON.stringify(b.params || {});

  const hist = (fn) => {
    try { fn(window.history); } catch (_) {}
  };

  function show(entry) {
    currentEntry = entry;
    render(entry.view, entry.params);
  }

  function start(view, params = {}) {
    overlayCloser = null;
    depth = 0;
    visited = [{ view, params }];
    forwardEntry = null;
    hist((h) => h.replaceState({ sk: 0 }, ''));
    show({ view, params });
  }

  // A forward move: a new history entry so swipe-back has somewhere to
  // land. No shortcut when the target was visited before — where back
  // goes is the parent's business, not the stack's.
  function go(view, params = {}) {
    const target = { view, params };
    forwardEntry = null;
    // A forward move leaves any overlay screen behind: its closer must
    // not hijack the next swipe on the new view.
    overlayCloser = null;
    if (same(target, currentEntry)) {
      hist((h) => h.replaceState({ sk: depth }, ''));
      show(target);
      return;
    }
    visited.push(target);
    depth++;
    hist((h) => h.pushState({ sk: depth }, ''));
    show(target);
  }

  // An in-app back (or a save landing): replace the current history entry
  // with the target, so the next swipe continues up the hierarchy from
  // there instead of returning to the form just left.
  function backTo(view, params = {}) {
    const target = { view, params };
    forwardEntry = null;
    overlayCloser = null;
    visited = visited.filter((e) => !same(e, target));
    visited.push(target);
    hist((h) => h.replaceState({ sk: depth }, ''));
    show(target);
    return true;
  }

  function setOverlayCloser(fn) {
    overlayCloser = fn || null;
  }

  function logicalParent() {
    if (!currentEntry) return null;
    if (parentOf) {
      try {
        const p = parentOf(currentEntry.view, currentEntry.params || {});
        if (p && p.view) return { view: p.view, params: p.params || {} };
        return null;
      } catch (_) { return null; }
    }
    for (let i = visited.length - 2; i >= 0; i--) {
      if (!same(visited[i], currentEntry)) return visited[i];
    }
    return null;
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('popstate', (e) => {
      const sk = (e && e.state && typeof e.state.sk === 'number') ? e.state.sk : null;
      if (sk === null || sk === depth) return;

      if (sk > depth) {
        depth = sk;
        if (forwardEntry) {
          const target = forwardEntry;
          forwardEntry = null;
          show(target);
        }
        return;
      }

      depth = sk;
      if (overlayCloser) {
        // An edit form sits over this view: back closes it and stays.
        // Re-arm one history entry so the next swipe can leave the view.
        const close = overlayCloser;
        overlayCloser = null;
        depth++;
        hist((h) => h.pushState({ sk: depth }, ''));
        close();
        toTop();
        return;
      }
      const parent = logicalParent();
      if (!parent) {
        if (currentEntry) show(currentEntry);
        return;
      }
      forwardEntry = currentEntry;
      visited = visited.filter((en) => !same(en, parent));
      visited.push(parent);
      hist((h) => h.replaceState({ sk: depth }, ''));
      show(parent);
    });
  }

  return { start, go, backTo, current: () => currentEntry, setOverlayCloser };
}
