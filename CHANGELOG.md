# Changelog

All notable changes to PageForge. The app version shown in **Settings → About** is
`versionName` from `package.json`, mirrored into `android/app/build.gradle` with the matching
`versionCode`.

## 1.1.2 — 2027-01-01 (`versionCode 6`)

Fixes for the device report: lag when switching screens/tools, and the app going fully black
after processing a large document (repro: `English 0386.pdf`, 239 pages / 23.6 MB).
Full audit: [`docs/bug-hunt-1.1.2.md`](docs/bug-hunt-1.1.2.md).

- **Black screen after big files — fixed at the memory root.** Thumbnails render only when they
  scroll into view (`IntersectionObserver`), cancel their work on unmount, and return revocable
  blob URLs instead of base64 strings that lived forever. Every raster is clamped to 2600 px per
  side and pdf.js pages are cleaned after each render.
- **A crash can no longer blank the app.** A screen-level error boundary names the failure and
  offers *Try again* / *Go to Files*, keeping the shell and bottom navigation alive.
- **Reader opens a 23 MB file without the freeze.** Document facts now come from a pdf.js read that
  races the old pdf-lib parse, so the first page paints instead of waiting for a full inspection.
- **Smoother paging and navigation.** Page swaps cross-fade while the previous page stays visible,
  the selected thumbnail lifts, tool tiles and file rows get press feedback, and the screen exit
  animation is 120 ms so taps land sooner.
- **Files screen stops pre-reading huge PDFs** for 40 px previews; the text index repaints progress
  every 5 pages instead of every page.

Verification: `tsc` clean, **203 tests / 30 files** green (3 new resilience probes), and a new
120-page engine audit exercising 15 functions (`src/__tests__/engine-scale.test.tsx`).

## 1.1.1 — 2026-12-31 (`versionCode 5`)

Fixes from auditing the installed 1.1.0 build on a real phone.

- **Keyboard no longer hides the primary action.** The Android shell was missing
  `@capacitor/keyboard`, so on Android 15 edge-to-edge the WebView never shrank when the
  keyboard opened and sticky tool footers ("Save details") disappeared behind it. The plugin is
  installed with `resize: 'body'` (plus `resizeOnFullScreen`), which is the supported fix.
- **Single focus ring.** The generic `:focus-visible` outline (2px, offset 2px) also applied to
  text inputs, so a focused field drew its own wrapper border *and* an offset ring. Inputs now
  rely on the wrapper's accent border, which is drawn at the same radius.
- **Fields meet the 48px rule.** Text fields were 46px tall with a 44px input; both are 48px now.
- **Home and Files pins are opaque.** The 2×2 quick-tool cards use the vertical card (titles were
  truncated to "M…"), and both pinned import bars sit on an opaque canvas surface instead of
  letting list rows show through.
- **Edit Metadata explains a path-shaped title.** Word and some print drivers store the source
  path as the PDF title; the tool now says so and offers to clear or rewrite it.

## 1.1.0 — 2026-12-31 (`versionCode 4`)

The whole-app redesign: every screen was designed before it was built, two research-informed
options were produced per screen, and only the picked option was implemented.

### Screens

- **Home** — search-first dashboard (option C): one field searches all 15 tools *and* your
  files, shortcut chips (`All 15`, Compress, Merge, Split, Organize), a "Jump back in" card with
  a real progress bar, a 2×2 quick-tool grid, a privacy footer and a pinned **Import a PDF**.
- **Tools** — sectioned tile grid (option G): live `15 offline` counter (the old header claimed
  "10"), colour-filled category chips, one section per category with a hairline rule, and an
  honest "No tools match → Reset filters" state.
- **Files** — lean rows with a pinned import (option I): name search, one slim storage line
  instead of a card, `All N` / `Created here` chips with a Newest → Name → Size toggle,
  Today / Yesterday / Earlier groups, and rows that stream their real first page.
- **Settings** — expressive dashboard (option L): two live theme previews, a capacity meter with
  tinted `imported` / `created here` chips, a self-test card that names its own state
  (Ready / Verifying / Passed / Issues), a 2×2 privacy grid and an About row that expands.
- **Reader** — document-first with a page rail (option N): the header describes the document
  (`N pages · size · local`), a floating page badge, a thumbnail rail plus a Pages grid, a
  two-row toolbar (scrubber, then Zoom −/+, Fit, Pages) and a one-time
  "Opened at the last page you read" note.

### Reading progress

- New `src/lib/progress.ts`: per-document page position with clamping, a 40-entry cap and a safe
  path for corrupt payloads. The Reader saves on every page change, opens at the stored position
  unless an explicit `?page=` link wins, and `resumeTarget()` only offers documents that still
  exist in the library.

### Accessibility and touch

- Every interactive control is now at least **48 × 48 px** (36 class-level fixes across 19
  files) while the visible element can stay small.
- Removed all 27 `hover:` utilities from 15 files: hover never fires in the Android WebView, so
  those states were dead code that only made controls look sticky on long-press.

### Verification

- `npx tsc --noEmit` clean, **199 tests across 29 files** (`npm test`), production build and
  `npx cap sync android` both clean.
- CI (push + manual dispatch) builds release **and** debug APKs and runs two device stages on an
  API 35 emulator: the Maestro merge flow, and `e2e/tab-check.mjs` which taps the Files and
  Settings tabs through UiAutomator, opens a stored document to check the new Reader chrome, and
  publishes the on-screen labels as a CI annotation (the only log channel available here).
- New suites: `home`, `tools`, `files`, `settings`, `reader`, `progress`.

## 1.0.2 — earlier

- Ten tools plus the reader, offline engine, result sheets, self-test, theme/motion settings.
