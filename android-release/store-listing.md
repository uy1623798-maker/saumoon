# SauMoon Play listing draft

**App name:** SauMoon

**Short description:** Encrypted two-person chat with messages that disappear after 24 hours.

**Full description:**

SauMoon is a chat space for two people. Enter both phone numbers and the same shared code on each device to start a private conversation. The numbers are used to find the room; they are not verified by SMS.

Text messages are encrypted on your device before they are stored in Firebase, so you can receive them when the other person is offline. Your browser also keeps an encrypted local copy. Messages disappear from the app after 24 hours; cloud cleanup can take longer if both people stay offline.

When both devices are online, you can make voice or video calls and send small files over a direct WebRTC connection. Calls and files are not stored in SauMoon's cloud database. The app offers encrypted chat export, local history controls, and account deletion.

Use the generated shared code and share it privately. Calls depend on both devices being online and on their network connection. SauMoon has no ads.

**Category:** Communication

**Privacy policy URL:** https://uy1623798-maker.github.io/saumyaa-chat-pwa/privacy.html

**Account deletion URL:** https://uy1623798-maker.github.io/saumyaa-chat-pwa/delete-data.html

**App access instructions for Play reviewers:** No SMS or existing account is required. On two devices, enter `9876543210` as your number on device A and `9123456780` as your friend's number. Reverse these on device B. On device A, tap Generate code, copy the code and enter the exact same code on device B, then tap Start chatting on both. The first two browser identities join that new room. Use a new generated code for each review session to avoid the two-device limit from an earlier session.

**Data safety worksheet (verify in Play Console before submitting):** The app transmits encrypted message content, a derived room ID, anonymous Firebase account IDs, and message timestamps to Firebase. It uses PeerJS for connection signaling and WebRTC for live chat, calls and files; network metadata may be processed by these services. Raw phone numbers and the secret code stay on device. The app has no analytics, ads, or sale of data. Select the actual Data safety categories and retention/deletion answers based on the final bundle and live app, including any SDK behavior. Do not claim 24-hour server deletion is exact.
