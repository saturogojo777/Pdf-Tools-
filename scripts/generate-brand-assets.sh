#!/usr/bin/env bash
# Generates PageForge launcher icons + splash screens from ImageMagick primitives.
# Run from the repo root: ./scripts/generate-brand-assets.sh
set -euo pipefail

RES="android/app/src/main/res"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# --- Master glyph: indigo→violet rounded tile with a white page mark -------------
convert -size 1024x1024 gradient:'#6366F1'-'#8B5CF6' \
  "$TMP/grad.png"
convert -size 1024x1024 xc:black -fill white -draw "roundrectangle 0,0 1023,1023 224,224" "$TMP/mask.png"
convert "$TMP/grad.png" "$TMP/mask.png" -alpha off -compose CopyOpacity -composite "$TMP/glyph.png"
convert "$TMP/glyph.png" \
  -fill 'rgba(255,255,255,0.97)' -draw "roundrectangle 300,226 724,798 56,56" \
  -fill '#8B5CF6' -draw "polygon 612,226 724,338 612,338" \
  -fill '#6366F1' -draw "roundrectangle 368,430 656,470 16,16" \
  -fill '#6366F1' -draw "roundrectangle 368,520 600,560 16,16" \
  -fill '#6366F1' -draw "roundrectangle 368,610 632,650 16,16" \
  -fill '#10B981' -draw "circle 628,700 628,672" \
  -fill white -draw "polygon 612,700 624,712 652,682 644,674 624,694 614,686" \
  "$TMP/icon.png"

# --- Legacy launcher icons (obsidian field + glyph) -----------------------------
for entry in "mdpi 48" "hdpi 72" "xhdpi 96" "xxhdpi 144" "xxxhdpi 192"; do
  set -- $entry
  density="$1"; size="$2"
  mkdir -p "$RES/mipmap-$density"
  convert -size "${size}x${size}" xc:'#0B0D12' \
    \( "$TMP/icon.png" -resize "84%" \) -gravity center -composite \
    "$RES/mipmap-$density/ic_launcher.png"
  convert -size "${size}x${size}" xc:'#0B0D12' \
    \( "$TMP/icon.png" -resize "84%" \) -gravity center -composite \
    \( -size "${size}x${size}" xc:black -fill white -draw "circle $((size/2)),$((size/2)) $((size/2)),2" \) \
    -alpha off -compose CopyOpacity -composite \
    "$RES/mipmap-$density/ic_launcher_round.png"
done

# --- Adaptive foreground (transparent, inside the 66% safe zone) ----------------
for entry in "mdpi 108" "hdpi 162" "xhdpi 216" "xxhdpi 324" "xxxhdpi 432"; do
  set -- $entry
  density="$1"; size="$2"
  convert -size "${size}x${size}" xc:none \
    \( "$TMP/icon.png" -resize "66%" \) -gravity center -composite \
    "$RES/mipmap-$density/ic_launcher_foreground.png"
done

# --- Splash screens: obsidian canvas with a centred mark ------------------------
for file in $(find "$RES" -name 'splash.png'); do
  dims=$(identify -format "%wx%h" "$file")
  w=${dims%x*}; h=${dims#*x}
  small=$(( w < h ? w : h ))
  logo=$(( small * 22 / 100 ))
  convert -size "${w}x${h}" xc:'#0B0D12' \
    \( "$TMP/icon.png" -resize "${logo}x${logo}" \) -gravity center -composite \
    "$file"
done

# --- Web / PWA icons -----------------------------------------------------------
mkdir -p public
convert "$TMP/icon.png" -resize 512x512 public/icon-512.png
convert "$TMP/icon.png" -resize 192x192 public/icon-192.png
convert "$TMP/icon.png" -resize 180x180 public/apple-touch-icon.png
convert "$TMP/icon.png" -resize 64x64 public/favicon.png

echo "Brand assets generated."
