#!/usr/bin/env bash
# Builds installable Android APKs for the student, teacher and parent apps, without an Expo account.
#
#   EXPO_PUBLIC_API_URL=https://api.example.com scripts/build-android.sh [student] [teacher] [parent]
#
# Needs: Node + pnpm (run `pnpm install` first), JDK 17, and an Android SDK with the NDK
# (ANDROID_HOME set). GitHub's ubuntu-latest runners have all of these; see
# .github/workflows/android-apk.yml.
#
# The APKs are signed with Expo's debug key, which is fine for installing and sharing a demo.
# A Play Store release needs a proper upload key (see docs/android.md).
set -euo pipefail

: "${EXPO_PUBLIC_API_URL:?Set EXPO_PUBLIC_API_URL to the API address the apps should use}"
export EXPO_PUBLIC_API_URL
export CI=1 NODE_ENV=production

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/dist/apk"
# Real phones only need ARM; leaving out x86 keeps each APK much smaller.
archs="${ANDROID_ARCHS:-armeabi-v7a,arm64-v8a}"
apps=("$@")
[ ${#apps[@]} -eq 0 ] && apps=(student teacher parent)

mkdir -p "$out"
for app in "${apps[@]}"; do
  dir="$root/apps/$app"
  [ -f "$dir/app.json" ] || { echo "No app called $app" >&2; exit 1; }
  version="$(node -p "require('$dir/app.json').expo.version")"
  echo "==> Building $app $version against $EXPO_PUBLIC_API_URL"

  # prebuild rewrites package.json scripts; put them back afterwards.
  cp "$dir/package.json" "$dir/package.json.bak"
  (cd "$dir" && npx expo prebuild --platform android --no-install --clean)
  mv "$dir/package.json.bak" "$dir/package.json"

  (cd "$dir/android" && ./gradlew assembleRelease --no-daemon -PreactNativeArchitectures="$archs")

  cp "$dir/android/app/build/outputs/apk/release/app-release.apk" "$out/coaching-$app-$version.apk"
  echo "==> $out/coaching-$app-$version.apk"

  # Free disk space between apps.
  rm -rf "$dir/android"
done
ls -lh "$out"
