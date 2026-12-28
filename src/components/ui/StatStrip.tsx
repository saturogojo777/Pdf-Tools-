import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export interface StatCell {
  label: string;
  value: ReactNode;
  icon: IconName;
  tone?: 'default' | 'success';
  testId: string;
}

interface StatStripProps {
  items: StatCell[];
  testId?: string;
}

/**
 * The trust strip from the approved Home design: one raised surface split by
 * hairlines, icon + label + tabular value per cell. Values are always real
 * numbers from the library / engine state — never placeholder copy.
 */
export function StatStrip({ items, testId }: StatStripProps) {
  return (
    <div
      className="flex divide-x divide-line rounded-2xl border border-line bg-surface shadow-card"
      data-testid={testId}
    >
      {items.map((item) => (
        <div key={item.label} className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2.5">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
              item.tone === 'success'
                ? 'border-success/25 bg-success-soft text-success'
                : 'border-line bg-card text-muted'
            }`}
            aria-hidden="true"
          >
            <Icon name={item.icon} size={15} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[9.5px] font-semibold uppercase tracking-[0.07em] text-muted">
              {item.label}
            </span>
            <span
              className={`tnum block truncate text-[14px] font-semibold leading-5 ${
                item.tone === 'success' ? 'text-success' : 'text-ink'
              }`}
              data-testid={item.testId}
            >
              {item.value}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
