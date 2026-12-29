#!/bin/bash
# Builds dist/Runboard.app for this Mac. Needs Apple's command line tools, not the whole of Xcode.
set -euo pipefail
cd "$(dirname "$0")/.."

app=dist/Runboard.app
contents=$app/Contents
rm -rf "$app" dist/Runboard.iconset
mkdir -p "$contents"/{MacOS,Helpers,Resources/server} dist/Runboard.iconset

swiftc -O -target "$(uname -m)-apple-macosx14.0" -o "$contents/MacOS/Runboard" mac/*.swift
cp mac/Info.plist "$contents/Info.plist"

for size in 16 32 128 256 512; do
  sips -s format png -z $size $size public/icon.svg --out "dist/Runboard.iconset/icon_${size}x${size}.png" >/dev/null
  sips -s format png -z $((size * 2)) $((size * 2)) public/icon.svg --out "dist/Runboard.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns dist/Runboard.iconset -o "$contents/Resources/Runboard.icns"
rm -rf dist/Runboard.iconset

# The Node that runs this build goes inside, so the app needs nothing else installed but gh.
cp -L "$(node -p process.execPath)" "$contents/Helpers/node"
cp -R package.json src public "$contents/Resources/server/"

# Signed for this Mac only: there is no Apple developer account behind it.
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
echo "Built $app"
