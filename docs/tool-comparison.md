# PaperKnife vs PageForge — tool-by-tool source comparison

Read-only research report. **No production code was changed for this document.**
Sources were cloned to `/tmp` (outside the repo) and read; nothing from those
repositories was copied into `src/`.

- Date: 2026-12-29
- Our app: PageForge `1.6.0`, MIT, Capacitor 7 + React + TypeScript, `@cantoo/pdf-lib` + `pdfjs-dist`
- Compared against:
  - **PaperKnife** (closest twin) — AGPL-3.0, React + TS + Capacitor, 58 TS/TSX files, 18 tool components
  - **PaperKnife+** — GPL-3.0, Kotlin/Jetpack Compose rewrite (reference only, different stack)
  - **PDF Editor** (Krishnakant Nagina) — MIT, 2,752 lines of vanilla JS + Capacitor

## 1. How the comparison was done

1. Tool inventory on both sides (`src/tools/*.tsx` + `src/tools/registry.ts` vs `src/components/tools/*.tsx` + `ToolCatalog.kt`).
2. Engine-level read of each overlapping tool: which pdf-lib / pdf.js calls, which presets, how output is produced.
3. Edge-case read: encrypted input, corrupt files, CMYK/ICC images, masks, progress, cancellation, memory.
4. UI-state read: their `shared/NativeToolLayout`, `SuccessState`, `ToolHeader` vs our `src/tools/shared.tsx`.
5. This report + a ranked gap list. Implementation is **not** started.

## 2. Feature matrix

