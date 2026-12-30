import { motion } from 'framer-motion';
import { spring } from '@/lib/motion';
import type { ToolDefinition } from '@/tools/registry';
import { Icon } from './Icon';

interface ToolCardProps {
  tool: ToolDefinition;
  onPress: () => void;
  layout?: 'grid' | 'row';
}

export function ToolCard({ tool, onPress, layout = 'row' }: ToolCardProps) {
  const testId = `tool-card-${tool.id}`;

  if (layout === 'grid') {
    return (
      <motion.button
        type="button"
        onClick={onPress}
        whileTap={{ scale: 0.97 }}
        transition={spring.press}
        data-testid={testId}
        aria-label={`Open ${tool.title}. ${tool.description}`}
        className="group relative flex min-h-[112px] w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-line bg-surface p-3.5 text-left shadow-card"
      >
        <span
          className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${tool.gradient} text-white shadow-sm`}
          aria-hidden="true"
        >
          <Icon name={tool.icon} size={17} strokeWidth={2} />
        </span>
        <span className="mt-3 block min-w-0">
          <span className="block min-w-0 truncate text-[14.5px] font-semibold leading-[19px] tracking-[-0.012em] text-ink">
            {tool.short}
          </span>
          <span className="mt-1 block truncate text-[11.5px] leading-[15px] text-muted">
            {tool.description}
          </span>
        </span>
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={onPress}
      whileTap={{ scale: 0.98 }}
      transition={spring.press}
      data-testid={testId}
      aria-label={`Open ${tool.title}. ${tool.description}`}
      className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left shadow-card"
    >
      <span
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${tool.gradient} text-white`}
        aria-hidden="true"
      >
        <Icon name={tool.icon} size={19} strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[14.5px] font-semibold leading-5 tracking-[-0.011em] text-ink">
            {tool.title}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-meta leading-[16px] text-muted">{tool.description}</span>
      </span>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted" aria-hidden="true">
        <Icon name="chevron-right" size={14} />
      </span>
    </motion.button>
  );
}
