import { useRef, useState, type ReactNode } from 'react';
import { Icon } from './ui/Icon';

interface PdfPickerProps {
  onFiles: (files: File[]) => void | Promise<void>;
  multiple?: boolean;
  disabled?: boolean;
  testId: string;
  title?: string;
  hint?: string;
  compact?: boolean;
  children?: ReactNode;
  /** Render a custom trigger (e.g. a pinned pill) instead of the default dashed card. */
  trigger?: (open: () => void) => ReactNode;
}

/** File picker that also accepts desktop drag-and-drop; both paths validate for real. */
export function PdfPicker({
  onFiles,
  multiple = false,
  disabled = false,
  testId,
  title = 'Choose PDF files',
  hint = 'Stored on this device only',
  compact = false,
  children,
  trigger,
}: PdfPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handle = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    void onFiles(Array.from(list));
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple={multiple}
        className="sr-only"
        data-testid={`${testId}-input`}
        aria-label="PDF file input"
        onChange={(event) => {
          handle(event.target.files);
          event.target.value = '';
        }}
      />
      {trigger ? (
        <>{trigger(() => inputRef.current?.click())}</>
      ) : (
        <button
          type="button"
          disabled={disabled}
          data-testid={testId}
          aria-label={title}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            handle(event.dataTransfer.files);
          }}
          className={`group flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed text-center transition-colors disabled:opacity-60 ${
            dragging ? 'border-accent bg-accent-soft' : 'border-line bg-surface/70 hover:border-accent/45'
          } ${compact ? 'min-h-[64px] px-4 py-3' : 'min-h-[132px] px-5 py-6'}`}
        >
          <span
            className={`flex items-center justify-center rounded-xl border border-line bg-card text-accent ${
              compact ? 'h-8 w-8' : 'h-12 w-12'
            }`}
            aria-hidden="true"
          >
            <Icon name="plus" size={compact ? 16 : 20} strokeWidth={2} />
          </span>
          <span>
            <span className={`block font-semibold text-ink ${compact ? 'text-[13px]' : 'text-[14px]'}`}>{title}</span>
            <span className="mt-0.5 block text-[11px] leading-[15px] text-muted">{hint}</span>
          </span>
        </button>
      )}
      {children}
    </div>
  );
}
