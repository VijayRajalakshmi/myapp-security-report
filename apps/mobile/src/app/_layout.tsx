import { QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { createQueryClient } from '../api/queries'
import { AuthProvider, useAuth } from '../auth/AuthProvider'
import { homeFor } from '../auth/session'
import { SettingsProvider, useSettings } from '../settings/SettingsProvider'

/** Puts the tabs under a page opened directly from a link, so Back always works. */
export const unstable_settings = { anchor: '(tabs)' }

function Navigation() {
  const { colors, isDark } = useSettings()
  const { state } = useAuth()

  if (state.kind === 'loading') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator accessibilityLabel="Loading" color={colors.accent} />
      </View>
    )
  }
  const signedIn = state.kind === 'signed_in'
  const home = homeFor(state)
  const needsPassword = signedIn && state.user.mustChangePassword

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Protected guard={signedIn && !needsPassword} redirectTo={home}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="scans/[id]/index" options={{ title: 'Scan' }} />
          <Stack.Screen name="scans/[id]/findings/index" options={{ title: 'Findings' }} />
          <Stack.Screen name="scans/[id]/findings/[findingId]" options={{ title: 'Finding' }} />
          <Stack.Screen name="scans/[id]/reports" options={{ title: 'Reports' }} />
          <Stack.Screen name="change-password" options={{ title: 'Change password' }} />
        </Stack.Protected>
        <Stack.Protected guard={needsPassword} redirectTo={home}>
          <Stack.Screen name="new-password" options={{ title: 'Choose a password' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo={home}>
          <Stack.Screen name="sign-in" options={{ title: 'APK Security Analyzer' }} />
        </Stack.Protected>
        <Stack.Screen name="connect" options={{ title: 'Connect' }} />
      </Stack>
    </>
  )
}

export default function RootLayout() {
  const [queryClient] = useState(createQueryClient)
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <AuthProvider>
          <Navigation />
        </AuthProvider>
      </SettingsProvider>
    </QueryClientProvider>
  )
}
