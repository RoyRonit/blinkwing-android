#!/usr/bin/env bash
# Builds Blinkwing's installable APK.
# Needs: Node 20+, JDK 17+, Android SDK (Android Studio installs it; set ANDROID_HOME).
set -euo pipefail
cd "$(dirname "$0")"
npm install
cd android
./gradlew assembleRelease
echo
echo "APK: $(pwd)/app/build/outputs/apk/release/app-release.apk"
