import { useEffect } from 'react';

const isEditable = (el: Element | null): boolean => {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
};

export interface HotkeyOptions {
  /** fire even when an input is focused */
  inInputs?: boolean;
  enabled?: boolean;
}

/**
 * Register a single-key shortcut (case-insensitive, no modifiers unless the key string has them, e.g. "mod+k").
 * Ignored while typing in inputs unless `inInputs` is set. Returns nothing; cleanup on unmount.
 */
export function useHotkey(key: string, handler: (e: KeyboardEvent) => void, opts: HotkeyOptions = {}) {
  const { inInputs = false, enabled = true } = opts;
  useEffect(() => {
    if (!enabled) return;
    const parts = key.toLowerCase().split('+');
    const want = parts[parts.length - 1];
    const mod = parts.includes('mod');
    const shift = parts.includes('shift');
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (!inInputs && isEditable(document.activeElement)) return;
      if (mod !== (e.metaKey || e.ctrlKey)) return;
      if (!mod && (e.metaKey || e.ctrlKey || e.altKey)) return;
      if (shift !== e.shiftKey && want.length === 1 && !/[A-Z]/.test(want)) return;
      const k = e.key.toLowerCase();
      if (k !== want && !(want === 'esc' && k === 'escape')) return;
      handler(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, handler, inInputs, enabled]);
}

export { isEditable };
