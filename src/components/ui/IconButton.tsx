import { motion, type HTMLMotionProps } from 'framer-motion';
import { spring } from '@/lib/motion';
import { Icon, type IconName } from './Icon';

interface IconButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  icon: IconName;
  label: string;
  testId: string;
  tone?: 'default' | 'danger' | 'accent';
  size?: 'sm' | 'md';
}

/** 44px circular-by-default icon action with an explicit accessible label. */
export function IconButton({ icon, label, testId, tone = 'default', size = 'md', className = '', ...rest }: IconButtonProps) {
  const tones: Record<string, string> = {
    default: 'text-muted hover:text-ink',
    danger: 'text-muted hover:text-danger',
    accent: 'text-accentink',
  };
  // Even the small variant keeps a 44x44 hit area; only the glyph shrinks.
  const dimensions = 'h-12 w-12';
  return (
    <motion.button
      type="button"
      whileTap={rest.disabled ? undefined : { scale: 0.94 }}
      transition={spring.press}
      aria-label={label}
      data-testid={testId}
      className={`flex ${dimensions} shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-40 ${tones[tone]} ${className}`}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 16 : 18} />
    </motion.button>
  );
}
