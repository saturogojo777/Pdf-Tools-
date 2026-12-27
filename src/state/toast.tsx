import { AnimatePresence, motion } from 'framer-motion';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { spring } from '@/lib/motion';

export type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  push: (toast: { title: string; message?: string; tone?: ToastTone }) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
const MAX_TOASTS = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    ({ title, message, tone = 'info' }: { title: string; message?: string; tone?: ToastTone }) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((current) => [...current.slice(-(MAX_TOASTS - 1)), { id, title, message, tone }]);
      const timer = setTimeout(() => dismiss(id), tone === 'error' ? 6000 : 3800);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+92px)] z-50 mx-auto flex max-w-[430px] flex-col items-center gap-2 px-4"
        aria-live="polite"
        role="status"
        data-testid="toast-region"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => (
            <motion.button
              key={toast.id}
              type="button"
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              transition={spring.sheet}
              onClick={() => dismiss(toast.id)}
              className="pointer-events-auto w-full max-w-[360px] rounded-2xl border border-line bg-card/95 px-4 py-3 text-left shadow-lift backdrop-blur-xl"
              data-testid={`toast-${toast.tone}`}
              aria-label={`${toast.title}. Dismiss notification`}
            >
              <div className="flex items-start gap-2.5">
                <span
                  className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                    toast.tone === 'success' ? 'bg-success' : toast.tone === 'error' ? 'bg-danger' : 'bg-accent'
                  }`}
                />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-[18px] text-ink">{toast.title}</span>
                  {toast.message ? (
                    <span className="mt-0.5 block text-meta leading-[16px] text-muted">{toast.message}</span>
                  ) : null}
                </span>
              </div>
            </motion.button>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
