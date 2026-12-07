# SauMoon

SauMoon is a two-person encrypted chat PWA. Each message expires 24 hours after its timestamp. Text messages sync through the configured SauMoon Chat Firebase Cloud Firestore project. Voice/video calls and files still use PeerJS/WebRTC. During video calls, choose Natural, Glow, Dream, Mono, Crown, Hearts, or Glasses. The last three use locally bundled MediaPipe Face Mesh to follow one face. Its model loads only after selecting a face effect; camera frames are processed on the device and the resulting video is sent through the existing WebRTC call. Face effects may need the model files to download on first use. If video processing is unavailable, the call continues with the unfiltered camera. The browser also keeps an encrypted local copy in IndexedDB.

## Firebase setup

The published app is configured for the Firebase project `saumoon-chat`. The following steps are for setting up a separate Firebase project or reinstalling the app.

1. Create a Firebase project at [Firebase Console](https://console.firebase.google.com/). Register a **Web app** and copy its `firebaseConfig` object from Project settings.
2. In **Authentication → Sign-in method**, enable **Anonymous** authentication. Each browser gets one persistent anonymous user ID. Do not clear browser/site data or use incognito mode after joining a room: a new ID cannot reclaim one of the two room seats automatically.
3. In **Firestore Database**, create a database in production mode. In **Rules**, replace the default rules with the contents of `firestore.rules` and publish them **before** enabling cloud sync on the site. Never use test mode rules for real chats.
   With the Firebase CLI signed in, the same rules can be deployed with `firebase deploy --only firestore:rules --project YOUR_PROJECT_ID` from this folder.
4. In `firebase-config.js`, replace the public config object with your new Web app's config object. Only include fields supplied by Firebase, such as `apiKey`, `authDomain`, `projectId`, and `appId`. Do not put service-account credentials or private keys in this file.
5. Anonymous sign-in does not use an OAuth redirect. If you later add Google, phone, or another redirect-based sign-in method, add the hosting domain to Firebase Authentication's authorized domains.
6. Publish the app files. Open the same URL on both devices. Enter the two phone numbers in reverse order and the **same strong shared code** on both devices. One person can use **Generate code**, then share it privately with the other.

The first two anonymous browser IDs to join a room are its only Firestore members. If one device loses its anonymous ID, an owner must reset that room's membership in the Firebase Console after confirming both people; the app deliberately cannot let a third ID take over automatically.

## What gets stored

- **Firebase:** encrypted text message bodies, random IVs, timestamps, room ID, and anonymous sender IDs. The passphrase and plaintext text are never uploaded. Firebase can still see metadata such as message timing and approximate traffic size. A human-chosen weak code can be guessed; use the generated code.
- **Each browser:** encrypted chat history and a remembered session in IndexedDB. The session uses non-extractable Web Crypto keys; the raw shared code is not stored. Anyone with access to this browser profile can read chats until you use **Sign out on this device**. Signing out keeps encrypted history and requires the code again next time. The existing encrypted JSON export remains available.
- **PeerJS:** connection signaling for live chat and calls. Calls and files are not backed up to Firebase. Firestore documents have a 1 MiB limit, so the app syncs text only.
- **Face effects:** SauMoon serves the Apache-2.0 MediaPipe Face Mesh runtime from `vendor/face-mesh`. Face landmarks are calculated in the browser and are not uploaded or stored. The other caller receives the filtered video as part of the WebRTC call.

Cloud sync works when both people are not online at the same time. After the first successful join, reopening the app restores the session and reconnects automatically on that device. Live calls and file transfer still need both people online and a working WebRTC connection. **Clear local chat** only deletes the browser copy; cloud messages will sync back. Deleting browser data also removes the anonymous Firebase identity and local history. A forgotten secret code cannot decrypt a backup or restore a signed-out local chat.

If text sync works but calls say "connecting," keep SauMoon open on both phones and tap **Reconnect calls**. If calls still fail, the phones' mobile/Wi-Fi networks may block a direct WebRTC route. In **Connection settings** on both phones, enter temporary TURN relay credentials from a provider, then tap **Start chatting** again. A TURN relay forwards encrypted call traffic; the free PeerJS signaling server and STUN servers cannot guarantee connectivity across every network. SauMoon does not provide a TURN server or bundle permanent relay credentials.

The two phones choose their PeerJS slots from the order of their numbers and retry automatically when a connection attempt finds the other phone unavailable. Both phones must have the latest web update; close any duplicate SauMoon tabs if the app reports that both slots are busy.

## 24-hour deletion

The app removes expired messages and attachments from local IndexedDB on opening, when the tab becomes visible, and about once a minute while open. It does not upload old messages to Firebase or display expired messages received from the cloud. When either member opens the app online, it deletes expired Firestore messages too. **If both devices stay offline or closed, encrypted Firestore documents can remain beyond 24 hours** until one reconnects. Firestore TTL can clean up without a client, but it requires billing and Firebase says TTL deletion is not instantaneous; do not describe it as exact 24-hour server deletion. Previously downloaded JSON backups remain in the user's files until deleted manually.

## Running locally

Serve this folder with an HTTP server, for example `python -m http.server 8000`, then open `http://localhost:8000`. Web Crypto, notifications, microphone, and PWA installation need a secure context; localhost and HTTPS qualify. The published GitHub Pages link uses HTTPS.

## Android / Google Play

The Trusted Web Activity Android project, store listing draft, and release instructions are in [android-release/README.md](android-release/README.md). The app also publishes a [privacy policy](privacy.html) and [account deletion page](delete-data.html). The Android app uses the same GitHub Pages origin as the PWA, so existing browser storage can remain available when Chrome provides the Trusted Web Activity.
