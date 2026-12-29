import { useReducer, useRef, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { organizePdf, type OrganizePlan, type RotationDelta } from '@/engine/organize';
import { pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { IconButton } from '@/components/ui/IconButton';
import { Icon } from '@/components/ui/Icon';
import { PageThumb } from '@/components/ui/PageThumb';
import { ReorderList } from '@/components/ui/ReorderList';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

interface State {
  plan: OrganizePlan;
  past: OrganizePlan[];
  future: OrganizePlan[];
}

type Action =
  | { type: 'init'; count: number }
  | { type: 'order'; order: number[] }
  | { type: 'rotate'; index: number }
  | { type: 'delete'; index: number }
  | { type: 'undo' }
  | { type: 'redo' };

const emptyPlan = (): OrganizePlan => ({ order: [], rotations: {} });

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'init':
      return {
        plan: { order: Array.from({ length: action.count }, (_, index) => index), rotations: {} },
        past: [],
        future: [],
      };
    case 'order': {
      if (action.order.every((value, index) => value === state.plan.order[index])) return state;
      return { plan: { ...state.plan, order: action.order }, past: [...state.past, state.plan], future: [] };
    }
    case 'rotate': {
      const current = state.plan.rotations[action.index] ?? 0;
      const next = (((current + 90) % 360) as RotationDelta);
      return {
        plan: { ...state.plan, rotations: { ...state.plan.rotations, [action.index]: next } },
        past: [...state.past, state.plan],
        future: [],
      };
    }
    case 'delete': {
      if (state.plan.order.length <= 1) return state;
      return {
        plan: { ...state.plan, order: state.plan.order.filter((value) => value !== action.index) },
        past: [...state.past, state.plan],
        future: [],
      };
    }
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { plan: previous, past: state.past.slice(0, -1), future: [state.plan, ...state.future] };
    }
    case 'redo': {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { plan: next, past: [...state.past, state.plan], future: rest };
    }
    default:
      return state;
  }
}

export function OrganizeTool() {
  const { back } = useRouter();
  const selection = usePdfSelection();
  const file = selection.primary;
  const [state, dispatch] = useReducer(reducer, { plan: emptyPlan(), past: [], future: [] });
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);

  const lastFileId = useRef<string | undefined>(undefined);
  if (file && lastFileId.current !== file.id) {
    lastFileId.current = file.id;
    dispatch({ type: 'init', count: file.pageCount });
  }

  const running = tool.status === 'running';
  const changed =
    file &&
    (state.plan.order.length !== file.pageCount ||
      state.plan.order.some((value, index) => value !== index) ||
      Object.values(state.plan.rotations).some((angle) => angle !== 0));

  const run = async () => {
    if (!file) return;
    const output = await tool.run((report) =>
      organizePdf(file.bytes, state.plan, { onProgress: report, fileName: 'pageforge-organized.pdf' }),
    );
    if (output) {
      setSheetOpen(true);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="Organize Pages"
      subtitle={file ? `${pluralize(state.plan.order.length, 'page')} planned` : 'Reorder · rotate · delete'}
      onBack={back}
      testId="organize-tool"
      actions={
        file ? (
          <>
            <IconButton
              icon="undo"
              label="Undo last change"
              testId="organize-undo"
              disabled={state.past.length === 0 || running}
              onClick={() => dispatch({ type: 'undo' })}
            />
            <IconButton
              icon="redo"
              label="Redo change"
              testId="organize-redo"
              disabled={state.future.length === 0 || running}
              onClick={() => dispatch({ type: 'redo' })}
            />
          </>
        ) : null
      }
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={changed ? 'Nothing is written until you apply' : 'Reorder, rotate or delete a page to begin'}
          >
            <Button
              label={changed ? 'Apply changes' : 'No changes yet'}
              icon="check"
              size="lg"
              fullWidth
              disabled={!changed || running}
              loading={running}
              loadingLabel={tool.label || 'Rebuilding…'}
              testId="organize-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="organize-picker" title="Choose a PDF" hint="Preview every page before changing it" />
          <SampleButton onClick={() => void selection.addSample('invoice')} loading={selection.sampleLoading} testId="organize-sample" />
          <EmptyState
            icon="organize"
            title="A page plan you can undo"
            description="Drag a page by its grip, rotate it a quarter turn, or drop it. Every step is reversible until you apply."
            compact
            testId="organize-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="organize-file" />

          <div className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2">
            <p className="text-[11px] text-muted">
              {pluralize(state.plan.order.length, 'page')} kept
              {state.plan.order.length !== file.pageCount ? ` · ${file.pageCount - state.plan.order.length} removed` : ''}
            </p>
            <p className="text-[10.5px] text-muted/80">Drag grip to reorder</p>
          </div>

          <ReorderList
            items={state.plan.order}
            onReorder={(order) => dispatch({ type: 'order', order })}
            keyOf={(index) => `page-${index}`}
            testId="organize-list"
            renderItem={(sourceIndex, position, handle) => {
              const delta = state.plan.rotations[sourceIndex] ?? 0;
              return (
                <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-2" data-testid={`organize-page-${position + 1}`}>
                  {handle}
                  <div className="w-[46px] shrink-0">
                    <PageThumb
                      bytes={file.bytes}
                      pageIndex={sourceIndex}
                      targetWidth={60}
                      rotation={delta}
                      rounded="rounded-lg"
                      testId={`organize-thumb-${position + 1}`}
                      label={`Page ${sourceIndex + 1}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-semibold text-ink">
                      Original page {sourceIndex + 1}
                    </p>
                    <p className="tnum text-[10.5px] text-muted">
                      Position {position + 1}
                      {delta !== 0 ? ` · rotated ${delta}°` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'rotate', index: sourceIndex })}
                      aria-label={`Rotate page ${sourceIndex + 1} by 90 degrees`}
                      data-testid={`organize-rotate-${position + 1}`}
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink"
                    >
                      <Icon name="rotate" size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'delete', index: sourceIndex })}
                      disabled={state.plan.order.length <= 1}
                      aria-label={`Delete page ${sourceIndex + 1}`}
                      data-testid={`organize-delete-${position + 1}`}
                      className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-30"
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                </div>
              );
            }}
          />

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="undo" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              Undo and redo cover reordering, rotation and deletion. The original file is not touched.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Pages organized"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        onPreview={tool.result ? () => void actions.preview(tool.result as ToolOutput) : undefined}
        saveLabel="Save arranged PDF"
      />
    </ToolScreen>
  );
}
