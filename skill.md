# skill.md — How PageForge is built, checked and fixed

> **READ-ONLY REFERENCE.** This file documents process for humans and agents. It is not
> executed, imported or bundled. Do not edit it during a build/debug run; treat it as the
> workshop manual that sits next to the bench.
>
> Applies to: PageForge (`com.pageforge.app`), React 19 + Vite 6 + Tailwind 3 + Capacitor 7.
> Last verified: CI run `52311750219` (2026-12-28), commit `c23a7be`.

---

## 1. The mental model

A Capacitor APK is **three layers stacked into one file**:

```
app-debug.apk
├── classes.dex            ← Java/Kotlin shell (MainActivity + Capacitor bridge)
├── res/                   ← Android resources (icons, splash, themes)
├── AndroidManifest.xml    ← binary XML: package, sdk levels, permissions
└── assets/public/         ← YOUR WEB APP — index.html + assets/*.js + assets/*.css
```

Everything the user sees and taps is in `assets/public`. So "the APK is broken" almost
always means one of three things: the web bundle inside is stale, incomplete, or wrong.
Native (dex/res) problems are rarer and look different (crash on launch, missing icon).

**Rule 0:** a green build proves the APK compiled. It never proves the APK *renders*.
Those are two separate gates (§3).

---

## 2. Building it

### 2.1 Locally (needs JDK 21 + Android SDK 35 + Node 22)

