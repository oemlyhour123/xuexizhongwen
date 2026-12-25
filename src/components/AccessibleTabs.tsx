import type React from 'react';

/**
 * Roving tabindex keyboard handler for WAI-ARIA horizontal tablists.
 * Supports ArrowLeft, ArrowRight, Home, and End, and shifts focus to the
 * newly selected tab button within the same [role="tablist"].
 */
export function handleRovingTabKeyDown(
  e: React.KeyboardEvent,
  ids: readonly string[],
  activeId: string,
  onSelect: (id: string) => void
): void {
  if (ids.length === 0) return;
  const currentIdx = Math.max(0, ids.indexOf(activeId));
  let nextIdx = -1;

  if (e.key === 'ArrowRight') {
    nextIdx = (currentIdx + 1) % ids.length;
  } else if (e.key === 'ArrowLeft') {
    nextIdx = (currentIdx - 1 + ids.length) % ids.length;
  } else if (e.key === 'Home') {
    nextIdx = 0;
  } else if (e.key === 'End') {
    nextIdx = ids.length - 1;
  }

  if (nextIdx < 0) return;
  e.preventDefault();

  const nextId = ids[nextIdx];
  onSelect(nextId);

  const currentTarget = e.currentTarget as HTMLElement | null;
  const tablist = currentTarget?.closest?.('[role="tablist"]');
  if (!tablist) return;

  const tabs = Array.from(
    tablist.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])')
  );
  const byDataId = tabs.find((el) => el.dataset.tabId === nextId);
  const targetEl = byDataId ?? tabs[nextIdx];
  targetEl?.focus();
}
