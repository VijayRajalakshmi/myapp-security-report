import type { ConfigContext, ExpoConfig } from 'expo/config'
import { withAndroidManifest } from 'expo/config-plugins'

/**
 * EXPO_PUBLIC_TEST_BUILD=1 makes an installable test version that also accepts http:// servers, because the API has no
 * HTTPS before Phase 7. It has its own name and ID, so it cannot be mistaken for, or replace, the real app.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig
  if (process.env.EXPO_PUBLIC_TEST_BUILD !== '1') return base
  const test: ExpoConfig = {
    ...base,
    name: 'APK Analyzer TEST',
    android: { ...base.android, package: `${base.android!.package}.test` },
  }
  return withAndroidManifest(test, (mod) => {
    mod.modResults.manifest.application![0]!.$['android:usesCleartextTraffic'] = 'true'
    return mod
  })
}
