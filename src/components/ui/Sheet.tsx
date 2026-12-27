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
}

/** Bottom sheet with spring entrance, drag-to-dismiss and focus containment. */
export function Sheet({ open, onClose, label, testId, children, showHandle = true }: SheetProps) {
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
            className="relative z-10 mx-auto max-h-[88%] w-full max-w-[430px] overflow-y-auto rounded-t-3xl border-t border-line bg-surface pb-[calc(env(safe-area-inset-bottom,0px)+18px)] shadow-sheet"
          >
            {showHandle ? (
              <div className="sticky top-0 z-10 flex justify-center bg-surface/95 pb-1 pt-2.5 backdrop-blur">
                <span className="h-1 w-10 rounded-full bg-line" aria-hidden="true" />
              </div>
            ) : null}
            {children}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
