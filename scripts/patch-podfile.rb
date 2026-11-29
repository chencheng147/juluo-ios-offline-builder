#!/usr/bin/env ruby
# Keep the offline build focused on the modules needed by the app shell.
path = ARGV.fetch(0)
source = File.read(path)
modules = %w[Core File XMLHttpRequest Zip Canvas Sqlite Log Oauth Oauth-Apple]
replacement = "uniapp_subspecs = [\n" + modules.map { |m| "  '#{m}',\n" }.join + "]\n"
updated = source.sub(/uniapp_subspecs\s*=\s*\[.*?\]\n/m, replacement)
abort 'uniapp_subspecs block not found' if updated == source
File.write(path, updated)
puts "patched Podfile modules: #{modules.join(', ')}"
