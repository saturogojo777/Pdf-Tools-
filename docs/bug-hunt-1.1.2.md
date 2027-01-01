# PageForge 1.1.2 — device glitch fix + full-app bug hunt

Date: 2027-01-01
Device report: *"doosri screen/tool tap karne par lag sa hota hai"* and *"processing ke baad screen poori black ho jati hai"*
Repro file: `English 0386.pdf` — 239 pages, 23.6 MB, opened in Reader and then in Inspector.

This document is the audit trail for that report: what was broken, what changed, how every
engine function was exercised, and what the competitor set does better.

---

## 1. Root causes (all confirmed in code before the fix)

| # | Finding | Why it showed up on device | Fix |
|---|---------|----------------------------|-----|
| 1 | `PageThumb` started a pdf.js render in an effect with **no cancellation and no visibility check** (`src/components/ui/PageThumb.tsx`) | Opening the page grid on a 239-page file queued ~239 renders (2 at a time) *after* the user had already navigated away. The queue stayed busy for minutes → every tap felt laggy, and the pile-up of canvases ended in a WebView kill | Thumbnails now render only when they scroll into view (`IntersectionObserver`, 240 px margin) and the promise is cancelled + object URL revoked on unmount |
| 2 | Thumbnails were kept as **base64 data URLs** and were never released | Each thumbnail is an 8–15 KB string that lives as long as the page; the grid, the rail and the Files rows all stacked up. Peak memory on a 23.6 MB document was enough for the OS to kill the renderer (black screen) | `renderPageThumbnailUrl()` returns a **blob object URL**; the component revokes the previous URL on change/unmount. Data URL remains only as a fallback when `URL.createObjectURL` is missing |
| 3 | **No error boundary anywhere** in the tree | Any thrown render/edit error unmounted the whole React tree → the WebView showed an empty canvas: exactly "poori screen black" | `src/components/ErrorBoundary.tsx` wraps the screen router: it names the failure, offers **Try again** and **Go to Files**, and keeps the shell + bottom nav alive |
| 4 | Reader opened a 23.6 MB file with `inspectPdf` (a full pdf-lib parse) **before painting anything** | The tap looked dead for seconds; on big files that parse competes with the first page render | Reader now races the cheap pdf.js metadata read against the pdf-lib inspector (`fastDocInfo`), and the page canvas reuses the same pdf.js document |
| 5 | No ceiling on raster size; pdf.js pages kept their decoded resources | A 2× render of an A3-ish page is ~40 MB of pixels; A0 posters were 128 MB in the worst case (documented by pdf.js maintainers) | `MAX_RENDER_SIDE = 2600` clamps every render (`renderPageToCanvas`), and `page.cleanup()` runs after every raster |

Secondary fixes from the same pass:

- **Files rows** no longer read files larger than 8 MB out of IndexedDB just to draw a 40 px preview
  (that read alone stalled the Files screen on the reported document).
- **Reader page swaps** keep the previous page visible at 55% opacity instead of flashing a skeleton,
  so paging reads as a cross-fade.
- **Reader text index** reports progress every 5 pages instead of every page (239 re-renders → ~48).
- **Navigation** exit animation shortened from 180 ms to 120 ms, so a tap reaches the next screen sooner.

## 2. Animations added (native feel, no web feel)

| Where | Motion |
|-------|--------|
| Screen change | 260 ms enter / 120 ms exit slide + fade (shared token `screenVariants`) |
| Reader page | 240 ms cross-fade using the same easing as screens; direction-less so it never fights pinch/pan |
| Reader thumbnail rail | Selected page lifts to 1.05 with a 200 ms transform ring |
| Buttons/cards | Spring press (`whileTap` scale 0.97) on tool tiles; CSS `active:scale` on file rows |
| Bottom sheets | Spring entrance + drag-to-dismiss (unchanged) |
| Lists | 40 ms stagger on Home/Tools/Files rows (unchanged) |
| Progress | 250 ms eased width on every determinate bar |

All of it is transform/opacity only (compositor-friendly), and the existing Settings → Motion
switch (`system` / `full` / `reduced`) still disables it for users who ask for less.

## 3. Verification

**Automated:** `tsc` clean · **203 tests / 30 files** green, including three new resilience probes:

1. *Every route renders without the crash screen* — 5 screens + all 15 tools, one by one.
2. *A crashed screen becomes a recovery card* — a component that throws shows `error-boundary`,
   the message, and both recovery buttons.
