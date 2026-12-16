#!/bin/bash
# Build Forge (iPhone + Apple Watch) for release and upload it to App Store Connect → TestFlight.
# Run on the Mac from the repo folder after npm run ios:sync. Uses the Apple account signed in to Xcode.
#   bash scripts/testflight.sh
set -e
cd "$(dirname "$0")/.."
BUILD=$(date +%Y%m%d%H%M)   # every upload needs a new, higher build number
OUT=build-device
mkdir -p "$OUT"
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
(cd ios/App && xcodebuild -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "../../$OUT/Forge.xcarchive" -derivedDataPath "../../$OUT" -allowProvisioningUpdates \
  CURRENT_PROJECT_VERSION="$BUILD" archive > "../../$OUT/archive.log" 2>&1) || { grep -E 'error:' "$OUT/archive.log" | head; exit 1; }
xcodebuild -exportArchive -archivePath "$OUT/Forge.xcarchive" -exportOptionsPlist "$OUT/ExportOptions.plist" \
  -exportPath "$OUT/export" -allowProvisioningUpdates > "$OUT/upload.log" 2>&1 || { grep -iE 'error' "$OUT/upload.log" | head; exit 1; }
echo "Uploaded build $BUILD. TestFlight shows it after Apple finishes processing (usually 15–30 min)."
