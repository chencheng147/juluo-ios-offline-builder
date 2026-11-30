#!/usr/bin/env ruby
# Configure the DCloud offline HBuilder project for CI:
# - app bundle id / version / team / manual provisioning
# - add native plugin static libs, frameworks and sources
# - register native plugins in Info.plist (dcloud_uniplugins)
require 'json'
require 'optparse'
require 'xcodeproj'

options = {
  bundle: 'com.juluo.app',
  team: 'MPXN9BL2FM',
  profile: '',
  app_id: '__UNI__00E5E0E',
  version: '0.1.0',
  build: ENV.fetch('GITHUB_RUN_NUMBER', '1'),
  plugins: '',
  project: ''
}
OptionParser.new do |o|
  o.on('--project PATH') { |v| options[:project] = v }
  o.on('--plugins PATH') { |v| options[:plugins] = v }
  o.on('--bundle ID') { |v| options[:bundle] = v }
  o.on('--team ID') { |v| options[:team] = v }
  o.on('--profile UUID') { |v| options[:profile] = v }
  o.on('--appid ID') { |v| options[:app_id] = v }
  o.on('--version V') { |v| options[:version] = v }
  o.on('--build N') { |v| options[:build] = v }
  o.on('--manifest PATH') { |v| options[:manifest] = v }
end.parse!

abort 'missing --project' if options[:project].empty?
abort 'missing --manifest' if options[:manifest].to_s.empty?
project = Xcodeproj::Project.open(options[:project])
target = project.targets.find { |t| t.product_type == 'com.apple.product-type.application' }
abort "no application target in #{options[:project]}" unless target

project_dir = File.dirname(File.expand_path(options[:project]))

target.build_configurations.each do |config|
  s = config.build_settings
  s['PRODUCT_BUNDLE_IDENTIFIER'] = options[:bundle]
  s['DEVELOPMENT_TEAM'] = options[:team]
  s['CODE_SIGN_STYLE'] = 'Manual'
  s['CODE_SIGN_IDENTITY'] = 'Apple Distribution'
  unless options[:profile].empty?
    s['PROVISIONING_PROFILE'] = options[:profile]
    s['PROVISIONING_PROFILE_SPECIFIER'] = options[:profile]
  end
  s['MARKETING_VERSION'] = options[:version]
  s['CURRENT_PROJECT_VERSION'] = options[:build]
  s['TARGETED_DEVICE_FAMILY'] = '1'
  s['ASSETCATALOG_COMPILER_APPICON_NAME'] = 'AppIcon'
  s['IPHONEOS_DEPLOYMENT_TARGET'] = '15.5'
  s['ENABLE_BITCODE'] = 'NO'
  flags = s['OTHER_LDFLAGS'] || ['$(inherited)']
  flags = [flags] unless flags.is_a?(Array)
  flags << '-ObjC' unless flags.include?('-ObjC')
  s['OTHER_LDFLAGS'] = flags
end

# The HBuilder-Hello template also pins dev-wildcard at project level; clear it
# there so the manually installed App Store profile is used for the app target.
project.build_configurations.each do |config|
  s = config.build_settings
  s['DEVELOPMENT_TEAM'] = options[:team]
  unless options[:profile].empty?
    s['PROVISIONING_PROFILE'] = options[:profile]
    s['PROVISIONING_PROFILE_SPECIFIER'] = options[:profile]
  end
end

# Header paths: SDK inc + native plugin headers.
header_paths = []
[project_dir, File.expand_path('..', project_dir), File.expand_path('../..', project_dir)].each do |root|
  Dir.glob(File.join(root, '**', 'inc')).select { |p| File.directory?(p) }.each { |p| header_paths << p }
end
plugin_root = options[:plugins].empty? ? nil : File.expand_path(options[:plugins])
dcloud_plugins = []
framework_paths = []
library_paths = []
# The SDK File pod uses CMTimeGetSeconds but omits CoreMedia in its podspec.
# Link it explicitly instead of relying on the sample CameraGallery module.
target.add_system_framework('CoreMedia')
linked_frameworks = ['CoreMedia']

