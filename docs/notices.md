# Third-party notices

PageForge itself is **MIT** (`LICENSE`). This file lists everything else that ends up inside the APK,
what it is used for, and under which licence — plus the development-only tools, which are not
shipped. A unit test (`src/__tests__/notices.test.ts`) fails the build if a dependency is added
without a row here, so this page cannot silently fall out of date.

**No copyleft code ships in this app.** There is no GPL / AGPL / LGPL dependency and no code copied
from a copyleft project: those projects were read for behaviour only (see *Sources read, not
copied* below). `jszip` is dual-licensed MIT **or** GPL-3.0-or-later — PageForge uses it under the
**MIT** option.

## Shipped in the APK — JavaScript libraries

| Package | Version | Licence |
|---------|---------|---------|
| `@cantoo/pdf-lib` | 2.11.1 | MIT |
| `@capacitor/android` | 7.6.11 | MIT |
| `@capacitor/app` | 7.1.2 | MIT |
| `@capacitor/core` | 7.6.11 | MIT |
| `@capacitor/filesystem` | 7.1.4 | MIT |
| `@capacitor/haptics` | 7.0.5 | MIT |
| `@capacitor/keyboard` | 7.0.6 | MIT |
| `@capacitor/share` | 7.0.2 | MIT |
| `@capacitor/status-bar` | 7.0.6 | MIT |
| `@fontsource-variable/inter` | 5.3.2 | OFL-1.1 |
| `framer-motion` | 12.43.0 | MIT |
| `jszip` | 3.10.2 | MIT (dual-licensed MIT OR GPL-3.0-or-later; MIT option used) |
| `pdfjs-dist` | 4.10.38 | Apache-2.0 |
| `react` | 19.1.10 | MIT |
| `react-dom` | 19.1.10 | MIT |
| `tesseract.js` | 7.0.0 | Apache-2.0 |
| `tesseract.js-core` | 7.0.0 | Apache-2.0 |
| `wasm-feature-detect` | 1.10.1 | Apache-2.0 |

## Shipped in the APK — binary and data assets

These are generated into `public/tesseract/` and `public/pdfjs/` at build time by
`scripts/sync-ocr-assets.mjs` and `vite-plugin-static-copy`; they are git-ignored and rebuilt from
`node_modules` on every build/CI run.

| Asset | Origin | Licence | Size (packed) |
|-------|--------|---------|---------------|
| `tesseract/worker.min.js` | `tesseract.js` 7 dist worker | Apache-2.0 | 0.1 MB |
| `tesseract/core/tesseract-core-simd-lstm.wasm.js` | `tesseract.js-core` 7 (SIMD build) | Apache-2.0 | 3.7 MB |
| `tesseract/core/tesseract-core-lstm.wasm.js` | `tesseract.js-core` 7 (plain WASM fallback) | Apache-2.0 | 3.7 MB |
| `tesseract/lang/eng.traineddata.gz` | `@tesseract.js-data/eng` 1.0.0, `best_int` (integerised `tessdata_best`) | Apache-2.0 | 2.8 MB |
| `tesseract/lang/urd.traineddata.gz` | `@tesseract.js-data/urd` 1.0.0, `best_int` | Apache-2.0 | 1.0 MB |
| `tesseract/lang/ara.traineddata.gz` | `@tesseract.js-data/ara` 1.0.0, `best_int` | Apache-2.0 | 1.6 MB |
| `pdfjs/standard_fonts/*` | `pdfjs-dist` 4.10.38 standard fonts (Foxit/URW base-14 substitutes) | Apache-2.0 | 1.0 MB |
| Inter variable font (`@fontsource-variable/inter`) | Rasmus Andersson / Inter project | OFL-1.1 | 0.4 MB |
| App icon + splash (`public/icon-*.png`, Android mipmaps) | drawn for this project (`scripts/generate-brand-assets.sh`) | MIT (this project) | — |

The Apache-2.0 notices that must travel with a binary distribution:

> Copyright © the respective contributors. Licensed under the Apache License, Version 2.0
> (the "License"); you may not use these files except in compliance with the License. You may obtain
> a copy of the License at <https://www.apache.org/licenses/LICENSE-2.0>. Unless required by
> applicable law or agreed to in writing, software distributed under the License is distributed on an
> "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.

Per-package licence texts are inside the package directories under `node_modules/<package>/LICENSE*`
and in the vendored files listed above; they are redistributed unmodified.

## Development only — not in the APK

| Package | Version | Licence |
|---------|---------|---------|
| `vite` | 6.4.6 | MIT |
| `vitest` | 3.2.7 | MIT |
| `typescript` | 5.9.3 | Apache-2.0 |
| `tailwindcss` | 3.4.19 | MIT |
| `postcss` | 8.5.6 | MIT |
| `autoprefixer` | 10.4.21 | MIT |
| `jsdom` | 31.3.0 | MIT |
| `fake-indexeddb` | 6.2.9 | Apache-2.0 |
| `@testing-library/react` | 16.3.3 | MIT |
| `@testing-library/dom` | 10.4.2 | MIT |
| `@vitejs/plugin-react` | 4.7.0 | MIT |
| `vite-plugin-static-copy` | 4.1.1 | MIT |
| `@capacitor/cli` | 7.6.11 | MIT |
| `@types/react` | 19.1.8 | MIT |
| `@types/react-dom` | 19.1.6 | MIT |
| `@types/node` | 22.20.8 | MIT |
| `@tesseract.js-data/eng` | 1.0.0 | MIT wrapper; the `traineddata` it contains is Apache-2.0 (see the assets table — the data does ship) |
| `@tesseract.js-data/urd` | 1.0.0 | MIT wrapper; the `traineddata` it contains is Apache-2.0 |
| `@tesseract.js-data/ara` | 1.0.0 | MIT wrapper; the `traineddata` it contains is Apache-2.0 |

CI runners also use GitHub Actions (MIT) and Maestro (Apache-2.0) — build tooling only, never part of
the app.

## Sources read, not copied

These projects were studied for behaviour and then reimplemented here. Their licence terms do not
cover anything in this repository, because no code, assets or text was taken from them:

- **Stirling-PDF** (MIT core, with AGPL carve-outs) — feature catalogue and compressor option shape.
- **pdf.js** (Apache-2.0) — we use it as a real dependency; its viewer's virtualised-scroll and
  annotation-layer behaviour informed our reader.
- **QPDF / pdfcpu** — repair and linearisation ideas only (not JavaScript; no code used).
- **Xodo, Adobe Acrobat, PDF Expert, MuPDF** — UI references for reader, markup and forms.
- **MuPDF, Ghostscript, iText/PDFBox for Android, Images-to-PDF (swati4star)** — deliberately **not**
  used: licence (AGPL/commercial) or size.

## Reporting

If you believe something here is missing or mislicensed, open an issue on the repository and it will
be corrected in the next build — the notices test makes the dependency list auditable, not the
judgement about how a library is used.
