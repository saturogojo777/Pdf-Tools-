# PageForge — best-fit sources + phased build plan

Created: 2027-01-01 · baseline **1.1.2 (versionCode 6)**, commit `e075fac`
Companion docs: [`roadmap.md`](roadmap.md) (gaps), [`bug-hunt-1.1.2.md`](bug-hunt-1.1.2.md) (audit)

Purpose: pick, per feature, the **best open-source source of truth** for our app, prove it is
licence-safe for an MIT app, and split the work into phases that each end with a tested APK.
Nothing here is copied blindly — we study behaviour, then write our own code in this repo's
style (Capacitor + React + pdf.js + pdf-lib, offline, no cloud).

---

## 0. What our app is (the filter every decision passed through)

| Constraint | Value |
|---|---|
| Shell | Capacitor 7 Android WebView APK, no server, no PWA chrome |
| Engine | `pdfjs-dist` (Apache-2.0) for rendering/text + `@cantoo/pdf-lib` (MIT) for writing |
| Licence | **MIT** for our code; third-party notices required for Apache/MIT deps |
| Privacy | Nothing leaves the device. No accounts, no telemetry, no ads, no output watermark |
| UX | Light + dark theme, 48 dp targets, 4 states per screen (loading / empty / error / offline-safe), native feel — no web feel |
| Doc types that must survive | 239-page / 23.6 MB scans, text PDFs, A0 posters (raster cap already enforced) |

