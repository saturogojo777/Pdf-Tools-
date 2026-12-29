#!/usr/bin/env python3
"""Print what is actually inside a PageForge APK, grouped by payload bucket.

Used by CI (`web-and-apk` job) and runnable locally:

    python3 scripts/apk-anatomy.py android/app/build/outputs/apk/debug/app-debug.apk

Raw = uncompressed bytes, zipped = bytes as stored in the APK.
"""
from __future__ import annotations

import sys
import zipfile
from collections import Counter

BUCKETS = (
    ("web app (assets/public)", lambda n: n.startswith("assets/public/")),
    ("android resources (res)", lambda n: n.startswith("res/")),
    ("dex (java/kotlin)", lambda n: n.endswith(".dex")),
    ("native libs (lib)", lambda n: n.startswith("lib/")),
    ("signature (META-INF)", lambda n: n.startswith("META-INF/")),
)


def bucket_for(name: str) -> str:
    for label, test in BUCKETS:
        if test(name):
            return label
    return "other (manifest, kotlin metadata)"


def main(path: str) -> int:
    with zipfile.ZipFile(path) as apk:
        raw: Counter[str] = Counter()
        zipped: Counter[str] = Counter()
        counts: Counter[str] = Counter()
        web_assets: list[tuple[int, str]] = []

        for info in apk.infolist():
            if info.filename.endswith("/"):
                continue
            key = bucket_for(info.filename)
            raw[key] += info.file_size
            zipped[key] += info.compress_size
            counts[key] += 1
            if info.filename.startswith("assets/public/"):
                web_assets.append((info.file_size, info.filename))

        total_zip = sum(zipped.values())
        print(f"APK: {path}")
        print(f"{'bucket':34}{'files':>7}{'raw':>11}{'zipped':>10}")
        print("-" * 62)
        for key, value in sorted(zipped.items(), key=lambda item: -item[1]):
            print(f"{key:34}{counts[key]:>7}{raw[key] / 1048576:>10.2f}M{value / 1048576:>9.2f}M")
        print("-" * 62)
        print(f"{'total zipped':34}{sum(counts.values()):>7}{'':>11}{total_zip / 1048576:>9.2f}M")

        css = [item for item in web_assets if item[1].endswith(".css")]
        if css:
            size, name = max(css)
            print(f"\nstylesheet packaged: {name} ({size} bytes)")
            print("guard: stylesheet must be > 20 kB, otherwise Tailwind utilities are missing")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        raise SystemExit(2)
    raise SystemExit(main(sys.argv[1]))