3. *Thumbnails defer until visible* — with a stubbed `IntersectionObserver`, no render starts while
   the thumbnail is off-screen; it starts the moment it intersects.

**Engine audit** (`src/__tests__/engine-scale.test.tsx`, synthetic 6-page and 120-page documents):

| Function | 120-page input | Result |
|----------|----------------|--------|
| split → chunks of 25 | 167 KB | 131 ms · 5 files |
| extract pages 1–3 | 167 KB | 17 ms · 4.7 KB |
| split → single pages | 167 KB | 1133 ms · 120 files |
| merge 2 × 120 pages | 167 KB each | 56 ms · 338 KB |
| rotate 120 pages 90° | 167 KB | 28 ms · 168 KB |
| organize (reverse 120) | 167 KB | 30 ms · 174 KB |
| metadata read / write | 167 KB | 6 ms / 29 ms |
| extract text | 167 KB | browser-only (pdf.js worker) — covered by jsdom tool tests |
| protect (AES-128) | 167 KB | 104 ms · 170 KB |
| verify password | protected file | 116 ms · `true` |
| unlock | protected file | 120 ms · 167 KB |
| repair (8% truncated file) | 153 KB | 24 ms · **111 of 120 pages recovered** |
| compare 120 vs 120 | 167 KB | 27 ms · identical, 40 rows kept |
| images → PDF (2 photos) | 1 px test PNGs | 4 ms · 2 KB |
| condense (stubbed image recoder) | 6 pages | 12 ms · fell back to original (0 B saved, correct) |

Nothing in the table failed; the only SKIP is text extraction, which needs the WebView's pdf.js
worker (asserted through the tool-level DOM tests instead).

## 4. What competitors do better (research)

| Source | Takeaway | What we did |
|--------|----------|-------------|
| pdf.js discussion #21423 (iOS/WebKit OOM with 50+ rendered pages) | *"render only the visible page(s) plus a small buffer, cancel render tasks, `page.cleanup()`, clear canvases"* | Adopted: intersection-gated thumbnails, cancel + revoke, `page.cleanup()`, `canvas.width = 0` after encoding |
| openstand issue #1 (webview OOM on 4 GB devices) | Documents were never closed; **LRU of ~4 open documents** + `page.cleanup()` turned a monotonic memory curve into a flat one | Partly adopted: our `WeakMap` cache releases a document when its bytes leave the screen, and pages are cleaned after raster |
| DEV "where my PDF compressor wasted memory" | Cap render **area** (16 Mpx), release the canvas *before* embedding the JPEG, call `page.cleanup()` | Adopted the cap (2600 px/side ≈ 6.7 Mpx) and the release-before-encode order |
| Teardown/PR review of a mobile pdf.js viewer | Lazy drawing is half the job — pages must also be **released when they leave** the viewport | Thumbnails release their object URL on unmount; the reader holds exactly one page bitmap |
| Xodo / Adobe / PDF Expert reviews (GeekChamp, TechRadar, licendi) | Speed is the whole differentiator: *"large PDFs open quickly, scrolling remains smooth"*. Xodo wins reviews on mid-range Android because it stays **lightweight**; Adobe stays predictable on complex files; PDF Expert rewrote its renderer to handle 3,000-page files | Direction for us: stay lightweight (no cloud, no account), keep first paint fast (pdf.js metadata instead of a pdf-lib parse), and never let a long task block the tap |

Deliberately **not** copied (licensing): PaperKnife (AGPL-3.0), PaperKnife+ (GPL-3.0) — read only,
reimplemented fresh. PDF Editor (MIT) is copyable with a notice; nothing needed from it here.

## 5. Known limits after 1.1.2

- Compression and PDF→images still rasterise **sequentially on the main thread**; a 239-page
  compression job shows progress but keeps the JS thread busy between frames. Moving the raster to a
  worker with `OffscreenCanvas` is the next structural win (research item 5).
- The reader still paints a single page per screen (no continuous vertical scroll), so a 239-page
  file is navigated by rail/grid/jump rather than by scrolling.
- `unlock` cannot recover files whose password is unknown — verified copy only.
- Repair recovered 111/120 pages from a deliberately truncated file; the missing 9 were past the
  truncation point, which is the honest ceiling for that damage.
