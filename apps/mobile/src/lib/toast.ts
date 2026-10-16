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

export function toast(text: string, opts: { kind?: Toast['kind']; action?: ToastAction; duration?: number } = {}) {
  const t: Toast = { id: seq++, text, kind: opts.kind ?? 'info', action: opts.action, duration: opts.duration ?? (opts.action ? 5000 : 2200) };
  toastStore.set((s) => ({ toasts: [...s.toasts.slice(-2), t] }));
  setTimeout(() => dismissToast(t.id), t.duration);
  return t.id;
}

export function dismissToast(id: number) {
  toastStore.set((s) => (s.toasts.some((t) => t.id === id) ? { toasts: s.toasts.filter((t) => t.id !== id) } : s));
}
