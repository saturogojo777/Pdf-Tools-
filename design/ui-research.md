# PageForge — UI/UX & Motion Research (and locked visual direction)

Research date: 2026-12-28. Applies to the React + Tailwind + Framer Motion app in `src/`,
shipped to Android through Capacitor. All findings are used as **constraints for the
implementation**, not decoration.

## 1. Locked direction (approved by the user)

The user reviewed two AI-generated options for Home, Tools and Merge + result sheet and
approved **option 1** for all three. The approved direction is:

- Deep obsidian canvas (`#0B0D12`) with *raised* card surfaces (`#131720`) and hairline
  `1px` borders (`#1C2230`) — dark mode with its own palette, never pure black on black.
- **Large display headline** as the primary visual anchor on Home
  ("PDF work, / without the cloud."), muted second line.
- 2-column cards with a **squarish accent icon tile** (indigo `#6366F1`, emerald `#10B981`,
  amber `#F59E0B`, rose `#F43F5E`) + title + one grey description line.
- **Stat strip** for trust signals (`On device 24.8 MB` | `Uploaded 0`) — privacy made visible.
- Bottom nav: 4 tabs, active tab = filled indigo pill with white icon + label.
- Tabular numerals for all sizes/page counts; 1px borders instead of shadows for structure.
- Result sheet: emerald check, stat row (Pages / Size / Saved %), pinned indigo primary CTA,
  two-up secondary row, quiet `Done`, and the line "Never uploaded · processed on device".

Approved artefacts: `design/mockups/01-home.png`, `design/mockups/02-tools.png`,
`design/mockups/03-merge.png`.

## 2. Research findings → product rules

### Bottom sheets (NN/g, intepocket, envydesign)
- A sheet is **transient progressive disclosure**, never a page replacement or long-form reader.
- Ship a **visible Close (X) button** with an accessible label — never rely on the drag handle
  or scrim tap alone. (This is exactly the emulator bug we hit: the `Done` assert failed and we
  fixed it by pinning the footer, not by removing the affordance.)
- Height strategies: content-fit, max-height + internal scroll, or half→full expandable.
  Pick one per sheet and test with the largest font scale.
- One sheet at a time. Focus trap + Escape only for modal sheets. Respect
  `env(safe-area-inset-bottom)`; keep the sheet surface **lighter** than the page behind it.
- Actions belong in a **pinned footer** so they are always reachable and always on-screen.

### Thumb zone & targets (parachutedesign, socialscript)
- Green zone = bottom centre → primary actions live in the bottom 30–40% of the viewport.
- Sticky CTA bar roughly 100–150px above the bottom edge, above the safe area.
- Minimum **44×44pt (48×48dp)** targets with ≥8px gaps; destructive actions moved out of the
  easy-reach zone (Protect → "Remove password" needs confirmation, never one tap).
- Bottom nav: 3–5 destinations, each **icon + label**, active state not colour-only.

### Motion & perception (designstudiouiux, ux-design-agency)
- Tap feedback 120ms; sheet/route transitions 240–280ms; list stagger 30–50ms, capped so a
  12-item list never takes more than ~400ms total.
- Skeleton screens beat spinners for anything that reads the file system or rasterises pages.
- Success is a *moment*: check-mark draw + number count-up, then the action row settles.
- Every animation is wrapped by `prefers-reduced-motion` → instant state change, no movement.

### Platform reality (Android 15 edge-to-edge, dynamic type)
- Pad for system bars + display cutout; the sheet footer must sit above the gesture bar.
- Test at 390×844 and 412×915 with the system font at maximum.
- Status is never colour-only: pair emerald/amber with text or an icon.

## 3. Screen-by-screen spec (14 screens)

| # | Screen | Key layout decision | Primary action placement |
|---|---|---|---|
| 1 | Home `/` | Display headline, 2×2 quick tools, stat strip, recent files | Quick cards mid-screen; nav at bottom |
| 2 | Tools `/tools` | Search + filter chips + 2-col grid of 10 tools | Tap card → tool route |
| 3 | Files `/files` | Recent/outputs list, size + page meta, empty state with CTA | Row → Reader; trash per row |
| 4 | Settings `/settings` | Theme toggle, storage usage, privacy block, version | Toggles inline, 44px rows |
| 5 | Reader `/reader` | Page canvas, zoom controls, page indicator | Bottom pager + zoom bar |
| 6 | Merge `/tool/merge` | Ordered file list with drag handles + Add more | Sticky "Merge N files" CTA |
| 7 | Split `/tool/split` | Thumbnail grid + range input + mode chips | Sticky "Split" CTA |
| 8 | Compress `/tool/compress` | Quality preset radio cards with estimated size | Sticky "Compress" CTA |
| 9 | Organize `/tool/organize` | Page grid, long-press drag, rotate/delete per page | Sticky "Apply order" CTA |
| 10 | Images→PDF `/tool/images-to-pdf` | Image grid with order numbers + page size select | Sticky "Create PDF" CTA |
| 11 | PDF→Images `/tool/pdf-to-images` | Page grid + format/DPI chips | Sticky "Export images" CTA |
| 12 | Protect `/tool/protect` | Password fields, permission checkboxes, strength meter | Sticky "Protect PDF" CTA |
| 13 | Markup `/tool/markup` | Text + colour + opacity controls, live preview | Sticky "Apply watermark" CTA |
| 14 | Sign `/tool/sign` | Signature pad / typed name, page + position selection | Sticky "Place signature" CTA |

Cross-cutting functions to design in every screen: file pick, tool params, progress,
result sheet, empty state, error state.

