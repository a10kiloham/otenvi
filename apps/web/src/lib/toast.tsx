import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export interface Toast {
  id: number;
  kind: 'info' | 'ok' | 'error' | 'warn';
  message: string;
  action?: { label: string; onClick: () => void | Promise<void> };
  timeout?: number;
}
interface ToastCtx {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id'>) => number;
  dismiss: (id: number) => void;
}
const Ctx = createContext<ToastCtx | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = seq.current++;
    setToasts((ts) => [...ts.slice(-4), { ...t, id }]);
    const ms = t.timeout ?? (t.kind === 'error' ? 8000 : t.action ? 7000 : 3500);
    if (ms > 0) setTimeout(() => dismiss(id), ms);
    return id;
  }, [dismiss]);
  const value = useMemo(() => ({ toasts, push, dismiss }), [toasts, push, dismiss]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('ToastProvider missing');
  const { push } = ctx;
  return useMemo(() => ({
    push,
    info: (message: string, action?: Toast['action']) => push({ kind: 'info', message, action }),
    ok: (message: string, action?: Toast['action']) => push({ kind: 'ok', message, action }),
    warn: (message: string, action?: Toast['action']) => push({ kind: 'warn', message, action }),
    error: (e: unknown, prefix?: string) => push({ kind: 'error', message: `${prefix ? prefix + ': ' : ''}${e instanceof Error ? e.message : String(e)}` }),
  }), [push]);
}

export function useToastState() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('ToastProvider missing');
  return ctx;
}