if plugin_root && Dir.exist?(plugin_root)
  Dir.glob(File.join(plugin_root, '*', 'package.json')).sort.each do |pkg_path|
    pkg = JSON.parse(File.read(pkg_path))
    ios = pkg.dig('_dp_nativeplugin', 'ios') || {}
    plugin_dir = File.join(File.dirname(pkg_path), 'ios')
    next unless Dir.exist?(plugin_dir)

    dirs = []
    Dir.glob(File.join(plugin_dir, '**', '*.a')).each { |p| dirs << p }
    Dir.glob(File.join(plugin_dir, '**', '*.framework')).each { |p| dirs << p }
    Dir.glob(File.join(plugin_dir, '**', '*.xcframework')).each { |p| dirs << p }
    has_static_lib = dirs.any? { |p| p.end_with?('.a') }
    Dir.glob(File.join(plugin_dir, '**', '*.m')).each { |p| dirs << p unless has_static_lib }
    Dir.glob(File.join(plugin_dir, '**', '*.h')).each { |p| header_paths << File.dirname(p) }

    dirs.uniq.each do |path|
      ref = project.main_group.new_file(path)
      case File.extname(path)
      when '.a', '.framework', '.xcframework'
        target.frameworks_build_phase.add_file_reference(ref)
        header_paths << File.dirname(path)
        name = File.basename(path).sub(/\.(framework|xcframework)\z/, '')
        linked_frameworks << name
        if File.extname(path) == '.a'
          library_paths << File.dirname(path)
        else
          framework_paths << File.dirname(path)
        end
      when '.m'
        begin
          target.source_build_phase.add_file_reference(ref)
        rescue StandardError
          nil
        end
      end
    end

    Array(ios['frameworks']).each do |fw|
      name = fw.sub(/\.framework\z/, '')
      next if fw.include?('/') || linked_frameworks.include?(name)
      begin
        target.add_system_framework(name)
        linked_frameworks << name
      rescue StandardError
        nil
      end
    end

    entry = {
      'hooksClass' => ios['hooksClass'],
      'plugins' => Array(ios['plugins']).map do |p|
        { 'class' => p['class'], 'name' => p['name'], 'type' => p['type'] || 'module' }
      end
    }
    dcloud_plugins << entry
  end
end

target.build_configurations.each do |config|
  paths = header_paths.uniq
  next if paths.empty?
  s = config.build_settings
  existing = s['HEADER_SEARCH_PATHS'] || []
  existing = [existing] unless existing.is_a?(Array)
  paths.each { |p| existing << p unless existing.include?(p) }
  s['HEADER_SEARCH_PATHS'] = existing
end

target.build_configurations.each do |config|
  s = config.build_settings
  unless framework_paths.empty?
    existing = s['FRAMEWORK_SEARCH_PATHS'] || ['$(inherited)']
    existing = [existing] unless existing.is_a?(Array)
    framework_paths.uniq.each { |p| existing << p unless existing.include?(p) }
    s['FRAMEWORK_SEARCH_PATHS'] = existing
  end
  unless library_paths.empty?
    existing = s['LIBRARY_SEARCH_PATHS'] || ['$(inherited)']
    existing = [existing] unless existing.is_a?(Array)
    library_paths.uniq.each { |p| existing << p unless existing.include?(p) }
    s['LIBRARY_SEARCH_PATHS'] = existing
  end
end

# Replace sample launch image resources with the approved existing brand.
launch_image = File.join(project_dir, 'HBuilder-Hello', 'JuluoLaunchLogo.png')
abort 'missing configured launch brand image' unless File.file?(launch_image)
project.main_group.new_file(launch_image) unless project.files.any? { |ref| ref.real_path.to_s == launch_image }
target.resources_build_phase.files.dup.each do |file|
  next unless file.file_ref && File.basename(file.file_ref.path.to_s).match?(/\A(dclogo(@[23]x)?|JuluoLaunchLogo)\.png\z/)
  file.remove_from_project
end
# CopyPNGFile rewrites PNGs to CgBI even with compression disabled. Preserve
# the approved PNG bytes in a declared build phase before code signing.
launch_phase = target.shell_script_build_phases.find { |phase| phase.name == 'Install Juluo launch brand' }
launch_phase ||= target.new_shell_script_build_phase('Install Juluo launch brand')
launch_phase.input_paths = ['$(SRCROOT)/HBuilder-Hello/JuluoLaunchLogo.png']
launch_phase.output_paths = ['$(TARGET_BUILD_DIR)/$(UNLOCALIZED_RESOURCES_FOLDER_PATH)/JuluoLaunchLogo.png']
launch_phase.shell_script = '"/bin/cp" "${SCRIPT_INPUT_FILE_0}" "${SCRIPT_OUTPUT_FILE_0}"'

