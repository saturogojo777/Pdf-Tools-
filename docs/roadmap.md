# PageForge — honest backlog (after 1.1.2)

Last updated: 2027-01-01 · current version **1.1.2 (versionCode 6)** · branch `arena/fcbfe677-pdf-tools`

This is the "what is still missing" list, written from the code, not from optimism.
Everything below was verified by reading the source in this repo; nothing here is a guess.
Order inside each tier = what I would do first.

---

## A. Known defects that still exist (real, reproducible, not yet fixed)

| # | Defect | Where | Impact | Effort |
|---|--------|-------|--------|--------|
| A1 ✅ *fixed 1.1.3* | Storage quota is handled: `StorageQuotaError` → "Phone storage is full" copy `saveDocument()` throws on `QuotaExceededError` and `library.add()` passes it straight up. The screen that called it shows a generic failure at best; on a 23 MB file with a nearly full profile the file is simply not saved, with no "storage full" explanation and no "delete something" path | `src/lib/fileStore.ts`, `src/state/library.tsx` | silent data loss on big files | **S** (½ day) |
| A2 ✅ *fixed 1.1.3* | IndexedDB failure is labelled: Files strip + Settings card say "session only" `useMemory = true` when IndexedDB is missing/blocked (`fileStore.ts:24,43,98`). Files then live in RAM and vanish on restart. The user is never told | `src/lib/fileStore.ts` | files disappear after app restart on broken WebView/private profiles | **S** |
| A3 ✅ *fixed 1.1.3* | `storage.persist()` requested on launch, real `estimate()` meter in Settings/Files Android may evict the WebView origin under storage pressure, which deletes every stored PDF. Settings shows a storage bar against a hard-coded budget, not the real quota (`navigator.storage.estimate()` is unused) | `src/lib/fileStore.ts`, `src/screens/SettingsScreen.tsx` | imported files can disappear at OS discretion | **S** |
| A4 ✅ *fixed 1.2.0* | Raster runs in a module worker (OffscreenCanvas) with a permanent main-thread fallback; Settings self-test reports which path ran Progress is honest but the thread is busy between frames, so scrolling and taps hitch on long jobs. This is the last big "lag" source, and it is exactly what the pdf.js maintainers recommend moving behind `OffscreenCanvas` + a worker | `src/engine/render.ts`, `src/engine/compress.ts`, `src/engine/exportImages.ts` | 239-page compress feels frozen for seconds per page | **L** (2–3 days, needs a real worker + fallback) |
| A5 ✅ *fixed 1.2.0* | Open documents capped at 4 with true LRU eviction and `destroy()` on evict The `WeakMap` in `render.ts` is keyed by the byte instance, so a document is released when its screen unmounts — but multi-file screens (merge, compare, images→PDF) can hold several full documents at once, each with decoded resources | `src/engine/render.ts` (`documentCache`) | high memory on multi-file jobs with scans | **M** |
| A6 | **Reader search indexes the whole document in RAM.** Text for all pages is kept in state for the session (a 239-page scanned+text file = several MB of strings). Progress now repaints every 5 pages, but the index itself is unbounded | `src/screens/ReaderScreen.tsx` (`ensureTextIndex`) | memory growth on very long files while searching | **M** |
| A7 ✅ *fixed 1.2.0* | Page-1 previews persisted in IndexedDB (schema v2) at import time; Files never re-renders cached rows They are lazy and bounded now, but nothing is cached across screens; the same 40 px preview is rasterised again each time you enter Files or the Reader rail | `src/components/ui/PageThumb.tsx`, `src/screens/FilesScreen.tsx` | first scroll in Files still does visible work | **M** (persist a small thumb in IndexedDB, keyed by doc id + mtime) |
| A8 ⚠️ *mostly fixed 1.2.0* — only pre-1.2.0 files over 12 MB still show the glyph until first view | Legacy-file edge remains Big files now keep the glyph instead of the real first page. The right fix is A7's persisted thumbnail, then the constant can go | `src/screens/FilesScreen.tsx` (`tooLargeForThumb`) | large files look like "no preview" | **S** after A7 |

**Not a defect, but be honest about verification:** the 239-page / 23.6 MB file from your report was
never run on your phone from here. The fixes are proven by code analysis, 203 tests and a
120-page engine audit — the final confirmation has to come from you installing 1.1.2.

---

## B. Feature gaps vs the apps you compete with

What PageForge has today (verified): 17 tools — merge, split, compress, organise/reorder, images→PDF,
PDF→images, protect (password), unlock, watermark/page numbers, sign (image + text stamp), PDF→text,
extract embedded images, repair, metadata read/write, compare, fill a form, **make a scan searchable (OCR)** — plus a reader with continuous scroll, page grid,
search across pages, zoom/pan and document details. All offline, no account, no upload.

