jest.mock('expo-secure-store', () => {
  const items = new Map<string, string>()
  return {
    getItemAsync: (key: string) => Promise.resolve(items.get(key) ?? null),
    setItemAsync: (key: string, value: string) => Promise.resolve(void items.set(key, value)),
    deleteItemAsync: (key: string) => Promise.resolve(void items.delete(key)),
  }
})

jest.mock(
  '@react-native-async-storage/async-storage',
  () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock') as unknown,
)
