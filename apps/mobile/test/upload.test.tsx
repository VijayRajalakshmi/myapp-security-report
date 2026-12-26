import { runningScan, sampleUpload } from '@apk-analyzer/shared/test-samples'
import { act, fireEvent, screen } from '@testing-library/react-native'
import { getDocumentAsync } from 'expo-document-picker'
import { checkApkFile, parseHosts } from '../src/screens/UploadScreen'
import { checkServerUrl } from '../src/settings/server-url'
import { fetchMock, openApp, serve, workingServer } from './helpers'

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))

/** Jest runs with Node's FormData, which does not know React Native's `{ uri }` files. */
class FakeFormData {
  fields: Record<string, unknown> = {}
  append(name: string, value: unknown) {
    this.fields[name] = value
  }
}

/** Stands in for the upload request, which uses XMLHttpRequest. */
const uploads: { headers: Record<string, string>; fields: Record<string, unknown>; finish: (status: number, body: object) => void }[] = []
class FakeXhr {
  upload: { onprogress?: (event: object) => void } = {}
  onload?: () => void
  status = 0
  responseText = ''
  headers: Record<string, string> = {}
  open() {}
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(form: FakeFormData) {
    uploads.push({
      headers: this.headers,
      fields: form.fields,
      finish: (status, body) => {
        this.status = status
        this.responseText = JSON.stringify(body)
        this.onload?.()
      },
    })
  }
}

const { XMLHttpRequest: RealXhr, FormData: RealFormData } = globalThis
beforeEach(() => {
  uploads.length = 0
  globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest
  globalThis.FormData = FakeFormData as unknown as typeof FormData
})
afterEach(() => {
  globalThis.XMLHttpRequest = RealXhr
  globalThis.FormData = RealFormData
})

const pick = (name: string, size: number) =>
  jest.mocked(getDocumentAsync).mockResolvedValue({
    canceled: false,
    assets: [{ name, size, uri: `file:///${name}`, lastModified: 0 }],
  })

async function fillForm() {
  pick('mine.apk', 2048)
  await openApp('/upload')
  await fireEvent.press(await screen.findByText('Choose file'))
  await screen.findByText('mine.apk')
  await fireEvent.press(screen.getByRole('radio', { name: 'I have written permission' }))
  await fireEvent.changeText(screen.getByLabelText('Permission reference'), ' Contract 12 ')
  await fireEvent.press(screen.getByRole('checkbox', { name: /I own this app or have/ }))
}
const send = () => fireEvent.press(screen.getByRole('button', { name: 'Upload and scan' }))

it('cannot be sent until permission is stated and confirmed', async () => {
  serve(workingServer)
  pick('mine.apk', 2048)
  await openApp('/upload')
  await fireEvent.press(await screen.findByText('Choose file'))
  expect(await screen.findByText(/what gives you permission/)).toBeTruthy()
  await fireEvent.press(screen.getByRole('radio', { name: 'I have written permission' }))
  expect(screen.getByText(/Enter a reference/)).toBeTruthy()
  await fireEvent.changeText(screen.getByLabelText('Permission reference'), 'Contract 12')
  expect(screen.getByText(/Confirm the statement/)).toBeTruthy()
  await send()
  expect(uploads).toHaveLength(0)
})

it('says what is wrong with an invalid file', async () => {
  serve(workingServer)
  await fillForm()
  await send()
  const problem = { title: 'x', status: 422, code: 'invalid_apk', detail: 'It has no AndroidManifest.xml' }
  await act(() => uploads[0]!.finish(422, problem))
  expect(await screen.findByText('This is not a valid APK')).toBeTruthy()
  expect(screen.getByText('It has no AndroidManifest.xml.')).toBeTruthy()
})

it('sends the authorization, starts the scan and opens it', async () => {
  serve({ ...workingServer, '/v1/scans': { body: runningScan } })
  await fillForm()
  await send()
  expect(uploads[0]!.headers).toEqual({ Authorization: 'Bearer sample-access-token' })
  expect(uploads[0]!.fields.apk).toMatchObject({ uri: 'file:///mine.apk', name: 'mine.apk' })
  expect(JSON.parse(uploads[0]!.fields.authorization as string)).toMatchObject({
    basis: 'written_authorization',
    reference: 'Contract 12',
    dynamicAllowed: false,
    allowedNetworkHosts: [],
  })
  await act(() => uploads[0]!.finish(200, sampleUpload))
  expect(await screen.findByText('Results appear when an analysis stage finishes.')).toBeTruthy()
  const [, options] = fetchMock.mock.calls.find(
    ([url, init]) => (url as string).endsWith('/v1/scans') && (init as RequestInit).method === 'POST',
  ) as [
    string,
    RequestInit,
  ]
  expect(JSON.parse(options.body as string)).toEqual({
    apkId: sampleUpload.id,
    authorizationId: sampleUpload.authorizationId,
    dynamic: false,
  })
})

it('does not upload again when only starting the scan failed, unless something changed', async () => {
  serve({ ...workingServer, '/v1/scans': { status: 503, body: {} } })
  await fillForm()
  await send()
  await act(() => uploads[0]!.finish(200, sampleUpload))
  await screen.findByText('The server had a problem')
  await send()
  await screen.findByText('The server had a problem')
  expect(uploads).toHaveLength(1)

  await fireEvent.changeText(screen.getByLabelText('Permission reference'), 'Contract 13')
  await send()
  expect(uploads).toHaveLength(2)
})

it.each([
  ['notes.txt', 10, /ends in .apk/],
  ['empty.apk', 0, /empty/],
  ['huge.apk', 300 * 1024 * 1024, /larger than 200.0 MB/],
])('refuses %s', (name, size, message) => {
  expect(checkApkFile(name, size)).toMatch(message)
})

it('separates valid and invalid host names', () => {
  expect(parseHosts('API.example.com, api.example.com\n10.0.0.1')).toEqual({
    hosts: ['api.example.com'],
    invalid: ['10.0.0.1'],
  })
})

it('accepts plain http only in development', () => {
  expect(checkServerUrl('http://10.0.2.2:4000', true)).toEqual({ url: 'http://10.0.2.2:4000' })
  expect(checkServerUrl('http://10.0.2.2:4000', false)).toHaveProperty('error')
  expect(checkServerUrl('https://user:pass@example.com', false)).toHaveProperty('error')
})