project.save

# Static Pods do not need CocoaPods' embed phase; its codesign hangs on CI.
removed = []
target.shell_script_build_phases.dup.each do |phase|
  next unless phase.name.to_s.include?('Embed Pods Frameworks')
  removed << phase.name
  phase.remove_from_project
end
puts "removed embed phases: #{removed.inspect}" unless removed.empty?

# DCloud ships dynamic frameworks (DCUniBase etc.) that must be embedded.
# CocoaPods' embed phase is removed above because its codesign hangs on CI.
sdk_libs = File.join(project_dir, 'EmbeddedFrameworks')
dcloud_frameworks = %w[DCUniBase DCloudUTSExtAPI DCloudUTSFoundation].map do |name|
  path = File.join(sdk_libs, "#{name}.framework")
  abort "missing staged device framework: #{name}" unless File.file?(File.join(path, name))
  path
end
unless dcloud_frameworks.empty?
  embed_phase = target.copy_files_build_phases.find { |p| p.name == 'Embed DCloud Frameworks' }
  embed_phase ||= target.new_copy_files_build_phase('Embed DCloud Frameworks')
  embed_phase.dst_subfolder_spec = '10'
  dcloud_frameworks.each do |path|
    next if embed_phase.files_references.any? { |r| r.path == path }
    ref = project.main_group.new_file(path)
    build_file = embed_phase.add_file_reference(ref, true)
    build_file.settings = { 'ATTRIBUTES' => ['CodeSignOnCopy', 'RemoveHeadersOnCopy'] }
  end
  puts "Embedded DCloud frameworks: #{dcloud_frameworks.map { |p| File.basename(p) }.join(', ')}"
end
project.save

# Register native plugins in the app Info.plist.
info = target.build_configurations.map { |c| c.build_settings['INFOPLIST_FILE'] }.compact.first
abort 'missing application Info.plist setting' if info.to_s.empty?
app_plist = File.expand_path(File.join(project_dir, info))
abort 'missing application Info.plist file' unless File.file?(app_plist)
abort 'manifest privacy injection failed' unless system('node', File.join(__dir__, 'configure-manifest-plist.mjs'), '--merge', app_plist, options[:manifest])
abort 'offline AppKey injection failed' unless system('node', File.join(__dir__, 'configure-appkey.mjs'), app_plist)
if info && !info.empty? && !dcloud_plugins.empty?
  plist = File.expand_path(File.join(project_dir, info))
  if File.exist?(plist)
    def pb(plist, *commands)
      commands.each do |c|
        system('/usr/libexec/PlistBuddy', '-c', c, plist, out: File::NULL, err: File::NULL)
      end
    end
    pb(plist, 'Delete :dcloud_uniplugins', 'Add :dcloud_uniplugins array')
    pb(plist, 'Add :CFBundleIconName string AppIcon')
    dcloud_plugins.each_with_index do |entry, i|
      base = ":dcloud_uniplugins:#{i}"
      pb(plist, "Add #{base} dict")
      unless entry['hooksClass'].to_s.empty?
        pb(plist, "Add #{base}:hooksClass string #{entry['hooksClass']}")
      end
      pb(plist, "Add #{base}:plugins array")
      entry['plugins'].each_with_index do |p, j|
        pbase = "#{base}:plugins:#{j}"
        pb(plist, "Add #{pbase} dict")
        pb(plist, "Add #{pbase}:class string #{p['class']}")
        pb(plist, "Add #{pbase}:name string #{p['name']}")
        pb(plist, "Add #{pbase}:type string #{p['type']}")
      end
    end
    puts "Registered #{dcloud_plugins.length} native plugin group(s) in #{plist}"
    merge_script = File.join(__dir__, 'merge-plugin-plists.mjs')
    abort 'native plugin plist merge failed' unless system('node', merge_script, plist, plugin_root)
  end
end

puts "Configured #{target.name} bundle=#{options[:bundle]} team=#{options[:team]}"
