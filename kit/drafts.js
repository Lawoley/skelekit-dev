// kit/drafts.js — form draft autosave.
//
// Every data-entry form autosaves what is typed, on this device only, the
// moment it changes. Leaving the form — back button, iPhone edge-swipe,
// closing the app — loses nothing: reopening the form restores the draft
// exactly. Saving the record (or clearing the form) deletes the draft.
// Drafts never leave the device and are never part of a backup.

const PREFIX = 'sk-draft:';

function storageKey(key) {
  // Konto and ClassRegister share one origin; the path keeps their drafts apart.
  let path = '';
  try { path = (typeof location !== 'undefined' && location.pathname) || ''; } catch (_) {}
  return PREFIX + path + ':' + key;
}

export function loadDraft(key) {
  try {
    const raw = localStorage.getItem(storageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

export function saveDraft(key, data) {
  try {
    localStorage.setItem(storageKey(key), JSON.stringify({ ...data, savedAt: Date.now() }));
    return true;
  } catch (_) {
    return false;
  }
}

export function clearDraft(key) {
  try { localStorage.removeItem(storageKey(key)); } catch (_) {}
}

function timeText(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

/**
 * Wire autosave onto a form.
 *
 *   key     draft identity (one draft per form/context)
 *   collect () => plain object of the form's current state, or null to
 *           suspend autosave (e.g. while the same form edits a record)
 *   apply   (draft) => restore a saved draft into the form
 *   isEmpty (state) => true when the form holds nothing worth keeping;
 *           an empty form deletes its draft instead of saving one
 *   noteEl  optional element that reads "Draft autosaved 2:41 PM" /
 *           "Draft restored · autosaved 2:41 PM"; created and returned
 *           as .noteEl when not supplied
 *
 * Saves on every input/change/click (debounced a breath), and immediately
 * when the page hides, so an iPhone swipe or app close cannot lose typing.
 * Returns { clear, saveNow, restored, noteEl }.
 */
export function attachAutosave(root, { key, collect, apply, isEmpty, noteEl = null, skipRestore = false }) {
  const note = noteEl || (() => {
    const n = document.createElement('p');
    n.className = 'sk-muted-line sk-draft-note';
    n.setAttribute('aria-live', 'polite');
    return n;
  })();

  let restored = false;
  const existing = skipRestore ? null : loadDraft(key);
  if (existing && apply) {
    try {
      apply(existing);
      restored = true;
      note.textContent = 'Draft restored · autosaved ' + timeText(existing.savedAt || Date.now());
    } catch (_) { /* a stale draft must never break the form */ }
  }

  let timer = null;
  let cleared = false;
  const saveNow = () => {
    if (cleared) return;
    let state = null;
    try { state = collect(); } catch (_) { return; }
    if (state == null) return; // suspended
    if (isEmpty && isEmpty(state)) {
      clearDraft(key);
      note.textContent = '';
      return;
    }
    if (saveDraft(key, state)) {
      note.textContent = 'Draft autosaved ' + timeText(Date.now());
    }
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(saveNow, 250);
  };
  root.addEventListener('input', schedule);
  root.addEventListener('change', schedule);
  root.addEventListener('click', schedule);
  const onHide = () => { if (root.isConnected) saveNow(); };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onHide);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onHide);
  }

  return {
    restored,
    noteEl: note,
    saveNow,
    clear() {
      cleared = true;
      if (timer) clearTimeout(timer);
      clearDraft(key);
      note.textContent = '';
    },
    // After Clear Form: the next keystroke starts a fresh draft.
    resume() { cleared = false; },
  };
}

/**
 * Autosave for a plain form of named fields: serialises every
 * input/select/textarea by name (or data-key), restores by the same.
 * Password and file inputs are never drafted.
 */
export function attachFieldDraft(form, key, { noteEl = null } = {}) {
  const controls = () => [...form.querySelectorAll('input, select, textarea')]
    .filter((c) => c.type !== 'password' && c.type !== 'file' && c.type !== 'submit' && c.type !== 'button');
  const nameOf = (c, i) => c.dataset.key || c.name || c.id || ('field-' + i);
  const initial = {};
  controls().forEach((c, i) => {
    initial[nameOf(c, i)] = c.type === 'checkbox' || c.type === 'radio' ? c.checked : c.value;
  });
  return attachAutosave(form, {
    key,
    noteEl,
    collect: () => {
      const state = {};
      controls().forEach((c, i) => {
        state[nameOf(c, i)] = c.type === 'checkbox' || c.type === 'radio' ? c.checked : c.value;
      });
      return state;
    },
    apply: (draft) => {
      controls().forEach((c, i) => {
        const name = nameOf(c, i);
        if (!(name in draft)) return;
        if (c.type === 'checkbox' || c.type === 'radio') c.checked = !!draft[name];
        else c.value = draft[name] == null ? '' : String(draft[name]);
        c.dispatchEvent(new Event('input', { bubbles: true }));
        c.dispatchEvent(new Event('change', { bubbles: true }));
      });
    },
    isEmpty: (state) => Object.keys(initial).every((k) => state[k] === initial[k]),
  });
}
