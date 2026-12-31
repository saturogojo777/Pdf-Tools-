import { useEffect, useState } from 'react';
import type { ToolOutput } from '@/engine/types';
import { EMPTY_METADATA, readMetadata, writeMetadata, type PdfMetadata } from '@/engine/metadata';
import { pluralize } from '@/lib/format';
import { usePdfSelection } from '@/hooks/usePdfSelection';
import { useToolRun } from '@/hooks/useToolRun';
import { useRouter } from '@/state/router';
import { Button } from '@/components/ui/Button';
import { EmptyState, Field } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { ResultSheet } from '@/components/ui/ResultSheet';
import { PdfPicker } from '@/components/PdfPicker';
import { ToolScreen } from '@/components/shell/Shell';
import { ErrorBanner, FileSummary, Rejections, RunningPanel, SampleButton, ToolFooter, useResultActions } from './shared';

type Draft = Pick<PdfMetadata, 'title' | 'author' | 'subject' | 'keywords'>;

const EMPTY_DRAFT: Draft = {
  title: EMPTY_METADATA.title,
  author: EMPTY_METADATA.author,
  subject: EMPTY_METADATA.subject,
  keywords: EMPTY_METADATA.keywords,
};

export function MetadataTool() {
  const { back } = useRouter();
  const selection = usePdfSelection({ maxFiles: 1 });
  const file = selection.primary;
  const tool = useToolRun<ToolOutput>();
  const actions = useResultActions();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [original, setOriginal] = useState<Draft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const running = tool.status === 'running';

  useEffect(() => {
    if (!file) {
      setDraft(EMPTY_DRAFT);
      setOriginal(EMPTY_DRAFT);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    readMetadata(file.bytes)
      .then((meta) => {
        if (cancelled) return;
        const next: Draft = {
          title: meta.title,
          author: meta.author,
          subject: meta.subject,
          keywords: meta.keywords,
        };
        setDraft(next);
        setOriginal(next);
      })
      .catch(() => {
        if (!cancelled) setLoadError('The document info could not be read. The file may be encrypted.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const changed = (Object.keys(draft) as (keyof Draft)[]).filter((key) => draft[key] !== original[key]);

  const run = async () => {
    if (!file || changed.length === 0) return;
    const output = await tool.run(async (report) => {
      const changes = Object.fromEntries(changed.map((key) => [key, draft[key]])) as Partial<PdfMetadata>;
      return writeMetadata(file.bytes, changes, {
        onProgress: report,
        fileName: `${file.name.replace(/\.pdf$/i, '')}-details.pdf`,
      });
    });
    if (output) {
      setSheetOpen(true);
      setOriginal(draft);
      void actions.rememberInputs([file]);
    }
  };

  return (
    <ToolScreen
      title="Edit Metadata"
      subtitle={file ? `${pluralize(file.pageCount, 'page')} · ${file.name}` : 'Title, author, keywords'}
      onBack={back}
      testId="metadata-tool"
      footer={
        file ? (
          <ToolFooter
            running={running}
            progress={tool.progress}
            label={tool.label}
            hint={changed.length === 0 ? 'Change a field to enable saving' : `${changed.length} field${changed.length === 1 ? '' : 's'} changed`}
          >
            <Button
              label="Save details"
              icon="info"
              size="lg"
              fullWidth
              disabled={running || changed.length === 0}
              loading={running}
              loadingLabel={tool.label || 'Writing…'}
              testId="metadata-run"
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
          <PdfPicker onFiles={selection.addFiles} testId="metadata-picker" title="Choose a PDF" hint="Edit its document info" />
          <SampleButton onClick={() => void selection.addSample('invoice')} loading={selection.sampleLoading} testId="metadata-sample" />
          <EmptyState
            icon="info"
            title="What the file says about itself"
            description="Title, author, subject and keywords are read straight from the PDF and written back without touching a single page."
            compact
            testId="metadata-empty"
          />
        </div>
      ) : (
        <div className="space-y-3">
          <FileSummary file={file} testId="metadata-file" />

          {loading ? (
            <div className="rounded-2xl border border-line bg-surface p-3">
              <p className="text-[11.5px] text-muted">Reading document info…</p>
            </div>
          ) : null}

          {loadError ? (
            <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2">
              <Icon name="warning" size={13} className="mt-[2px] shrink-0 text-warning" />
              <p className="text-[11px] leading-[16px] text-ink">{loadError}</p>
            </div>
          ) : null}

          {!loading ? (
            <div className="space-y-3 rounded-2xl border border-line bg-surface p-3">
              <Field label="Title" value={draft.title} onChange={(value) => setDraft({ ...draft, title: value })} placeholder="Untitled document" testId="metadata-title" />
              {looksLikeFilePath(draft.title) ? (
                <div
                  className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-2.5 py-2"
                  data-testid="metadata-title-path-hint"
                >
                  <Icon name="warning" size={13} className="mt-[1px] shrink-0 text-warning" />
                  <p className="text-[10.5px] leading-[15px] text-ink">
                    This file&apos;s title is a Windows file path, which is what viewers will show. Clear it or
                    write a real title.
                  </p>
                </div>
              ) : null}
              <Field label="Author" value={draft.author} onChange={(value) => setDraft({ ...draft, author: value })} placeholder="Who wrote it" testId="metadata-author" />
              <Field label="Subject" value={draft.subject} onChange={(value) => setDraft({ ...draft, subject: value })} placeholder="What it is about" testId="metadata-subject" />
              <Field
                label="Keywords"
                value={draft.keywords}
                onChange={(value) => setDraft({ ...draft, keywords: value })}
                placeholder="invoice, 2026, client"
                hint="Comma separated"
                testId="metadata-keywords"
              />
              {changed.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setDraft(original)}
                  data-testid="metadata-revert"
                  className="min-h-[48px] w-full rounded-xl text-[11.5px] font-semibold text-muted"
                >
                  Revert {changed.length} change{changed.length === 1 ? '' : 's'}
                </button>
              ) : null}
            </div>
          ) : null}

          {running ? <RunningPanel progress={tool.progress} label={tool.label} /> : null}

          <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <Icon name="info" size={13} className="mt-[2px] shrink-0 text-muted" />
            <p className="text-[10.5px] leading-[15px] text-muted">
              Page content, bookmarks and forms are untouched. Clearing a field removes it from the file.
            </p>
          </div>
        </div>
      )}

      <ResultSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Details saved"
        subtitle={tool.result?.notes.join(' · ')}
        result={tool.result}
        onSave={async () => {
          if (tool.result) await actions.save(tool.result);
        }}
        onShare={async () => {
          if (tool.result) await actions.share(tool.result);
        }}
        saveLabel="Save PDF"
      />
    </ToolScreen>
  );
}

/** Word and some print drivers store the source path as the PDF title. Say so, don't hide it. */
function looksLikeFilePath(title: string): boolean {
  const trimmed = title.trim();
  if (trimmed.length < 6) return false;
  return /^[A-Za-z]:\\/.test(trimmed) || /^\\\\/.test(trimmed) || /^\/Users\//.test(trimmed) || /^\/home\//.test(trimmed);
}
