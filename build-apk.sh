#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
echo "1. Building ZERO web bundle..."
npm run build

echo "2. Syncing Capacitor Android..."
npx cap sync android

echo "3. Building Debug APK..."
cd android
./gradlew assembleDebug

echo "4. Copying final APK to dist-apk/ZERO-v1.0.0-debug.apk..."
mkdir -p ../dist-apk
cp app/build/outputs/apk/debug/app-debug.apk ../dist-apk/ZERO-v1.0.0-debug.apk
ls -lh ../dist-apk/ZERO-v1.0.0-debug.apk
echo "DONE!"
