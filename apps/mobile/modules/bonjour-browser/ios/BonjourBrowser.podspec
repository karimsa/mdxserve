# The app's own Expo module (apps/mobile/modules/bonjour-browser): autolinking finds it in the
# app's modules/ folder and builds it into the development build. Expo Go does not have it.
Pod::Spec.new do |s|
  s.name           = 'BonjourBrowser'
  s.version        = '1.0.0'
  s.summary        = 'Browses the local network for mdxserve servers'
  s.description    = 'An NWBrowser for one DNS-SD service type that reports instance names and TXT records.'
  s.author         = ''
  s.homepage       = 'https://github.com/karimsa/mdxserve'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
