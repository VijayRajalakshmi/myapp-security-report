import {
  AUTHORIZATION_STATEMENT,
  type AuthorizationBasis,
  MAX_APK_BYTES,
  NetworkHostSchema,
  type UploadAuthorization,
  type UploadedApk,
} from '@apk-analyzer/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import * as DocumentPicker from 'expo-document-picker'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { ApiError, type ApkFile } from '../api/client'
import { useMeta } from '../api/queries'
import { useApi, useUser } from '../auth/AuthProvider'
import { TextField } from '../components/TextField'
import { AppText, Button, Card, Choice, ErrorNotice, Icon, Notice, Screen, Section } from '../components/ui'
import { formatBytes } from '../lib/format'

/** Splits what the user typed into host names, and lists the ones that are not valid. */
export function parseHosts(text: string): { hosts: string[]; invalid: string[] } {
  const entries = [...new Set(text.toLowerCase().split(/[\s,]+/).filter(Boolean))]
  const isValid = (host: string) => NetworkHostSchema.safeParse(host).success
  return { hosts: entries.filter(isValid), invalid: entries.filter((host) => !isValid(host)) }
}

export function checkApkFile(name: string, size: number): string | null {
  if (!name.toLowerCase().endsWith('.apk')) return 'Choose a file that ends in .apk'
  if (size === 0) return 'This file is empty'
  if (size > MAX_APK_BYTES) return `The file is larger than ${formatBytes(MAX_APK_BYTES)}`
  return null
}

