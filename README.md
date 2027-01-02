# PageForge

**Ten PDF tools that never touch the network.**

PageForge is a mobile-first PDF toolkit built with React, TypeScript, Tailwind CSS and Framer Motion, wrapped as an Android app with Capacitor. Every merge, split, compression, watermark, signature and page render happens inside the WebView using `pdf-lib` and `pdf.js` — there is no server, no upload, no account and no analytics.

---

## Build, verify and fix (playbook)

`skill.md` is a read-only workshop manual: how the APK is assembled (web bundle → `cap sync` →
Gradle), the six-rung verification ladder (typecheck → tests → bundle checks → APK inspection
→ emulator smoke → device), the triage table for broken builds, and the case study of the
unstyled-APK bug that shipped because the CSS bundle was never inspected.

## Table of contents

1. [What it does](#what-it-does)
2. [Stack](#stack)
3. [Run it locally](#run-it-locally)
4. [Test it](#test-it)
5. [Architecture](#architecture)
6. [Android: build and install](#android-build-and-install)
7. [Install on a real phone over wireless ADB](#install-on-a-real-phone-over-wireless-adb)
8. [Continuous integration](#continuous-integration)
9. [Reading CI artifacts](#reading-ci-artifacts)
10. [Privacy and permissions](#privacy-and-permissions)
11. [Verification status](#verification-status)
12. [Project conventions](#project-conventions)
13. [Known gaps and roadmap](#known-gaps-and-roadmap)

---

## Known gaps and roadmap

Honest, code-verified list of what is still missing or imperfect — defects first, then feature gaps
versus Xodo/Adobe/PDF Expert, then the recommended next three steps:

- [`docs/feature-phases.md`](docs/feature-phases.md) — best-fit open-source sources per feature (with licences) and the phased build plan
- [`docs/roadmap.md`](docs/roadmap.md) — remaining backlog with effort estimates
- [`docs/bug-hunt-1.1.2.md`](docs/bug-hunt-1.1.2.md) — the 1.1.2 root-cause audit and the 120-page engine test results

---

## What it does

| # | Tool | What actually happens |
|---|------|-----------------------|
| 1 | **Merge PDFs** | Drag-to-reorder file stack with real page counts, page preview sheet, merged PDF via `pdf-lib` `copyPages` |
| 2 | **Split & Extract** | Rendered page grid, single / range / custom selection, export one PDF or a ZIP of individual pages |
| 3 | **Compress PDF** | Smart / Balanced / Max profiles rasterise each page at a set DPI/JPEG quality and rebuild the PDF, reporting the real before → after byte delta (and keeping the original when rasterising would grow it) |
| 4 | **Organize Pages** | Reorder, rotate 90°, delete pages with undo/redo, then save a reordered copy |
| 5 | **Images to PDF** | Multi-select JPG/PNG/WebP, per-image size readout, fit/orientation/margin presets |
| 6 | **PDF to Images** | Selected pages rendered by pdf.js to PNG/JPG at 1×/1.5×/2× + quality, downloadable individually or as a ZIP |
| 7 | **Protect / Unlock** | AES encryption with owner/user password checks; real decryption of password-protected PDFs with friendly error messages |
| 8 | **Watermark / Page numbers** | Live page-accurate preview, opacity/rotation/colour/position controls, optional page numbering |
| 9 | **Sign / Annotate** | Canvas signature pad (DPR-aware, smoothed strokes, undo/clear), drag + scale placement with keyboard nudging |
| 10 | **PDF to Text** | Per-page text extraction into one `.txt`, with a page-count and character readout |
| 11 | **Extract Images** | Pulls every embedded raster image out of a PDF and exports them as a ZIP of PNG/JPG files |
| 12 | **Repair PDF** | Rebuilds a damaged file through `pdf-lib`, reporting what was recovered and refusing to pretend when nothing could be |
| 13 | **Edit Metadata** | Reads and rewrites title, author, subject, keywords and creator, with the changed fields listed before saving |
| 14 | **Compare PDFs** | Page-by-page size and text diff between two documents, with a per-page verdict |
| 15 | **Reader / Inspector** | Real pdf.js canvas rendering, pinch/double-tap zoom, page rail + jump grid, in-document text search, metadata (title/author/producer/dates/encryption), and reading progress that resumes where you stopped |
| 16 | **Forms** | Fills the real AcroForm fields of a PDF (text, checkbox, dropdown, option list, radio), grouped by page, and can **build fields into a flat PDF** by tapping the page: text boxes, checkboxes and dropdowns become real fields, then optionally flatten |
| 17 | **Make It Searchable (OCR)** | tesseract.js runs on device and writes an invisible text layer into the scan, so search and copy work; Fast/Balanced/Sharp resolution (150/200/300 dpi, 200 default), two recognition lanes for four pages or more, per-page states, language chips (English/Urdu/Arabic), cancel, the measured seconds per page, plus a `.txt` export |

Everything is stored locally in IndexedDB (`pageforge` database) plus `localStorage` for the theme/motion preference. No file ever leaves the device.

### Design system

- **Obsidian Dark** (default): canvas `#0B0D12`, surface `#131720`, border `#1C2230`, primary text `#F4F6FB`, secondary `#9AA4B2`
- **Paper Light**: `#F8FAFC` canvas, `#FFFFFF` surface
- Accents: Indigo `#6366F1`, Emerald `#10B981`, Amber `#F59E0B`, Rose `#F43F5E`
- Inter (variable, self-hosted via `@fontsource-variable/inter`), `tabular-nums` for every size/count/percentage
- Five redesigned screens on one system: Home (search-first dashboard with resume card), Tools (search + category chips over a sectioned tile grid), Files (lean rows, pinned import), Settings (theme previews, storage meter, verification state) and Reader (document-first canvas with a page rail)
- Bottom navigation on all four top-level screens, **≥48 × 48 px** targets, `env(safe-area-inset-*)` padding, sticky bottom CTA bar that pins above the safe area as the form scrolls
- Tonal surface ladder instead of drop shadows: canvas → surface → card, with 1 px hairlines; every screen carries loading skeleton, empty-with-one-action, offline and error/retry states
- Motion: 0.97 tap scale (120 ms spring), 260 ms slide+fade screen transitions, 40 ms list stagger, drag lift to 1.04 with shadow, animated success checkmark and slide-up result sheet. All optional — the OS `prefers-reduced-motion` setting and the in-app toggle are both honoured.
- Bottom sheets are portalled to `<body>` and sized against the real viewport, and the result sheet pins its Save / Share / Preview / Done row, so actions stay reachable no matter how far the page is scrolled.

## Stack

| Layer | Choice |
|-------|--------|
| UI | React 19, TypeScript 5.9, Tailwind 3.4, Framer Motion 12 |
| PDF write | [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) 2.11.1 (MIT fork of pdf-lib with decryption support) |
| PDF read/render | `pdfjs-dist` 4.10.38 (Apache-2.0), compiled worker bundled as an ES module |
| OCR | `tesseract.js` 7 + `tesseract.js-core` 7 + `best_int` eng/urd/ara models (Apache-2.0), vendored into the APK and run in a worker |
| ZIP | `jszip` 3.10.2 (MIT) |
| Local storage | IndexedDB (`fileStore`), `localStorage` (settings) |
| Native shell | Capacitor 7 (Android WebView), `@capacitor/filesystem` + `@capacitor/share` for on-device save/share |
| Tests | Vitest 3.2 + Testing Library + jsdom + fake-indexeddb |
| CI | GitHub Actions (Node 22, JDK 21, Android SDK 35, Maestro) |

No GPL dependency is present. `npm ls` shows only MIT / Apache-2.0 / BSD licences.

## Run it locally

```bash
npm install
npm run dev          # http://0.0.0.0:5173
# `dev` and `build` first run scripts/sync-ocr-assets.mjs, which copies the 12.9 MB OCR runtime
# into public/tesseract/ (generated, git-ignored — it is rebuilt from node_modules every time)
```

Open the printed URL in a browser and switch the device to a 390 × 844 viewport (or 412 × 915). Both layouts are supported; the app is mobile-first and fills a phone screen edge-to-edge.

```bash
npm run build        # typecheck + production bundle in dist/
npm run preview      # serve the production build
```

The first screen offers a one-tap **Load sample PDF** so the tools can be exercised without picking a file. Merge also has **Load 3 sample PDFs** — those samples are generated on device at runtime with `pdf-lib` (no binary fixtures are shipped).

## Test it

```bash
npm test             # vitest run  (43 files, 328 tests)
npm run typecheck    # tsc --noEmit
```

- **Engine suite** (`src/engine/__tests__/`, 73 tests) — real pdf-lib documents generated per test: merge page counts and ordering, extraction ranges, compression size deltas, rotation matrices, watermark/page-number text, encryption round-trips, image embedding, ZIP structure, metadata inspection, render pipeline plumbing.
- **UI shell suite** (`src/__tests__/app.test.tsx`, 13 tests) — routing, bottom navigation, theme and motion toggles, search/filter, library empty states, and an accessibility contract: every interactive element must expose both a `data-testid` and an accessible name.
- **Library suite** (`src/__tests__/lib.test.ts`, 5 tests) — byte/date formatting and the IndexedDB store (round-trip, dedupe, delete, usage).
- **Flow suite** (`src/__tests__/flows.test.tsx`, 6 tests) — drives the real screens: sample load → merge → result sheet, page-grid multi-select → extract, invalid range validation, password protect, and watermarking.

Canvas rendering can't run in jsdom, so live page bitmaps are exercised in the browser preview and on
the Android emulator instead (see [Verification status](#verification-status)). The **cache** side of
thumbnails is tested: jsdom's missing blob-URL registry and `IntersectionObserver` are shimmed in
`src/test/setup.ts`, so a file row, the reader rail and the pages grid are asserted to paint a stored
preview without calling pdf.js at all.

## Architecture

```
src/
├── engine/                 # Pure, framework-free PDF logic (all real, no mocks)
│   ├── pdfdoc.ts           # pdf-lib load/save helpers, page copying
│   ├── merge.ts            # Merge + ordering
│   ├── split.ts            # Range parsing, extraction, per-page split
│   ├── organize.ts         # Reorder / rotate / delete plan
│   ├── compress.ts         # Image downsampling + object cleanup profiles
│   ├── render.ts           # pdf.js document cache, canvas + thumbnail rendering
│   ├── images.ts           # JPG/PNG/WebP → PDF with fit/orientation/margin
│   ├── exportImages.ts     # PDF pages → PNG/JPG
│   ├── zip.ts              # ZIP packaging for batch downloads
│   ├── security.ts         # Encrypt / decrypt / metadata
│   ├── markup.ts           # Watermarks + page numbers
│   ├── sign.ts             # Signature / annotation stamping
│   ├── inspect.ts          # Metadata inspector
│   ├── sample.ts           # On-device sample PDF generator
│   ├── errors.ts           # Typed errors → human sentences
│   └── types.ts
├── state/                  # Theme, toasts, hash router, document library
├── hooks/                  # usePdfSelection, useImageSelection, useToolRun
├── components/             # UI kit, SignaturePad, PdfPicker, shell + bottom nav
├── tools/                  # One screen per tool + registry + shared layout
├── screens/                # Home, Tools, Files, Settings, Reader
└── lib/                    # format, motion presets, fileStore, download, render queue
```

Rules the code follows:

- `engine/*` never imports React and never touches the DOM (the renderer accepts a canvas-like target).
- Long-running work reports `onProgress(0..1)` so progress bars reflect real phases, never timers.
- Errors are typed (`PdfError`) and mapped to friendly sentences by `describeError`.
- Screens compose tools; tools compose the UI kit; nothing reads PDF bytes outside `engine/`.

## Download the APK (no login needed)

CI publishes the debug build as a release asset on every manual run, so this link always
downloads the newest APK directly:

**<https://github.com/saturogojo777/Pdf-Tools-/releases/download/apk-latest/pageforge-debug.apk>**

The asset is rebuilt on every manual CI run and carries `versionName` from `package.json`
(currently **1.13.0**, `versionCode 21`). Settings → About shows the exact version + commit, so
you can confirm you are running the newest build. If an older install lingers, uninstall it
once, then install the fresh APK.

1. Open the link on the phone (or transfer the file).
2. Android asks to allow installs from this source — allow it for the browser/Files app.
3. Open `pageforge-debug.apk` → Install → open PageForge.

It is an unsigned **debug** build (`com.pageforge.app`, minSdk 23) for testing, not a Play
Store release. Release page: <https://github.com/saturogojo777/Pdf-Tools-/releases/tag/apk-latest>.

## Android: build and install

Requirements: JDK 21, Android SDK Platform 35 + build-tools, Node 22.

```bash
npm ci
npm run android:apk     # build web → cap sync android → ./gradlew assembleDebug
```

APK output: `android/app/build/outputs/apk/debug/app-debug.apk` (`applicationId com.pageforge.app`).

Prefer Android Studio? `npm run android:open`.

The native project is committed under `android/`; generated web assets (`android/app/src/main/assets/public`) and build folders are ignored. Configuration:

| Setting | Value |
|---|---|
| App id / namespace | `com.pageforge.app` |
| minSdk / targetSdk / compileSdk | 23 / 35 / 35 |
| WebView scheme | `https` (`androidScheme: 'https'`) |
| Splash + window background | `#0B0D12`, brand mark (`scripts/generate-brand-assets.sh`) |
| Cleartext traffic | denied (`res/xml/network_security_config.xml`, `usesCleartextTraffic="false"`) |
| Edge-to-edge | WebView inset by system bars (`adjustMarginsForEdgeToEdge: 'force'`) + safe-area padding |
| Backup / device transfer | excluded (`allowBackup="false"` + `data_extraction_rules.xml`) |
| Permissions | `INTERNET` only (WebView needs it to serve `https://localhost`) |

## Install on a real phone over wireless ADB

1. On the phone: **Settings → About phone → tap Build number ×7**, then **Developer options → Wireless debugging → Pair device with pairing code**.
2. On your computer (Android platform-tools installed):

   ```bash
   adb pair 192.168.1.42:37105      # IP:port and code shown on the phone
   adb connect 192.168.1.42:39115   # Wireless debugging screen's "IP address & port"
   adb devices                      # phone should be listed
   ```

3. Build and install:

   ```bash
   npm run android:apk
   adb install -r android/app/build/outputs/apk/debug/app-debug.apk
   adb shell am start -n com.pageforge.app/.MainActivity
   ```

4. Watch the WebView console while using the tools:

   ```bash
   adb logcat -s Capacitor:V chromium:V AndroidRuntime:E
   ```

For a live-reload loop, run `npm run dev`, then `adb reverse tcp:5173 tcp:5173`, and temporarily point Capacitor at the dev server with `server: { url: 'http://localhost:5173', cleartext: true }` in `capacitor.config.ts`. Revert that before shipping a build: the committed config keeps the app fully offline.

## Continuous integration

`.github/workflows/android-ci.yml`

| Trigger | What runs |
|---|---|
| Every push to `main` / `arena/**` | `npm ci` → typecheck → `npm test` → `npm run build` → `npx cap sync android` → `./gradlew assembleDebug` → APK + `metadata.json` uploaded as **`pageforge-debug-apk`** |
| Pull request or manual dispatch | The above, then an **API 35 · `google_apis` · `pixel_6` x86_64 emulator** (created by `reactivecircus/android-emulator-runner@v2`, no manual `avdmanager`), APK install, `adb logcat -d`, **Maestro** smoke test, screenshots and logs uploaded as **`pageforge-emulator-artifacts`** |

The Maestro flow (`e2e/maestro/smoke.yaml`) launches the app, asserts the offline badge, opens the tools catalogue, loads the three generated sample PDFs into Merge, waits for the real merge result sheet, and dismisses it again. Screenshots: `01-home.png`, `02-tools.png`, `03-loaded.png`, `03-result.png`, `04-back-to-tools.png`.

`e2e/run-android-smoke.sh` drives the run (install → launch → Maestro → logcat + UI dump), retries the flow (up to three attempts) because software-rendered emulators occasionally throw a transient ANR or a Maestro teardown crash after a passing run, and exits non-zero if the merge never completes. The same script works on a USB/wireless-ADB phone with `APK=... bash e2e/run-android-smoke.sh`.

Run it locally against a connected device:

```bash
maestro test e2e/maestro/smoke.yaml --test-output-dir artifacts/maestro
```

## Reading CI artifacts

**From the browser:** open the repository → **Actions** → pick the `Android CI` run → scroll to **Artifacts** → download `pageforge-debug-apk.zip` (contains `pageforge-debug.apk` + `metadata.json`) or `pageforge-emulator-artifacts.zip` (screenshots, `junit.xml`, `logcat.txt`, `metadata.json`).

**From the CLI:**

```bash
gh run list --workflow android-ci.yml --limit 5
gh run download <run-id> -n pageforge-debug-apk -D artifacts/
adb install -r artifacts/pageforge-debug.apk

gh run download <run-id> -n pageforge-emulator-artifacts -D emulator/
open emulator/artifacts/screenshots/03-result.png
```

`metadata.json` records the app version, full commit SHA, ref, workflow, emulator profile and an ISO-8601 timestamp so any APK can be traced back to its source.

## Privacy and permissions

- **Zero network calls at runtime.** No fetch/XHR, no webfont or CDN requests (Inter is bundled), no telemetry. The only `INTERNET` permission exists because Android requires it for a WebView to load `https://localhost` from the APK's own assets.
- **No storage, camera, contacts or location permissions.** Files are picked through the HTML file input. On the web, Save downloads a Blob. In the Android shell it writes `PageForge/<file>` into public Documents, falling back to the system share/save sheet when the OS blocks direct writes. Either way the bytes stay on the device.
- **Cleartext HTTP is blocked** at the manifest and network-security-config level, so even a compromised dependency can't silently POST bytes.
- **No cloud backup / device transfer** of app data.
- Files live in IndexedDB inside the app sandbox; **Settings → Clear stored files** wipes them.

## Verification status

Verified in this repository:

- `npx tsc --noEmit` — clean.
- `npm test` — **407 tests passing** across 50 files: engine contracts, per-screen behaviour (home, tools, files, settings, reader, progress), accessibility, back handling and UI→engine flows, using real generated PDFs and a real IndexedDB.
- `npm run build` — production bundle builds successfully; pdf.js worker ships as its own chunk and standard fonts are copied to `dist/pdfjs/standard_fonts/`.
- Mobile web preview served at 390 × 844 and 412 × 915: routes, bottom nav, tool flows, result sheet, light/dark themes.
- **GitHub Actions, green end to end** (push + manual dispatch, run [`52939654136`](https://github.com/saturogojo777/Pdf-Tools-/actions/runs/52939654136)): typecheck → 199 tests → production build → Capacitor sync → release **and** debug APKs, then on the API 35 emulator a two-stage check: **Maestro** merges the three generated sample PDFs and closes the result sheet, and `e2e/tab-check.mjs` restarts the app, taps the Files and Settings tabs by their UiAutomator labels, opens a stored document to verify the new Reader chrome, and dismisses CI-only launcher ANRs before either stage runs. Screenshots, Maestro debug output, the UI hierarchy, `logcat.txt` and `steps.log` are uploaded in `pageforge-emulator-artifacts`.

Not verified inside this workspace (no emulator, no ADB, no Android SDK): native APK launching, on-device WebView rendering, Maestro screenshots, and logcat. Those were verified through CI instead; the artifacts of the latest `Android CI` run — not this README — are the proof of native behaviour.

## Project conventions

- Every interactive element carries `data-testid` **and** an accessible name (`aria-label` or visible text); E2E flows never rely on coordinates.
- Minimum 48 × 48 px touch targets, safe-area insets respected on both bottom nav and sticky CTA bars.
- Sample documents are *generated*, not committed, so the engine path in tests is identical to the one users hit.
- Regenerate launcher icons, splash screens and web icons with `npm run brand:assets` (requires ImageMagick).

## Licence

MIT — see [LICENSE](LICENSE). Third-party components, vendored binaries and sources that were read
but not copied are listed in [docs/notices.md](docs/notices.md).