| Gap | Competitor that has it | Why it matters | Effort |
|-----|------------------------|----------------|--------|
| B1 ✅ *fixed 1.3.0* — continuous, virtualised scroll with a three-bitmap window | every reader: Xodo, Adobe, PDF Expert, MuPDF | the single biggest "feels like a real PDF app" difference; needs a windowed/virtualised list that keeps only ~3 pages alive (we already release bitmaps, so the foundation is there) | **L** |
| B2 ✅ *fixed 1.10.0* — TOC since 1.3.0, personal named bookmarks per document, purged with the file | Xodo, Adobe, PDF Expert | long documents are navigated by chapter, not page number | **M** |
| B3 ⚠️ *copy-page-text shipped 1.3.0; drag selection moves to Phase 4* | all of the above | students and office users copy quotes; we already build a text layer for search, so a selectable layer is the natural next step | **M** |
| B4 ⚠️ *honest label shipped 1.4.0; certificate signing deliberately deferred — needs the user's own certificate and a verified library* | Adobe, PDF Expert | our "sign" is a visible stamp, flattened into the page — legally weaker than a signed field. Should be labelled honestly in the UI until implemented | **M** (label) / **L** (real signing) |
| B5 ✅ *fixed 1.5.0 (fill) and 1.11.0 (field creation)* | Adobe (best in class), Xodo | forms are a top-3 reason people install a PDF app | **L** |
| B6 ✅ *fixed 1.4.0* — highlight + ink, standard PDF annotations or flattened, with undo | Xodo (its strongest area) | markup today is watermark + page numbers only | **L** |
| B7 ✅ *fixed 1.6.0, really working in 1.13.0* — tesseract.js in-app, eng/urd/ara bundled, invisible text layer + `.txt` export; 1.13.0 made it run at all inside the Android WebView (the `.gz` model URL was a 404), with 200 dpi default, core-sized lanes and a measured 1.2 s per A4 page on the emulator | Adobe (paid), Xodo Pro | scanned 239-page files are exactly your sample; without OCR, search and PDF→text return nothing on them | **L** |
| B8 ✅ *fixed 1.3.0* — page-only invert, persisted with the scroll preference | Xodo, Adobe | evening reading comfort; cheap because the page is already a bitmap | **S** |
| B9 **Downsampling embedded images instead of re-rasterising pages** | the "proper" fix used by good compressors | keeps the text layer sharp while shrinking scans, instead of flattening every page to a JPEG | **L** |
| B10 ✅ *fixed 1.9.0* — bounded per-page preview cache (400 entries, LRU) read by the rail, pages grid, file rows and search | all | perceived speed | **S** |

Deliberately **out of scope forever** (product decision, keep it): cloud accounts, upload/sync,
telemetry, ads, watermarks on output. The app is offline and private by design; that is its
differentiator against Adobe/Xodo.

---

## C. Suggested next three steps (in this order)

**1.1.3 → 1.11.0 shipped everything above the line, plus B9, B3, B10, B2 and B5 part two.** (1.6.2 was the device-fix release for
the four defects the 1.6.1 APK showed on a 347-page scan; 1.7.0 shipped B9 — lossless page images are
now decoded and re-encoded, so "keep text" can shrink a scan without touching a glyph.) All seven
planned phases are done: storage
honesty (1.1.3), performance core (1.2.0), reader v2 (1.3.0), markup + honest signature label (1.4.0),
forms fill-only (1.5.0), offline OCR (1.6.0) and the quality gate (1.6.1). What is left is the
backlog below, in the order that buys the most for the effort:

1. ~~**B3 — drag selection and text notes (M).**~~ **Shipped in 1.8.0:** pdf.js text runs are mapped
   into selectable boxes, a drag selects in reading order, and a note becomes a standard `/Text`
   annotation plus a `/Highlight` (pins, delete, honest flatten wording, unsaved-work warning).
2. ~~**B10 — persisted page previews everywhere (S).**~~ **Shipped in 1.9.0:** every thumbnail is
   cached per document (400 entries, LRU, purged on delete) and the rail, pages grid, file rows and
   search results all read it before they touch pdf.js.
3. ~~**B2 — user bookmarks (M).**~~ **Shipped in 1.10.0:** named marks per document, a sheet with
   jump and delete, pins on the pages grid, purged with the document, and proven to survive a full
   WebView reload on the emulator.
4. ~~**B9 — downsample embedded images instead of re-rasterising pages (L).**~~ **Shipped in 1.7.0:**
   FlateDecode page bitmaps are decoded (predictors 1/2/10–15), downscaled and re-encoded as JPEG,
   CMYK is an explicit opt-in, and skip reasons are reported with counts. Optional follow-up: a
   per-image preview list (option B below) if the counts prove too terse.
5. ~~**B5 part two — creating form fields in a PDF that has none (M).**~~ **Shipped in 1.11.0:** tap the
   page to drop a text box, checkbox or dropdown, name it, and the saved file carries real AcroForm
   fields (existing ones untouched).
6. **B4 — certificate signing (L).** Still deliberately blocked, now by an explicit product decision:
   the user chose to defer it. It needs either their own `.p12` (CA-issued, Adobe-trusted) or a
   self-signed certificate generated on the device (free, but "not trusted" in Adobe), plus a
   licence-verified PAdES library. The signing screen keeps saying it is a visible stamp, and the
   emulator job now proves that flow, so nothing here is pretending to be a certificate signature.

---

## D. How each of these would be verified

- Storage work: a test that forces `QuotaExceededError` (fake IDB) and asserts the user-facing message,
  a test that IndexedDB is missing → banner shows, and a Settings assertion that `estimate()` is used.
- Worker raster: engine audit (`src/__tests__/engine-scale.test.tsx`) gains a 240-page compress case
  with a wall-clock ceiling, plus a main-thread "long task" probe in the WebView smoke test.
- Continuous scroll: page-recycling unit test (never more than N bitmaps), and an e2e that scrolls a
  100-page synthetic doc to the end while asserting memory-safe behaviour and correct final page badge.

Everything in this list stays MIT, offline, and reimplemented from scratch — no AGPL/GPL code from
PaperKnife or PaperKnife+ is used at any point.
