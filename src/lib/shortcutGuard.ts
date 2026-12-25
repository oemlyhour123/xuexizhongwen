/**
 * Centralized keyboard shortcut guard so shortcuts never fire during IME composition,
 * key-repeat holds, modifier combos, while a modal dialog is open, or inside editable /
 * interactive controls.
 */

export interface ShortcutGuardOptions {
  allowInInputs?: boolean;
  allowWhenDialogOpen?: boolean;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';
const INTERACTIVE_ACTIVATION_SELECTOR =
  'button, a[href], [role="button"], [role="tab"], summary';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce === '' || ce === 'true') return true;
  }
  if (typeof el.closest === 'function' && el.closest(EDITABLE_SELECTOR)) {
    return true;
  }
  return false;
}

function isInteractiveActivationTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
  if (tag === 'A' && typeof el.getAttribute === 'function' && el.getAttribute('href') !== null) {
    return true;
  }
  if (typeof el.getAttribute === 'function') {
    const role = el.getAttribute('role');
    if (role === 'button' || role === 'tab') return true;
  }
  if (typeof el.closest === 'function' && el.closest(INTERACTIVE_ACTIVATION_SELECTOR)) {
    return true;
  }
  return false;
}

function isActivationKey(e: KeyboardEvent): boolean {
  return e.key === ' ' || e.code === 'Space' || e.key === 'Enter';
}

export function isModalDialogOpen(): boolean {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') {
    return false;
  }
  return Boolean(
    document.querySelector('[role="dialog"][aria-modal="true"], [data-modal-open="true"]')
  );
}

export function isShortcutBlocked(
  e: KeyboardEvent,
  opts?: ShortcutGuardOptions
): boolean {
  if (!e) return true;
  if (e.defaultPrevented) return true;
  if (e.isComposing || e.keyCode === 229) return true;
  if (e.repeat) return true;
  if (e.metaKey || e.ctrlKey || e.altKey) return true;

  if (!opts?.allowWhenDialogOpen && isModalDialogOpen()) {
    return true;
  }

  if (!opts?.allowInInputs) {
    if (isEditableTarget(e.target)) return true;
    if (isActivationKey(e) && isInteractiveActivationTarget(e.target)) {
      return true;
    }
  }

  return false;
}
