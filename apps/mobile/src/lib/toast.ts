import { createStore } from './store';

export interface ToastAction {
  label: string;
  onPress: () => void;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
  action?: ToastAction;
  duration: number;
}

export const toastStore = createStore<{ toasts: Toast[] }>({ toasts: [] });
let seq = 1;

/** How long a message stays up: an error has to be read, so it stays longer the more it says. */
export function toastDuration(text: string, kind: Toast['kind'], hasAction: boolean): number {
  if (hasAction) return 5000;
  if (kind === 'error') return Math.min(9000, Math.max(4000, text.length * 60));
  return 2200;
}

export function toast(text: string, opts: { kind?: Toast['kind']; action?: ToastAction; duration?: number } = {}) {
  const kind = opts.kind ?? 'info';
  const t: Toast = { id: seq++, text, kind, action: opts.action, duration: opts.duration ?? toastDuration(text, kind, !!opts.action) };
  toastStore.set((s) => ({ toasts: [...s.toasts.slice(-2), t] }));
  setTimeout(() => dismissToast(t.id), t.duration);
  return t.id;
}

export function dismissToast(id: number) {
  toastStore.set((s) => (s.toasts.some((t) => t.id === id) ? { toasts: s.toasts.filter((t) => t.id !== id) } : s));
}
