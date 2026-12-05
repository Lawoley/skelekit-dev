/**
 * kit/listcap.js — the one display cap for every list of names.
 *
 * A list of names shows 50 records at a time. A "Showing X of Y" line and a
 * "Show More" button (the same `sk-list-count` and `sk-list-more` elements the
 * kit's list component uses) add the next 50 per tap, until the full list is
 * shown. The cap is a display cap only:
 *
 *   - search, sort and filters run over the FULL list first; the caller hands
 *     the finished result to `apply`, which slices it for display;
 *   - changing the search or the sort calls `reset`, which returns the count
 *     to 50;
 *   - counts and totals are the caller's own figures over the full list and
 *     are never taken from what `apply` returns;
 *   - with `keepPrintWhole`, a print (the browser's beforeprint event, or the
 *     print media query matching) repaints the full list and restores the cap
 *     afterwards, so a printed document is never cut short.
 *
 * Nothing here is app-specific: the footer element, the repaint callback and
 * any extra class names arrive as arguments.
 *
 * Usage:
 *   const cap = createListCap({ footer, repaint: paint });
 *   const visible = cap.apply(fullResults);   // inside paint()
 *   searchInput.addEventListener('input', () => { cap.reset(); paint(); });
 */

export const LIST_PAGE_SIZE = 50;

export function createListCap({
  footer, repaint, size = LIST_PAGE_SIZE, keepPrintWhole = false,
  countClass = '', moreClass = '',
} = {}) {
  let shown = size;
  let printing = false;

  function paintFooter(total, visible) {
    if (!footer) return;
    footer.innerHTML = '';
    if (total <= visible) return;
    const count = document.createElement('p');
    count.className = ('sk-list-count ' + countClass).trim();
    count.textContent = `Showing ${visible} of ${total}`;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = ('btn sk-list-more ' + moreClass).trim();
    more.textContent = 'Show More';
    more.addEventListener('click', () => { shown += size; repaint(); });
    footer.appendChild(count);
    footer.appendChild(more);
  }

  if (keepPrintWhole && typeof window !== 'undefined') {
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    const detach = () => {
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', onAfter);
      if (mq) { if (mq.removeEventListener) mq.removeEventListener('change', onMedia); else if (mq.removeListener) mq.removeListener(onMedia); }
    };
    // A list that has left the page (its view was replaced) stops listening.
    const live = () => { if (footer && !footer.isConnected) { detach(); return false; } return true; };
    const enter = () => { if (live() && !printing) { printing = true; repaint(); } };
    const leave = () => { if (live() && printing) { printing = false; repaint(); } };
    function onBefore() { enter(); }
    function onAfter() { leave(); }
    function onMedia(e) { if (e.matches) enter(); else leave(); }
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', onAfter);
    if (mq) { if (mq.addEventListener) mq.addEventListener('change', onMedia); else if (mq.addListener) mq.addListener(onMedia); }
  }

  return {
    /** The full result in, the displayed slice out; paints the footer. */
    apply(rows) {
      const visible = printing ? rows.length : Math.min(shown, rows.length);
      paintFooter(rows.length, visible);
      return rows.slice(0, visible);
    },
    /** Search or sort changed: back to the first 50. */
    reset() { shown = size; },
    /** How many the cap currently allows (for tests and callers that need it). */
    get limit() { return shown; },
  };
}
