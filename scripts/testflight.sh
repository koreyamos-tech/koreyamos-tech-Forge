#!/bin/bash
# Build Forge (iPhone + Apple Watch) for release and upload it to App Store Connect → TestFlight.
# Run on the Mac from the repo folder after npm run ios:sync.
#   bash scripts/testflight.sh                 archive + upload
#   bash scripts/testflight.sh --upload-only   upload the archive already in build-device/
# Sign-in: an App Store Connect API key if one is set up (never expires), else the Apple account in Xcode.
#   Key file: ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8 (Korey places it; never read or commit it)
#   Issuer ID: ~/.appstoreconnect/issuer_id (one line, from App Store Connect → Users and Access → Integrations)
set -e
cd "$(dirname "$0")/.."
BUILD=$(date +%Y%m%d%H%M)   # every upload needs a new, higher build number
OUT=build-device
mkdir -p "$OUT"
# Permission texts, icons and the watch target, every time: without the photo text iOS closes the app on "Save Image".
[ "$1" = "--upload-only" ] || bash scripts/ios-config.sh
AUTH=()
KEY=$(ls "$HOME"/.appstoreconnect/private_keys/AuthKey_*.p8 2>/dev/null | head -1 || true)
if [ -n "$KEY" ] && [ -s "$HOME/.appstoreconnect/issuer_id" ]; then
  KEYID=$(basename "$KEY" .p8); KEYID=${KEYID#AuthKey_}
  AUTH=(-authenticationKeyPath "$KEY" -authenticationKeyID "$KEYID" -authenticationKeyIssuerID "$(tr -d ' \n\r' < "$HOME/.appstoreconnect/issuer_id")")
  echo "Signing in with API key $KEYID"
else
  echo "No API key set up: using the Apple account signed in to Xcode"
fi
cat > "$OUT/ExportOptions.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key><string>app-store-connect</string>
	<key>destination</key><string>upload</string>
	<key>teamID</key><string>PM4JV2Y23B</string>
	<key>signingStyle</key><string>automatic</string>
	<key>uploadSymbols</key><true/>
	<key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST
if [ "$1" != "--upload-only" ]; then
  (cd ios/App && xcodebuild -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
    -archivePath "../../$OUT/Forge.xcarchive" -derivedDataPath "../../$OUT" -allowProvisioningUpdates "${AUTH[@]}" \
    CURRENT_PROJECT_VERSION="$BUILD" archive > "../../$OUT/archive.log" 2>&1) || { grep -E 'error:' "$OUT/archive.log" | head; exit 1; }
fi
rm -rf "$OUT/export"
xcodebuild -exportArchive -archivePath "$OUT/Forge.xcarchive" -exportOptionsPlist "$OUT/ExportOptions.plist" \
  -exportPath "$OUT/export" -allowProvisioningUpdates "${AUTH[@]}" > "$OUT/upload.log" 2>&1 || { grep -iE 'error' "$OUT/upload.log" | head; exit 1; }
echo "Uploaded. TestFlight shows it after Apple finishes processing (usually 15–30 min)."
