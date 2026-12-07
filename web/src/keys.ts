// Window-wide keyboard shortcuts must not steal keys from whatever has the focus.

/** The bits of a DOM element this module looks at (plain objects in tests). */
interface TargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

/** Elements that use Enter and the arrow keys themselves: form fields, buttons, links. */
const OWN_KEYS = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]);

/** True when the focused element types text (fields, editable regions). */
export function isTextField(target: EventTarget | TargetLike | null): boolean {
  const el = target as TargetLike | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

/**
 * True when a window-level shortcut should leave this key alone: another handler already took it
 * (`defaultPrevented`), or the focused element handles Enter and the arrows itself.
 */
export function keyBelongsElsewhere(e: { defaultPrevented: boolean; target: EventTarget | TargetLike | null }): boolean {
  if (e.defaultPrevented) return true;
  const el = e.target as TargetLike | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.isContentEditable === true || OWN_KEYS.has(el.tagName);
}
