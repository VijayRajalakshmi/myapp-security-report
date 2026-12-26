import { cleanScan, failedScan, partialScan, runningScan, sampleFindings } from '@apk-analyzer/shared/test-samples'
import { fireEvent, screen, within } from '@testing-library/react-native'
import { currentServer, fetchMock, openApp, serve, workingServer } from './helpers'

describe('with the features the API has today', () => {
  it('warns that a scan will not give results yet', async () => {
    serve(currentServer)
    await openApp('/upload')
    expect(await screen.findByText('Analysis is not built yet')).toBeTruthy()
    expect(screen.getByText('Choose file')).toBeTruthy()
  })
})

describe('dashboard', () => {
  it('separates running scans from results', async () => {
    serve(workingServer)
    await openApp()
    expect(await screen.findByText('In progress')).toBeTruthy()
    expect(screen.getByText(runningScan.packageName!)).toBeTruthy()
    expect(screen.getByText('1 critical, 1 high, 2 medium, 1 low')).toBeTruthy()
  })
})

describe('scan page', () => {
  it('shows stages in order, with the reason one failed', async () => {
    serve(workingServer)
    await openApp(`/scans/${partialScan.id}`)
    expect(await screen.findByText('Partly finished')).toBeTruthy()
    const names = screen.getAllByText(/^(File check|Static analysis|Dynamic analysis|Reports)$/)
    expect(names.map((node) => node.props.children as string)).toEqual(
      // The first "Reports" is the button above the stages.
      ['Reports', 'File check', 'Static analysis', 'Dynamic analysis', 'Reports'],
    )
    expect(screen.getByText(/needs an ARM device/)).toBeTruthy()
    expect(screen.getByText('Native libraries were not decompiled.')).toBeTruthy()
  })

  it('never presents a failed scan as a clean one', async () => {
    serve(workingServer)
    await openApp(`/scans/${failedScan.id}`)
    expect(await screen.findByText(/This says nothing about the app’s security/)).toBeTruthy()
    expect(screen.queryByText('No findings reported')).toBeNull()
    expect(screen.queryByText('View findings')).toBeNull()
  })
})

describe('findings', () => {
  it('filters by severity, then opens a finding with its evidence', async () => {
    serve(workingServer)
    await openApp(`/scans/${partialScan.id}/findings`)
    await fireEvent.press(await screen.findByRole('button', { name: 'Critical, 1' }))
    expect(screen.queryByText('MD5 is used')).toBeNull()
    await fireEvent.press(screen.getByText(sampleFindings[0]!.title))
    expect(await screen.findByText(/BEGIN PRIVATE KEY/)).toBeTruthy()
    expect(screen.getByText('Sensitive values are masked.')).toBeTruthy()
    expect(screen.getByText('CWE-321')).toBeTruthy()
  })

  it('does not call an app safe when nothing was found', async () => {
    serve({ ...workingServer, [`/v1/scans/${cleanScan.id}/findings`]: { body: { items: [] } } })
    await openApp(`/scans/${cleanScan.id}/findings`)
    expect(await screen.findByText(/This does not mean the app is safe/)).toBeTruthy()
  })
})

describe('server problems', () => {
  it('shows an unexpected answer as an error', async () => {
    serve({ ...workingServer, '/v1/scans': { body: { items: [{ id: 'nonsense' }] } } })
    await openApp('/scans')
    expect(await screen.findByText('Unexpected answer from the server')).toBeTruthy()
  })

  it('hides retry when trying again cannot help', async () => {
    serve({ ...workingServer, '/v1/scans': { status: 403, body: {} } })
    await openApp('/scans')
    expect(await screen.findByText('No access')).toBeTruthy()
    expect(screen.queryByText('Try again')).toBeNull()
  })
})

describe('settings', () => {
  it('checks a new server address and signs out when it changes', async () => {
    serve(workingServer)
    await openApp('/settings')
    const field = await screen.findByLabelText('Server address')
    await fireEvent.changeText(field, 'not an address')
    await fireEvent.press(screen.getByText('Save address'))
    expect(screen.getByText(/Enter an address like/)).toBeTruthy()

    await fireEvent.changeText(field, 'https://scanner.example.test/')
    await fireEvent.press(screen.getByText('Save address'))
    // The old server's session must not be used with the new one.
    expect(await screen.findByText('Sign in')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalledWith('https://scanner.example.test/v1/auth/refresh', expect.anything())
  })
})

it('has a tab for each main area', async () => {
  serve(workingServer)
  await openApp()
  await screen.findByText('In progress')
  for (const name of ['Dashboard', 'Scans', 'Upload', 'Settings', 'Profile']) {
    expect(within(screen.root!).getAllByText(name).length).toBeGreaterThan(0)
  }
})
