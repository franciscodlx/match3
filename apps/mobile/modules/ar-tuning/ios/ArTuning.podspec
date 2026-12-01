Pod::Spec.new do |s|
  s.name           = 'ArTuning'
  s.version        = '0.1.0'
  s.summary        = 'AR render tuning for Match3'
  s.description    = 'Lifts ViroKit 30 fps cap on non-A12 iPhones and reports thermal state'
  s.author         = ''
  s.homepage       = 'https://example.invalid'
  s.platforms      = { :ios => '17.2' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'
  s.dependency 'ExpoModulesCore'
  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
