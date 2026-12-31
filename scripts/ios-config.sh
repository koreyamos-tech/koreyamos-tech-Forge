#!/bin/bash
# Permissions and capabilities of the native iPhone app. Safe to run again; setup-ios.sh runs it.
#   bash scripts/ios-config.sh   (from the repo folder, after ios/ exists)
set -e
cd "$(dirname "$0")/.."
PLIST=ios/App/App/Info.plist
[ -f "$PLIST" ] || { echo "Run npm run ios:setup first (no ios/ folder yet)."; exit 1; }
set_plist () { /usr/libexec/PlistBuddy -c "Delete :$1" "$PLIST" 2>/dev/null || true; /usr/libexec/PlistBuddy -c "Add :$1 $2 $3" "$PLIST"; }
set_plist NSBluetoothAlwaysUsageDescription string "Forge connects to your KICKR, BikeErg, Stryd and heart-rate strap."
/usr/libexec/PlistBuddy -c "Delete :UIBackgroundModes" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes:0 string bluetooth-central" "$PLIST"
set_plist UIRequiresFullScreen bool false   # (true leaves the app a small box on the iPhone Duo's inner screen)
# KICKR over WiFi (Wahoo Direct Connect): local-network permission + the Bonjour service Forge looks for.
set_plist NSLocalNetworkUsageDescription string "Forge finds and controls your KICKR over WiFi (Wahoo Direct Connect)."
/usr/libexec/PlistBuddy -c "Delete :NSBonjourServices" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :NSBonjourServices array" "$PLIST"
/usr/libexec/PlistBuddy -c "Add :NSBonjourServices:0 string _wahoo-fitness-tnp._tcp" "$PLIST"
# The wolf picture of a workout: "Save Image" in the share sheet (without this text iOS closes the app on it).
set_plist NSPhotoLibraryAddUsageDescription string "Forge saves the picture of your workout to your photos."
# Apple Health (read-only): the permission text plus the HealthKit entitlement on the App target.
set_plist NSHealthShareUsageDescription string "Forge reads your heart rate, active calories, HRV, resting heart rate, sleep, breathing rate, blood oxygen, wrist temperature and VO2 max to work out your daily readiness, strain and stress."
# No apostrophes in these texts: PlistBuddy rejects them ("Unclosed Quotes").
set_plist NSHealthUpdateUsageDescription string "Forge never writes to Apple Health."
cat > ios/App/App/App.entitlements <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.developer.healthkit</key>
	<true/>
	<key>com.apple.developer.healthkit.access</key>
	<array/>
</dict>
</plist>
EOF
PBX=ios/App/App.xcodeproj/project.pbxproj
grep -q 'CODE_SIGN_ENTITLEMENTS = App/App.entitlements' "$PBX" || \
  perl -pi -e 's|^(\s*)(INFOPLIST_FILE = App/Info\.plist;)|$1CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n$1$2|' "$PBX"
# App Store / TestFlight: Forge uses only standard HTTPS (no export-compliance question), and Forge's own icon
# (the watch icon, 1024 px with no transparency) instead of Capacitor's.
/usr/libexec/PlistBuddy -c "Delete :ITSAppUsesNonExemptEncryption" "$PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PLIST"
cp native/forge-watch-app/ForgeWatch/Assets.xcassets/AppIcon.appiconset/icon-1024.png ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png
# Apple Watch app: add its target to the Xcode project. Uses the xcodeproj gem, installed into .gems/ inside
# this folder (nothing system-wide).
export GEM_HOME="$PWD/.gems" GEM_PATH="$PWD/.gems"
ruby -e 'require "xcodeproj"' 2>/dev/null || gem install --no-document xcodeproj
ruby scripts/add-watch-target.rb
echo "iPhone app permissions set (Bluetooth, local network, Apple Health) and the watch app added."
