#!/usr/bin/env bash
# On-device smoke run for PageForge, executed on the Android emulator in CI or on a
# real phone with `bash e2e/run-android-smoke.sh`.
#
# The reactivecircus/android-emulator-runner action executes `script` line by line in
# separate shells, so the workflow calls this file as a single command.
#
# Requires: adb (device already booted), maestro on PATH, artifacts/pageforge-debug.apk.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

APK="${APK:-artifacts/pageforge-debug.apk}"
STEPS="artifacts/steps.log"
mkdir -p artifacts/screenshots artifacts/maestro
: > "$STEPS"

mark() { echo "$(date -u +%H:%M:%S) $*" >> "$STEPS"; }

# Software-rendered CI emulators sometimes park an "isn't responding" dialog in front of
# everything (the launcher itself, not our app). Dismiss it, then bring the app forward.
dismiss_anr() {
  local dumpxml
  adb shell uiautomator dump /sdcard/anr.xml > /dev/null 2>&1 || true
  dumpxml=$(adb shell cat /sdcard/anr.xml 2>/dev/null | tr -d '\r')
  case "$dumpxml" in
    *"isn't responding"*|*"Not Responding"*|*"not responding"*)
      mark "anr dialog detected — dismissing"
      adb shell input keyevent KEYCODE_BACK > /dev/null 2>&1 || true
      sleep 2
      adb shell input keyevent KEYCODE_HOME > /dev/null 2>&1 || true
      sleep 1
      return 0
      ;;
  esac
  return 1
}

# Poll until our activity owns the window; relaunch in between. Returns non-zero only when the
# app never comes forward, which is a genuine install/launch failure.
wait_for_foreground() {
  local i focus
  for i in $(seq 1 15); do
    focus=$(adb shell dumpsys window 2>/dev/null | grep -m1 'mCurrentFocus' | tr -d '\r')
    case "$focus" in
      *com.pageforge.app*) mark "foreground ok (${focus##* })"; return 0 ;;
    esac
    dismiss_anr || true
    adb shell am start -n com.pageforge.app/.MainActivity > /dev/null 2>&1 || true
    sleep 4
  done
  mark "foreground never reached: ${focus:-unknown}"
  return 1
}

if [ ! -f "$APK" ]; then
  mark "missing apk: $APK"
  echo "APK not found at $APK"
  exit 1
fi

mark "apk $(du -h "$APK" | cut -f1)"

# The OCR runtime ships as APK assets, and a missing model used to be a silent hang inside
# tesseract. Listing them here makes that class of failure visible in the check-run annotation
# instead of only in a log nobody can download.
ASSET_LINES=$(unzip -l "$APK" 2>/dev/null | grep -E 'assets/public/tesseract/' || true)
ASSET_COUNT=$(printf '%s' "$ASSET_LINES" | grep -c 'traineddata' || true)
ASSET_SIZES=$(printf '%s' "$ASSET_LINES" | grep 'traineddata' | awk '{printf "%s %s bytes; ", $4, $1}')
if [ "${ASSET_COUNT:-0}" -ge 3 ]; then
  echo "::notice title=OCR models in the APK::${ASSET_COUNT} language models packaged — ${ASSET_SIZES}"
else
  echo "::warning title=OCR models missing from the APK::only ${ASSET_COUNT:-0} traineddata entries — ${ASSET_SIZES}"
fi

adb devices -l >> "$STEPS" 2>&1
SDK=$(adb shell getprop ro.build.version.sdk 2>/dev/null | tr -d '\r')
mark "device api=${SDK:-unknown}"

INSTALL_STATUS=0
adb install -r "$APK" > artifacts/install.log 2>&1 || INSTALL_STATUS=$?
mark "install=$INSTALL_STATUS"
cat artifacts/install.log

# Clear logcat, launch the app, let the WebView paint before Maestro looks at it.
adb shell am force-stop com.pageforge.app > /dev/null 2>&1 || true
adb logcat -c > /dev/null 2>&1 || true
adb shell am start -n com.pageforge.app/.MainActivity > artifacts/start.log 2>&1 || true
sleep 12
wait_for_foreground || true

# Probe what the WebView exposes before Maestro runs; surfaced as a CI annotation so a blank
# screen is distinguishable from a bad selector.
PROBE="$(node e2e/tab-check.mjs --probe 2>&1 | tr '\n' ' ' | cut -c1-900)"
mark "probe ${PROBE}"
echo "::notice title=Home probe::${PROBE}"
echo "$PROBE" > artifacts/probe.log

command -v maestro >> "$STEPS" 2>&1 || true
mark "maestro: $(command -v maestro || echo missing)"

