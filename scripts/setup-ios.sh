#!/bin/bash
# One-time setup of the native iPhone app on the Mac mini. Run from the repo folder:  npm run ios:setup
set -e
cd "$(dirname "$0")/.."
command -v xcodebuild >/dev/null || { echo "Install Xcode from the Mac App Store first."; exit 1; }
npm install
node scripts/build-www.mjs
if [ ! -d ios ]; then npx cap add ios --packagemanager SPM; fi
PLIST=ios/App/App/Info.plist
set_plist () { /usr/libexec/PlistBuddy -c "Delete :$1" "$PLIST" 2>/dev/null || true; /usr/libexec/PlistBuddy -c "Add :$1 $2 $3" "$PLIST"; }
set_plist NSBluetoothAlwaysUsageDescription string "Forge connects to your KICKR, BikeErg, Stryd and heart-rate strap."
/usr/libexec/PlistBuddy -c "Delete :UIBackgroundModes" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes:0 string bluetooth-central" "$PLIST"
set_plist UIRequiresFullScreen bool true
npx cap sync ios
echo "Done. Opening Xcode…"
npx cap open ios
