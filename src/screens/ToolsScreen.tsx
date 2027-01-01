import { motion } from 'framer-motion';
import { pressable } from '@/lib/motion';
import { useMemo, useState } from 'react';
import { listContainer, listItem } from '@/lib/motion';
import { useRouter } from '@/state/router';
import { EmptyState } from '@/components/ui/Controls';
import { Icon } from '@/components/ui/Icon';
import { CATEGORIES, TOOLS, searchTools, type ToolCategory, type ToolDefinition } from '@/tools/registry';

/** Categories in their canonical order, without the "All" pseudo-category. */
const GROUPS = CATEGORIES.filter((item): item is ToolCategory => item !== 'All');

interface Section {
  category: ToolCategory;
  tools: ToolDefinition[];
}

/**
 * Tools catalogue — approved option G: one search field and category chips over a
 * sectioned two-column tile grid, so every tool is reachable in one scroll.
 */
export function ToolsScreen() {
  const { navigate } = useRouter();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<ToolCategory | 'All'>('All');

  const results = useMemo(() => searchTools(query, category), [query, category]);
  const sections = useMemo<Section[]>(() => {
    const matches = new Set(results.map((tool) => tool.id));
    return GROUPS.map((group) => ({
      category: group,
      tools: TOOLS.filter((tool) => tool.category === group && matches.has(tool.id)),
    })).filter((section) => section.tools.length > 0);
  }, [results]);

  const trimmed = query.trim();

  return (
    <div className="pb-6" data-testid="tools-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 px-4 pb-2.5 pt-[max(env(safe-area-inset-top),16px)] backdrop-blur-xl">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[27px] font-semibold tracking-[-0.028em] text-ink">Tools</h1>
          <span className="tnum text-meta text-muted" data-testid="tools-count">
            {TOOLS.length} offline
          </span>
        </div>

        <label className="mt-3 flex h-12 items-center gap-2 rounded-full border border-line bg-surface px-3.5 focus-within:border-accent/60">
          <Icon name="search" size={16} className="shrink-0 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search merge, compress, sign…"
            aria-label="Search tools"
            data-testid="tools-search"
            className="h-12 w-full min-w-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted/70 [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              data-testid="tools-search-clear"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-muted"
            >
              <Icon name="close" size={15} />
            </button>
          ) : null}
        </label>

        <div
          className="-mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label="Tool categories"
        >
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
                className={`flex min-h-[48px] shrink-0 items-center rounded-full border px-3.5 text-[12.5px] font-semibold transition-colors ${
                  active ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-muted'
                }`}
              >
                {item === 'All' ? `All ${TOOLS.length}` : item}
              </button>
            );
          })}
        </div>
      </header>

      <div className="px-4 pt-3">
        {sections.length > 0 ? (
          <div className="space-y-5">
            {sections.map((section) => (
              <section key={section.category} data-testid={`tools-section-${section.category.toLowerCase()}`}>
                <div className="mb-2.5 flex items-center gap-2.5">
                  <p className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    {section.category} · {section.tools.length}
                  </p>
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                </div>
                <motion.div
                  variants={listContainer}
                  initial="initial"
                  animate="animate"
                  className="grid grid-cols-2 gap-3"
                >
                  {section.tools.map((tool) => (
                    <motion.div key={tool.id} variants={listItem} className="min-w-0">
                      <motion.button
                        type="button"
                        whileTap={pressable.whileTap}
                        transition={pressable.transition}
                        onClick={() => navigate(tool.route)}
                        data-testid={`tool-card-${tool.id}`}
                        aria-label={`Open ${tool.title}. ${tool.description}`}
                        className="flex h-full min-h-[132px] w-full min-w-0 flex-col items-start gap-2 rounded-[20px] border border-line bg-surface p-3 text-left"
                      >
                        <span
                          className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${tool.gradient} text-white`}
                          aria-hidden="true"
                        >
                          <Icon name={tool.icon} size={17} strokeWidth={2} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14.5px] font-semibold leading-[19px] tracking-[-0.012em] text-ink">
                            {tool.title}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] leading-[15px] text-muted">
                            {tool.short}
                          </span>
                        </span>
                        <span className="flex w-full items-center justify-end text-muted" aria-hidden="true">
                          <Icon name="chevron-right" size={14} />
                        </span>
                      </motion.button>
                    </motion.div>
                  ))}
                </motion.div>
              </section>
            ))}

            <p className="pt-1 text-center text-[10.5px] leading-[15px] text-muted/80" data-testid="tools-footnote">
              Every tool runs on this phone · pdf-lib + pdf.js · no network calls
            </p>
          </div>
        ) : (
          <div className="pt-6">
            <EmptyState
              icon="search"
              title="No tools match"
              description={
                trimmed.length > 0
                  ? `Nothing found for “${trimmed}”. Try “compress”, “sign” or clear the filters.`
                  : 'No tool in this category yet. Pick another category to keep browsing.'
              }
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
                  className="min-h-[48px] w-full rounded-xl border border-line bg-surface text-[13px] font-semibold text-ink"
                >
                  Reset filters
                </button>
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
