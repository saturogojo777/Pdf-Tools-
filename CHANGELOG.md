# Changelog

All notable changes to PageForge. The app version shown in **Settings → About** is
`versionName` from `package.json`, mirrored into `android/app/build.gradle` with the matching
`versionCode`.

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
