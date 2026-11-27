Pod::Spec.new do |spec|
  spec.name = 'CareerDeviceStorage'
  spec.version = '0.1.0'
  spec.summary = 'Local-only file storage for Career Control'
  spec.description = spec.summary
  spec.license = { :type => 'Proprietary' }
  spec.author = 'Career Control'
  spec.homepage = 'https://github.com/liubiedi/CareerControl'
  spec.platform = :ios, '16.4'
  spec.source = { :git => '' }
  spec.static_framework = true
  spec.source_files = '**/*.swift'
  spec.dependency 'ExpoModulesCore'
end
