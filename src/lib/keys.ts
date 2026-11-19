// Shared keyboard rule for the play/pause shortcut.

/** True when Space should toggle playback: not while typing, and not when a control (button, link, tab, option…)
 *  has focus, because Space should press that control instead. */
export function spaceTogglesPlayback(e: KeyboardEvent): boolean {
  if (e.code !== 'Space') return false;
  const el = e.target as HTMLElement | null;
  const tag = el?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return false;
  return !el?.closest('button, a[href], summary, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="option"], [role="menuitem"], [role="slider"], [role="listitem"][tabindex]');
}
