import type { Session, User } from '@apk-analyzer/shared'
import { z } from 'zod'
import { ApiError, type PublicApi, type TokenSource } from '../api/client'
import { tokenStore } from './token-store'

const StoredSchema = z.object({ serverUrl: z.string(), refreshToken: z.string() })

export const saveSession = (serverUrl: string, { refreshToken }: Session) =>
  tokenStore.write(JSON.stringify({ serverUrl, refreshToken }))

/** `offline` means there is a saved session, but the server could not be reached to resume it. */
export type AuthState =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'offline' }
  | { kind: 'signed_in'; user: User }

/** The first screen this person may see. */
export function homeFor(state: AuthState) {
  if (state.kind !== 'signed_in') return '/sign-in'
  return state.user.mustChangePassword ? '/new-password' : '/'
}

/**
 * Holds the session for one server. The server treats a refresh token that is used twice as stolen, so renewals
 * share one request, and the new token is saved before it is used.
 */
export function createSessionManager(api: PublicApi, onChange: (state: AuthState) => void) {
  let session: Session | null = null
  let renewing: Promise<string | null> | null = null
  /** Set once this manager is replaced, so that late answers cannot change the app. */
  let closed = false

  const notify = (state: AuthState) => {
    if (!closed) onChange(state)
  }

  async function adopt(next: Session): Promise<void> {
    await saveSession(api.baseUrl, next)
    session = next
    notify({ kind: 'signed_in', user: next.user })
  }
  async function forget(): Promise<void> {
    session = null
    await tokenStore.clear()
    notify({ kind: 'signed_out' })
  }

  async function renewWith(refreshToken: string): Promise<string | null> {
    try {
      const next = await api.refresh(refreshToken)
      await adopt(next)
      return next.accessToken
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'signed_out') {
        await forget()
        return null
      }
      throw error
    }
  }

  const tokens: TokenSource = {
    current: async () => {
      await renewing?.catch(() => null)
      return session?.accessToken ?? null
    },
    renew: (rejected) => {
      // Another request may already have renewed it.
      if (session && session.accessToken !== rejected) return Promise.resolve(session.accessToken)
      if (!session) return Promise.resolve(null)
      renewing ??= renewWith(session.refreshToken).finally(() => {
        renewing = null
      })
      return renewing
    },
  }

  return {
    tokens,
    adopt,
    resume: async (): Promise<void> => {
      closed = false
      const text = await tokenStore.read().catch(() => null)
      let stored: z.infer<typeof StoredSchema> | null = null
      try {
        stored = text ? StoredSchema.parse(JSON.parse(text)) : null
      } catch {
        // Unreadable: treat it as signed out.
      }
      // A token must never be sent to a server that did not issue it.
      if (!stored || stored.serverUrl !== api.baseUrl) return forget()
      try {
        await renewWith(stored.refreshToken)
      } catch {
        notify({ kind: 'offline' })
      }
    },
    signIn: async (email: string, password: string): Promise<void> => {
      await adopt(await api.login(email, password))
    },
    signOut: async (): Promise<void> => {
      const token = session?.accessToken
      await forget()
      // Best effort: the phone is signed out even if the server cannot be told.
      if (token) await api.logout(token).catch(() => undefined)
    },
    close: () => {
      closed = true
    },
  }
}
export type SessionManager = ReturnType<typeof createSessionManager>
