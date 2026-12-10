# Blinkwing for Android (React Native)

Blink to flap. Game on top, front camera below, "Record 20s" saves an MP4 to Movies/Blinkwing.

- React Native 0.89 (TypeScript) for the game and screens
- Kotlin native module: CameraX front camera + ML Kit face detection (eye-open probability) for blinks, all on the phone
- 20 s recording of the app window (PixelCopy into MediaRecorder, H.264 MP4, 720 wide), saved to the gallery; no screen-capture prompt
- Android 8.0+ (minSdk 26), portrait, arm phones

## Build the APK
One command (needs Node 20+, JDK 17+ and the Android SDK, which Android Studio installs):

    ./build-apk.sh

The APK lands at `android/app/build/outputs/apk/release/app-release.apk`.
It's signed with the debug key, so it installs from a file (allow "install unknown apps"). Not for the Play Store.

Or push this folder to a GitHub repo: `.github/workflows/android-apk.yml` builds the APK and attaches it to the run.

## Checks
    npx tsc --noEmit    # types
    npx jest            # game + blink logic tests
