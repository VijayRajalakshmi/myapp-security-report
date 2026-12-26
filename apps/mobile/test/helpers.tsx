import { FEATURES } from '@apk-analyzer/shared'
import {
  partialScan,
  sampleFindings,
  sampleMeta,
  sampleReports,
  sampleScans,
  sampleSession,
  sampleUser,
} from '@apk-analyzer/shared/test-samples'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { renderRouter } from 'expo-router/testing-library'

type Answer = { status?: number; body: unknown } | 'offline'
export type Answers = Record<string, Answer>

export const workingServer: Answers = {
  '/v1/meta': { body: sampleMeta },
  '/v1/auth/login': { body: sampleSession },
  '/v1/auth/refresh': { body: sampleSession },
  '/v1/auth/logout': { status: 204, body: undefined },
  '/v1/users/me': { body: sampleUser },
  '/v1/scans': { body: { items: sampleScans, nextCursor: null } },
  ...Object.fromEntries(sampleScans.map((scan) => [`/v1/scans/${scan.id}`, { body: scan }])),
  [`/v1/scans/${partialScan.id}/findings`]: { body: { items: sampleFindings } },
  [`/v1/scans/${partialScan.id}/reports`]: { body: { items: sampleReports } },
}

/** The features the real API reports today. */
export const currentServer: Answers = {
  ...workingServer,
  '/v1/meta': { body: { version: '0.1.0', features: FEATURES } },
}

export const fetchMock = jest.fn()

export function serve(answers: Answers) {
  fetchMock.mockImplementation((url: string) => {
    const answer = answers[new URL(url).pathname] ?? { status: 404, body: {} }
    if (answer === 'offline') return Promise.reject(new TypeError('Network request failed'))
    const status = answer.status ?? 200
    return Promise.resolve({ status, text: () => Promise.resolve(JSON.stringify(answer.body) ?? '') })
  })
}

export const saveSession = (serverUrl = 'http://10.0.2.2:4000') =>
  SecureStore.setItemAsync('session', JSON.stringify({ serverUrl, refreshToken: 'saved-token' }))

/** Opens the app with a saved session, unless told otherwise. */
export async function openApp(initialUrl = '/', { signedIn = true } = {}) {
  if (signedIn) await saveSession()
  await renderRouter('./src/app', { initialUrl })
}

beforeEach(async () => {
  await AsyncStorage.clear()
  await SecureStore.deleteItemAsync('session')
  fetchMock.mockReset()
  globalThis.fetch = fetchMock
})
