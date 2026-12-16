#!/bin/bash
# One-time setup of the native iPhone app on the Mac mini. Run from the repo folder:  npm run ios:setup
set -e
cd "$(dirname "$0")/.."
command -v xcodebuild >/dev/null || { echo "Install Xcode from the Mac App Store first."; exit 1; }
npm install
node scripts/build-www.mjs
if [ ! -d ios ]; then npx cap add ios --packagemanager SPM; fi
bash scripts/ios-config.sh
npx cap sync ios
echo "Done. Opening Xcode…"
npx cap open ios
