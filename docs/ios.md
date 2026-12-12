# Putting the apps on the App Store

The student, parent and teacher apps are built with Expo, so the same code runs on iPhone.
This page lists what is already set up, what the institute has to provide, and the steps to
get each app through Apple's review. None of it needs a Mac: Expo's build service (EAS)
builds and signs the apps in the cloud.

## Already set up in the repo

- **App ids**: `com.coaching.student`, `com.coaching.parent` and `com.coaching.teacher` in each
  `apps/<app>/app.json`. These are placeholders (see "Before the first upload").
- **iPhone only**: `supportsTablet` is off, so Apple does not ask for iPad screenshots.
- **Permission texts** for the camera (homework photos, the attendance QR code), photos and the
  microphone (voice notes on doubts). Apple rejects apps whose texts do not say why.
- **Encryption question**: `ITSAppUsesNonExemptEncryption` is `false`, because the apps only
  use HTTPS. App Store Connect then skips the export compliance question on each build.
- **Build profiles** in each `apps/<app>/eas.json`: `preview` for test installs and
  `production` for the store, which raises the build number by itself. Set the real API
  address in `EXPO_PUBLIC_API_URL` under each profile.
- **A sign-in for Apple's reviewers** (see "Review sign-in"), off unless you switch it on.

## What the institute needs to provide

1. **An Apple Developer Program membership** in the institute's name (a yearly fee). An
   organisation account needs a D-U-N-S number, which is free but can take a couple of weeks.
2. **An Expo account** (free plan is enough to start), the same one used for Android push.
3. **The app names, icons and screenshots** for each app, and a support web page and a
   **privacy policy** web page. Apple asks for both addresses on every app.

## Before the first upload

- **Change the app ids** to the institute's own domain, for example `in.<institute>.student`,
  in both `ios.bundleIdentifier` and `android.package`. Neither store lets you change an id
  once an app is uploaded.
- **Run `eas init`** in each app folder. It fills `extra.eas.projectId`, which push needs.
- **Add the icons** (`icon` in `app.json`, 1024 × 1024, no transparency) and a splash screen.

## Building and sending to Apple

From each app folder (`apps/student`, `apps/parent`, `apps/teacher`):

```sh
npx eas-cli build -p ios --profile production
npx eas-cli submit -p ios --profile production
```

The first build asks you to sign in to the Apple account. EAS then creates the certificates,
the provisioning profile and the push key (APNs) and keeps them for later builds, so
notifications work on iPhone with no more setup. `submit` uploads the build to App Store
Connect, where it shows up in **TestFlight** after Apple's automatic checks. Install it from
TestFlight on a few phones before sending it for review.

## Review sign-in

Apple's reviewers must be able to sign in. Sign-in is by mobile number and password, with no
SMS, so they need ordinary demo accounts and nothing on the API has to change.

1. In the admin, add one demo teacher under **Users**, and admit one demo student with one demo
   parent on **Admit a student**. Give them a demo batch, a few days of attendance, a test result
   and a small fee plan, so every screen has something in it.
2. Sign in once to each demo account with the one-time password the admin shows, and pick a
   password of your own for it. Keep these passwords only in App Store Connect and your own
   password manager.
3. In App Store Connect, under **App Review Information**, give the mobile number and that
   password for each app.
4. Once all three apps are approved, deactivate the demo accounts under **Users**, or reset their
   passwords, so the review passwords stop working.

## Things Apple's review looks at

- **Payments (guideline 3.1)**: the apps never take card details themselves. "Pay now" opens
  Razorpay's page in the browser. Apple accepts outside payment for services used outside the
  app, such as classroom coaching. Paid content used inside the app, such as an online-only
  course or recorded lectures sold on their own, can draw a request to use Apple's in-app
  purchase instead. If the institute sells online-only courses, have someone check the
  current guidelines before the first review.
- **Account deletion (guideline 5.1.1)**: Apple asks for a delete-account option when people
  can create accounts in the app. Here the institute creates every account, so it is not
  required, but reviewers sometimes ask. The answer is that accounts are made and closed by
  the institute's office.
- **Privacy details**: App Store Connect asks what the app collects. For these apps that is
  the name and phone number, photos and audio the user attaches, the device's push token, and
  attendance, test and fee records, all used only to run the coaching service and never for
  tracking or ads.
- **Screenshots**: App Store Connect lists the iPhone sizes it needs. The `preview` build on a
  simulator or phone is the quickest way to take them.

## Cost summary

The Apple membership is the only cost that is iOS-only. Expo's free plan has a monthly limit
on cloud builds, which is enough for occasional releases of three apps.
