# Android builds without an Expo account

The student, teacher and parent apps can be built as installable APKs with no Expo account.

## On GitHub (easiest)

The **Android APKs** workflow (`.github/workflows/android-apk.yml`) builds all three apps on
GitHub's runners, which already have the Android SDK. It runs on pull requests that touch the
mobile apps, and can be started by hand from the Actions tab, where you can set the API address
(default: the demo, `https://api.coaching.foreverstory.in`).

Each run uploads the APKs as artifacts (`apk-student`, `apk-teacher`, `apk-parent`) and also keeps
the latest set on the `apk-builds` branch.

## On your own computer

Needs Node, pnpm, JDK 17 and the Android SDK with the NDK (`ANDROID_HOME` set).

```sh
pnpm install
EXPO_PUBLIC_API_URL=https://api.coaching.foreverstory.in scripts/build-android.sh
```

The APKs land in `dist/apk/`. Pass app names to build only some: `scripts/build-android.sh student`.

## Signing

These APKs are signed with Expo's debug key. That's fine for installing on phones and sharing a
demo, but phones won't accept an update signed with a different key, and the Play Store won't take
it. Before the first Play Store upload, create a proper upload key and an `.aab` build (EAS Build,
or a release keystore in `android/app/build.gradle`), and keep the key safe.
