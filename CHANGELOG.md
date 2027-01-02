# Changelog

All notable changes to PageForge. The app version shown in **Settings → About** is
`versionName` from `package.json`, mirrored into `android/app/build.gradle` with the matching
`versionCode`.

## 1.13.0 — 2027-01-02 (`versionCode 21`)

OCR speed. The engine was correct but wasteful: every page was rasterised at 300 dpi and recognised on
one worker, which on a mid-range phone is the difference between "a few seconds each" and a coffee
break.

- **200 dpi is the new default, and the resolution is now a choice.** 300 dpi on A4 is 8.7 megapixels
  per page and tesseract's cost scales with pixels. 200 dpi is the floor where normal 10-12 pt print
  survives, at **56% of Sharp's pixels**; 150 dpi is there for dense typed pages. The screen says
  exactly that instead of a vague "quality" label, and shows the current dpi next to the chips.
- **Two recognition lanes, but only on a phone that can spare them.** Four pages or more are read on
  two lanes when the device reports at least four cores; a two- or three-core phone stays on one,
  because the harness showed two WASM workers at full tilt starving the WebView's own thread until the
  screen stopped answering. Lanes: each lane renders its own page
  and runs its own tesseract worker (its own WASM heap), and results are written back in page order
  whatever order the lanes finish in. Two is the ceiling on purpose — two 200 dpi A4 canvases plus two
  WASM heaps is what a mid-range phone survives.
- **A lane pool, not a second engine.** `ocrTesseract` now keeps up to two workers per language set and
  a fair queue for them, so a lane never blocks on a busy worker, and Cancel terminates every one of
  them.
- **A dead worker can no longer hang the screen.** `tesseract.js` never settles its promise when its
  WASM worker dies — found on the emulator, where a per-page `setParameters` call asked for an
  init-only tesseract variable (`tessedit_do_invert`) and wedged the worker. That call is gone, and
  every page now runs under a watchdog (90 s minimum, scaled by megapixels) that fails with a readable
  message instead of an endless "reading text". Cancel now wins even against a promise that never
  settles, because the page run is raced against the abort signal.
- **A wedged lane can no longer poison the next attempt.** The device trace showed the real chain:
  the first run wedged inside the engine call, and because that promise never settled its lane was
  never released, so the second run waited on a lane that would never come free — forever. Lane waits
  are now bounded (120 s, with a readable error), and any failure drops that worker so the next page
  builds a fresh engine instead of reusing a dead one.
- **The language models ship uncompressed, and the app checks they are there.** The device harness
  proved the real reason OCR never worked in the Android WebView: `${lang}.traineddata.gz` answered
  **404**, because AAPT2 unpacks `*.gz` assets while packaging the APK. tesseract.js does not surface
  a missing model — its worker simply never answers, so the studio sat on "loading language
  traineddata". The models are now unpacked at build time (`eng/urd/ara.traineddata`, 16.2 MB raw,
  ~the same APK because assets are deflated in the archive) and a one-request probe checks each
  model before the engine starts, so a build without them says *"the eng language data is missing
  from this build — reinstall PageForge"* instead of hanging.
- **The engine leaves a trace.** `src/engine/ocrTrace.ts` records the last 60 stages (core chosen,
  worker ready, render, engine call, watchdog) in `localStorage`, because a wedged WASM worker stops
  the WebView from answering at all. The emulator job reads that trace back once the app responds and
  annotates it, so a hang names its stage instead of showing a blank warning.
- **Progress is coalesced.** tesseract's logger fires per layout block; forwarding every event
  re-rendered the whole studio (page grid included) on the main thread. Updates are now deduped by
  percent and capped at ~8 per second, and never go backwards.
- **The app measures itself.** The result notes now carry `1.4 s per page at 200 dpi on 2 lanes —
  measured on this device`, and the same number is in the metrics. No estimate, no marketing figure.