## 4. Chosen option per screen

Two AI-generated directions were produced for every screen; the saved file is the option the
user picked. Review all of them in one page: `design/gallery.html` (self-contained, opens offline).

| # | Screen | File | Picked |
|---|---|---|---|
| 01 | Home (dark) | `mockups/01-home.jpg` | option 1/2 |
| 02 | Tools catalogue | `mockups/02-tools.jpg` | option 1/2 |
| 03 | Merge + result sheet | `mockups/03-merge.jpg` | option 1/2 |
| 04 | Split / extract | `mockups/04-split.jpg` | option 2/2 |
| 05 | Compress | `mockups/05-compress.jpg` | option 2/2 |
| 06 | Organize pages | `mockups/06-organize.jpg` | option 2/2 |
| 07 | Images → PDF | `mockups/07-images-to-pdf.jpg` | option 1/2 |
| 08 | PDF → Images | `mockups/08-pdf-to-images.jpg` | option 2/2 |
| 09 | Protect / unlock | `mockups/09-protect.jpg` | option 1/2 |
| 10 | Watermark (markup) | `mockups/10-markup.jpg` | option 2/2 |
| 11 | Sign | `mockups/11-sign.jpg` | option 1/2 |
| 12 | Reader | `mockups/12-reader.jpg` | option 1/2 |
| 13 | Files | `mockups/13-files.jpg` | option 2/2 |
| 14 | Settings | `mockups/14-settings.jpg` | option 2/2 |
| 15 | Home (light theme) | `mockups/15-home-light.jpg` | option 1/2 |
| 16 | Empty state | `mockups/16-empty-state.jpg` | option 2/2 |
| 17 | Processing | `mockups/17-processing.jpg` | option 1/2 |
| 18 | Error | `mockups/18-error.jpg` | option 2/2 |

Mockups were generated with an image model. They are **visual reference only**: all text,
numbers and micro-copy in the shipping app are still rendered from real state (real page
counts, real byte sizes, real compression ratios), and no mockup pixels are shipped.

## 5. Implementation mapping

- Tokens → `tailwind.config.*` + CSS variables; the approved palette replaces ad-hoc colours.
- Sheets → `src/components/ui/Sheet.tsx` (already portal-based, pinned footer, visible close).
- Motion → `src/lib/motion.ts` (shared durations/easings; add reduced-motion guard).
- Every interactive element keeps `data-testid` + `aria-label`; Maestro flow stays id-based.

## 6. Implementation status

Applied in code (commit `feat(ui): approved visual direction`):

- `tailwind.config.js` — display type scale raised to 34/36px, tight tracking (hero headline).
- `src/components/ui/StatStrip.tsx` — new: one raised surface, hairline-divided cells, icon + label +
  tabular value. Home now uses Files / On device / Uploaded in that strip.
- `src/components/ui/Controls.tsx` — `Segmented` active state is the filled indigo pill from the mockups.
- `src/components/shell/BottomNav.tsx` — active tab is a filled indigo pill with white icon + label.
- `src/components/ui/ToolCard.tsx` — grid cards sit on `surface` (#131720) with 40px icon tiles.
- `src/screens/ToolsScreen.tsx` — two-column grid, filled indigo filter chips, countline
  “N tools · all local” with the emerald dot.
- `src/screens/FilesScreen.tsx` — rows grouped under Today / Earlier, output tag restyled.
- `src/state/toast.tsx` — icon + 3px tone bar status pill (never colour alone), dismiss glyph.

Second increment (same pass):

- `src/components/ui/Controls.tsx` — `EmptyState` is now the approved empty-state card: solid
  surface, tinted indigo ring around the icon, no dashed border.
- `src/tools/shared.tsx` — `RunningPanel` is a determinate ring (SVG bound to the engine's own
  progress fraction) + percent + engine label + "On this device · nothing uploaded";
  `ErrorBanner` is the approved inline error card with a rose icon tile and a collapsible
  "Technical details" row that prints the real error code.
- `src/screens/ReaderScreen.tsx` — bottom controls are a floating rounded bar with the page
  scrubber, page counter, file size and zoom cluster inside it.
- `src/screens/SettingsScreen.tsx` — storage now has a stacked, two-segment bar with a legend
  (Imported / Created here) built from real byte totals per document kind.
- `src/index.css` + `tailwind.config.js` — new `accentink` token so indigo link/badge text flips
  from #A5A8FF (dark) to #4F46E5 (light) instead of failing contrast in the light palette.

Third increment:

- `src/tools/SplitTool.tsx` — approved selection strip: live count badge, chosen ranges,
  "Select all" and a new "Clear" action (`split-clear`), both 44px tall.
- `src/tools/ProtectTool.tsx` — password strength is a four-segment meter plus a text label
  and character count (never colour-only).
- `src/tools/MarkupTool.tsx` — page-number placement is a 3x2 page-position picker (real
  radio group) instead of two segmented controls; colour swatches use the approved ring.
- Accessibility sweep: every control is now at least 44x44 — `Button` sm, `IconButton` sm,
  `Toggle` (30px track inside a 44px hit area), stepper buttons, search clear, inline text
  actions, chips and segmented tabs. 21 class-level fixes, 0 remaining sub-44 controls.
- `src/__tests__/a11y.test.tsx` — new regression suite: every control on `/`, `/tools`,
  `/files`, `/settings`, `/tool/merge`, `/reader` must expose an accessible name, and
  `/`, `/tools`, `/settings` must not repeat a `data-testid`.

Still to apply: an inline status strip on Files, and a per-screen light-theme pass.
