import { motion } from 'framer-motion';
import { useMemo, useState } from 'react';
import { listContainer, listItem } from '@/lib/motion';
import { useRouter } from '@/state/router';
import { Icon } from '@/components/ui/Icon';
import { ToolCard } from '@/components/ui/ToolCard';
import { EmptyState } from '@/components/ui/Controls';
import { CATEGORIES, TOOLS, searchTools, type ToolCategory } from '@/tools/registry';

export function ToolsScreen() {
  const { navigate } = useRouter();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ToolCategory | 'All'>('All');
  const results = useMemo(() => searchTools(query, category), [query, category]);

  return (
    <div data-testid="tools-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 px-4 pb-2.5 pt-[max(env(safe-area-inset-top),16px)] backdrop-blur-xl">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[27px] font-semibold tracking-[-0.028em] text-ink">Tools</h1>
          <span className="tnum text-meta text-muted">10 offline</span>
        </div>
        <label className="mt-3 flex min-h-[44px] items-center gap-2 rounded-xl border border-line bg-surface px-3 focus-within:border-accent/60">
          <Icon name="search" size={16} className="shrink-0 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search merge, compress, sign…"
            aria-label="Search tools"
            data-testid="tools-search"
            className="h-[42px] w-full min-w-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted/70"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              data-testid="tools-search-clear"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-ink"
            >
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </label>
        <div className="-mx-4 mt-2.5 flex gap-1.5 overflow-x-auto px-4 pb-0.5 no-scrollbar" role="tablist" aria-label="Tool categories">
          {CATEGORIES.map((item) => {
            const active = item === category;
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(item)}
                data-testid={`tools-filter-${item.toLowerCase()}`}
                className={`min-h-[44px] shrink-0 rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
                  active
                    ? 'border-accent bg-accent text-white shadow-accent'
                    : 'border-line bg-surface text-muted hover:text-ink'
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>
      </header>

      <div className="px-4 pb-6 pt-3">
        <p className="mb-3 flex items-center gap-1.5 text-meta text-muted" data-testid="tools-count">
          <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
          <span className="tnum">
            {results.length} {results.length === 1 ? 'tool' : 'tools'}
            {category !== 'All' ? ` in ${category}` : ''}
          </span>
          <span className="text-muted/70">· all local</span>
        </p>
        {results.length > 0 ? (
          <motion.div variants={listContainer} initial="initial" animate="animate" className="grid grid-cols-2 gap-2.5">
            {results.map((tool) => (
              <motion.div key={tool.id} variants={listItem} className="min-w-0">
                <ToolCard tool={tool} layout="grid" onPress={() => navigate(tool.route)} />
              </motion.div>
            ))}
          </motion.div>
        ) : (
          <EmptyState
            icon="search"
            title="No tools match"
            description={`Nothing found for “${query}”. Try “compress”, “sign” or clear the filters.`}
            testId="tools-empty"
            action={
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('All');
                }}
                data-testid="tools-reset"
                aria-label="Reset filters"
                className="min-h-[44px] w-full rounded-xl border border-line bg-card text-[13px] font-semibold text-ink"
              >
                Reset filters
              </button>
            }
          />
        )}

        <div className="mt-6 rounded-2xl border border-line bg-surface p-3.5">
          <div className="flex items-center gap-2">
            <Icon name="sparkles" size={15} className="text-accent" />
            <p className="text-[12.5px] font-semibold text-ink">Every tool ships with a sample</p>
          </div>
          <p className="mt-1 text-[11.5px] leading-[16px] text-muted">
            Open any tool and tap “Load sample” to process a real, multi-page PDF generated on your device.
          </p>
          <button
            type="button"
            onClick={() => navigate('/tool/merge')}
            data-testid="tools-try-merge"
            aria-label="Try merging sample PDFs"
            className="mt-2.5 flex min-h-[40px] items-center gap-1.5 rounded-xl border border-accent/30 bg-accent-soft px-3 text-[12.5px] font-semibold text-accentink"
          >
            Try Merge with samples
            <Icon name="arrow-right" size={14} />
          </button>
        </div>
        <p className="mt-4 text-center text-[10.5px] leading-[15px] text-muted/80">
          {TOOLS.length} tools · pdf-lib + pdf.js · no network calls
        </p>
      </div>
    </div>
  );
}