Verification: `tsc` clean, **412 tests / 50 files** green. Seven new engine tests pin the behaviour:
200 dpi reaches the rasteriser, at most two pages are ever in flight (measured with a live counter)
while output stays in page order even when lane 2 finishes first, a short document stays on one lane,
an explicit `concurrency: 1` is obeyed, the measured per-page cost lands in the notes and metrics, and
a page failing mid-wave still releases **every** canvas (that test found a real leak: the sibling
lane's bitmap was never released when the other lane threw), progress stays monotonic and under 40
reports for 404 logger events, and Cancel resolves in under two seconds against a recogniser that
never settles. Four tests cover the trace (order, 60-entry cap, storage that throws, unreadable data), four cover the
model probe (exact URL, all present, the missing language named and retried, one probe per set), and one
pins the lane count against the real core count (2 cores → 1 lane, 4+ → 2, short documents → 1).
Two UI tests cover the resolution chips and the measured line in the result. The
emulator job measures the real engine at Fast and again at Balanced, annotating each measured seconds
per page.

## 1.12.0 — 2027-01-02 (`versionCode 20`)

Polish release. No new screen; three things that were already in the app now behave like they belong
there. **B4 (certificate signing) stays deliberately open**: it needs a signing certificate, and a
self-signed one would show "not trusted" in Adobe, so the choice belongs to the user.

- **Files shows the marks.** A row says how many bookmarks its document carries (`3 pages · 1.2 MB ·
  2 bookmarks`), counted in **one** storage read per list refresh rather than once per row, so a
   hundred-file library still renders in a frame.
- **Home has a bookmark shelf.** The three newest bookmarks appear under the resume card with their
  name, document and page; one tap opens the reader *at that page*. Only marks whose document still
  exists are listed, so a deleted file can never leave a dead shortcut.
- **Signing is verified on the device, and says what it is.** The emulator route sweep now opens Sign
  & Annotate, draws ink with real pointer events, drags it onto the page, applies it and requires the
  result sheet — and at the same time asserts that the honest note ("a visible signature stamp, not a
  certificate signature") is on screen. The pad also survives a WebView that refuses pointer capture:
  older WebViews throw there, which used to kill the whole stroke.

Verification: `tsc` clean, **394 tests / 50 files** green. New: `listAllBookmarks`/`bookmarkCounts`
in the store suite, a Home test that opens a mark at page 3 from the shelf, and a Files test that
counts two marks on one row and stays silent on a row with none. Writing those tests found two real
defects: bookmark timestamps could be identical inside one millisecond, which made "newest first"
depend on sort stability (marks now get a strictly increasing stamp), and a red CI run had no way to
name its failing test — the test step now prints every junit failure as a check-run annotation, which
the API can read even when GitHub's log archive cannot be downloaded. Device: route sweep green with
`Signing verified on device`, `Form builder verified on device`, `Bookmark survived a reload`,
`Page cache verified on device`, 21 routes rendered.

## 1.11.0 — 2027-01-02 (`versionCode 19`)

Backlog **B5 part two** — building a form out of a PDF that has none. Fill-only shipped in 1.5.0, and
until now a flat scan or a plain invoice ended at "No fillable fields" and a suggestion to draw on it.

- **Tap the page to place a field.** The tool has two modes now: Fill fields and Add fields. A flat PDF
  opens on Add fields by itself. Every tap drops one standard-size box where your finger landed (the
  box is centred on the tap, so it never hangs off the edge), and the list underneath names it
  `field_1`, `field_2`, ... until you rename it.
- **Three kinds, no fake ones.** Text, checkbox and dropdown. A dropdown asks for its choices
  comma-separated. Signature is deliberately not offered: a signature field without a certificate is a
  lie, so the screen says so and points at Sign & Annotate.
- **Real fields, not a picture.** `addFormFields` writes genuine AcroForm entries with pdf-lib, so the
  saved file can be typed into in Adobe, Xodo or Preview. Coordinates go from the tap, to normalised
  page space, to PDF points with the origin flip — one code path, so the box you see is the box you get.
- **Names cannot break the file.** Names are stripped of control characters, trimmed to 60 characters,
  given a fallback (`field_N`) and de-duplicated with `_2`, `_3` against the document's existing fields.
  A dropdown with no choices is skipped and counted instead of writing an empty field.
- **Existing fields are untouched.** Adding to a real form says how many fields are already there, and
  keeps every one of them.
- **Immediately fillable.** After a build the screen switches to Fill fields, re-reads the document and
  lists the new fields, so the next step is typing, not reopening the file.

Design options: **A (shipped)** tap to place on a full-width page with a list of fields underneath;
**B** a freehand drag-to-size rectangle (precise, but a 40 px drag on a phone is a fight and hits the
scroll gesture); **C** a form-builder sheet with numbers only (x, y, width, height in millimetres) —
exact, and exactly what no one wants on a phone. A wins because one tap is the smallest gesture that
can carry the intent, and the size is adjustable later in any PDF editor.

Verification: `tsc` clean, **391 tests / 50 files** green. `form-builder.test.ts` (5 engine tests)
reopens the output and checks kind, page, and the coordinates of the tap, then fills and flattens the
new fields; it also covers name sanitising and de-duplication, off-page clamping, a dropdown without
choices, an empty build and an impossible page index. `form-tool.test.tsx` gained 3 UI tests: a tap
places and names a box (including the dropdown-choices field appearing and going away), a build lands
the fields and makes them fillable without reopening the file, and adding to a real form keeps its
three existing fields. The touch-target gate rejected the first chips at 44 px, which is why every
button here is 48 px.

On the device, the emulator route sweep now opens Forms, loads the sample invoice, taps the page,
builds the field and requires the result sheet to report the addition.

## 1.10.0 — 2027-01-02 (`versionCode 18`)

Backlog **B2** — personal bookmarks: the other half of navigation. The PDF's own outline has been
readable since 1.3.0, but a bookmark is a page *you* picked, and that had nowhere to live.

- **Mark the page you are on.** A bookmark button in the reader header opens a sheet with the current
  page already selected: type a name (optional) and tap "Bookmark page N". An unnamed mark reads
  "Page N", so nothing has to be typed to be useful.
- **Named marks, one line each.** The sheet lists every mark with its page pill and name in page
  order, marks the page you are currently on with "here", jumps on a tap and deletes with one icon.
  On a marked page the button becomes "Save name", so renaming is the same gesture as adding.
- **Stored on the device, next to the reading position.** `src/lib/bookmarks.ts` keeps 60 marks per
  document and 40 documents, tolerates corrupt JSON, and never blocks a document from opening.
  Nothing is written into the PDF and nothing is uploaded.
- **Visible where it matters.** Bookmarked pages carry a small pin on their thumbnail in the pages
  grid, and the header button carries the count. Deleting a document deletes its bookmarks and its
  saved reading position with it.

Why one sheet and not a sidebar: the reader is thumb-driven, the sheet is already the pattern for
Pages, Contents, Search and Markup, and a mark has exactly two useful verbs, jump and delete.

Verification: `tsc` clean, **383 tests / 49 files** green. `bookmarks.test.tsx` (8 tests) covers the
store (page order, rename-instead-of-duplicate, unnamed labels, 80-character clamp, 60-per-document
cap, per-document clear, corrupt storage) and the screen (empty state, add with a name, add on page 3,
jump back with one tap, delete, survive leaving the reader, clamp a mark past the end of the document,
and purge when the document is deleted). Two stale tests were also fixed on the way: `reader-notes`
clicked a header button that is disabled until the document bytes are in memory, which is why it went
red only on a busy machine.

On the device, the emulator route sweep now also marks a page, names it, reloads the whole WebView and
requires the name to come back out of `localStorage` — a reload throws away every in-memory object, so
that is the only way the row could still be there.

## 1.9.0 — 2027-01-02 (`versionCode 17`)

Backlog **B10** — page previews are remembered, so no grid pays for pdf.js twice.

- **Every page thumbnail is persisted per document.** `thumbStore` gained a keyed page store
  (`p:<docId>:<page>`) capped at **400 entries** (roughly 4 KB each, ~1.6 MB worst case) with an LRU
  index kept next to it, so a long reading session evicts the pages you left behind rather than the
  storage quota. A thumbnail is only reused when the document's byte length still matches the one it
  was captured from, so a replaced file never shows the old file's page.
- **The reader rail and the pages grid read the cache first.** `PageThumb` takes an optional `docId`,
  asks the store before it asks pdf.js, and writes back whatever it did have to render. A 300-page
  document's grid is instant on the second visit and costs nothing on a plane.
- **File rows show the preview on their own.** `FileRow` now owns the saved page-1 lookup (via the new
  `useStoredThumb` hook) instead of every caller fetching a URL and wiring an effect; the Files list,
  the Home search results and the reader all get the same behaviour from one place.
- **Deleting a document deletes its previews.** All 400 slots for that id go with it, in both the
  IndexedDB and the no-storage fallback path.

Why it is one small change and not a new screen: the memory ceiling is the thing that matters on a
phone with a 139 MB scan, and a bounded, self-purging cache is invisible when it works and invisible
when it is empty. Nothing new to learn.

Verification: `tsc` clean, **375 tests / 48 files** green. `thumb-cache.test.tsx` (5 tests) covers the store (round-trip per document, per-page
isolation, LRU eviction past the cap, per-document purge) and the components: a file row paints the
stored preview and never calls `renderPageThumbnailUrl`, a preview captured from different bytes is
ignored, and the reader rail plus pages grid paint their cached pages with **zero** pdf.js renders.
The jsdom harness needed two honest shims first: a blob-URL registry (`URL.createObjectURL` does not
exist in jsdom, so every preview silently fell back to its glyph) and an `IntersectionObserver` that
reports observed nodes as visible (lazy thumbnails otherwise stayed on their skeleton forever).

**Verified on the device, not just in jsdom.** The emulator job's route sweep used to only open every
screen. It now loads a sample through the Files screen, opens the reader, opens the pages sheet,
waits for page 1 to be a real decoded bitmap, leaves, comes back and requires that same page to be
served from the cache — printing each step in the CI annotation.

**Test harness, found because CI went red twice on a green laptop.** Three defects, all in
`src/test/setup.ts`, none in the app: vitest reuses a worker process across test files, so the
in-memory IndexedDB of one file leaked into the next (a saved library where a test expected the empty
state) — each file now gets a factory that was never opened; Testing Library's 1 s poll window is
tight on a runner that is also compiling Gradle, so it is 4 s (still bounded); and the CI workflow now
uploads `artifacts/junit-web.xml` when the step fails, because GitHub's log archive has twice been
undownloadable here and the failing test name was simply lost. The suite was then run three times on
two workers and once with every CPU core saturated and passed 375/375 every time.

## 1.8.0 — 2027-01-01 (`versionCode 16`)

Backlog **B3** — drag selection and text notes: the other half of markup. Until now the reader could
highlight a rectangle and draw with a finger, but it could not attach a thought to the words that
caused it.

- **Drag to select real page text.** `src/engine/textBoxes.ts` maps pdf.js text runs into normalised
  page boxes (viewport matrix included, so zoom and rotation stay correct) and `selectBetween` slices
  them in reading order whichever way the drag goes. `TextSelectionLayer` snaps the pointer to the
  nearest run, so a thumb drag selects whole runs instead of fighting for a character.
- **Notes are standard PDF comments.** A note is written as a `/Text` annotation (the sticky note
  Adobe, Xodo and Preview all render as a popup) with the quoted words in `Contents`, plus a
  `/Highlight` over the exact selection. In `flatten` mode the highlight is baked into the page and
  the comment stays editable — the result notes say exactly that ("Highlights baked into the page;
  notes stay editable comments").
- **Note pins on the page.** Saved notes get a 48 dp pin at the start of their selection; tapping one
  shows the quote and the note with a delete action.
- **Note mode is one page at a time.** Arming it leaves continuous scroll (with a toast explaining
  why) because a note is attached to page text. Pages without a text layer say so — "This page has
  no selectable text — it is probably a scan. Use Highlight instead." — instead of doing nothing.
- **Unsaved work is called out.** Closing markup mode with marks in memory says how many are unsaved
  and that they stay on this screen until "Save markup" is used.

Design options for the screen (user delegated the choice, so the recommended one shipped):
**A (shipped)** a third "Note" tool in the existing markup bar — explicit, one drag, one sheet;
**B** long-press selection like a native reader with a floating toolbar. B feels lighter for
highlighting but has no natural place for "type a note", and long-press over a pinch-zoom page is a
gesture collision we would have to fight.

Verification: `tsc` clean, **370 tests / 47 files** green, including `text-boxes.test.ts` (transform
math, reading-order selection both directions, clamping, nearest-run snapping, `/Text` + `/Highlight`
written and reopened from the output PDF, flatten wording, empty-note refusal) and
`reader-notes.test.tsx` (drag across two runs → sheet with the joined quote → save → pin → open →
delete, empty note blocked, continuous scroll released when the tool is armed).

## 1.7.0 — 2027-01-01 (`versionCode 15`)

Backlog **B9** — downsample embedded images instead of re-rasterising pages, so "Keep text"
compression can actually shrink a scanned book while every glyph stays selectable.

- **Lossless page images are decoded and rebuilt.** Scans are usually FlateDecode bitmaps (often with
  PNG predictors), not JPEGs — which is why keep-text reported 139 MB → 139 MB on a real device.
  `src/engine/rawImage.ts` classifies the stream, `undoPredictor` handles predictor 1, 2 and 10–15,
  and `browserRawRecoder` turns the decoded 8-bit samples into a downscaled baseline JPEG. The page
  content, fonts and vectors are still copied untouched, so search, copy and selection keep working.
- **Explicit, honest CMYK opt-in.** CMYK pages stay out of the way by default (a canvas round-trip can
  shift colours). A new "Also re-encode CMYK pages" switch turns them on, and the result notes say
  "N CMYK images converted to RGB — check the colours once".
- **Skip reasons are named with counts.** "50 images left as-is (masks, CMYK, vector or already
  small)" became "50 images left as-is (34 CMYK/ICC, 12 masked, 4 tiny)" so the number explains which
  lever to pull instead of hiding it.
- **Refusals are still refusals.** 4-bit samples, inverted /Decode arrays, JPX/CCITT/LZW, /SMask and
  /Mask images, and platforms without `DecompressionStream` are left byte-identical and counted;
  the original file is returned untouched when nothing shrinks.

Design options considered for the screen (user delegated the choice, so the recommended one shipped):
**A** engine-only (this release: decode + rebuild the bitmap, one toggle, notes with counts) versus
**B** a page-by-page preview list showing each skipped image with its size and reason before running.
B is more transparent but costs a full parse pass and a new screen; it stays on the backlog as an
optional follow-up if the counts turn out to be too terse in practice.

Verification: `tsc` clean, **355 tests / 45 files** green, including `raw-image.test.ts` (predictor
round-trips for every filter type, classification refusals, a full engine pass on a Flate scan that
reopens the output and asserts `Filter=/DCTDecode`, `Width`/`Height` rewritten, `DecodeParms` gone,
page count intact, the real `DecompressionStream` inflate the phone runs, and a CMYK opt-in test that
proves the stream stops claiming CMYK). Honest gap: `browserRawRecoder` (canvas → JPEG) cannot run in
the test environment — a failure there degrades to "skipped, original returned", which the engine test
does cover.

## 1.6.2 — 2027-01-01 (`versionCode 14`)

Device round on the 1.6.1 build (347-page, 139 MB scan): the reader could show a page as a broken
`<img alt="Page 118">`, compression bragged "−0 %", and a React hooks error replaced the whole
screen with a card that named no component. This release is those four fixes and nothing else.

- **Page bitmaps survive a page flip.** A page `<img>` and the `blob:` URL it points at were tied to
  the same effect, so flipping pages revoked the URL the image still displayed and Chromium repainted
  it as a broken image with the alt text. `src/hooks/useBlobImage.ts` now releases a superseded URL
  only after its replacement has decoded (and everything on unmount), clears the URL on a decode
  error instead of leaving alt text, and retries the page once at a safer render scale before it
  reports failure. A failed page is a card with "Try this page again", never a broken icon.
- **Compression stops claiming a win it did not make.** A 0.4 % saving printed "−0 %" in success
  green; anything under half a percent now reads "No real gain" in neutral grey, and 1–10 % keeps one
  decimal ("−1.4%") instead of rounding to a whole number. Keep-text runs that save under 1 % add a
  note naming the mode that does work for scans, and the result sheet offers **Switch to Rasterise
  pages** (device case: 139 MB → 139 MB keep-text vs 139 MB → 30.0 MB rasterised).
- **Crash card names the component.** A release build can only say "Minified React error #310". The
  boundary now records the message plus React's component stack on the device
  (`src/lib/crashLog.ts`, last three crashes) and the card has "Show crash details" / "Copy crash
  details". `createRoot` also records errors that never reach a boundary. The reader's page view sits
  in its own `InlineBoundary`, so a failure there costs the page, not the document.
- **Root screen switch no longer uses `AnimatePresence mode="wait"`.** That mode is known to keep a
  stale child mounted when the key changes near the end of an exit animation
  (motiondivision/motion#3803, reproduced on Android WebView by the 12.43 line this app ships). The
  screen now swaps immediately with an entrance animation only.
- **Compress progress said one thing three times.** The pinned action button borrowed the engine's
  step label ("Scanning images") and the pinned bar repeated the panel's sentence; the button now
  reads "Compressing…" and the bar only mirrors the fraction.
- **Keep-text guidance matches the file.** A PDF with no embedded photos and a PDF whose photos are
  skipped for being masks/CMYK get different advice before the Rasterise button.
- **Layout nits from the same screenshots.** The header title wraps to two lines instead of truncating
  to "p…" beside five actions; the reader's details sheet pins Close to the sheet footer so it is not
  cut off by the gesture bar; the pinned progress bar mirrors only the fraction, because the status
  sentence is already in the progress panel right above it.

Verification: `tsc` clean, **338 tests / 44 files** green, including a new
`device-regressions.test.tsx` (URL-revocation order, failed-page card, "no real gain" wording,
keep-text guidance note, scoped crash guard, rapid route switching). Honest gap: the #310 crash was
not reproduced off-device, so this release makes it diagnosable and scopes the damage rather than
claiming a root cause it does not have.

## 1.6.1 — 2027-01-01 (`versionCode 13`)

Phase 7 of [`docs/feature-phases.md`](docs/feature-phases.md): the quality gate. No new tool — this
release makes the promises testable.

- **Route matrix test.** Every route the app publishes is rendered in a test (all 17 tools, the four
  tabs, the reader) and the 404 screen is proven for routes nobody published. A registry entry
  without a matching route in `App.tsx` now fails CI instead of waiting for someone to tap it.
- **Performance budgets asserted, not commented.** `src/__tests__/budgets.test.tsx` holds ceilings
  for first paint (1500 ms), screen switch (600 ms), heaviest tool open (1200 ms), 50-page merge
  (5 s), 239-page split (8 s), 5000-item text layout (400 ms) and a 10-page OCR run (4 s). Measured
  here: 93 / 49 / 21 / 36 / 274 / 3 / 7 ms. Two bundle guards keep tesseract out of the main chunk.
- **Bundle + APK size gate in CI.** `scripts/check-budgets.mjs` fails the job when the main chunk,
  all JavaScript, the dist folder, the OCR runtime or either APK crosses its ceiling — including a
  check that the OCR runtime is actually present in `dist/`.
- **48 dp a11y pass, with a regression test.** Nine sub-48 px controls were fixed (toggle 44→48,
  reorder handle 44×32→48×48, compare remove 36→48, watermark swatches 36→48, organize
  rotate/delete 40→48, "Verify" 36→48, saved-signature forget badge 24→48, and the 40 px filter and
  shortcut chips). A new test parses every `<button>` opening tag and fails on any `h-*`/`w-*` below
  48 px, so it cannot drift back.
- **Accessible-name sweep widened** from six routes to all 21, so the OCR, forms and markup screens
  are covered like the rest.
- **`docs/notices.md`.** Every runtime dependency, every vendored binary (pdf.js standard fonts,
  tesseract worker/core/models, the Inter font) and every dev-only tool with its real licence and
  origin. A test reads the installed `package.json` licences and fails if a dependency is added
  without a notice, or if a row disagrees with the package.
- **On-device route sweep.** `e2e/route-sweep.mjs` attaches to the debug WebView over the DevTools
  protocol and drives all 21 routes on the API 35 emulator, so the device run is a real matrix and
  not a hand-drawn tab tour.

Verification: `tsc` clean, **328 tests / 43 files** green. 239-page stress case: engine-level
(`engine-scale.test.tsx` + the 8 s split budget), not yet driven through the emulator UI — see the
honest note in `docs/feature-phases.md`.

## 1.6.0 — 2027-01-01 (`versionCode 12`)

Phase 6 of [`docs/feature-phases.md`](docs/feature-phases.md): offline OCR. The 17th tool, and the
first one whose engine (not just its model data) ships inside the APK.

- **Make It Searchable (B7).** tesseract.js runs inside the app on a page rendered at 300 dpi, and
  the recognised words are written back as a real, invisible text layer — so search, copy and the
  reader's text extraction work on scans. Nothing is uploaded and no model is downloaded: the WASM
  core and the `eng`/`urd`/`ara` models are bundled (12.9 MB) and the screen says so.
- **OCR studio, page by page.** The page grid is the control surface: every page carries its own
  state (already has text / queued / reading / text found / nothing found), pages that already have a
  text layer start switched off, and tapping a page includes or excludes it. A live per-page state
  comes from the engine, not a timer.
- **Cancel that really stops.** Cancel aborts the run and terminates the tesseract worker; no file is
  written until every page is read, so a cancelled run leaves nothing behind.
- **Two outputs from one run.** The searchable PDF, plus a `.txt` export (and a copy-to-clipboard
  action) with page markers — the plain text keeps everything, including Urdu and Arabic.
- **Honest about limits, in the UI.** The invisible layer uses a standard PDF font, so it records
  Latin script only; Urdu/Arabic words are recognised and exported in the `.txt` file, and the screen
  states that instead of pretending. The cost panel quotes the measured 12.9 MB of bundled engine and
  the real "a few seconds per page" expectation.
- **`.txt`/no-text failure is loud.** A run that reads zero words on every page fails with "No readable
  text found" rather than saving a searchable-looking PDF that is not searchable.

Verification: `tsc` clean, **273 tests / 40 files** green — 12 engine probes (searchable text read
back out of the saved PDF, per-page summaries, blank pages, cancel, canvas release, error copy) and
7 UI probes (cost copy, page grid + default exclusion, language chips, run, cancel, failure state).
The bundled model + WASM core were also run for real in Node against a synthetic bitmap "scan"
(`HELLO WORLD` recognised, line boxes returned), and the shipped core file was loaded directly to
confirm it initialises. The one thing this build cannot prove from CI is the first OCR run inside the
Android WebView — if that fails, the screen says `Text engine unavailable` instead of doing nothing.

## 1.5.0 — 2027-01-01 (`versionCode 11`)

Phase 5 of [`docs/feature-phases.md`](docs/feature-phases.md): forms, fill-only. The 16th tool.

- **Fill a Form (B5).** A new tool reads the document's real AcroForm fields — text, checkbox,
  dropdown, option list, radio — and groups them by page. Answers are written into the actual fields,
  appearances are regenerated so they are visible, and the saved file is still a fillable form
  (editable later in Adobe, Xodo and Preview).
- **Flatten, or remove fields.** A switch saves the answers as page content instead (prints
  everywhere, cannot be edited afterwards, and says exactly that). A second action keeps the answers
  visible but removes every interactive field.
- **Honest empty state.** A PDF without a form says *"No fillable fields"* and points at Sign &
  Annotate, instead of offering a button that writes nothing.
- **Signature-type fields are named, not faked.** A field that expects a certificate signature is
  labelled as such and never silently "filled" with a picture.
- **Certificate signing stays deferred on purpose** (B4): it needs the user's own certificate and a
  licence-verified browser library. The app keeps the honest stamp wording from 1.4.0 rather than
  showing a "signed" badge that proves nothing.

Verification: `tsc` clean, **254 tests / 38 files** green — 9 engine probes (field enumeration with
page geometry, values surviving a reload, flatten removing `/Annots`, read-only/unknown guards) and
5 UI probes (picker, real fields read from a generated form, action enabling after typing, flatten
switch copy, no-fields state).

## 1.4.0 — 2027-01-01 (`versionCode 10`)

Phase 4 of [`docs/feature-phases.md`](docs/feature-phases.md): markup that other apps understand.

- **Markup in the reader (B6).** A new markup action opens a draw-toggle toolbar (highlight /
  freehand ink / undo / save). While it is on, scrolling pauses so a stroke never fights the list;
  turning it off restores scrolling. Geometry is captured in normalised page space, so a mark lands
  where the finger was at any zoom level.
- **Two honest delivery modes.** *Keep as PDF annotations* writes real `/Highlight` and `/Ink`
  dictionaries (Adobe, Xodo and Preview show them as editable markup). *Flatten into the page* paints
  the same shapes into the content stream, so it prints everywhere and cannot be removed — the app
  says exactly that, in that order.
- **Undo, and no empty files.** Undo removes the last mark; saving is disabled until something is
  drawn, and degenerate taps are dropped instead of producing an invisible annotation.
- **Sign tool tells the truth (B4a).** *Sign & Annotate* now states plainly that it produces a
  visible signature stamp, not a certificate signature, and that it does not prove the file is
  unchanged since signing.

Verification: `tsc` clean, **240 tests / 36 files** green — 8 engine probes (annotation dictionaries
on the right pages, flatten leaving no `/Annots`, guards for empty/out-of-range/degenerate input,
progress) and 5 UI probes (toolbar pauses scrolling, tool switching, pointer-drawn mark + undo,
save sheet with both modes, restore on toggle off).

## 1.3.0 — 2027-01-01 (`versionCode 9`)

Phase 3 of [`docs/feature-phases.md`](docs/feature-phases.md): reader v2. The biggest visible
change since the redesign.

- **Continuous vertical scroll (B1).** Pages scroll edge to edge like a real document. The list is
  virtualised: only three page bitmaps exist at any time and each one is released with its object
  URL as it leaves the window, so a 239-page file scrolls with a flat memory profile. Prev/next, the
  scrubber, the page grid, the thumbnail rail and search jumps all still work and keep the badge in
  sync; zoom no longer resets while scrolling.
- **Table of contents (B2).** A new header action reads the PDF outline (nested, up to 6 levels,
  capped at 400 entries) and jumps to the target page. PDFs without an outline say so instead of
  showing an empty list.
- **Night mode (B8).** A one-tap toggle in the reader bar inverts the page bitmap only (UI keeps its
  theme) and works in both scroll and single-page mode.
- **Copy page text (B3, first half).** Document details can copy the current page's text layer to the
  clipboard, with honest copy for scanned pages ("no text on this page").
- **One-page mode is preserved.** Document details carries a *Continuous scroll* switch, and the
  choice is remembered per device (`pageforge.reader.v2`), alongside night mode.

Verification: `tsc` clean, **227 tests / 34 files** green, including new probes for the three-bitmap
window, prev/next/grid navigation on the scroll surface, persisted night + scroll preferences, and
the outline sheet's empty state.

## 1.2.0 — 2027-01-01 (`versionCode 8`)

Phase 2 of [`docs/feature-phases.md`](docs/feature-phases.md): performance core. No visual
redesign — the same screens, faster and lighter.

- **Background rendering (A4).** Compression and PDF→images now rasterise inside a module worker
  with OffscreenCanvas, so the page keeps scrolling and responding during a long job. Everything
  is guarded: if the WebView has no worker/OffscreenCanvas, or the worker crashes or stalls, the
  proven main-thread renderer takes over permanently instead of failing the tool. Settings →
  Self-test gained a *"Render a page off the UI thread"* step that reports which path actually ran.
- **Document LRU (A5).** Open pdf.js documents are capped at four with true least-recently-used
  eviction; evicted documents are destroyed instead of lingering with their decoded resources.
- **Persisted thumbnails (A7).** Importing a file now stores one ~200 px JPEG of page 1 in
  IndexedDB (schema v2, additive migration). Files paints cached previews without touching pdf.js
  or reading the document at all, and legacy rows capture their preview on first view.
- **Large-file previews (A8, mostly).** The old ">8 MB means no preview" rule is gone for anything
  imported or viewed since 1.2.0; only documents imported before this build *and* larger than
  12 MB still show the glyph until their first visit.

Verification: `tsc` clean, **221 tests / 33 files** green, including LRU eviction order, thumbnail
round-trip/delete/clear, and the worker's fallback + permanent-downgrade contract.

## 1.1.3 — 2027-01-01 (`versionCode 7`)

Phase 1 of [`docs/feature-phases.md`](docs/feature-phases.md): storage honesty. The last places
where a saved file could vanish without the app saying anything.

- **A full disk is now an error, not a silent demotion.** `saveDocument()` no longer falls back to
  RAM when the write fails with `QuotaExceededError`; it throws `StorageQuotaError`, which the app
  maps to a real message — *"Phone storage is full… delete a PDF from Files and run it again"* — in
  the result sheet's save action and the preview action.
- **Session-only mode is labelled.** When the WebView profile has no IndexedDB (or Android blocks
  it), Files shows a "Files are session-only" strip and Settings shows a storage card saying the same,
  instead of letting imports look permanent.
- **Android is asked to keep the data.** `navigator.storage.persist()` is requested once on launch;
  Settings reports whether persistent storage was granted.
- **The storage meter is real.** Settings and Files now read `navigator.storage.estimate()`
  (usage + quota) and only fall back to the 200 MB app budget when the platform cannot report one.
- Result sheets no longer produce an unhandled rejection if saving fails.

Verification: `tsc` clean, **212 tests / 32 files** green, including new probes for quota
classification, memory fallback labelling, the real-quota meter, and the missing-estimate path.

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