That filter rules out anything server-side (Stirling's Java engine, OCRmyPDF, Ghostscript) and
anything with copyleft (MuPDF, PaperKnife, PaperKnife+, Images-to-PDF) — those can only be **read**.

---

## 1. Best-fit sources per area (verified licences)

| Area | Best source to study | Licence | How we use it |
|---|---|---|---|
| Reader UX, continuous scroll, text layer, outline/TOC, find | **pdf.js** viewer (`mozilla/pdf.js`, `web/pdf_viewer.js`) | **Apache-2.0** | Patterns + its public API (`getOutline()`, `getTextContent()`, text layer geometry). We already depend on it |
| Document writing (reorder, watermark, stamps, image embed, metadata, forms objects) | **@cantoo/pdf-lib** (already in use) | **MIT** | Direct use, notice already shipped |
| Tool behaviour catalogue (what each tool should offer, edge cases, copy) | **Stirling-PDF** | **MIT core, but `engine/`, `frontend/editor/src/proprietary/`, `app/(proprietary|saas)/` are carved out** | **Behaviour reference only.** Directory-level carve-outs make code copying unsafe, so we never paste Stirling code — we match its *feature set* and write our own |
| OCR | **tesseract.js 7** + `tesseract.js-core` 7 + `@tesseract.js-data/{eng,urd,ara}` (`best_int`) | **Apache-2.0** | Real dependency, vendored into the APK for offline use. Measured: 3.9 MB SIMD core + 3.9 MB plain core fallback + 5.6 MB of models = 12.9 MB, run in a worker |
| Compression that keeps text sharp (downsample images instead of re-rasterising) | **qpdf** / **pdfcpu** / Stirling's compressor notes | Apache-2.0 / Apache-2.0 | Algorithm ideas only (they are not JS) |
| Repair | **qpdf**, and our existing `repair.ts` behaviour | Apache-2.0 | Ideas; keep our rebuild-and-repair approach |
| Annotation interaction model (highlight, freehand, shapes, notes) | **Stirling annotate** + **pdf.js annotation layer** | MIT (behaviour) / Apache-2.0 | Our own canvas overlay + pdf-lib writes standard annotations |
| Forms | **pdf.js** annotation/field layer + **pdf-lib** form API | Apache-2.0 / MIT | pdf-lib `getForm()` for writing, pdf.js for rendering widgets |
| Digital signatures | *not chosen yet* — `@signpdf` licence unverified, `node-signpdf` is Node-only | — | Phase 5 will verify before touching; until then the UI says **"visible signature stamp, not a certificate signature"** |
| Reader OOM lessons | pdf.js discussion #21423, openstand issue #1 | — | Already applied in 1.1.2 (lazy + cleanup + area cap) |

**Never**: MuPDF (AGPL), PaperKnife (AGPL-3.0), PaperKnife+ (GPL-3.0), iText/PDFBox (AGPL in the
Android variants), Ghostscript (AGPL). Read them to understand behaviour, then close the file.

---

## 2. Feature map (what exists, what we add, where it lands)

| Feature | Status | Phase |
|---|---|---|
| 15 tools: merge, split, compress, organise, images→PDF, PDF→images, protect, unlock, watermark/page numbers, sign (stamp), text, extract images, repair, metadata, compare | **shipped** | — |
| Reader: page rail, page grid, cross-page search, zoom/pan, doc details, last-page memory | **shipped** | — |
| Crash recovery card, lazy/revoked thumbnails, raster cap, page cleanup | **shipped 1.1.2** | — |
| Storage honesty: quota error, memory-fallback notice, `storage.persist()` + real `estimate()` | **shipped 1.1.3** | **1** |
| Background raster (worker) + doc LRU + persisted thumbnails | **shipped 1.2.0** (legacy big-file glyph remains) | **2** |
| Continuous vertical scroll, TOC, copy page text, night mode | **shipped 1.3.0** (bookmarks + drag selection remain) | **3** |
| Highlights/freehand + flatten export, honest signature label | **shipped 1.4.0** (text notes still open) | **4** |
| AcroForm detect + fill + flatten | **shipped 1.5.0** (field creation deferred) | **5** |
| Offline OCR + searchable text layer + OCR-fed search | missing (B7) | **6** |
| Quality gate: e2e matrix, perf budgets, a11y, docs, final report | partial | **7** |

---

## 3. Phases

Every phase follows the same gate — no phase skips it:

1. **Design gate**: two options per screen (mockup + states), user picks one, that pick is the spec.
2. **Implement** in small commits on `arena/fcbfe677-pdf-tools`.
3. **Verify**: `tsc` clean, full vitest suite green, new tests for the phase, engine/e2e where relevant.
4. **Ship**: version bump + `versionCode`, CHANGELOG line, CI run green, clickable APK links.
5. **Report**: what changed, what was verified, what is still open.

---

### Phase 1 — Storage honesty (S · ~1 day) — **DONE in 1.1.3** *(storage.test.tsx + storage-ui.test.tsx)*

**Why first**: the only remaining paths where a user's file can disappear without a message.

- A1 quota: catch `QuotaExceededError` in `fileStore.saveDocument`, surface a real message
  ("Storage full — delete a file to import this"), with a *Go to Files* action.
- A2 fallback: when `useMemory` turns on, show a persistent banner in Files and Settings
  ("This session can't save files to disk; they vanish when the app closes").
- A3 durability: call `navigator.storage.persist()` once on first import, and replace the
  hard-coded storage budget in Settings with `navigator.storage.estimate()` (usage + quota),
  falling back to the current numbers when the API is missing.

**Acceptance**: forced quota error shows the message and the file is not silently dropped;
missing-IDB run shows the banner in both screens; Settings bar uses the real quota.
**Tests**: fake-IDB quota test, absent-IDB test, Settings assertion on `estimate()`.
**Risk**: low. No engine change.

---

### Phase 2 — Performance core (L · ~2–3 days) — **DONE in 1.2.0** *(perf.test.tsx + self-test raster step)*

- A4 **worker raster**: compression and PDF→images rasterise inside a module worker with
  `OffscreenCanvas`; the UI receives `{page, pages}` progress and stays scrollable. Fallback to the
  current path when `OffscreenCanvas`/worker is unavailable (older WebViews).
- A5 **document LRU**: cap open pdf.js documents (4), evict least-recently-used, keep the current
  screen's document pinned.
- A7/A8 **persisted thumbnails**: store a ~200 px JPEG per document in IndexedDB (keyed by doc id +
  size + mtime); Files and the reader rail read that first, then upgrade to a live render.
  The ">8 MB skip" constant disappears.

**Acceptance**: 239-page compress keeps the UI responsive (long-task probe), no more than N page
bitmaps alive during export, Files opens with previews already painted.
**Tests**: engine-scale gains a 240-page compress with a wall-clock ceiling; LRU unit test;
thumbnail cache hit/miss test.
**Risk**: medium — worker must not break encrypted docs or protected files; keep the fallback path.

---

### Phase 3 — Reader v2 (L · ~3–4 days) — **DONE in 1.3.0** *(B1 + B2 + B8 + copy-page-text; drag selection follows in Phase 4)*

- B1 **continuous vertical scroll**: virtualised page list, ≤3 page bitmaps alive, scroll position
  restored per document, `IntersectionObserver` renders ahead by one screen.
- B2 **TOC / outline + bookmarks**: pdf.js `getOutline()` panel with nesting and page targets;
  user bookmarks stored per document in IndexedDB.
- B3 **text selection + copy**: pdf.js text layer positioned over the canvas, long-press select,
  copy/share, and highlight-from-selection (feeds Phase 4).
- B8 **night mode**: invert + dim filter on the page bitmap only (toolbar/UI untouched).

**Acceptance**: a 239-page file scrolls end-to-end at 55+ fps on a mid-range phone, memory stays flat,
TOC jumps land on the right page, selection copies exact text, night mode toggles without re-render.
**Tests**: page-recycling unit test, outline parsing test, text-layer geometry test, e2e scroll-to-end.
**Risk**: medium-high — the reader is the most-touched screen; keep the single-page path behind the
same component so nothing else breaks.

---

### Phase 4 — Annotations (L · ~3 days) — **DONE in 1.4.0** *(annotate.test.ts + reader-annotate.test.tsx)*

- B6 highlight / underline / strikeout / freehand ink / text notes, drawn on a canvas overlay with
  undo/redo, saved as **standard PDF annotations** (so Adobe/Xodo show them) plus optional flatten.
- B4a honest signature label until real signing lands, and "Flatten annotations" in the export sheet.

**Acceptance**: annotations survive re-open, appear in another reader, flatten removes the interactive
layer, undo works after 20 strokes, no jank while inking.
**Tests**: annotation write/read round-trip, flatten removes `/Annots`, overlay geometry test.
**Risk**: medium — geometry/zoom mapping is the classic bug source; test at 3 zoom levels.

---

### Phase 5 — Forms (L · ~3–4 days) — **DONE in 1.5.0** *(fill-only + flatten; certificate signing deferred with reason)*

- B5 detect AcroForm fields, render widgets, fill text/checkbox/radio/dropdown, flatten on export.
- B4 real certificate signature **only if** a licence-verified, browser-capable library is found;
  otherwise keep the honest label and document why.

**Acceptance**: a standard AcroForm PDF fills correctly, values persist in the saved file, flatten
bakes them in; non-form PDFs show the clear empty state.
**Tests**: fill/round-trip on a generated form, flatten test, encrypted-form guard.
**Risk**: medium — field appearances (`/AP`) are the usual trap; regenerate appearances on save.

---

### Phase 6 — Offline OCR (L · ~3–4 days) — **DONE in 1.6.0** *(eng + urd + ara bundled; Latin-only search layer, stated in the UI)*

- B7 tesseract.js in a worker, language packs vendored in the APK (start `eng`, add `urd/ara/hin` if
  the download size is acceptable), page render at 300 dpi, per-page progress + cancel.
- Searchable output: invisible text layer over the original page via pdf-lib, so the existing reader
  search works on scans.
- Honest copy: OCR is slow (seconds per page) and accuracy depends on scan quality.

**Acceptance**: a 10-page scan produces a searchable PDF whose text matches `pdftotext -raw` on the
text layer; cancel mid-run leaves no partial file; app size growth is shown in the UI before download.
**Tests**: OCR smoke on a synthetic scan, text-layer placement test, cancel test, APK size assertion.
**Risk**: high — APK size (+5 MB) and memory on low-end devices; two workers max, hard cap.

**Shipped in 1.6.0 — what the decisions actually were**

| Question | Decision | Why |
|----------|----------|-----|
| Languages | `eng` + `urd` + `ara`, `best_int` models (5.6 MB packed) | user picked Urdu/Arabic support over APK size; `best_int` reads noticeably better than `fast` for the same order of size |
| WASM core | SIMD core **and** plain core shipped (7.8 MB) | `wasm-feature-detect` picks per device at runtime; one core alone would either be slow everywhere or fail on old WebViews |
| Where the files live | `public/tesseract/`, generated by `scripts/sync-ocr-assets.mjs` at build time, git-ignored | 13 MB of third-party binaries do not belong in the repo; the build (and CI) regenerate them from `node_modules` every time, and `ocrAssets.generated.ts` records the measured sizes for the UI |
| How the layer is written | one `drawText(..., opacity: 0)` per recognised line, positioned with `viewport.convertToPdfPoint` | correct on `/Rotate` pages, few content-stream operators, and the text stays selectable/searchable |
| Non-Latin text | recognised into the `.txt` export only; the invisible layer is WinAnsi-only | storing Arabic/Urdu in a standard PDF font is impossible without embedding a Unicode font *and* doing shaping; the UI says so instead of silently dropping the words |
| Concurrency | one worker, one page at a time, canvas released after each page | 300 dpi A4 is ~35 MB of pixels; two of those plus two WASM heaps is what kills a phone WebView |

**Verified**: shipped core `.wasm.js` initialises and exposes `TessBaseAPI` (53 ms); bundled models are
byte-identical to the ones that recognised a synthetic bitmap scan in Node (`HELLO WORLD`, line bbox
returned); every asset URL the app requests answers 200 from the built app. **Not** verified without a
device: the first real run inside the Android WebView (worker + WASM in-app) — that is what the 1.6.0
APK is for, and a failure there surfaces as the `OCR_UNAVAILABLE` message rather than a dead button.

---

### Phase 15 — OCR speed, and making OCR work on the phone (L) — **DONE in 1.13.0**

| Piece | File | What it does |
|---|---|---|
| Resolution | `OCR_DPI`, `OCR_QUALITY` in `src/engine/ocr.ts` | 150/200/300 dpi, 200 default; each step explained by its pixel cost |
| Pipeline | wave loop in `ocrPdf` | `OCR_MAX_LANES = 2`, waves of `lanes` pages, ordered write-back, `allSettled` so a failed lane cannot leak its sibling's canvas |
| Lane sizing | `defaultLaneCount` in `ocr.ts` | Half the real core count, capped at 2 — two lanes starve a two-core phone's UI thread |
| Timing | `pageDurations` → notes + metrics | `1.4 s per page at 200 dpi on 2 lanes — measured on this device` |
| Worker pool | `src/engine/ocrTesseract.ts` | Up to two workers per language set, fair queue with a bounded wait, per-lane progress sinks |
| Models | `scripts/sync-ocr-assets.mjs` | Unpacked `.traineddata` — AAPT2 unpacks `*.gz` assets, which made the `.gz` URL a 404 on device |
| Probe | `src/engine/ocrAssetsProbe.ts` | One request per model before the engine starts; names the missing language |
| Watchdog | `runOnLane` in `ocrTesseract` | 120 s floor, 45 ms per megapixel; a wedged worker is dropped and the page retried once |
| Cancel | `raceAbort` in `ocr.ts` | Cancel wins even when the recogniser promise never settles |
| Progress | `reportProgress` in `ocr.ts` | Deduped by percent, ≤ ~8 updates/s, monotonic — no more full-studio re-render storms |
| Trace | `src/engine/ocrTrace.ts` | Last 60 stages in `localStorage`; the harness annotates them when the WebView answers again, which is how the 404 and the measurement were found |
| UI | `src/tools/OcrTool.tsx` | Fast/Balanced/Sharp chips with the honest pixel note, current dpi shown, measured cost in the result |

Verification: 11 engine tests (dpi default, lane ceiling with a live in-flight counter, page order under
out-of-order completion, single-lane short documents, measured cost, canvas release on failure, progress
coalescing, cancel against a hung recogniser, core-count lane sizing, trace order/cap/storage), 4 probe
tests and 2 UI tests. On the API 35 emulator: **1.2 s inside the engine and 1.2 s for the whole page**
(render → text layer) at 200 dpi, one A4 page, two cores, one lane.

### Phase 14 — Polish: bookmark visibility + signing proof (S) — **DONE in 1.12.0**

| Piece | File | What it does |
|---|---|---|
| Counts | `bookmarkCounts` in `src/lib/bookmarks.ts` | One storage read for a whole list; `FilesScreen` shows `N bookmarks` in the meta line |
| Shelf | `listAllBookmarks` + `HomeScreen` | Three newest marks with document name and page, one tap opens the reader at that page, dead ids filtered out |
| Signing proof | `e2e/route-sweep.mjs` `SIGN_SCENARIO` | Draws ink with pointer events on the emulator, applies it, asserts the result sheet **and** the honest "not a certificate signature" note |
| Robustness | `SignaturePad` | A pointer-capture throw no longer kills the stroke (older WebViews) |

B4 remains open by decision: a signature needs a `.p12` from the user, and the self-signed route shows
"not trusted" in Adobe, so the trade-off is theirs to pick.

### Phase 13 — B5 part two: build form fields (M) — **DONE in 1.11.0**

| Piece | File | What it does |
|---|---|---|
| Engine | `addFormFields` in `src/engine/forms.ts` | Text, checkbox and dropdown creation with pdf-lib; normalised page rect → PDF points; name sanitising, de-duplication, off-page clamping, counted skips |
| Page boxes | `readPageBoxes` | Page width/height from pdf-lib, so the builder does not need a pdf.js worker to know the aspect ratio |
| Placement | `src/components/forms/FieldBuilder.tsx` | Tap-to-place surface (aspect-matched, page image cached through `useBlobImage`), type chips, page paging, per-field name/type/choices, delete |
| Tool | `src/tools/FormTool.tsx` | Fill/Add modes, auto-switch to the builder for a flat PDF, re-read after a build so the new fields are fillable immediately |

Design options: **A (shipped)** tap to place with a list underneath; **B** drag-to-size rectangle;
**C** numeric geometry sheet. A is the smallest gesture that carries the intent.

Verification: `form-builder.test.ts` (5) and `form-tool.test.tsx` (+3); device: route sweep builds a
field on the emulator and asserts the result sheet.

### Phase 12 — B2: personal bookmarks (M) — **DONE in 1.10.0**

| Piece | File | What it does |
|---|---|---|
| Store | `src/lib/bookmarks.ts` | `pageforge.bookmarks.v1`, 60 marks per document, 40 documents, page-ordered, dedupe by page, label clamp, corrupt-storage safe |
| Reader | `src/screens/ReaderScreen.tsx` | Header bookmark button with a count, sheet with "Name this spot" + add/rename/remove, list with page pill, "here" marker, one-tap jump, delete |
| Pages grid | grid `overlay` | A pin on every bookmarked page thumbnail |
| Cleanup | `src/state/library.tsx` | Deleting a document clears its bookmarks and its saved reading position |

Design options: **A (shipped)** one sheet reachable from the header, current page pre-selected;
**B** a long-press on the page rail to mark silently, with a toast to undo; **C** bookmarks as a
filter on the Files list. A wins because it is the same sheet pattern as Pages/Contents/Search, and a
mark needs a name or nothing at all. B stays possible as a shortcut on top of A.

Verification: `bookmarks.test.tsx` (8 tests) on the store and the screen; the emulator route sweep
marks a page, names it, reloads the WebView and requires the name back.

### Phase 11 — B10: persisted page previews (S) — **DONE in 1.9.0**

| Piece | File | What it does |
|---|---|---|
| Page store | `src/lib/thumbStore.ts` | `p:<docId>:<page>` keys, `__page_index` LRU list, 400-entry cap, `getPageThumb` / `putPageThumb` / `deletePageThumbs` / `capturePageThumbnail` / `storeFromUrl`; memory fallback mirrors the same order |
| Staleness | `forSize` byte length | A preview is reused only when the document bytes have not changed length since capture |
| Thumbnail | `src/components/ui/PageThumb.tsx` | Optional `docId`: cache read before pdf.js, write-back after a live render, `-cached` test id when served from the store |
| File rows | `src/components/ui/FileRow.tsx` + `src/hooks/useStoredThumb.ts` | The row reads its own page-1 preview; callers stop fetching URLs and wiring effects |
| Screens | `FilesScreen`, `HomeScreen`, `ReaderScreen` | Files list, Home search results, reader rail (`docId`) and pages grid all read the same cache |
| Cleanup | `src/state/library.tsx` | Deleting a document purges its 400 slots |

Design options: **A (shipped)** bounded LRU page store read directly by the existing thumbnail
component; **B** a separate "cover sheet" cache of only page 1 per document (cheaper, ~20 KB total) or
**C** a full on-disk render of every page on import (fast, but a 300-page import would spend minutes
before the user sees anything). A wins because it is invisible, self-purging and pays only for pages
the user actually looks at.

Verification: `thumb-cache.test.tsx` (5 tests). Two test-environment shims were required and are worth
knowing about: jsdom has no blob-URL registry, so `useBlobImage` never produced a `src`; and its
`IntersectionObserver` never fires, so lazy thumbnails never left the skeleton.

### Phase 10 — B3: drag selection + text notes (M) — **DONE in 1.8.0**

| Piece | File | What it does |
|---|---|---|
| Geometry | `src/engine/textBoxes.ts` | pdf.js text runs → normalised boxes (viewport matrix), `selectBetween` in reading order, `unionRect`, `boxAt` snapping — pure and unit-tested |
| Extraction | `getPageTextBoxes` in `src/engine/render.ts` | One page at a time, viewport-aware, `page.cleanup()` afterwards |
| Selection UI | `src/components/reader/TextSelectionLayer.tsx` | Pointer drag snaps to runs, draws the selection, renders 48 dp note pins |
| Note model | `NoteAnnotation` in `src/engine/annotate.ts` | `/Text` annotation with the quote + body, plus `/Highlight` on the selection; flatten bakes the highlight and keeps the comment |
| Reader | `src/screens/ReaderScreen.tsx` | Third "Note" tool in the markup bar, composer sheet with the quote, pin viewer with delete, unsaved-work warning, continuous scroll released automatically |

Design options: **A (shipped)** explicit Note tool in the markup bar; **B** long-press selection with a
floating toolbar. B stays on the table if the extra tap in A proves annoying on device.

Verification: `text-boxes.test.ts` (11 tests) and `reader-notes.test.tsx` (4 tests); the a11y gate
rejected the first 16 px pin, which is why the pin is a 48 dp target with a 16 px dot inside.

### Phase 9 — B9: downsample embedded images (L) — **DONE in 1.7.0**

The "proper" compressor: shrink the bitmaps a scan is made of instead of re-rendering 347 pages.

| Piece | File | What it does |
|---|---|---|
| Classification | `src/engine/rawImage.ts` | Accepts `/FlateDecode`, `/DeviceRGB` or `/DeviceGray`, 8 bpc, `Width`/`Height` > 0, no `/SMask`, `/Mask` or `/Decode`; reads `Predictor` from `DecodeParms` |
| Predictor undo | `undoPredictor` | Predictor 1 (none), 2 (TIFF horizontal), 10–15 (PNG per-row filters 0–4) |
| Rebuild | `markAsJpeg` + `context.assign` | Sets `Filter=/DCTDecode`, `ColorSpace=/DeviceRGB`, `BitsPerComponent=8`, new `Width`/`Height`, removes `DecodeParms` |
| Decode / encode | `browserInflate`, `browserRawRecoder` | `DecompressionStream('deflate')` and a canvas JPEG at the preset's quality/max dimension (refuses > 40 MPix) |
| CMYK | `allowCmykJpeg` + "Also re-encode CMYK pages" toggle | Off by default; when on, the canvas decode produces RGB and the stream is rewritten to `/DeviceRGB`, reported in the notes |
| Reporting | `summarize` | Skip reasons with counts ("34 CMYK/ICC, 12 masked, 4 tiny") plus a lossless-converted line |

Design options for the screen: **A (shipped)** engine-only with one opt-in toggle and counted skip
reasons; **B** an image-by-image preview list (size, reason, before/after estimate) shown before the
run. B is more transparent but needs a second parse pass and a new screen; it remains optional.

Verification: `raw-image.test.ts` (predictor round-trips, refusals, engine rewrite asserted on the
reopened output), `condense.test.ts` (CMYK opt-in and the untouched-original fallback), and the
compress UI test that the CMYK switch exists only in keep-text mode.

### Phase 8 — Device fixes (S · done in 1.6.2)

The 1.6.1 APK was tested on a real phone with a 347-page, 139 MB scan. Four defects showed up that
no jsdom test and no route sweep could catch, so 1.6.2 is a fix release before the next backlog item:

| Defect on device | Cause | Fix |
|---|---|---|
| Page 118 rendered as `<img alt="Page 118">`, rail thumbnails 115–121 blank | the effect revoked the `blob:` URL the `<img>` was still displaying | `useBlobImage` revokes a superseded URL only after the replacement decodes; a decode error clears it and shows a retry card |
| Compress "Keep text" 139 MB → 139 MB shown as green "−0 %" | sub-0.5 % savings rounded to 0 and kept the success tone | "No real gain" is neutral, 1–10 % keeps a decimal, keep-text adds the Rasterise advice + a one-tap switch |
| "This screen stopped · Minified React error #310" with no component named | a production build only ships the error code; the boundary logged the stack to logcat only | the boundary and `createRoot` record message + component stack on device, the card can show and copy them, and the reader's page view has its own boundary |
| Header title truncated to "p…", details-sheet Close cut off by the gesture bar, duplicated progress sentence | one-line truncated header next to five actions; Close inside the scrolling sheet body; footer bar repeating the panel label | two-line title, Close pinned in the sheet footer, footer bar mirrors only the fraction |

Honest gap: the hooks-order crash itself was not reproducible off-device, so the release makes it
diagnosable and confines it to the page view instead of asserting a root cause.

### Phase 7 — Quality gate (M · ~1–2 days) — **DONE in 1.6.1**

- e2e matrix: every route, every tool happy path, plus the 239-page stress case on the emulator.
- Perf budgets asserted (first paint, screen switch, compress responsiveness).
- a11y pass: 48 dp targets, focus rings (inputs excluded), screen-reader labels on new panels.
- Docs: README feature table, notices file for Apache-2.0 deps, final report.

**Acceptance**: CI green on both jobs, budgets asserted in a test (not a comment), notices complete.

**Shipped in 1.6.1 — what the gate actually asserts**

| Gate | Where it lives | What fails the build |
|------|----------------|----------------------|
| Every published route renders | `src/__tests__/route-matrix.test.tsx` (23 tests) | a registry entry with no route in `App.tsx`, a screen that hits the error boundary, a duplicate route or title |
| UI + engine budgets | `src/__tests__/budgets.test.tsx` (9 tests) | first paint > 1.5 s, screen switch > 600 ms, tool open > 1.2 s, 50-page merge > 5 s, 239-page split > 8 s, 5000-item layout > 400 ms, 10-page OCR > 4 s; also a static guard that `ocr.ts` keeps tesseract behind a dynamic import and the registry imports no engine |
| Bundle/APK sizes | `scripts/check-budgets.mjs` (CI step, twice: after build and after the APKs) | main chunk > 1.6 MB raw / 600 kB gzip, all JS > 1.3 MB gzip, dist > 24 MB, OCR runtime > 14 MB or missing a file, release APK > 20 MB, debug APK > 26 MB |
| 48 dp targets | `src/__tests__/a11y.test.tsx` (28 tests) | any `<button>` whose own `h-*`/`w-*` is below 48 px, or a shared Button/IconButton size under 48 px |
| Accessible names | same file, all 21 routes | a control with no aria-label, aria-labelledby or readable text |
| Licence notices | `src/__tests__/notices.test.ts` (5 tests) | a dependency missing from `docs/notices.md`, a row that disagrees with the installed licence, missing OCR asset rows |
| On-device routes | `e2e/route-sweep.mjs` (CI emulator job) | any of the 21 routes rendering the 404 screen or an empty body inside the WebView |

**Still manual, on purpose:** the 239-page stress case is asserted at engine level (node) and by the
split budget, but not driven through the emulator UI — pushing a 239-page scan into the WebView and
paging through it needs a tap-driven flow that Maestro cannot do reliably in this WebView, and a
flaky blocking test is worse than an honest gap. The same applies to the first real OCR run inside
the WebView (see Phase 6): both are listed in the release notes rather than pretended green.

---

## 4. Sequencing and effort

| Phase | Scope | Effort | Depends on | User-visible win |
|---|---|---|---|---|
| 1 | Storage honesty | 1 d | — | no silent file loss |
| 2 | Perf core (worker, LRU, thumb cache) | 2–3 d | — | no lag on big jobs, instant Files |
| 3 | Reader v2 (scroll, TOC, select, night) | 3–4 d | 2 (bitmap budget) | feels like Xodo |
| 4 | Annotations + flatten | 3 d | 3 (selection) | markup on phone |
| 5 | Forms (+ signature if licence-verified) | 3–4 d | 4 (flatten) | fill & sign documents |
| 6 | Offline OCR | 3–4 d | 2 (worker), 3 (search layer) | scanned files become searchable |
| 7 | Quality gate | 1–2 d | all | proof, not claims |

Total ≈ 16–21 focused days. Each phase is independently shippable, so the app is never in a
half-finished state, and every phase ends with a version bump + APK for your real-device audit.

**Ordering rationale**: value per hour is highest in Phase 1 (silent data loss), then Phase 2
(everything else gets faster and the reader needs the bitmap budget), then Phase 3 (the one change
users feel instantly). Phases 4–6 are additive and can be reordered by your priority with no
rework, because they all build on the annotation/worker/search foundations laid earlier.

---

## 5. Decisions I need from you (per phase, at the design gate)

| Phase | Decision |
|---|---|
| 1 | Two storage-honesty designs (banner vs inline card) — pick one |
| 2 | Worker raster: no visible design change; confirm you accept a 1.1.x jump without UI changes |
| 3 | Two reader layouts (pure scroll vs scroll + sticky page chip) — pick one |
| 4 | Inking model (single-finger draw vs draw-toggle button) — pick one |
| 5 | Forms scope: fill-only vs fill + create fields |
| 6 | OCR languages: English only vs English + Urdu + Arabic (+ ~3 MB) |

---

## 6. Licence handling (non-negotiable)

- Our code stays **MIT**; `LICENSE` unchanged.
- Apache-2.0 deps (pdf.js, tesseract.js, tessdata) require a **NOTICE/third-party notices** file we
  ship in the repo and in Settings → About.
- Copyleft sources are **read-only**: MuPDF, PaperKnife, PaperKnife+, iText, PDFBox, Ghostscript,
  swati4star/Images-to-PDF. Their behaviour may be reimplemented; their code may not be pasted,
  translated line-by-line, or used as a compiled dependency.
- Stirling-PDF has directory-level carve-outs — treated as behaviour reference only, no code copying.
- Any new runtime dependency gets a licence line in this document **before** `npm install`.