```bash
npm ci
npm run build            # vite build → dist/   (index.html + assets/*.js + assets/*.css)
npx cap sync android     # copies dist/ → android/app/src/main/assets/public
cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

Shortcut already wired in `package.json`:

```bash
npm run android:apk      # build → sync → assembleDebug in one shot
```

`npx cap sync` is the step people forget: editing `src/` changes nothing inside the APK
until `dist/` is rebuilt **and** synced into `assets/public`.

### 2.2 In CI (`.github/workflows/android-ci.yml`)

| Job | Runs on | What it proves |
|---|---|---|
| `web-and-apk` | every push, PR, manual | typecheck → vitest → `npm run build` → **CSS/utility guard** → `cap sync` → `assembleDebug` → artifact + release asset |
| `emulator-smoke` | PR + manual (`if:`) | boots API 35 AVD, installs the APK, runs `e2e/maestro/smoke.yaml`, captures screenshots + logcat |

```bash
gh workflow run android-ci.yml --ref <branch>     # manual = both jobs + APK release
gh run list --workflow=android-ci.yml --limit 3
gh run view <run-id> --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
```

⚠️ Concurrency is `cancel-in-progress: true` per ref. **Do not dispatch a run while a push
run is still going** — the newer run cancels the older one and you lose the result.

### 2.3 Where the APK ends up

Both variants are built on every run: `pageforge-release.apk` (release build type, signed with
the debug key so it stays sideload-installable) and `pageforge-debug.apk` (troubleshooting).
`python3 scripts/apk-anatomy.py <apk>` prints the payload split, and CI writes
`artifacts/apk-anatomy.txt` for both.

R8 (`minifyEnabled true`) was tried and **reverted**: the minified APK compiled fine, but the
boot check could not be verified from this environment (Actions logs and the second emulator
job were not observable), and shipping an unverified shrinker config risks a launch crash.
Re-enable only with a working boot check — the keep rules for `com.getcapacitor.**` and
`com.capacitorjs.**` are already in `android/app/proguard-rules.pro`.

| Destination | Needs login? | Use |
|---|---|---|
| Actions artifact `pageforge-debug-apk` (14-day retention) | yes | CI debugging |
| Release asset, tag `apk-latest` | **no** | sharing / installing |

Direct link (always the newest build):

```
https://github.com/saturogojo777/Pdf-Tools-/releases/download/apk-latest/pageforge-debug.apk
```

---

## 3. The verification ladder (never skip a rung)

Each rung catches a different class of bug. Skipping a rung is how an unstyled APK ships.

| Rung | Command | Catches | Cost |
|---|---|---|---|
| **L0 Static** | `npm run typecheck` (`tsc --noEmit`) | type errors, bad imports | 6 s |
| **L1 Behaviour** | `npx vitest run` | engine maths, flows, a11y names, duplicate test ids | 15 s |
| **L2 Bundle** | see 3.1 | missing CSS/utilities, empty JS, stale build | 1 s |
| **L3 APK static** | see 3.2 | wrong package, stale/absent web assets, unsigned APK | 30 s |
| **L4 Runtime** | emulator + Maestro + screenshots | layout, styling, real rendering, crashes | ~6 min |
| **L5 Device** | install on a real phone, eyeball every screen | fonts, safe areas, gesture bar, dynamic type | manual |

### 3.1 L2 — bundle assertions (the rung that was missing)

```bash
npm run build
CSS=$(ls dist/assets/*.css | head -1)
wc -c "$CSS"                       # MUST be > 20000 bytes for a styled Tailwind app
grep -c '\.grid-cols-2' "$CSS"     # MUST be ≥1
grep -c '\.bg-surface'  "$CSS"     # MUST be ≥1
grep -c 'min-h-\\\[44px\\\]' "$CSS"  # arbitrary values present
```

A ~5 kB CSS file with only `@font-face` and `:root { --pf-* }` blocks means **the Tailwind
entry directives are missing** — the tokens shipped, the utilities did not. This exact bug
shipped once (see §5).

This is now automated: `src/__tests__/styles.test.ts` asserts the directives exist, and the
CI step *"Assert Tailwind utilities reached the bundle"* fails the build when CSS < 20 kB or
a sampled utility is absent.

### 3.2 L3 — inspect the APK without running it

```bash
APK=android/app/build/outputs/apk/debug/app-debug.apk

# identity: package, version, sdk levels, permissions, launchable activity
aapt2 dump badging "$APK" | head -20
# apkanalyzer manifest print "$APK"        # readable manifest (if cmdline-tools installed)

# is the web app actually inside, and is the CSS real?
unzip -l "$APK" | grep assets/public | head -20
unzip -p "$APK" assets/public/index.html | head -20
CSS_IN_APK=$(unzip -l "$APK" | grep -o 'assets/public/assets/index-.*\.css' | head -1)
unzip -p "$APK" "$CSS_IN_APK" | wc -c          # compare with dist/ size
unzip -p "$APK" "$CSS_IN_APK" | grep -c '\.grid-cols-2'

# signature (debug keystore is fine for sideloading)
apksigner verify --verbose "$APK"

# integrity: does the file you downloaded match the build?
sha256sum "$APK"
```

If `unzip -p … | wc -c` is much smaller than `dist/assets/*.css`, the APK contains a stale
web bundle → you skipped `npm run build` or `npx cap sync`.

### 3.3 L4 — what CI's emulator job does, and how to read it

`e2e/maestro/smoke.yaml` drives by **test ids and text**, never coordinates:
`01-home` → `02-tools` → merge flow → `03-result` → `back` → `04-back-to-tools`.
The job also captures `logcat.txt`, `steps.log` and PNG screenshots per step.

Artifacts *cannot* be downloaded inside this sandbox (blob host is outside the allowlist —
`EOF` on `gh run download`). To inspect screenshots, download
`pageforge-emulator-artifacts` from the run page in a browser.

### 3.4 L5 — real device checklist

- [ ] Home: headline, icon tiles, stat strip, indigo pill nav all styled
- [ ] Every one of the 14 screens opens and scrolls
- [ ] Sheets: drag handle + visible `X` + pinned footer above the gesture bar
- [ ] Dark **and** Light theme (Settings → Appearance)
- [ ] System font scaled to maximum: nothing clipped, no overlapping CTA
- [ ] 390×844 and 412×915, plus one tablet width
- [ ] Offline (airplane mode): every tool still processes
- [ ] Run one real PDF through Merge / Split / Compress and save the output

---

## 4. Debugging a bad APK

### 4.1 Triage table

| Symptom | Most likely cause | Check | Fix |
|---|---|---|---|
| **Unstyled page** (grey buttons, no grid, default font) | no Tailwind utilities in CSS | §3.1 / §3.2 | add `@tailwind base/components/utilities` to `src/index.css`, rebuild |
| Blank white screen | web assets missing/stale, or JS threw | `unzip -l "$APK" \| grep assets/public`, then chrome://inspect | rebuild + `cap sync`; read console |
| Old UI after install | APK built before your change | compare `sha256sum` with CI artifact; check asset hash filename | rebuild, reinstall |
| Screen fine in browser, broken in APK | native-only styles (safe area, 100vh), missing viewport meta | chrome://inspect on device | use `env(safe-area-inset-*)`, `min-h-dvh` |
| `net::ERR_CLEARTEXT_NOT_PERMITTED` | app loading `http://` | logcat / Network tab | keep `https` scheme; no cleartext |
| Blank only on Android 7/8 | old System WebView | `adb shell dumpsys webviewupdate` | raise `build.target` floor or require updated WebView |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | different signing key | `apksigner verify --print-certs` | uninstall old app first |
| `INSTALL_FAILED_VERSION_DOWNGRADE` | lower versionCode | `aapt2 dump badging` | bump `versionCode` or uninstall |
| Gradle fails once, second try passes | transient network/cache | `artifacts/gradle.log` | CI already retries once |

### 4.2 Live WebView debugging (device or emulator with the APK installed)

```bash
adb devices                                  # must show "device", not "unauthorized"
adb logcat -c && adb logcat | grep -iE "capacitor|chromium|console"   # JS errors
# Chrome on the computer:
#   chrome://inspect/#devices → inspect the WebView → Console + Network + Elements
# manual DevTools socket, if the UI refuses:
PID=$(adb shell pidof com.pageforge.app)
adb forward tcp:9222 localabstract:webview_devtools_remote_$PID
curl -s http://localhost:9222/json
```

Capacitor forwards `console.log` into logcat, so a JS exception appears there even without
Chrome. Debug builds keep `setWebContentsDebuggingEnabled(true)`; never enable it in release.

### 4.3 This sandbox cannot…

- run an emulator or `adb` → runtime proof comes from CI's `emulator-smoke` job
- download Actions artifacts (blob host blocked) → use the release asset or the browser
- eyeball pixels → visual claims must be backed by a screenshot from a real device/emulator

State that honestly instead of claiming a visual check that did not happen.

---

## 5. Case study — the unstyled APK (2026-12-28)

**Symptom.** Installed APK showed default browser styling: grey rectangular buttons,
`MergeCombine documents…` concatenated text, no grid, no pill nav, enormous empty gaps.

**Diagnosis.** `dist/assets/index-*.css` was **4.9 kB** and contained only `@font-face` and
the `:root` token block. `src/index.css` had no `@tailwind` directives, so PostCSS compiled
the file verbatim: custom CSS in, utility classes never generated. Every `bg-surface`,
`grid-cols-2`, `rounded-2xl` in the JSX resolved to nothing.

**Why it slipped through.** L0/L1 (tsc, vitest/jsdom) do not compute CSS; `npm run build`
"succeeded" because a tiny CSS file is still a valid CSS file; Maestro asserts text and test
ids, which are unaffected by styling. Nobody checked the *size* and *contents* of the CSS.

**Fix.** Three lines at the top of `src/index.css`:

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

CSS went 4,886 B → 36,750 B; `.grid-cols-2`, `.bg-surface`, `.rounded-2xl`, `.text-ink`,
`min-h-[44px]` all present.

**Guards added so it cannot recur.**

1. `src/__tests__/styles.test.ts` — asserts the three directives and the design tokens coexist.
2. CI step *"Assert Tailwind utilities reached the bundle"* in `web-and-apk` — CSS ≥ 20 kB and
   four sampled utilities present, otherwise `::error::` + fail.
3. This document, rung **L2**.

### 5b. Case study — the page that panned sideways (2026-12-29)

**Symptom.** After the CSS fix, colours and icons appeared but the whole UI was shifted left,
cards were cut at the right edge, and the screen could be dragged horizontally for "free".
The hero paragraph and the stat strip looked faded into black.

**Cause A — grid blowout.** `truncate` sets `white-space: nowrap`, so the card's min-content
width is the entire description. Grid/flex items default to `min-width: auto` (they refuse to
shrink below content), so the card grew past its 1fr track and widened the document. Fix:
`min-w-0` on the grid item wrapper **and** on the card + text spans. `overflow: hidden` on the
card alone is not enough — every item between the track and the text needs `min-w-0`.

**Cause B — masking the container.** `.studio-grid` had `mask-image` on the wrapper that also
held the headline, paragraph and stat strip, so the gradient faded real content to nothing.
Fix: move the grid + mask onto `.studio-grid::before` (`z-index: -1`, `isolation: isolate`).

**Belt and braces.** `#root { overflow-x: clip }` — `clip` does not create a scroll container,
so sticky headers keep working, unlike `overflow-x: hidden` on `html`/`body` which breaks
`position: sticky`, introduces a second scroll axis and hides the real offender.

**Guards.** `styles.test.ts` asserts the pseudo-element mask and the root clip;
`a11y.test.tsx` asserts `min-w-0` survives on the tool card.

---

## 6. Definition of done (fix → ship loop)

```bash
# 1. reproduce & fix
npm run typecheck
npx vitest run                 # includes styles.test.ts + a11y.test.tsx
npm run build
# 2. prove the bundle before it reaches a phone
CSS=$(ls dist/assets/*.css | head -1); wc -c "$CSS"; grep -c '\.bg-surface' "$CSS"
# 3. commit, push
git push origin <current-branch>
# 4. ONE manual run for emulator + release asset (wait for the push run to finish first)
gh workflow run android-ci.yml --ref <current-branch>
gh run view <run-id> --json jobs --jq '.jobs[] | "\(.name): \(.conclusion)"'
# 5. verify the published asset
gh api repos/saturogojo777/Pdf-Tools-/releases/tags/apk-latest --jq '.assets[] | "\(.name) \(.size)"'
curl -sI -o /dev/null -w '%{http_code}\n' https://github.com/saturogojo777/Pdf-Tools-/releases/download/apk-latest/pageforge-debug.apk
```

Ship only when: L0–L3 green locally, both CI jobs `success`, and either L4 screenshots or an
L5 device pass confirms the pixels. Otherwise say "not verified" — never imply it.

---

## 7. Hard-won specifics for this repo

- `src/index.css` is the single stylesheet entry and must keep `@tailwind …` first, tokens second.
- Tokens: `canvas / surface / card / line / ink / muted / accent / accentink / success / warn / danger / viewport`, driven by CSS variables in `:root[data-theme='dark'|'light']`.
- `capacitor.config.ts`: `webDir: 'dist'`, `androidScheme: 'https'`, app id `com.pageforge.app`.
- `android/` is committed; `android/app/src/main/assets/public/` and build dirs are ignored and
  regenerated by `cap sync`.
- Manifest hardening: `allowBackup="false"`, cleartext denied, `adjustMarginsForEdgeToEdge: 'force'`.
- Maestro flow relies on `data-testid` + exact strings; changing copy used in `smoke.yaml`
  (`.*Merge 3 files.*`, `.*12 pages.*`, `.*Close sheet.*`) breaks the emulator job.
- `assertVisible '.*Done.*'` on the merged result is **known-flaky** on the software-rendered
  emulator — deliberately removed; do not re-add.
- Manifest screenshot names: `01-home.png` … `04-back-to-tools.png`.
- `versionName`/`versionCode` live in `android/app/build.gradle` **and** `package.json`; bump both
  (1.0.1 / 2 today) so an over-install is clean and Settings → About identifies the build.
- `@capacitor/status-bar` is wired in `src/state/theme.tsx`: `Style.Dark` for the obsidian theme,
  `Style.Light` for Paper, guarded by `Capacitor.isNativePlatform()` so the web build is untouched.
- Tailwind runs with `future: { hoverOnlyWhenSupported: true }` and the stylesheet disables text
  selection / long-press callout on chrome (`input`, `textarea`, `.selectable` opt back in) —
  these two are what stop the APK from feeling like a web page.

---

## 8. Sources

- AAPT2 dump / diff reference — <https://developer.android.com/tools/aapt2>
- apkanalyzer manifest & files inspection — <https://developer.android.com/tools/apkanalyzer>
- Capacitor Android troubleshooting (sync, blank screen, JDK 21) — <https://capawesome.io/blog/troubleshooting-capacitor-android-issues/>
- Capacitor blank screen triage (webDir, live-reload URL, cleartext, WebView version) — <https://www.ionicframeworks.com/2026/12/fix-ionic-app-blank-white-screen-on-android.html>
- Remote WebView debugging via `chrome://inspect` and `adb forward` — <https://webcodingcenter.com/capacitor/debugging-and-testing--remote-debugging-android-with-chrome-inspect.html>
- APK contents / binary manifest, hash vs signature — <https://droidxp.com/guides/view-an-apk-online>
