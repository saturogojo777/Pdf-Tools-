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

---

## 2026-12-29 — mobile UI research refresh (redesign round)

Re-read the current platform guidance before drawing new options. Sources:

- Material 3 / M3 Expressive component + token guidance (48 dp touch targets, surface
  container ladder instead of drop shadows, shapes: 4/8/12/16/20/28/32/48 dp, navigation
  bar 3–5 destinations, one FAB maximum, 4 dp spacing grid, edge-to-edge insets)
  — m3.material.io, `floow.design/blog/material-design-3-guide`,
  `github.com/canine-labs/m3-expressive-design-md`, `saglitz.com/design/material-3`
- Mobile UX checklists (thumb zone, 75 % of touches are thumb, hidden navigation halves
  discoverability per NN/g, one primary action per screen, loading/empty/offline/error as
  four distinct designs, labels beside icons, 8 dp between targets)
  — `designstudiouiux.com`, `kwiboo.com`, `typenorm.com`, `forasoft.com`, `equinetacademy.com`

### Do

1. **48 × 48 dp targets on Android** (not 44). 44 is the iOS number. Visible glyph may
   stay 20–24 dp as long as the hit area is 48.
2. **Bottom bar with 3–5 labelled destinations** — we have 4 (Home, Tools, Files,
   Settings). Keep it, keep labels.
3. **Primary action in the bottom third**, full-width, ≥48 dp tall, pinned above the
   safe-area inset. Destructive actions stay out of the resting-thumb path.
4. **One job per screen.** Home answers "what do I do now?", not "here is everything".
5. **Depth through tonal surfaces**, not shadows: canvas → surface → raised surface,
   hairline borders at 1 dp. Shadows only for things that truly float (sheets, FAB).
6. **Shape tension**: pills for actions/chips, 20–28 dp for cards and sheets, small
   8–12 dp inside dense rows. One radius everywhere reads as a template.
