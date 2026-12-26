import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError } from '../api/client'
import { describeError } from '../api/messages'
import { useAuth } from '../auth/AuthProvider'
import { ServerAddress } from '../components/ServerAddress'
import { TextField } from '../components/TextField'
import { AppText, Button, Card, ErrorNotice, Notice, Screen, Section } from '../components/ui'

function signInMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'invalid_credentials') return 'The email or password is wrong.'
  if (error instanceof ApiError && error.kind === 'rate_limited') {
    return 'Too many attempts. Wait 15 minutes, then try again.'
  }
  const { title, body } = describeError(error)
  return `${title}. ${body}`
}

export function SignInScreen() {
  const { state, signIn, resume } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const submit = useMutation({ mutationFn: () => signIn(email.trim(), password) })
  const retry = useMutation({ mutationFn: resume })

  const howToConnect = (
    <Notice
      title="Connect without a password"
      body="On the computer with the server, run “npm run connect”. Then scan the QR code with this phone’s camera."
    />
  )

  if (state.kind === 'offline') {
    return (
      <Screen>
        <ErrorNotice error={new ApiError('network')} />
        <Button label="Try again" onPress={() => retry.mutate()} busy={retry.isPending} />
        {howToConnect}
        <Section title="Server">
          <ServerAddress hint="Changing the address signs you out." />
        </Section>
      </Screen>
    )
  }

  return (
    <Screen>
      <AppText color="muted">Find security problems in Android apps you own or have permission to test.</AppText>
      {howToConnect}
      <Section title="Or sign in with a password">
      <Card>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoComplete="email"
          url
        />
        <TextField
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          autoCapitalize="none"
        />
        {submit.isError && (
          <AppText color="danger" accessibilityLiveRegion="polite">
            {signInMessage(submit.error)}
          </AppText>
        )}
        <Button
          label="Sign in"
          onPress={() => submit.mutate()}
          disabled={!email.trim() || !password}
          busy={submit.isPending}
        />
      </Card>
      </Section>
      <Section title="Server">
        <ServerAddress />
      </Section>
    </Screen>
  )
}
