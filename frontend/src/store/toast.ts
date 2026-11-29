import { create } from 'zustand';
import { translate } from '../i18n';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  action?: ToastAction;
  durationMs?: number;
}

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
  durationMs?: number;
}

interface ToastState {
  toasts: ToastItem[];
  push: (kind: ToastKind, message: string, opts?: ToastOptions) => void;
  success: (message: string, opts?: ToastOptions) => void;
  error: (message: string, opts?: ToastOptions) => void;
  info: (message: string, opts?: ToastOptions) => void;
  warning: (message: string, opts?: ToastOptions) => void;
  undo: (message: string, onUndo: () => void, opts?: Omit<ToastOptions, 'action'>) => void;
  pause: (id: number) => void;
  resume: (id: number) => void;
  dismiss: (id: number) => void;
}

interface ToastTimer {
  timeoutId: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  remainingMs: number;
}

let nextId = 1;
const DEFAULT_DURATION_MS = 4200;
const UNDO_DURATION_MS = 5000;
const timers = new Map<number, ToastTimer>();

function clearTimer(id: number) {
  const timer = timers.get(id);
  if (timer?.timeoutId !== null && timer?.timeoutId !== undefined) clearTimeout(timer.timeoutId);
  timers.delete(id);
}

export const useToastStore = create<ToastState>((set) => {
  const remove = (id: number) => {
    clearTimer(id);
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  };

  const schedule = (id: number, durationMs: number) => {
    if (durationMs <= 0) return;
    const timer: ToastTimer = { timeoutId: null, startedAt: Date.now(), remainingMs: durationMs };
    timer.timeoutId = setTimeout(() => remove(id), durationMs);
    timers.set(id, timer);
  };

  return {
    toasts: [],
    push: (kind, message, opts) => {
      const id = nextId++;
      const durationMs = opts?.durationMs ?? DEFAULT_DURATION_MS;
      set((state) => ({ toasts: [...state.toasts.slice(-3), { id, kind, message, action: opts?.action, durationMs }] }));
      schedule(id, durationMs);
    },
    success: (message, opts) => useToastStore.getState().push('success', message, opts),
    error: (message, opts) => useToastStore.getState().push('error', message, opts),
    info: (message, opts) => useToastStore.getState().push('info', message, opts),
    warning: (message, opts) => useToastStore.getState().push('warning', message, opts),
    undo: (message, onUndo, opts) => useToastStore.getState().push('info', message, {
      ...opts,
      durationMs: opts?.durationMs ?? UNDO_DURATION_MS,
      action: { label: translate('تراجع'), onClick: onUndo },
    }),
    pause: (id) => {
      const timer = timers.get(id);
      if (!timer || timer.timeoutId === null) return;
      clearTimeout(timer.timeoutId);
      timer.remainingMs = Math.max(0, timer.remainingMs - (Date.now() - timer.startedAt));
      timer.timeoutId = null;
    },
    resume: (id) => {
      const timer = timers.get(id);
      if (!timer || timer.timeoutId !== null) return;
      if (timer.remainingMs <= 0) { remove(id); return; }
      timer.startedAt = Date.now();
      timer.timeoutId = setTimeout(() => remove(id), timer.remainingMs);
    },
    dismiss: remove,
  };
});

// Helpers للاستخدام خارج React (api / errorHandler)
export const toast = {
  success: (message: string, opts?: ToastOptions) => useToastStore.getState().push('success', message, opts),
  error: (message: string, opts?: ToastOptions) => useToastStore.getState().push('error', message, opts),
  info: (message: string, opts?: ToastOptions) => useToastStore.getState().push('info', message, opts),
  warning: (message: string, opts?: ToastOptions) => useToastStore.getState().push('warning', message, opts),
  undo: (message: string, onUndo: () => void, opts?: Omit<ToastOptions, 'action'>) => useToastStore.getState().undo(message, onUndo, opts),
};
