# Forge as a native iPhone app

The website keeps working (Safari for viewing, Bluefy for rides). The native app wraps the same code
with Capacitor so the KICKR, BikeErg, Stryd and HR strap connect directly, like Zwift.

## One-time setup on the Mac mini
1. Install **Xcode** from the Mac App Store, open it once and accept the license.
2. Install **Node.js** (LTS) from nodejs.org if `node -v` doesn't work in Terminal.
3. Clone this repo, then in Terminal from the repo folder: `npm run ios:setup`
4. In Xcode: select the **App** target → **Signing & Capabilities** → Team = your Apple Developer account.
5. Plug in the iPhone (or same Wi-Fi), pick it as the run destination, press ▶︎.

## Updating after code changes
`npm run ios:sync`, then ▶︎ in Xcode (or upload a TestFlight build for installs while offshore).

## How Bluetooth works in the app
`js/native-ble.js` gives the app a `navigator.bluetooth` built on Core Bluetooth
(`@capacitor-community/bluetooth-le`), so `js/ble.js` drivers are shared with the website.
`Info.plist` gets `NSBluetoothAlwaysUsageDescription` and the `bluetooth-central` background mode
so rides keep their connection when the screen locks.
