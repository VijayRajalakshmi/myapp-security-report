import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { useColorScheme } from 'react-native'
import { z } from 'zod'
import { createPublicApi, type PublicApi } from '../api/client'
import { type Colors, darkColors, lightColors } from '../theme'
import { DEFAULT_SERVER_URL } from './server-url'

export const APPEARANCES = ['system', 'light', 'dark'] as const
export type Appearance = (typeof APPEARANCES)[number]

const STORAGE_KEY = 'settings'
const StoredSchema = z.object({ serverUrl: z.string(), appearance: z.enum(APPEARANCES) })
type Stored = z.infer<typeof StoredSchema>
const DEFAULTS: Stored = { serverUrl: DEFAULT_SERVER_URL, appearance: 'system' }

type Settings = Stored & {
  publicApi: PublicApi
  colors: Colors
  isDark: boolean
  update: (change: Partial<Stored>) => Promise<void>
}
const SettingsContext = createContext<Settings | null>(null)

async function readStored(): Promise<Stored> {
  try {
    const text = await AsyncStorage.getItem(STORAGE_KEY)
    return text ? StoredSchema.parse(JSON.parse(text)) : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored | null>(null)
  const systemIsDark = useColorScheme() === 'dark'

  useEffect(() => {
    void readStored().then(setStored)
  }, [])

  const serverUrl = stored?.serverUrl
  // Kept separate, so changing the appearance does not look like a new server.
  const publicApi = useMemo(() => (serverUrl === undefined ? null : createPublicApi(serverUrl)), [serverUrl])

  const value = useMemo<Settings | null>(() => {
    if (!stored || !publicApi) return null
    const isDark = stored.appearance === 'system' ? systemIsDark : stored.appearance === 'dark'
    return {
      ...stored,
      publicApi,
      colors: isDark ? darkColors : lightColors,
      isDark,
      update: async (change) => {
        const next = { ...stored, ...change }
        setStored(next)
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      },
    }
  }, [stored, publicApi, systemIsDark])

  // Wait for the stored address, so the app never contacts the default server by mistake.
  return value && <SettingsContext value={value}>{children}</SettingsContext>
}

export function useSettings(): Settings {
  const settings = useContext(SettingsContext)
  if (!settings) throw new Error('useSettings needs a SettingsProvider')
  return settings
}

export const useColors = () => useSettings().colors
