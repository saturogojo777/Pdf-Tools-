import { useMemo, useRef, useState } from 'react';
import { renderPageThumbnailUrl } from '@/engine/render';
import type { NewFieldKind } from '@/engine/forms';
import { useBlobImage } from '@/hooks/useBlobImage';
import { pluralize } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';

/**
 * B5 part two — the placement surface for building a form out of a flat PDF.
 *
 * A phone has no drag handles worth using, so the interaction is one tap per field: tap where the
 * box belongs, then name it and pick its type in the list underneath. Everything is stored in
 * normalised page space (0..1, top-left origin) — the exact space the engine converts back, so what
 * the preview box covers is what the field covers in Adobe.
 */

export interface FieldDraft {
  id: string;
  name: string;
  kind: NewFieldKind;
  pageIndex: number;
  rect: { x: number; y: number; width: number; height: number };
  /** Comma-separated choices, only used by dropdowns. */
  options: string;
}

export interface PageBox {
  width: number;
  height: number;
}

interface FieldBuilderProps {
  bytes: Uint8Array;
  pageCount: number;
  boxes: PageBox[] | null;
  drafts: FieldDraft[];
  onChange: (next: FieldDraft[]) => void;
  /** Kind used for the next tap; the list under the page can change it per field. */
  kind: NewFieldKind;
  onKindChange: (kind: NewFieldKind) => void;
}

const DEFAULT_SIZE: Record<NewFieldKind, { width: number; height: number }> = {
  text: { width: 0.46, height: 0.055 },
  // A square on the page: the height is derived from the page ratio when it is known.
  checkbox: { width: 0.045, height: 0.0338 },
  dropdown: { width: 0.32, height: 0.05 },
};

const KIND_LABEL: Record<NewFieldKind, string> = {
  text: 'Text',
  checkbox: 'Checkbox',
  dropdown: 'Dropdown',
};

let draftCounter = 0;

function nextName(drafts: FieldDraft[]): string {
  const used = new Set(drafts.map((draft) => draft.name.trim()).filter(Boolean));
  let index = drafts.length + 1;
  while (used.has(`field_${index}`)) index += 1;
  return `field_${index}`;
}