export MAESTRO_CLI_NO_ANALYTICS=1
# Software-rendered emulators occasionally throw a transient ANR on first launch,
# so give the flow one clean retry before failing the build.
MAESTRO_STATUS=1
for attempt in 1 2 3; do
  MAESTRO_STATUS=0
  mark "maestro attempt=$attempt"
  adb shell am force-stop com.pageforge.app > /dev/null 2>&1 || true
  sleep 3
  adb shell am start -n com.pageforge.app/.MainActivity > /dev/null 2>&1 || true
  sleep 15
  wait_for_foreground || true
  timeout 540 maestro test e2e/maestro/smoke.yaml \
    --test-output-dir "artifacts/maestro/attempt-$attempt" \
    --debug-output "artifacts/maestro/attempt-$attempt/debug" \
    > "artifacts/maestro/run-$attempt.log" 2>&1 || MAESTRO_STATUS=$?
  LOG="artifacts/maestro/run-$attempt.log"
  # Maestro occasionally crashes in its own teardown (uninstalling the driver app)
  # after every flow step succeeded. Treat that as a pass: the log shows the result
  # screenshot was taken and no flow step failed.
  if [ "$MAESTRO_STATUS" -ne 0 ] && ! grep -q 'FAILED' "$LOG" \
    && grep -q 'Take screenshot 03-result\.\.\. COMPLETED' "$LOG"; then
    mark "maestro teardown-only crash ignored (status=$MAESTRO_STATUS)"
    MAESTRO_STATUS=0
  fi
  mark "maestro attempt=$attempt status=$MAESTRO_STATUS"
  if [ "$MAESTRO_STATUS" -eq 0 ]; then
    break
  fi
  MAESTRO_STATUS=1
done
cp "artifacts/maestro/run-$attempt.log" artifacts/maestro/run.log 2>/dev/null || true

cat artifacts/maestro/run.log || true

# Bottom-nav screens Maestro cannot address (content-desc only): tap and assert via UiAutomator.
TAB_STATUS=0
if [ "$MAESTRO_STATUS" -eq 0 ]; then
  # tab-check relaunches the app itself, so the flow's last screen does not matter.
  mark "tab-check start"
  node e2e/tab-check.mjs 2>&1 | tee artifacts/tab-check.log || TAB_STATUS=$?
  mark "tab-check status=$TAB_STATUS"
fi

# Phase 7 e2e matrix: every published route, driven through the WebView's DevTools protocol.
# This runs after the tab checks because it leaves the app on the last route it visited.
ROUTE_STATUS=0
if [ "$MAESTRO_STATUS" -eq 0 ] && [ "$TAB_STATUS" -eq 0 ]; then
  mark "route-sweep start"
  node e2e/route-sweep.mjs 2>&1 | tee artifacts/route-sweep.log || ROUTE_STATUS=$?
  mark "route-sweep status=$ROUTE_STATUS"
fi

adb logcat -d > artifacts/logcat.txt 2>/dev/null || true
adb shell uiautomator dump /sdcard/pageforge-ui.xml > /dev/null 2>&1 || true
adb pull /sdcard/pageforge-ui.xml artifacts/ui.xml > /dev/null 2>&1 || true
adb shell wm size >> "$STEPS" 2>&1
find artifacts/maestro -name '*.png' -exec cp {} artifacts/screenshots/ \; 2>/dev/null || true
find artifacts/maestro -type f | head -40 >> "$STEPS" 2>&1
HIER=$(find artifacts/maestro -type f -name '*Merge*' 2>/dev/null | head -1)
if [ -n "$HIER" ]; then
  cp "$HIER" artifacts/hierarchy.txt 2>/dev/null || true
  mark "hierarchy=$(basename "$HIER")"
fi
ls -la artifacts artifacts/screenshots >> "$STEPS" 2>&1

echo "install=$INSTALL_STATUS maestro=$MAESTRO_STATUS tabcheck=$TAB_STATUS routes=$ROUTE_STATUS"
if [ "$INSTALL_STATUS" -ne 0 ]; then
  echo "::error title=APK install failed::$(tail -6 artifacts/install.log | tr '\n' '|' | cut -c1-900)"
fi
if [ "$MAESTRO_STATUS" -ne 0 ]; then
  echo "::error title=Maestro failed::$(grep -v '^[[:space:]]*$' artifacts/maestro/run.log | tail -12 | tr '\n' '|' | cut -c1-900)"
fi
if [ "$TAB_STATUS" -ne 0 ]; then
  echo "::error title=Tab check failed::$(grep 'tab-check:' artifacts/tab-check.log 2>/dev/null | tail -4 | tr '\n' '|' | cut -c1-900)"
fi
if [ "$ROUTE_STATUS" -ne 0 ]; then
  echo "::error title=Route sweep failed::$(grep 'route-sweep: FAIL\|route-sweep:' artifacts/route-sweep.log 2>/dev/null | tail -6 | tr '\n' '|' | cut -c1-900)"
fi
if [ "$INSTALL_STATUS" -ne 0 ] || [ "$MAESTRO_STATUS" -ne 0 ] || [ "$TAB_STATUS" -ne 0 ] || [ "$ROUTE_STATUS" -ne 0 ]; then
  exit 1
fi
exit 0
