import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, type ReactNode } from 'react';
import { overlayVariants, sheetVariants } from '@/lib/motion';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  label: string;
  testId: string;
  children: ReactNode;
  /** Hides the drag handle for full result sheets where content scrolls. */
  showHandle?: boolean;
  /** Pinned action row below the scrollable content (stays on screen). */
  footer?: ReactNode;
}

/** Bottom sheet with spring entrance, drag-to-dismiss and focus containment. */
export function Sheet({ open, onClose, label, testId, children, showHandle = true, footer }: SheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-40 flex flex-col justify-end" data-testid={`${testId}-root`}>
          <motion.button
            type="button"
            aria-label="Close sheet"
            data-testid={`${testId}-scrim`}
            variants={overlayVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={onClose}
            className="absolute inset-0 bg-[var(--pf-overlay)] backdrop-blur-[2px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            data-testid={testId}
            variants={sheetVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 620) onClose();
            }}
            className="relative z-10 mx-auto flex max-h-[88%] w-full max-w-[430px] flex-col overflow-hidden rounded-t-3xl border-t border-line bg-surface shadow-sheet"
          >
            {showHandle ? (
              <div className="sticky top-0 z-10 flex justify-center bg-surface/95 pb-1 pt-2.5 backdrop-blur">
                <span className="h-1 w-10 rounded-full bg-line" aria-hidden="true" />
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
            {footer ? (
              <div className="shrink-0 border-t border-line bg-surface px-5 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] pt-2.5">
                {footer}
              </div>
            ) : (
              <div className="shrink-0 pb-[calc(env(safe-area-inset-bottom,0px)+18px)]" />
            )}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