export function FieldBuilder({
  bytes,
  pageCount,
  boxes,
  drafts,
  onChange,
  kind,
  onKindChange,
}: FieldBuilderProps) {
  const [pageIndex, setPageIndex] = useState(0);
  const surface = useRef<HTMLDivElement | null>(null);
  const safePage = Math.max(0, Math.min(pageCount - 1, pageIndex));
  const box = boxes?.[safePage] ?? null;
  const ratio = box && box.height > 0 ? box.width / box.height : 3 / 4;

  const pageImage = useBlobImage(
    () => renderPageThumbnailUrl(bytes, safePage, 720),
    [bytes, safePage],
  );

  const onPage = useMemo(
    () => drafts.filter((draft) => draft.pageIndex === safePage),
    [drafts, safePage],
  );

  const place = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = surface.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;

    const size = DEFAULT_SIZE[kind];
    // Square checkboxes: keep the visual square by folding the page ratio into the height.
    const height = kind === 'checkbox' ? Math.max(0.01, Math.min(0.2, size.width / ratio)) : size.height;
    const width = Math.min(size.width, 1);
    const x = Math.max(0, Math.min(1 - width, nx - width / 2));
    const y = Math.max(0, Math.min(1 - height, ny - height / 2));

    draftCounter += 1;
    onChange([
      ...drafts,
      {
        id: `draft-${Date.now().toString(36)}-${draftCounter}`,
        name: nextName(drafts),
        kind,
        pageIndex: safePage,
        rect: { x, y, width, height },
        options: kind === 'dropdown' ? 'Yes, No' : '',
      },
    ]);
  };

  const update = (id: string, patch: Partial<FieldDraft>) => {
    onChange(drafts.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)));
  };

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-ink">Tap the page to place a field</p>
            <p className="mt-0.5 text-[11px] leading-4 text-muted">
              One tap = one box. Name it and pick its type underneath.
            </p>
          </div>
          <span className="tnum shrink-0 rounded-md bg-card px-2 py-1 text-[10.5px] font-semibold text-muted">
            Page {safePage + 1} / {pageCount}
          </span>
        </div>

        <div className="mt-2.5 flex gap-1.5" role="tablist" aria-label="Field type to place">
          {(Object.keys(KIND_LABEL) as NewFieldKind[]).map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={kind === option}
              data-testid={`build-kind-chip-${option}`}
              onClick={() => onKindChange(option)}
              className={`min-h-[48px] flex-1 rounded-xl border px-2 text-[11.5px] font-semibold transition-colors ${
                kind === option
                  ? 'border-accent bg-accent/10 text-accentink'
                  : 'border-line bg-card text-muted'
              }`}
            >
              {KIND_LABEL[option]}
            </button>
          ))}
        </div>

        <div
          ref={surface}
          data-testid="build-surface"
          role="application"
          aria-label={`Page ${safePage + 1}. Tap to place a ${KIND_LABEL[kind].toLowerCase()} field.`}
          onPointerDown={place}
          className="relative mt-2.5 w-full touch-manipulation overflow-hidden rounded-xl border border-line bg-white"
          style={{ aspectRatio: `${ratio}` }}
        >
          {pageImage.src ? (
            <img
              src={pageImage.src}
              alt=""
              draggable={false}
              onLoad={pageImage.onImageLoad}
              onError={pageImage.onImageError}
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            />
          ) : (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center">
              <p className="text-[11px] font-medium text-muted" data-testid="build-surface-hint">
                {pageImage.failed
                  ? 'The page preview could not be rendered on this device. Taps still place fields.'
                  : 'Rendering the page…'}
              </p>
            </div>
          )}

          {onPage.map((draft, index) => (
            <span
              key={draft.id}
              className={`pointer-events-none absolute flex items-center justify-center border-2 ${
                draft.kind === 'checkbox' ? 'border-accent bg-accent/10' : 'border-accent bg-accent/15'
              }`}
              style={{
                left: `${draft.rect.x * 100}%`,
                top: `${draft.rect.y * 100}%`,
                width: `${draft.rect.width * 100}%`,
                height: `${draft.rect.height * 100}%`,
              }}
            >
              <span className="truncate px-0.5 text-[8.5px] font-semibold leading-none text-accentink">
                {draft.kind === 'checkbox' ? '' : draft.name || `#${index + 1}`}
              </span>
            </span>
          ))}
        </div>

        <div className="mt-2 flex items-center gap-1.5">
          <IconButton
            icon="chevron-left"
            label="Previous page"
            testId="build-page-prev"
            disabled={safePage <= 0}
            onClick={() => setPageIndex(Math.max(0, safePage - 1))}
          />
          <span className="tnum flex-1 text-center text-[11px] font-semibold text-muted">
            {pluralize(drafts.length, 'field')} placed on{' '}
            {pluralize(new Set(drafts.map((draft) => draft.pageIndex)).size, 'page')}
          </span>
          <IconButton
            icon="chevron-right"
            label="Next page"
            testId="build-page-next"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPageIndex(Math.min(pageCount - 1, safePage + 1))}
          />
        </div>
      </div>

      {drafts.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed border-line bg-surface px-3 py-3 text-center"
          data-testid="build-empty"
        >
          <p className="text-[12px] font-medium text-ink">No fields placed yet</p>
          <p className="mt-1 text-[11px] leading-4 text-muted">
            Tap the page above. Each box gets a real AcroForm field, so the saved PDF can be filled in
            Adobe, Xodo or Preview.
          </p>
        </div>
      ) : (
        <ul className="space-y-2" data-testid="build-list">
          {drafts.map((draft, index) => (
            <li
              key={draft.id}
              className="rounded-2xl border border-line bg-surface p-2.5"
              data-testid={`build-field-${index}`}
            >
              <div className="flex items-center gap-2">
                <span className="tnum shrink-0 rounded-md bg-card px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                  p{draft.pageIndex + 1}
                </span>
                <input
                  value={draft.name}
                  aria-label={`Name of field ${index + 1}`}
                  data-testid={`build-name-${index}`}
                  onChange={(event) => update(draft.id, { name: event.target.value })}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-[12.5px] text-ink"
                />
                <select
                  value={draft.kind}
                  aria-label={`Type of field ${index + 1}`}
                  data-testid={`build-type-${index}`}
                  onChange={(event) => update(draft.id, { kind: event.target.value as NewFieldKind })}
                  className="h-10 shrink-0 rounded-lg border border-line bg-card px-1 text-[11.5px] text-ink"
                >
                  {(Object.keys(KIND_LABEL) as NewFieldKind[]).map((option) => (
                    <option key={option} value={option}>
                      {KIND_LABEL[option]}
                    </option>
                  ))}
                </select>
                <IconButton
                  icon="trash"
                  size="sm"
                  label={`Remove field ${index + 1}`}
                  testId={`build-remove-${index}`}
                  onClick={() => onChange(drafts.filter((entry) => entry.id !== draft.id))}
                />
              </div>
              {draft.kind === 'dropdown' ? (
                <label className="mt-2 block">
                  <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted">
                    Choices, comma separated
                  </span>
                  <input
                    value={draft.options}
                    aria-label={`Choices for field ${index + 1}`}
                    data-testid={`build-options-${index}`}
                    onChange={(event) => update(draft.id, { options: event.target.value })}
                    placeholder="Yes, No"
                    className="h-10 w-full rounded-lg border border-line bg-card px-2 text-[12.5px] text-ink"
                  />
                </label>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {drafts.length > 0 ? (
        <p className="flex items-start gap-1.5 rounded-xl bg-card px-2.5 py-2 text-[10.5px] leading-4 text-muted">
          <Icon name="info" size={13} className="mt-[1px] shrink-0" />
          <span>
            Fields become part of the PDF you save. Signature boxes are not offered here because they
            need a certificate; use Sign &amp; Annotate for a visible signature instead.
          </span>
        </p>
      ) : null}
    </div>
  );
}
