import { useEffect, useMemo, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import {
  addFormFields,
  fillForm,
  flattenForm,
  readFormFields,
  readPageBoxes,
  type FormFieldInfo,
  type FormValues,
  type NewFieldKind,
  type NewFieldSpec,
} from '@/engine/forms';
import { FieldBuilder, type FieldDraft, type PageBox } from '@/components/forms/FieldBuilder';
import { pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field, Toggle } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

/**
 * Fill a PDF form (Phase 5, fill-only).
 *
 * The list is grouped by page because that is how the user reads the document: page 1's name and
 * date, page 2's signature block, and so on. Values are written into the real fields, and the
 * flatten switch is explicit about the trade-off.
 */
export function FormTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ maxFiles: 1 });
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [fields, setFields] = useState<FormFieldInfo[]>([]);
  const [values, setValues] = useState<FormValues>({});
  const [flatten, setFlatten] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasForm, setHasForm] = useState<boolean | null>(null);
  // B5 part two: build real fields into a PDF that has none.
  const [mode, setMode] = useState<'fill' | 'build'>('fill');
  const [drafts, setDrafts] = useState<FieldDraft[]>([]);
  const [draftKind, setDraftKind] = useState<NewFieldKind>('text');
  const [boxes, setBoxes] = useState<PageBox[] | null>(null);
  const running = tool.status === 'running';

  useEffect(() => {
    if (!file) {
      setFields([]);
      setValues({});
      setHasForm(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setHasForm(null);
    readFormFields(file.bytes)
      .then((result) => {
        if (cancelled) return;
        setHasForm(result.hasForm);
        // A flat PDF has nothing to fill, so open the builder instead of a dead end.
        if (!result.hasForm) setMode('build');
        setFields(result.fields);
        const initial: FormValues = {};
        for (const field of result.fields) {
          if (field.kind === 'checkbox') initial[field.name] = field.checked;
          else if (field.kind === 'text' || field.kind === 'dropdown' || field.kind === 'optionlist' || field.kind === 'radio') {
            initial[field.name] = field.value;
          }
        }
        setValues(initial);
      })
      .catch(() => {
        if (!cancelled) {
          setHasForm(false);
          setFields([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  useEffect(() => {
    if (!file) {
      setBoxes(null);
      setDrafts([]);
      return;
    }
    let cancelled = false;
    void readPageBoxes(file.bytes)
      .then((sizes) => {
        if (!cancelled) setBoxes(sizes);
      })
      .catch(() => {
        if (!cancelled) setBoxes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const fillable = useMemo(() => fields.filter((field) => !field.readOnly), [fields]);

  const changed = useMemo(() => {
    return fillable.filter((field) => {
      const current = values[field.name];
      if (field.kind === 'checkbox') return Boolean(current) !== field.checked;
      return String(current ?? '') !== field.value;
    });
  }, [fillable, values]);

  const run = async () => {
    if (!file || fillable.length === 0) return;
    const output = await tool.run(async (report) => {
      return fillForm(file.bytes, values, {
        flatten,
        onProgress: report,
        fileName: file.name.replace(/\.pdf$/i, ''),
      });
    });
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  /** Places the drafted boxes into the PDF, then switches to filling so they can be typed into. */
  const runBuild = async () => {
    if (!file || drafts.length === 0) return;
    const specs: NewFieldSpec[] = drafts.map((draft) => ({
      name: draft.name,
      kind: draft.kind,
      pageIndex: draft.pageIndex,
      rect: draft.rect,
      options: draft.kind === 'dropdown'
        ? draft.options.split(',').map((option) => option.trim()).filter(Boolean)
        : undefined,
    }));
    const output = await tool.run(async (report) =>
      addFormFields(file.bytes, specs, {
        onProgress: report,
        fileName: file.name.replace(/\.pdf$/i, ''),
      }),
    );
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
      setDrafts([]);
      setMode('fill');
      // Re-read the document so the fields that were just created are fillable straight away.
      setLoading(true);
      readFormFields(output.bytes)
        .then((result) => {
          setHasForm(result.hasForm);
          setFields(result.fields);
          const initial: FormValues = {};
          for (const field of result.fields) {
            if (field.kind === 'checkbox') initial[field.name] = field.checked;
            else if (field.kind === 'text' || field.kind === 'dropdown' || field.kind === 'optionlist' || field.kind === 'radio') {
              initial[field.name] = field.value;
            }
          }
          setValues(initial);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }
  };

  const runFlattenOnly = async () => {
    if (!file) return;
    const output = await tool.run(async () =>
      flattenForm(file.bytes, { fileName: file.name.replace(/\.pdf$/i, '') }),
    );
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  const setValue = (name: string, next: string | boolean) =>
    setValues((current) => ({ ...current, [name]: next }));

  const grouped = useMemo(() => {
    const map = new Map<number, FormFieldInfo[]>();
    for (const field of fields) {
      const page = field.pageIndex ?? 0;
      const list = map.get(page) ?? [];
      list.push(field);
      map.set(page, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [fields]);

  return (
    <ToolScreen
      title="Forms"
      subtitle={
        file
          ? mode === 'build'
            ? `Building a form · ${file.name}`
            : `${pluralize(fields.length, 'field')} · ${file.name}`
          : 'AcroForm fields, built and filled on device'
      }
      onBack={back}
      testId="form-tool"
      footer={
        file && mode === 'build' ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={
              drafts.length === 0
                ? 'Tap the page above to place the first field'
                : `${pluralize(drafts.length, 'field')} ready to add`
            }
          >
            <Button
              label={drafts.length === 0 ? 'Add fields' : `Add ${pluralize(drafts.length, 'field')}`}
              icon="check-circle"
              size="lg"
              fullWidth
              disabled={running || drafts.length === 0}
              loading={running}
              loadingLabel={tool.label || 'Building…'}
              testId="build-run"
              onClick={() => void runBuild()}
            />
          </ToolFooter>
        ) : file && hasForm ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={
              fillable.length === 0
                ? 'Every field in this PDF is read-only'
                : changed.length === 0
                  ? `${pluralize(fillable.length, 'field')} ready to fill`
                  : `${pluralize(changed.length, 'change')} ready`
            }
          >
            <Button
              label={flatten ? 'Fill and flatten' : 'Fill fields'}
              icon="check-circle"
              size="lg"
              fullWidth
              disabled={running || fillable.length === 0}
              loading={running}
              loadingLabel={tool.label || 'Filling…'}
              testId="form-run"
              onClick={() => void run()}
            />
          </ToolFooter>
        ) : null
      }
    >
      {selection.rejections.length > 0 ? (
        <div className="mb-3">
          <Rejections items={selection.rejections} onDismiss={() => selection.setRejections([])} />
        </div>
      ) : null}
      {tool.error ? (
        <div className="mb-3">
          <ErrorBanner error={tool.error} />
        </div>
      ) : null}

      {!file ? (
        <div className="space-y-3">
          <PdfPicker onFiles={selection.addFiles} testId="form-picker" title="Choose a form PDF" hint="Fields are read on this phone" />
          <SampleButton onClick={() => void selection.addSample('invoice')} loading={selection.sampleLoading} testId="form-sample" />
          <EmptyState
            icon="markup"
            title="Forms stay on the phone"
            description="PageForge reads the real AcroForm fields — text, checkboxes, dropdowns — and writes your answers back into them. Nothing is uploaded."
            compact
            testId="form-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="form-file" />

          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-card p-1" role="tablist" aria-label="Form mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'fill'}
              data-testid="form-mode-fill"
              onClick={() => setMode('fill')}
              className={`min-h-[48px] rounded-lg text-[12.5px] font-semibold transition-colors ${
                mode === 'fill' ? 'bg-surface text-ink shadow-card' : 'text-muted'
              }`}
            >
              Fill fields
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'build'}
              data-testid="form-mode-build"
              onClick={() => setMode('build')}
              className={`min-h-[48px] rounded-lg text-[12.5px] font-semibold transition-colors ${
                mode === 'build' ? 'bg-surface text-ink shadow-card' : 'text-muted'
              }`}
            >
              Add fields
            </button>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-line bg-surface p-3" data-testid="form-loading">
              <p className="text-[11.5px] text-muted">Reading the form fields…</p>
            </div>
          ) : null}

          {mode === 'build' ? (
            <div className="space-y-3">
              {hasForm ? (
                <p
                  className="rounded-xl border border-line bg-surface px-3 py-2 text-[11px] leading-4 text-muted"
                  data-testid="build-existing-note"
                >
                  This PDF already has {pluralize(fields.length, 'field')}. Anything you place here is
                  added next to them and the existing ones stay as they are.
                </p>
              ) : null}
              <FieldBuilder
                bytes={file.bytes}
                pageCount={Math.max(1, file.pageCount)}
                boxes={boxes}
                drafts={drafts}
                onChange={setDrafts}
                kind={draftKind}
                onKindChange={setDraftKind}
              />
              {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}
            </div>
          ) : null}

          {mode === 'fill' && hasForm === false && !loading ? (
            <EmptyState
              icon="info"
              title="No fillable fields"
              description="This PDF was not built as a form. Switch to Add fields to place text boxes, checkboxes and dropdowns on the page, or use Sign & Annotate for a flat answer."
              compact
              testId="form-no-fields"
            />
          ) : null}

          {mode === 'fill' && hasForm ? (
            <>
              {grouped.map(([pageIndex, pageFields]) => (
                <section
                  key={pageIndex}
                  className="rounded-2xl border border-line bg-surface p-3"
                  data-testid={`form-page-${pageIndex}`}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-[12.5px] font-semibold text-ink">Page {pageIndex + 1}</h2>
                    <span className="tnum text-[10.5px] text-muted">{pluralize(pageFields.length, 'field')}</span>
                  </div>
                  <div className="space-y-1">
                    {pageFields.map((field) => (
                      <FormRow
                        key={field.name}
                        field={field}
                        value={values[field.name]}
                        onChange={(next) => setValue(field.name, next)}
                      />
                    ))}
                  </div>
                </section>
              ))}

              <div className="rounded-2xl border border-line bg-surface p-3">
                <Toggle
                  checked={flatten}
                  onChange={setFlatten}
                  label="Flatten after filling"
                  description={
                    flatten
                      ? 'Answers are baked into the page: they print everywhere but cannot be edited afterwards.'
                      : 'Answers stay as real field values, editable later in Adobe, Xodo or Preview.'
                  }
                  testId="form-flatten"
                />
                <Button
                  label="Only remove the fields"
                  icon="compress"
                  variant="secondary"
                  size="md"
                  fullWidth
                  loading={running}
                  testId="form-flatten-only"
                  onClick={() => void runFlattenOnly()}
                />
                <p className="mt-2 text-[10.5px] leading-[15px] text-muted">
                  Removing fields keeps the current answers visible but stops anyone typing into the document again.
                </p>
              </div>

              {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}
            </>
          ) : null}
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={tool.result?.notes[0] ?? 'Form ready'}
        subtitle={tool.result?.notes[1]}
        result={tool.result}
        beforeSize={file?.bytes.byteLength}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={
          tool.result
            ? () => {
                void actions.preview(tool.result as ToolOutput);
              }
            : undefined
        }
        saveLabel="Save the filled PDF"
      />
    </ToolScreen>
  );
}

interface FormRowProps {
  field: FormFieldInfo;
  value: string | boolean | undefined;
  onChange: (next: string | boolean) => void;
}

function FormRow({ field, value, onChange }: FormRowProps) {
  const testId = `form-field-${field.name}`;

  if (field.kind === 'checkbox') {
    return (
      <div className="flex items-center justify-between gap-3 border-b border-line/60 py-1.5 last:border-0">
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-medium text-ink">{field.name}</p>
          {field.required ? <p className="text-[10px] text-warn">Required</p> : null}
        </div>
        <Toggle
          checked={Boolean(value)}
          onChange={(next) => onChange(next)}
          label={field.name}
          testId={testId}
        />
      </div>
    );
  }

  if (field.kind === 'dropdown' || field.kind === 'optionlist' || field.kind === 'radio') {
    const options = field.options.length > 0 ? field.options : field.value ? [field.value] : [];
    return (
      <label className="block border-b border-line/60 py-1.5 last:border-0">
        <span className="mb-1 block truncate text-[11.5px] font-medium text-muted">{field.name}</span>
        <select
          data-testid={testId}
          value={String(value ?? '')}
          disabled={field.readOnly}
          onChange={(event) => onChange(event.target.value)}
          className="h-12 w-full rounded-xl border border-line bg-card px-3 text-[13px] text-ink disabled:opacity-50"
        >
          <option value="">— choose —</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    );
  }

  if (field.kind === 'text') {
    return (
      <Field
        label={field.name}
        value={String(value ?? '')}
        onChange={(next) => onChange(next)}
        placeholder={field.readOnly ? 'Read only' : 'Type an answer'}
        testId={testId}
        hint={field.required ? 'Required field' : undefined}
        autoComplete="off"
      />
    );
  }

  return (
    <div className="flex items-start gap-2 border-b border-line/60 py-2 last:border-0" data-testid={testId}>
      <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
      <p className="text-[11px] leading-[15px] text-muted">
        {field.kind === 'signature'
          ? 'This field expects a certificate signature — use Sign & Annotate for a visible signature.'
          : `${field.kind} fields cannot be filled in this build.`}
      </p>
    </div>
  );
}
