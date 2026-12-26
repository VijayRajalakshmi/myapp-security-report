import * as SecureStore from 'expo-secure-store'

const KEY = 'session'

/** The refresh token is kept in Android's Keystore-backed storage, with the server it belongs to. */
export const tokenStore = {
  read: () => SecureStore.getItemAsync(KEY),
  write: (value: string) => SecureStore.setItemAsync(KEY, value),
  clear: () => SecureStore.deleteItemAsync(KEY),
}