| Capability | PageForge (ours) | PaperKnife | PaperKnife+ |
|---|---|---|---|
| Merge | ✅ drag order | ✅ | ✅ |
| Split / extract | ✅ single, ranges, chunks → ZIP | ✅ | ✅ |
| Compress | ✅ full-page rasterise, 3 presets | ✅ **plus "condense" (shrinks embedded photos, keeps text)** | ✅ with estimated savings |
| Rotate | ✅ (inside Organize) | ✅ standalone | ✅ |
| Organize pages | ✅ reorder/rotate/delete + undo | ✅ Rearrange | ✅ |
| Images → PDF | ✅ JPG/PNG/WebP, magic-byte + dimension validation | ✅ | ✅ A4/Letter/Legal/custom |
| PDF → images | ✅ PNG/JPEG + ZIP | ✅ 72–300 DPI | ✅ |
| Watermark | ✅ text, font size, opacity, rotation | ✅ | ✅ |
| Page numbers | ✅ | ✅ | ✅ |
| Sign | ✅ draw, embedded as image | ✅ draw/upload/**reuse saved signatures** | ✅ |
| Password protect | ✅ **AES-256 r6 + permission flags** | ⚠️ via `@pdfsmaller/pdf-encrypt-lite` | ✅ |
| Unlock | ✅ rebuild from decrypted pages | ⚠️ qpdf WASM + native plugin | ✅ |
| PDF → text | ❌ | ✅ | ✅ |
| Extract embedded images | ❌ | ✅ | ✅ |
| Grayscale | ❌ | ✅ | ✅ |
| Repair corrupted PDF | ❌ | ✅ (load + save with `throwOnInvalidObject: false`) | ✅ |
| Edit metadata | ❌ | ✅ | ✅ |
| Compare two PDFs | ❌ | ❌ | ✅ |
| Find in document | ❌ | ✅ (viewer) | ✅ |
| PDF → ZIP | ✅ (split/chunk output) | ✅ | ✅ |
| History survives restart | ✅ IndexedDB `fileStore` | ✅ | ✅ |
| Hardware back handling | ✅ (just shipped: LIFO interceptors + history→home→exit) | ✅ `utils/backHandler.ts`, same LIFO design | native |
| Haptics | ❌ (`@capacitor/haptics` not installed) | ✅ opt-in setting | native |

Our 9 tools vs their 18 components: we cover **all of their "core" tools**; the gap is
the *supporting* tools (repair, grayscale, text, embed-extract, metadata, compare, find).

## 3. Algorithm-level comparison (the interesting part)

### 3.1 Compress — the one place they are genuinely better

**Ours** (`src/engine/compress.ts`) — rasterise every page, rebuild the PDF:

| Preset | scale | JPEG q | DPI |
|---|---|---|---|
| Smart | 1.6 | 0.76 | 115 |
| Balanced | 1.2 | 0.60 | 86 |
| Max | 0.9 | 0.45 | 65 |

Guardrails we have that they lack: `MAX_PIXELS_PER_SIDE = 2600`, real before/after byte
measurement, and **fallback to the original file if the raster output is larger**
(`fellBackToOriginal`).

**Theirs** (`src/utils/compressEngines.ts`) — two engines:

- `compressSingleFile` — same rasterise approach, but scale is always `1.0` and only JPEG
  quality changes (0.8 / 0.6 / 0.3); page assembly happens in a **Web Worker** so the UI
  thread stays free, with progress split 50 % render / 50 % assemble.
- `condenseImages` — the smarter mode. It **walks the PDF's image XObjects and
  re-encodes them in place**, leaving text and vectors untouched:
  - iterates `context.enumerateIndirectObjects()`, keeps `PDFRawStream` + `/Subtype /Image`
  - skips `ImageMask`, anything not `DCTDecode`, `JPXDecode`, CMYK (`ICCBased` N=4)
  - skips images under 10 KB, and keeps the original whenever the re-encode is not smaller
  - downsamples to `maxDim` 2560 (high) / 1920 (medium), JPEG q 0.8 / 0.65
  - writes back with `context.assign(ref, PDFRawStream.of(dict, fresh))`, saves with object streams
  - returns honest stats: `photos, shrunk, skippedMask, skippedFormat, skippedColor, skippedSmall, decodeFail, noGain`

**Consequence for us:** our body copy says *"Keeps text sharp"* — but our output is a
rasterised PDF, so **text is not selectable or searchable afterwards**. That is a truthful-copy
bug plus a real product gap. Their condense mode is the model for a "keep text" option:
same libs we already ship (`@cantoo/pdf-lib` exposes the same `context` / `PDFRawStream` API),
no new dependency, no WASM.

### 3.2 Repair — cheapest meaningful addition
Theirs is 22 lines: `PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false })`
then `save()`. A load+save round-trip already fixes a large class of broken xrefs.
Our `loadPdf` wrapper is stricter, so this needs its own tolerant path, but the idea is small.

### 3.3 Unlock — we are ahead
Theirs chains native plugin → qpdf WASM → pdf-lib, with a byte-identical fast path when the
file is already unlocked. Ours rebuilds from decrypted pages with `@cantoo/pdf-lib` and
documents the form-field flattening. Their `unlockPdfFile` does one thing we should copy:
**if the file is not locked, return the original bytes untouched** and say so
(`note: 'File was already unlocked (byte-identical)'`). Today we throw `ALREADY_UNENCRYPTED`,
which reads like an error for a no-op request.

### 3.4 Back button — independent convergence
Their `utils/backHandler.ts` is the same design we shipped this round: a LIFO stack of
`{ id, fn }`, registered on mount, unregistered on unmount, single Capacitor
`backButton` listener, plus a fallback when the stack is empty. Two differences worth noting:
they wrap it in a `useBackHandler(active, fn)` hook and guard registration with an
`ensureBackListening()` latch. Ours is bool-returning interceptors + `nextBackAction()` in
the router. No change needed — just confirmation the design is right.

### 3.5 Signatures
They can save a drawn signature and reuse it later. We re-draw every time. Persisting the
last 2–3 signature PNGs in the existing `fileStore` would close that gap cheaply.

## 4. Ranked gaps for us

| # | Gap | Why it matters | Effort | License path |
|---|---|---|---|---|
| 1 | **"Keep text" compress mode** (condense embedded photos in place) | our current compress destroys selectable text; body copy currently overpromises | M (1 engine fn + preset UI + tests) | AGPL repo → **re-implement**, do not copy |
| 2 | **PDF → text** (`getTextContent`) | most requested companion tool; zero new deps | S | re-implement |
| 3 | **Repair PDF** (tolerant load + save) | rescues files that currently fail at pick time | S | re-implement |
| 4 | **Extract embedded images** | users think "PDF → images" means originals, not renders | M | re-implement |
| 5 | **Metadata edit** (title/author/subject/keywords) | we already read these in `inspect`; writing is a few setters | S | re-implement |
| 6 | **Grayscale / print-friendly** | schools, printers, e-ink | S–M | re-implement |
| 7 | **Unlock fast path** for already-unlocked files | removes a false error | XS | idea only |
| 8 | **Signature reuse** | repeated signing is common | S | re-implement |
| 9 | **Haptics** (`@capacitor/haptics`, opt-in) | native feel, matches our "no web-feel" rule | S | independent |
| 10 | Find-in-document, compare-two-PDFs | nice-to-have | L | — |

> Both of #10 were built afterwards: reader search (`src/engine/textSearch.ts` +
> find sheet in `src/screens/ReaderScreen.tsx`) and the Compare tool
> (`src/engine/compare.ts` + `src/tools/CompareTool.tsx`).

Fix #7 first (it is a bug, not a feature). #1 is the headline feature gap. #2/#3/#5 are
afternoon-sized wins that also make the tool grid feel complete (9 → 12 tools).

## 5. License position

| Source | License | What we may do |
|---|---|---|
| PaperKnife | AGPL-3.0 | read and re-implement algorithms; copying code would force our MIT app to AGPL |
| PaperKnife+ | GPL-3.0 | read only, same reason |
| PDF Editor | MIT | copying allowed with attribution/notice |

Our repo is **MIT** (`LICENSE`, 21 lines). Everything above is planned as
"idea → our own implementation", so the MIT license stays intact.

## 6. Implementation status (built after this report)

Everything marked as planned in section 4 was implemented in the same branch, as our own
code (nothing copied from the AGPL/GPL sources):

| # | Item | Where |
|---|---|---|
| 1 | Keep-text compression (photo XObject re-encode, CMYK/mask/small skipped, honest stats) | `src/engine/condense.ts`, method switch in `src/tools/CompressTool.tsx` |
| 2 | PDF → text (page markers, word/char counts, empty-page reporting) | `src/engine/textLayout.ts`, `src/engine/textExtract.ts`, `src/tools/PdfToTextTool.tsx` |
| 3 | Repair PDF (tolerant load + rebuild, falls back to the original bytes) | `src/engine/repair.ts`, `src/tools/RepairTool.tsx` |
| 4 | Extract embedded images (JPEG originals copied byte-for-byte, rest reported) | `src/engine/extractImages.ts`, `src/tools/ExtractImagesTool.tsx` |
| 5 | Metadata edit (read + write title/author/subject/keywords) | `src/engine/metadata.ts`, `src/tools/MetadataTool.tsx` |
| 6 | Grayscale (Rec. 601 pixel pass, rasterise mode + PDF→images) | `src/engine/render.ts` (`desaturateCanvas`) |
| 7 | Unlock fast path for already-open files (was a false error) | `src/engine/security.ts` |
| 8 | Signature reuse (newest three, on-device, unique ids) | `src/lib/signatures.ts`, `src/tools/SignTool.tsx` |
| 9 | Haptics on success/error (native only, never throws) | `src/lib/haptics.ts`, `src/hooks/useToolRun.ts` |

Registry went from 10 to 17 tools (compare, forms and OCR added last). Regression tests: `condense.test.ts`, `new-tools.test.ts`,
`textLayout.test.ts`, `signatures.test.ts`, updated `security.test.ts` and `app.test.tsx`.

## 7. What was *not* done

- No code in `src/` was modified for this report.
- Their APKs were not decompiled and their app was not run.
- OCR (`npm run vendor:ocr`, ~30 MB engine files) is not in their repo, so their OCR cannot be
  compared from source; it also would not fit our 5 MB APK without a size decision.
