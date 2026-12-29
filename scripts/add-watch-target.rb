# Adds the Forge Apple Watch app (native/forge-watch-app) to the generated Xcode project as target "ForgeWatch",
# embedded in the iPhone app. Safe to run again. Needs the xcodeproj gem; scripts/ios-config.sh installs it into
# .gems/ inside the repo (nothing system-wide) and runs this.
require 'xcodeproj'

ROOT = File.expand_path('..', __dir__)
proj_path = ENV['FORGE_XCODEPROJ'] || File.join(ROOT, 'ios/App/App.xcodeproj')
project = Xcodeproj::Project.open(proj_path)
SOURCES = %w[ForgeWatchApp.swift Context.swift PhoneLink.swift Stryd.swift WorkoutManager.swift RacePacer.swift NextSet.swift Recovery.swift Views.swift]
if (there = project.targets.find { |t| t.name == 'ForgeWatch' })
  # Already added: only files that are new since then join it.
  have = there.source_build_phase.files_references.map { |f| File.basename(f.path.to_s) }
  group = project.main_group['ForgeWatch']
  missing = SOURCES - have
  there.add_file_references(missing.map { |f| group.new_reference(f) })
  project.save unless missing.empty?
  puts missing.empty? ? 'Watch app target already there.' : "Watch app: added #{missing.join(', ')}."
  exit 0
end

app = project.targets.find { |t| t.name == 'App' } or abort 'No App target in the Xcode project'
team = app.build_configurations.map { |c| c.build_settings['DEVELOPMENT_TEAM'] }.compact.first
rel = '../../native/forge-watch-app/ForgeWatch' # from ios/App (the project folder)

watch = project.new_target(:application, 'ForgeWatch', :watchos, '10.0', nil, :swift)
group = project.main_group.new_group('ForgeWatch', rel)
watch.add_file_references(SOURCES.map { |f| group.new_reference(f) })
watch.add_resources([group.new_reference('Assets.xcassets')])
group.new_reference('Info.plist')
group.new_reference('ForgeWatch.entitlements')

watch.build_configurations.each do |c|
  s = c.build_settings
  s['PRODUCT_NAME'] = 'ForgeWatch'
  s['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.koreyamos.forge.watchkitapp'
  s['INFOPLIST_FILE'] = "$(SRCROOT)/#{rel}/Info.plist"
  s['CODE_SIGN_ENTITLEMENTS'] = "$(SRCROOT)/#{rel}/ForgeWatch.entitlements"
  s['GENERATE_INFOPLIST_FILE'] = 'NO'
  s['CODE_SIGN_STYLE'] = 'Automatic'
  s['DEVELOPMENT_TEAM'] = team if team
  s['SDKROOT'] = 'watchos'
  s['WATCHOS_DEPLOYMENT_TARGET'] = '10.0'
  s['TARGETED_DEVICE_FAMILY'] = '4'
  s['SWIFT_VERSION'] = '5.0'
  s['SKIP_INSTALL'] = 'YES'
  s['ASSETCATALOG_COMPILER_APPICON_NAME'] = 'AppIcon'
  s['MARKETING_VERSION'] = '1.0'
  s['CURRENT_PROJECT_VERSION'] = '1'
  s['ENABLE_PREVIEWS'] = 'NO'
  s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks']
end

# The iPhone app builds the watch app first and carries it in App.app/Watch/.
app.add_dependency(watch)
embed = app.new_copy_files_build_phase('Embed Watch Content')
embed.dst_subfolder_spec = '16'
embed.dst_path = '$(CONTENTS_FOLDER_PATH)/Watch'
embed.add_file_reference(watch.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

project.save
puts 'Added the Forge watch app to the Xcode project.'
