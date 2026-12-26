import type { Session, User } from '@apk-analyzer/shared'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { type Api, createApi, createPublicApi, type PublicApi } from '../api/client'
import { useSettings } from '../settings/SettingsProvider'
import { type AuthState, createSessionManager, saveSession } from './session'

type Auth = {
  state: AuthState
  api: Api
  signIn: (email: string, password: string) => Promise<void>
  /** Signs in with a one-time code, and switches to that server if it is a different one. */
  connect: (serverUrl: string, code: string) => Promise<void>
  signOut: () => Promise<void>
  resume: () => Promise<void>
  adopt: (session: Session) => Promise<void>
}
const AuthContext = createContext<Auth | null>(null)

/** A new server gets a new provider, so nothing of the old session is left. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { publicApi } = useSettings()
  return (
    <ServerAuth key={publicApi.baseUrl} publicApi={publicApi}>
      {children}
    </ServerAuth>
  )
}

function ServerAuth({ publicApi, children }: { publicApi: PublicApi; children: ReactNode }) {
  const queryClient = useQueryClient()
  const { update } = useSettings()
  const [state, setState] = useState<AuthState>({ kind: 'loading' })
  const [manager] = useState(() =>
    createSessionManager(publicApi, (next) => {
      // The next person on this phone must not see cached scans.
      if (next.kind === 'signed_out') queryClient.clear()
      setState(next)
    }),
  )

  useEffect(() => {
    void manager.resume()
    return manager.close
  }, [manager])

  const value = useMemo<Auth>(
    () => ({
        state,
        api: createApi(publicApi, manager.tokens),
        signIn: manager.signIn,
        connect: async (serverUrl, code) => {
          const session = await createPublicApi(serverUrl).connect(code)
          queryClient.clear()
          if (serverUrl === publicApi.baseUrl) return manager.adopt(session)
          // The new address starts a new provider, which resumes this saved session.
          await saveSession(serverUrl, session)
          await update({ serverUrl })
        },
        signOut: manager.signOut,
        resume: manager.resume,
        adopt: manager.adopt,
    }),
    [manager, publicApi, queryClient, state, update],
  )
  return <AuthContext value={value}>{children}</AuthContext>
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth needs an AuthProvider')
  return auth
}
export const useApi = () => useAuth().api

/** Only for screens that are shown to signed-in users. Null for a moment while signing out. */
export function useUser(): User | null {
  const { state } = useAuth()
  return state.kind === 'signed_in' ? state.user : null
}
