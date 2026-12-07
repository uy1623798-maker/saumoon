# SauMoon Android release

This folder contains a Bubblewrap Trusted Web Activity wrapper for the live SauMoon PWA. Package ID: `com.wetakefwd.saumoon`; version code `2`; target API `36`. Version 2 launches the `saumoon` URL and uses **SauMoon** as the Android launcher name.

## How updates reach users

- Chat UI, JavaScript, CSS, and Firebase client changes are web updates. Publish them to the `saumoon` GitHub Pages repository for Android wrapper version 2. Keep the original `saumyaa-chat-pwa` repository updated until users on version 1 have upgraded. SauMoon checks for a new service worker on launch and when it returns to the foreground. New web files load on the next app launch; the in-app **Update app** button can check immediately. This does not require a new Play release.
- Android wrapper changes (package code, permissions, icons/splash in the APK, launch URL, or target SDK) require a new signed AAB uploaded to the **same Play Console app**. Increase `versionCode` in `project/app/build.gradle` for every Play release, then submit the release for Google Play review. Google Play installs approved updates according to each user's Play Store auto-update setting. A website update cannot change the installed Android wrapper.
- Keep both GitHub Pages repositories in sync if you want the preferred `saumoon` browser link to show the same web version.

## Local output and signing

- Upload bundle: `distribution/SauMoon-v2-release-signed.aab`. It was built and verified with `jarsigner -verify` on 8 December 2026. This artifact is not committed to Git.
- Upload keystore: `project/android.keystore`. Its alias is `saumoon_upload`.
- Keystore/key password: `PRIVATE-upload-key-password.txt`. Both files are excluded by `.gitignore`. Back them up separately in a password manager or encrypted archive before using the key for a Play upload. Losing the upload key requires a Play upload-key reset; losing the password means the keystore cannot be used.
- Upload certificate SHA-256: `B1:2D:95:8D:B5:28:21:B9:7C:D0:49:19:9E:98:0B:AB:CA:9A:79:69:16:CD:56:B0:DD:A9:BD:6F:16:A0:BA:DF`.

The generated source is in `project/`. `make_icons.py` creates the matching PWA and Android launcher icons, and `make_store_assets.py` creates `store-assets/feature-graphic.png` (1024 x 500). The Play listing copy and review instructions are in `store-listing.md`. Chrome-installed shortcuts created from an older manifest can keep their old launcher label; remove that old shortcut and install from the `saumoon` URL if Chrome does not refresh it.

To rebuild on this Windows machine, set `JAVA_HOME` to JDK 21 and `ANDROID_HOME` to the installed SDK, run `project/gradlew.bat :app:bundleRelease` in `project/`, then use `jarsigner` with the upload keystore to sign the resulting AAB. `bubblewrap build` currently rejects the installed SDK because its command-line-tools folder is missing, but the Gradle bundle task succeeded with the installed API 36 SDK.

## Before a Play upload

1. Complete Google Play developer account signup and identity checks. On 6 December 2026, the same signed-in Google account opened Play Console signup rather than an app dashboard. Registration, payment, and legal acceptance belong to the account owner.
2. Publish the web app updates and the matching Firestore rules. Verify the public privacy and deletion links and the two-device deletion flow.
3. Add Digital Asset Links at **`https://uy1623798-maker.github.io/.well-known/assetlinks.json`**, the root of the hosting origin. The current project-path repository cannot serve that root path. Create the GitHub Pages user repository `uy1623798-maker/uy1623798-maker.github.io` or use a custom domain. Include `com.wetakefwd.saumoon` and the **Play App Signing** certificate SHA-256 from Play Console > App integrity. The upload-certificate fingerprint above is useful for locally installed builds but normally differs from Google's app-signing certificate. Until the correct file is live and verified, Android falls back to a browser Custom Tab instead of a full-screen Trusted Web Activity.
4. Create the app in Play Console, upload the signed AAB to an internal or closed testing track, fill out App content and Data safety accurately, and provide the privacy-policy URL, account-deletion URL, reviewer instructions, store listing, feature graphic, and genuine phone screenshots. The app uses optional browser notification permission; it does not need location, billing, or SMS permission.
5. If the developer account is a personal account created after 13 November 2023, Google requires at least 12 closed testers opted in continuously for 14 days before applying for production access. A two-person app can still invite 12 testers to use separate test rooms, but testing must be genuine and the rooms must not share one code.

Never upload the keystore or its password to GitHub or Play's public listing. Do not claim production approval, exact 24-hour server deletion, or validated two-phone calling before those checks pass.
