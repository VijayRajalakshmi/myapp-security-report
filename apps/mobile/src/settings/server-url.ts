import { Platform } from 'react-native'

/** 10.0.2.2 is how the Android emulator reaches the computer it runs on. */
export const DEFAULT_SERVER_URL =
  (process.env.EXPO_PUBLIC_API_URL as string | undefined) ??
  (Platform.OS === 'web' ? 'http://localhost:4000' : 'http://10.0.2.2:4000')

/** Unencrypted servers are for development and the test build only. See app.config.ts. */
const HTTP_ALLOWED = __DEV__ || process.env.EXPO_PUBLIC_TEST_BUILD === '1'

/** Returns the address to store, or a message explaining what is wrong. */
export function checkServerUrl(input: string, allowHttp = HTTP_ALLOWED): { url: string } | { error: string } {
  const url = input.trim().replace(/\/+$/, '')
  const match = /^(https?):\/\/[a-z0-9.-]+(:\d{1,5})?$/i.exec(url)
  if (!match) return { error: 'Enter an address like https://scanner.example.com' }
  if (match[1]!.toLowerCase() === 'http' && !allowHttp) return { error: 'The address must start with https://' }
  return { url }
}
