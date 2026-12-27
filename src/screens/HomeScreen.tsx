import { motion } from 'framer-motion';
import { useState } from 'react';
import { createSamplePdf } from '@/engine/sample';
import { formatBytes, formatDate, greeting, pluralize } from '@/lib/format';
import { listItem, listContainer } from '@/lib/motion';
import { useLibrary } from '@/state/library';
import { useRouter } from '@/state/router';
import { useTheme } from '@/state/theme';
import { useToast } from '@/state/toast';
import { Icon } from '@/components/ui/Icon';
import { FileRow } from '@/components/ui/FileRow';
import { ToolCard } from '@/components/ui/ToolCard';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Controls';
import { SectionHeader } from '@/components/shell/Shell';
import { TOOLS } from '@/tools/registry';

export function HomeScreen() {
  const { documents, loading, totalBytes, add } = useLibrary();
  const { navigate } = useRouter();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const [loadingSample, setLoadingSample] = useState(false);
  const featured = TOOLS.filter((tool) => tool.featured);
  const recent = documents.slice(0, 3);

  const loadSample = async () => {
    setLoadingSample(true);
    try {
      const sample = await createSamplePdf('field-notes');
      const meta = await add({ name: sample.name, bytes: sample.bytes, pageCount: 6 });
      toast.push({ title: 'Sample ready', message: `${sample.name} added to Files`, tone: 'success' });
      navigate(`/reader?id=${meta.id}`);
    } catch {
      toast.push({ title: 'Could not create sample', message: 'Please try again.', tone: 'error' });
    } finally {
      setLoadingSample(false);
    }
  };

  return (
    <div className="pb-6" data-testid="home-screen">
      <div className="studio-grid px-4 pb-5 pt-[max(env(safe-area-inset-top),14px)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-[#8B5CF6] text-white shadow-accent">
              <Icon name="page" size={15} strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">PageForge</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="flex items-center gap-1 rounded-full border border-success/25 bg-success-soft px-2 py-[3px] text-[10px] font-semibold text-success"
              data-testid="offline-badge"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              100% offline
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              data-testid="theme-toggle"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-card text-muted transition-colors hover:text-ink"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="mt-6"
        >
          <p className="text-meta font-medium text-muted">{greeting()}</p>
          <h1 className="mt-1.5 text-display text-ink">
            PDF work,
            <br />
            without the cloud.
          </h1>
          <p className="mt-2 max-w-[300px] text-[13px] leading-[19px] text-muted">
            Ten tools that run entirely on your phone. No account, no upload, no internet permission needed.
          </p>
        </motion.div>

        <div className="mt-5 grid grid-cols-3 gap-2" data-testid="home-stats">
          <Stat label="Files" value={`${documents.length}`} testId="home-stat-files" />
          <Stat label="On device" value={formatBytes(totalBytes)} testId="home-stat-storage" />
          <Stat label="Uploaded" value="0" tone="success" testId="home-stat-uploads" />
        </div>
      </div>

      <div className="px-4">
        <SectionHeader
          title="Quick tools"
          testId="home-quick-tools"
          action={
            <button
              type="button"
              onClick={() => navigate('/tools')}
              data-testid="home-all-tools"
              aria-label="Browse all 10 tools"
              className="flex min-h-[32px] items-center gap-1 rounded-lg px-1.5 text-meta font-semibold text-[#A5A8FF]"
            >
              All 10
              <Icon name="chevron-right" size={13} />
            </button>
          }
        />
        <motion.div
          variants={listContainer}
          initial="initial"
          animate="animate"
          className="grid grid-cols-2 gap-2.5"
        >
          {featured.map((tool) => (
            <motion.div key={tool.id} variants={listItem}>
              <ToolCard tool={tool} layout="grid" onPress={() => navigate(tool.route)} />
            </motion.div>
          ))}
        </motion.div>
      </div>

      <div className="mt-6 px-4">
        <SectionHeader
          title="Recent"
          testId="home-recent"
          action={
            documents.length > 0 ? (
              <button
                type="button"
                onClick={() => navigate('/files')}
                data-testid="home-view-files"
                aria-label="View all files"
                className="flex min-h-[32px] items-center gap-1 rounded-lg px-1.5 text-meta font-semibold text-[#A5A8FF]"
              >
                Files
                <Icon name="chevron-right" size={13} />
              </button>
            ) : null
          }
        />
        {recent.length > 0 ? (
          <motion.div variants={listContainer} initial="initial" animate="animate" className="space-y-2">
            {recent.map((doc) => (
              <motion.div key={doc.id} variants={listItem}>
                <FileRow
                  name={doc.name}
                  meta={`${pluralize(doc.pageCount, 'page')} · ${formatBytes(doc.size)} · ${formatDate(doc.createdAt)}`}
                  icon={doc.kind === 'output' ? 'sparkles' : 'page'}
                  badge={
                    doc.kind === 'output' ? (
                      <span className="rounded-full border border-accent/30 bg-accent-soft px-1.5 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-[#A5A8FF]">
                        New
                      </span>
                    ) : null
                  }
                  onPress={() => navigate(`/reader?id=${doc.id}`)}
                  testId={`home-file-${doc.id.slice(0, 6)}`}
                />
              </motion.div>
            ))}
          </motion.div>
        ) : loading ? (
          <div className="h-[68px] animate-pulse rounded-2xl border border-line bg-card/60" aria-hidden="true" />
        ) : (
          <EmptyState
            icon="files"
            title="Nothing here yet"
            description="Add a PDF or open the built-in sample to try every tool instantly."
            testId="home-empty"
            action={
              <Button
                label={loadingSample ? 'Creating sample…' : 'Load sample PDF'}
                icon="sparkles"
                size="md"
                fullWidth
                loading={loadingSample}
                loadingLabel="Creating sample…"
                testId="home-load-sample"
                onClick={() => void loadSample()}
              />
            }
            secondary={
              <button
                type="button"
                onClick={() => navigate('/tools')}
                data-testid="home-browse-tools"
                aria-label="Browse tools"
                className="min-h-[44px] px-2 text-meta font-semibold text-[#A5A8FF]"
              >
                Browse all tools
              </button>
            }
          />
        )}
      </div>

      <div className="mt-6 px-4">
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface p-3.5" data-testid="home-privacy-card">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-success/25 bg-success-soft text-success">
            <Icon name="shield" size={17} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-[18px] text-ink">Your files never leave this device</p>
            <p className="mt-1 text-[11.5px] leading-[16px] text-muted">
              Every page is parsed, rendered and rewritten locally. PageForge has no analytics, no accounts and no
              server to upload to.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = 'default',
  testId,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'success';
  testId: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface/80 px-2.5 py-2">
      <p className="text-[9.5px] font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
      <p className={`tnum mt-0.5 text-[14px] font-semibold leading-5 ${tone === 'success' ? 'text-success' : 'text-ink'}`} data-testid={testId}>
        {value}
      </p>
    </div>
  );
}
