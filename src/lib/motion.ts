import type { Transition, Variants } from 'framer-motion';

/** One spring language for the whole app. */
export const spring = {
  press: { type: 'spring', stiffness: 500, damping: 30, duration: 0.12 },
  lift: { type: 'spring', stiffness: 420, damping: 34 },
  sheet: { type: 'spring', stiffness: 360, damping: 34 },
  layout: { type: 'spring', stiffness: 480, damping: 38 },
} satisfies Record<string, Transition>;

export const pressable = {
  whileTap: { scale: 0.97 },
  transition: spring.press,
};

/** 260ms cubic-bezier(0.22, 1, 0.36, 1) — the app's screen transition. */
export const EASE_STUDIO = [0.22, 1, 0.36, 1] as const;

export const screenVariants: Variants = {
  initial: { opacity: 0, x: 22 },
  animate: { opacity: 1, x: 0, transition: { duration: 0.26, ease: EASE_STUDIO } },
  exit: { opacity: 0, x: -10, transition: { duration: 0.12, ease: 'easeIn' } },
};

export const listContainer: Variants = {
  initial: {},
  animate: { transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
};

export const listItem: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_STUDIO } },
};

export const sheetVariants: Variants = {
  initial: { y: '100%', opacity: 0.6 },
  animate: { y: 0, opacity: 1, transition: spring.sheet },
  exit: { y: '100%', opacity: 0.4, transition: { duration: 0.22, ease: 'easeIn' } },
};

export const overlayVariants: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.2 } },
  exit: { opacity: 0, transition: { duration: 0.16 } },
};

export const checkVariants: Variants = {
  initial: { scale: 0.6, opacity: 0 },
  animate: { scale: 1, opacity: 1, transition: { type: 'spring', stiffness: 420, damping: 22, delay: 0.05 } },
};

/** Content that swaps in place (pages, search results, filter changes). */
export const contentSwap: Variants = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_STUDIO } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.14, ease: 'easeIn' } },
};
