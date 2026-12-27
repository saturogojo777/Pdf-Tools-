import { Reorder, useDragControls } from 'framer-motion';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface ReorderListProps<T> {
  items: T[];
  onReorder: (items: T[]) => void;
  keyOf: (item: T) => string;
  renderItem: (item: T, index: number, handle: ReactNode) => ReactNode;
  testId: string;
  className?: string;
}

/**
 * Vertical drag-to-reorder with an explicit 44px grip handle. Using a handle keeps
 * taps on row buttons reliable on touch screens while preserving spring lift.
 */
export function ReorderList<T>({ items, onReorder, keyOf, renderItem, testId, className = 'space-y-2' }: ReorderListProps<T>) {
  return (
    <Reorder.Group axis="y" values={items} onReorder={onReorder} className={className} data-testid={testId}>
      {items.map((item, index) => (
        <ReorderRow key={keyOf(item)} item={item} index={index} renderItem={renderItem} />
      ))}
    </Reorder.Group>
  );
}

function ReorderRow<T>({
  item,
  index,
  renderItem,
}: {
  item: T;
  index: number;
  renderItem: (item: T, index: number, handle: ReactNode) => ReactNode;
}) {
  const controls = useDragControls();
  const handle = (
    <button
      type="button"
      aria-label={`Reorder item ${index + 1}. Drag or use the arrow buttons.`}
      data-testid={`reorder-handle-${index}`}
      onPointerDown={(event) => controls.start(event)}
      className="flex h-11 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted/70 hover:text-ink active:cursor-grabbing"
      style={{ touchAction: 'none' }}
    >
      <Icon name="grip" size={16} />
    </button>
  );

  return (
    <Reorder.Item
      value={item}
      dragListener={false}
      dragControls={controls}
      whileDrag={{ scale: 1.02, zIndex: 20, boxShadow: '0 18px 40px -16px rgba(0,0,0,0.55)' }}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      className="relative rounded-2xl bg-card"
    >
      {renderItem(item, index, handle)}
    </Reorder.Item>
  );
}