7. **Every screen needs four states**: loading (skeleton, not spinner), empty (say what
   will appear + one action), offline/offline-adjacent (what still works), error (plain
   language + retry + keep the user's input).
8. **Labels under icons** — icon-only navigation forces guessing.
9. **Type scale that signals priority**: display 28–34 / title 20–22 / body 14–15 /
   meta 11.5–12. Tabular numerals for sizes, counts and page numbers.
10. **Search becomes navigation once a library passes ~15 items** — we now ship 15 tools
    and 15 is exactly where a search field earns its place.
11. **Skeletons for library work**, real progress for engine work (we already report
    engine-driven progress only — never fake timers).
12. **Respect insets**: `env(safe-area-inset-*)` on every sticky bar and sheet footer.

### Don't

1. **No hamburger for primary navigation** — hidden navigation roughly halves
   discoverability.
2. **No more than 5 bottom destinations**, no unlabelled icons, no shifting positions.
3. **No web behaviour**: hover states, text selection, long-press callouts, pull-to-
   refresh, rubber-band scroll, tap-highlight squares, ±300 ms zoom delay.
4. **No sub-48 dp controls**, no targets that share an edge with a neighbour without
   8 dp of breathing room.
5. **No colour-only status** (error = icon + words + colour), no grey-on-grey text.
6. **No stacked elevations**, no glassmorphism, no gradient-everywhere. One accent
   gradient maximum per screen (the brand mark).
7. **No second primary action** competing with the screen's main CTA.
8. **No decorative animation** that delays input; motion is 150–300 ms and respects
   `prefers-reduced-motion`.
9. **No fixed heights that clip enlarged system text** — check 200 % font size.
10. **No empty screen without a way out** (import, sample file, or a first action).

### Audit of the current build against those rules

| Rule | Current state | Action |
|---|---|---|
| 48 dp Android target | 42 controls at 44 px, only 4 at 48 px | bump interactive rows to 48 px during the redesign |
| 3–5 labelled tabs | 4 labelled tabs ✓ | keep |
| One primary action | Home has quick tools + recent + stats + CTA sample | pick one hero action |
| Tonal depth | mostly hairline borders ✓, but 18 files still carry `hover:` | strip hover from touch surfaces |
| Four states per screen | tools have empty/running/error ✓, Files lacks an inline status strip | add during Files pass |
| Search as navigation | Tools screen has search; Home does not, at 15 tools | Home gets search (option B direction) |
| Honest copy | Home still says "Ten tools" while shipping 15 | make it count-driven |
| Bottom-third CTA | tool footers ✓, home relies on scrolling | anchor the hero action low |

### Approved screens

- **Home — option C** ("search-first, thumb-first"), picked 2026-12-29 from
  `design/redesign/home-option-c.png`. Implemented in `src/screens/HomeScreen.tsx`:
  brand row + Offline pill + 48 px theme button, one search field over tools *and*
  files, shortcut chips (`All 15`, Compress, Merge, Split, Organize), `Jump back in`
  resume card driven by real reading progress, 2×2 tool grid, footer privacy line and
  the pinned `Import a PDF` action.
- Supporting work shipped with it: `src/lib/progress.ts` (reading position, capped,
  corrupt-payload safe) and the reader now opens at the stored page and saves progress.
- Global rule applied app-wide: every interactive control is now ≥48 px tall
  (`Button` sm/md, `IconButton`, rows), matching the Android guidance instead of 44 px.
- **Tools — option G** ("sectioned tile grid"), picked after the E/F hybrid round from
  `design/redesign/tools-option-g.png`. Implemented in `src/screens/ToolsScreen.tsx`:
  live `15 offline` counter, one search field, colour-filled chips (`All 15` + the five
  categories), then a section per category with an uppercase label + hairline rule and a
  two-column tile grid (gradient icon chip, title, one-line description, chevron).
  Empty results keep the "Reset filters" recovery path.
- **Files — option I** ("lean rows + pinned import"), picked from
  `design/redesign/files-option-i.png`. Implemented in `src/screens/FilesScreen.tsx`:
  live `N files` counter, a name search field, one slim storage line (label + `used of
  200 MB` + 6 px meter) instead of a card, `All N` / `Created here` chips with a
  Newest → Name → Size sort toggle, Today / Yesterday / Earlier groups, rows that stream
  their real first-page preview through `readBytes`, and a pinned `+ Import PDFs` pill in
  the thumb zone (new `PdfPicker trigger` render prop). Search misses get their own
  "Clear search" recovery state.
- **Settings — option L** ("expressive dashboard"), picked from
  `design/redesign/settings-option-l.png`. Implemented in `src/screens/SettingsScreen.tsx`:
  Appearance leads with two real theme previews (selected one gets a ring + check badge)
  over a three-way motion segment; Storage shows a 38%-style capacity meter with tinted
  "imported" / "created here" chips and a rose clear row; Verification names its own state
  (Ready to verify / Verifying / All checks passed / Issues found) with Merge-Protect-Render
  tiles; Privacy is a 2×2 tinted grid; About is a single row that expands, and the version
  stays readable while collapsed.
- **Reader — option N** ("document-first + page rail"), picked from
  `design/redesign/reader-option-n.png`. Implemented in `src/screens/ReaderScreen.tsx`:
  the header answers "what is this file" (`N pages · size · local`) while the current
  position lives on the canvas badge, the page rail and the scrubber; the toolbar is two
  rows (scrubber + prev/next, then zoom −/+, Fit, Pages); Pages opens a 3-column grid
  sheet; a rail window (7 pages, all pages under 40) keeps renders bounded; and a one-time
  "Opened at the last page you read" note explains why the file did not start at page 1.
- The whole-app redesign is therefore complete: Home C · Tools G · Files I · Settings L ·
  Reader N, all on the same 48px / tonal-surface / four-state rules.

### Device coverage (post-redesign)
- `e2e/maestro/smoke.yaml` drives Home → Tools → Merge → back on the CI emulator.
- `e2e/tab-check.mjs` runs afterwards: it restarts the app, asserts the shell, taps the Files
  and Settings tabs by exact UiAutomator label, opens the first stored document to assert the
  Reader chrome (document meta, page rail, no bottom nav), then backs out. It exists because
  Maestro's text selector cannot address the WebView bottom nav (content-desc only).
- The script also publishes a "Home probe" annotation with the real on-screen labels, which is
  how the earlier "Launcher isn't responding" ANR flake was identified; it now dismisses ANR
  dialogs and waits until the app owns the window before either check runs.

### Fixes found by auditing the installed APK (v1.1.0 screenshots)
- Home's 2×2 quick tools were still using the horizontal `ToolCard`, so in a ~197 px column the
  title collapsed to "M…", "Co…" — they now use the vertical card (icon above label).
- The pinned "Import a PDF" / "Import PDFs" bars had transparent backgrounds, so list content
  showed through and looked clipped. Both now sit on an opaque canvas surface with a hairline,
  which is also why the screenshots' bottom card looked cut in half.

### Fixes from the second on-device audit (v1.1.0 → 1.1.1)
- Text fields: the global `:focus-visible` ring (2px, offset 2px) stacked on the field's own
  wrapper border, so a focused input showed two misaligned rounded rectangles. Inputs now show
  focus through the wrapper only; fields are 48px tall (were 46/44).
- Keyboard: without `@capacitor/keyboard`, Android 15 edge-to-edge never shrank the WebView when
  the keyboard opened, and sticky tool footers vanished behind it. The plugin now runs with
  `resize: 'body'` + `resizeOnFullScreen`.
- Edit Metadata warns when the stored title is a filesystem path (Word/print drivers do this),
  because that is what every PDF viewer will show.
