import { useMutation } from '@tanstack/react-query'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthProvider'
import { homeFor } from '../auth/session'
import { AppText, Button, Card, ErrorNotice, Notice, Screen } from '../components/ui'
import { checkServerUrl } from '../settings/server-url'

/** Remembered outside the screen, because switching to another server rebuilds everything below it. */
let usedCode: string | null = null

/**
 * Opened by the link in the QR code from `npm run connect`. Any website can open this link too, so nothing happens
 * until the user has seen the address and agreed.
 */
export function ConnectScreen() {
  const params = useLocalSearchParams<{ server?: string; code?: string }>()
  const { state, connect } = useAuth()
  const router = useRouter()
  const code = typeof params.code === 'string' ? params.code : ''
  const server = checkServerUrl(typeof params.server === 'string' ? params.server : '')

  const submit = useMutation({
    mutationFn: async (url: string) => {
      await connect(url, code)
      usedCode = code
    },
  })

  const home = homeFor(state)
  if (code && code === usedCode) return <Redirect href={home} />
  if (!code || 'error' in server) {
    return (
      <Screen>
        <Notice title="This link doesn’t work" body="Make a new QR code on the computer, then scan it again." />
        <Button label="Go back" onPress={() => router.replace(home)} secondary />
      </Screen>
    )
  }
  const expired = submit.error instanceof ApiError && submit.error.code === 'invalid_credentials'

  return (
    <Screen>
      <Card>
        <AppText variant="heading">Connect to this server?</AppText>
        <AppText variant="code">{server.url}</AppText>
        <AppText color="muted">
          Apps you upload are sent there. Only continue if you just scanned the code on your own computer.
        </AppText>
        {state.kind === 'signed_in' && (
          <AppText color="muted">This replaces the account you’re using now on this phone.</AppText>
        )}
      </Card>
      {expired ? (
        <Notice title="This code no longer works" body="It has expired or was already used. Make a new QR code." />
      ) : (
        submit.isError && <ErrorNotice error={submit.error} />
      )}
      <Button label="Connect" onPress={() => submit.mutate(server.url)} busy={submit.isPending} />
      <Button label="Cancel" onPress={() => router.replace(home)} secondary />
    </Screen>
  )
}