export function UploadScreen() {
  const api = useApi()
  const router = useRouter()
  const isViewer = useUser()?.role === 'viewer'
  const queryClient = useQueryClient()
  const meta = useMeta()

  const [file, setFile] = useState<ApkFile | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [basis, setBasis] = useState<AuthorizationBasis | null>(null)
  const [reference, setReference] = useState('')
  const [dynamic, setDynamic] = useState(false)
  const [hostsText, setHostsText] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  /** Kept when the upload worked but starting the scan did not, so a retry does not send the file again. */
  const [uploaded, setUploaded] = useState<UploadedApk | null>(null)

  const { hosts, invalid } = parseHosts(hostsText)

  const submit = useMutation({
    mutationFn: async (input: { file: ApkFile; authorization: UploadAuthorization }) => {
      let apk = uploaded
      if (!apk) {
        setProgress(0)
        apk = await api.uploadApk(input.file, input.authorization, setProgress)
        setUploaded(apk)
      }
      return api.createScan({
        apkId: apk.id,
        authorizationId: apk.authorizationId,
        dynamic: input.authorization.dynamicAllowed,
      })
    },
    onSuccess: (scan) => {
      reset()
      void queryClient.invalidateQueries({ queryKey: [api.baseUrl, 'scans'] })
      router.push({ pathname: '/scans/[id]', params: { id: scan.id } })
    },
    onSettled: () => setProgress(null),
  })

  /** Any change means the file and its authorization must be sent again. */
  function edit(change: () => void) {
    setUploaded(null)
    submit.reset()
    change()
  }

  function reset() {
    setFile(null)
    setBasis(null)
    setReference('')
    setDynamic(false)
    setHostsText('')
    setConfirmed(false)
    setUploaded(null)
  }

  async function chooseFile() {
    // Some Android file managers do not know the APK type and report a generic one.
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/vnd.android.package-archive', 'application/octet-stream'],
      copyToCacheDirectory: true,
    })
    if (result.canceled) return
    const asset = result.assets[0]!
    const size = asset.size ?? 0
    const problem = checkApkFile(asset.name, size)
    edit(() => {
      setFileError(problem)
      setFile(problem ? null : { uri: asset.uri, name: asset.name, size, webFile: asset.file })
    })
  }

  const uploadFeature = meta.data?.features.find((feature) => feature.id === 'apk_upload')
  if (uploadFeature?.status === 'not_implemented') {
    return (
      <Screen>
        <ErrorNotice error={new ApiError('not_implemented', { phase: uploadFeature.phase })} />
      </Screen>
    )
  }

  if (isViewer) {
    return (
      <Screen>
        <Notice title="Viewers can’t upload" body="Ask an administrator for the analyst role to start scans." />
      </Screen>
    )
  }

  const missing = !file
    ? 'Choose an APK file to continue.'
    : !basis
      ? 'Say what gives you permission to test this app.'
      : basis === 'written_authorization' && !reference.trim()
        ? 'Enter a reference for the written permission.'
        : dynamic && invalid.length
          ? 'Correct the host names to continue.'
          : !confirmed
            ? 'Confirm the statement to continue.'
            : null

  function start() {
    if (!file || !basis || missing) return
    submit.mutate({
      file,
      authorization: {
        basis,
        ...(basis === 'written_authorization' && { reference: reference.trim() }),
        statementVersion: AUTHORIZATION_STATEMENT.version,
        dynamicAllowed: dynamic,
        allowedNetworkHosts: dynamic ? hosts : [],
      },
    })
  }

  const analysisPhase = meta.data?.features.find(
    ({ id, status }) => id === 'static_analysis' && status === 'not_implemented',
  )?.phase

  return (
    <Screen>
      {analysisPhase && (
        <Notice
          title="Analysis is not built yet"
          body={`You can upload an app and submit it, but the scan will end as failed without results. Analysis is planned for Phase ${analysisPhase}.`}
        />
      )}
      {/* Inputs are locked while sending, so what is sent always matches what is shown. */}
      <View style={{ gap: 16 }} pointerEvents={submit.isPending ? 'none' : 'auto'}>
        <Section title="APK file">
          <Card>
            {file && (
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <Icon name="file-upload-outline" color="accent" size={28} />
                <View style={{ flex: 1 }}>
                  <AppText numberOfLines={2}>{file.name}</AppText>
                  <AppText variant="small" color="muted">
                    {formatBytes(file.size)}
                  </AppText>
                </View>
              </View>
            )}
            {fileError && (
              <AppText color="danger" accessibilityLiveRegion="polite">
                {fileError}
              </AppText>
            )}
            <Button
              label={file ? 'Choose a different file' : 'Choose file'}
              onPress={() => void chooseFile()}
              secondary
            />
          </Card>
        </Section>

        <Section title="Your permission to test it">
          <Card>
            <Choice
              kind="radio"
              label="I own this app"
              selected={basis === 'owner'}
              onPress={() => edit(() => setBasis('owner'))}
            />
            <Choice
              kind="radio"
              label="I have written permission"
              selected={basis === 'written_authorization'}
              onPress={() => edit(() => setBasis('written_authorization'))}
            />
            {basis === 'written_authorization' && (
              <TextField
                label="Permission reference"
                hint="For example a contract number, or who gave permission and when."
                value={reference}
                onChangeText={(text) => edit(() => setReference(text))}
                maxLength={500}
              />
            )}
          </Card>
        </Section>

        <Section title="Analysis">
          <Card>
            <AppText>Static analysis is always included. It reads the app without running it.</AppText>
            <Choice
              kind="checkbox"
              label="Also run the app"
              detail="Installs and runs it in a disposable emulator to watch what it does."
              selected={dynamic}
              onPress={() => edit(() => setDynamic(!dynamic))}
            />
            {dynamic && (
              <TextField
                label="Servers the app may contact (optional)"
                hint="Host names you are authorized to test, one per line. Everything else is blocked."
                error={invalid.length ? `Not a valid host name: ${invalid.join(', ')}` : undefined}
                value={hostsText}
                onChangeText={(text) => edit(() => setHostsText(text))}
                multiline
                url
              />
            )}
          </Card>
        </Section>

        <Card>
          <Choice
            kind="checkbox"
            label={AUTHORIZATION_STATEMENT.text}
            selected={confirmed}
            onPress={() => edit(() => setConfirmed(!confirmed))}
          />
        </Card>
      </View>

      {submit.isError && <ErrorNotice error={submit.error} />}
      {missing && <AppText color="muted">{missing}</AppText>}
      <Button
        label={
          !submit.isPending
            ? 'Upload and scan'
            : progress === null || progress >= 1 || uploaded
              ? 'Starting scan'
              : `Uploading ${Math.round(progress * 100)}%`
        }
        onPress={start}
        disabled={missing !== null}
        busy={submit.isPending}
      />
    </Screen>
  )
}
