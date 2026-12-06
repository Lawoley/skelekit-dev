/**
 * kit/labels.js — the one rule that turns a field name into a human label.
 *
 * Forms (kit/forms.js) and reports (kit/reports.js) both import humanLabel from here, so a form label and a
 * report column heading for the same field can never differ in casing.
 */

/** Small words that stay lowercase in a Title Case label, unless they are the first word */
const LABEL_SMALL_WORDS = new Set(['of', 'and', 'the', 'for', 'to', 'in', 'on', 'at', 'by', 'with', 'from', 'per', 'a', 'an']);

/** Human label for a field name: camelCase → Title Case words, e.g. fullName → "Full Name", admissionNo → "Admission No", dateOfBirth → "Date of Birth" */
export function humanLabel(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((w, i) => (i > 0 && LABEL_SMALL_WORDS.has(w.toLowerCase())) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
