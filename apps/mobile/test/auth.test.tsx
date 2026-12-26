import { sampleSession, sampleUser } from '@apk-analyzer/shared/test-samples'
import { fireEvent, screen, waitFor } from '@testing-library/react-native'
import * as SecureStore from 'expo-secure-store'
import { ApiError, createApi, createPublicApi } from '../src/api/client'
import { type AuthState, createSessionManager } from '../src/auth/session'
import { fetchMock, openApp, saveSession, serve, workingServer } from './helpers'

const signedOut = { signedIn: false }
const savedSession = () => SecureStore.getItemAsync('session')

async function fillSignIn() {
  await fireEvent.changeText(await screen.findByLabelText('Email'), ' sample.user@example.test ')
  await fireEvent.changeText(screen.getByLabelText('Password'), 'some password')
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
}

describe('signing in', () => {
  it('is required before anything else is shown', async () => {
    serve(workingServer)
    await openApp('/scans', signedOut)
    expect(await screen.findByLabelText('Password')).toBeTruthy()
    expect(fetchMock.mock.calls.filter(([url]) => (url as string).includes('/scans'))).toEqual([])
  })

  it('opens the app and saves only the refresh token', async () => {
    serve(workingServer)
    await openApp('/', signedOut)
    await fillSignIn()
    expect(await screen.findByText('In progress')).toBeTruthy()
    expect(await savedSession()).toBe(
      JSON.stringify({ serverUrl: 'http://10.0.2.2:4000', refreshToken: sampleSession.refreshToken }),
    )
  })

  it.each([
    [{ status: 401, body: { code: 'invalid_credentials' } }, /email or password is wrong/],
    [{ status: 429, body: { code: 'too_many_requests' } }, /Too many attempts/],
    ['offline' as const, /Can’t reach the server/],
  ])('explains a refusal', async (answer, message) => {
    serve({ ...workingServer, '/v1/auth/login': answer })
    await openApp('/', signedOut)
    await fillSignIn()
    expect(await screen.findByText(message)).toBeTruthy()
  })

  it('asks for a new password after a temporary one', async () => {
    const temporary = { ...sampleSession, user: { ...sampleUser, mustChangePassword: true } }
    serve({
      ...workingServer,
      '/v1/auth/login': { body: temporary },
      '/v1/auth/change-password': { body: sampleSession },
    })
    await openApp('/', signedOut)
    await fillSignIn()
    await fireEvent.changeText(await screen.findByLabelText('Temporary password'), 'some password')
    await fireEvent.changeText(screen.getByLabelText('New password'), 'a much better password')
    await fireEvent.changeText(screen.getByLabelText('Repeat new password'), 'a much better passwort')
    expect(screen.getByText('The passwords are different')).toBeTruthy()
    await fireEvent.changeText(screen.getByLabelText('Repeat new password'), 'a much better password')
    await fireEvent.press(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByText('In progress')).toBeTruthy()
  })
})

describe('opening the app again', () => {
  it('keeps the session when the server is offline', async () => {
    serve({ ...workingServer, '/v1/auth/refresh': 'offline' })
    await openApp()
    expect(await screen.findByText('Can’t reach the server')).toBeTruthy()
    expect(await savedSession()).toContain('saved-token')
    serve(workingServer)
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('In progress')).toBeTruthy()
  })

  it('forgets a session the server no longer accepts', async () => {
    serve({ ...workingServer, '/v1/auth/refresh': { status: 401, body: { code: 'signed_out' } } })
    await openApp()
    expect(await screen.findByLabelText('Password')).toBeTruthy()
    expect(await savedSession()).toBeNull()
  })

  it('never sends a saved token to a different server', async () => {
    serve(workingServer)
    await saveSession('https://another.example.test')
    await openApp('/', signedOut)
    expect(await screen.findByLabelText('Password')).toBeTruthy()
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('saved-token')
  })
})

it('signs out on the phone even when the server is offline', async () => {
  serve({ ...workingServer, '/v1/auth/logout': 'offline' })
  await openApp('/profile')
  await fireEvent.press(await screen.findByText('Sign out'))
  expect(await screen.findByLabelText('Password')).toBeTruthy()
  await waitFor(async () => expect(await savedSession()).toBeNull())
})

it('hides uploading from viewers', async () => {
  const viewer = { ...sampleSession, user: { ...sampleUser, role: 'viewer' } }
  serve({ ...workingServer, '/v1/auth/refresh': { body: viewer } })
  await openApp('/upload')
  expect(await screen.findByText('Viewers can’t upload')).toBeTruthy()
})

describe('an expired access token', () => {
  /** Accepts only the newest access token, and each refresh token once, as the real server does. */
  function strictServer() {
    let generation = 0
    let refreshes = 0
    fetchMock.mockImplementation((url: string, init: { headers: Record<string, string>; body?: string }) => {
      const answer = (status: number, body: object) =>
        Promise.resolve({ status, text: () => Promise.resolve(JSON.stringify(body)) })
      const next = () => {
        generation += 1
        return answer(200, { ...sampleSession, accessToken: `access-${generation}`, refreshToken: `refresh-${generation}` })
      }
      if (url.endsWith('/login')) return next()
      if (url.endsWith('/refresh')) {
        refreshes += 1
        return init.body?.includes(`refresh-${generation}"`) ? next() : answer(401, { code: 'signed_out' })
      }
      if (init.headers.Authorization !== `Bearer access-${generation}`) return answer(401, { code: 'signed_out' })
      return answer(200, sampleUser)
    })
    return {
      expire: () => {
        generation += 0.5
      },
      refreshes: () => refreshes,
    }
  }

  it('is renewed once for several simultaneous requests', async () => {
    const server = strictServer()
    const states: AuthState[] = []
    const publicApi = createPublicApi('https://example.test')
    const manager = createSessionManager(publicApi, (state) => states.push(state))
    const api = createApi(publicApi, manager.tokens)
    await manager.signIn('a@example.test', 'x')
    const outdated = 'access-1'
    const renewed = await Promise.all([1, 2, 3].map(() => manager.tokens.renew(outdated)))
    expect(renewed).toEqual(['access-2', 'access-2', 'access-2'])
    expect(server.refreshes()).toBe(1)
    await expect(api.me()).resolves.toMatchObject({ id: sampleUser.id })
    expect(states.at(-1)).toMatchObject({ kind: 'signed_in' })
  })

  it('signs out when it cannot be renewed', async () => {
    const server = strictServer()
    const states: AuthState[] = []
    const publicApi = createPublicApi('https://example.test')
    const manager = createSessionManager(publicApi, (state) => states.push(state))
    const api = createApi(publicApi, manager.tokens)
    await manager.signIn('a@example.test', 'x')
    server.expire()
    await expect(api.me()).rejects.toThrow(ApiError)
    expect(states.at(-1)).toEqual({ kind: 'signed_out' })
  })
})
