import { sampleSession } from '@apk-analyzer/shared/test-samples'
import { fireEvent, screen } from '@testing-library/react-native'
import * as SecureStore from 'expo-secure-store'
import { fetchMock, openApp, serve, workingServer } from './helpers'

const SERVER = 'http://192.168.1.20:4000'
const link = (code: string, server = SERVER) => `/connect?server=${encodeURIComponent(server)}&code=${code}`
const connectServer = { ...workingServer, '/v1/auth/connect': { body: sampleSession } }
const calls = (path: string) =>
  fetchMock.mock.calls.map(([url]) => url as string).filter((url) => url.endsWith(path))

it('asks first, then connects to the new server without a password', async () => {
  serve(connectServer)
  await openApp(link('a'.repeat(32)), { signedIn: false })
  expect(await screen.findByText(SERVER)).toBeTruthy()
  expect(calls('/v1/auth/connect')).toEqual([])

  await fireEvent.press(screen.getByRole('button', { name: 'Connect' }))
  expect(await screen.findByText('In progress')).toBeTruthy()
  expect(calls('/v1/auth/connect')).toEqual([`${SERVER}/v1/auth/connect`])
  expect(await SecureStore.getItemAsync('session')).toContain(SERVER)
})

it('connects again to the same server', async () => {
  serve(connectServer)
  await openApp(link('b'.repeat(32), 'http://10.0.2.2:4000'))
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect' }))
  expect(await screen.findByText('In progress')).toBeTruthy()
})

it('explains a used code and keeps the current session', async () => {
  serve({ ...workingServer, '/v1/auth/connect': { status: 401, body: { code: 'invalid_credentials' } } })
  await openApp(link('c'.repeat(32)))
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect' }))
  expect(await screen.findByText('This code no longer works')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
  expect(await screen.findByText('In progress')).toBeTruthy()
  expect(await SecureStore.getItemAsync('session')).not.toContain(SERVER)
})

it.each([
  ['no code', `/connect?server=${encodeURIComponent(SERVER)}`],
  ['an address that is not a server', link('d'.repeat(32), 'javascript:alert(1)')],
  ['hidden sign-in details', link('d'.repeat(32), 'http://good.example@evil.example')],
])('refuses a link with %s', async (_name, url) => {
  serve(connectServer)
  await openApp(url, { signedIn: false })
  expect(await screen.findByText('This link doesn’t work')).toBeTruthy()
})
