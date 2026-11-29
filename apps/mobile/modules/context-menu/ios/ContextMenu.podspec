# The app's own Expo module (apps/mobile/modules/context-menu): autolinking finds it in the app's
# modules/ folder and builds it into the development build. Expo Go does not have it.
Pod::Spec.new do |s|
  s.name           = 'ContextMenu'
  s.version        = '1.0.0'
  s.summary        = 'The system context menu on a React Native view'
  s.description    = 'A view that adds UIContextMenuInteraction to its React children: the lift, the haptic and a menu of items.'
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
