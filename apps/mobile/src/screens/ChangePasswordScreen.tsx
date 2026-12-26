import { MIN_PASSWORD_LENGTH } from '@apk-analyzer/shared'
import { useMutation } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { useAuth, useUser } from '../auth/AuthProvider'
import { TextField } from '../components/TextField'
import { AppText, Button, Card, ErrorNotice, Screen } from '../components/ui'

export function ChangePasswordScreen() {
  const { api, adopt, signOut } = useAuth()
  const required = useUser()?.mustChangePassword ?? false
  const router = useRouter()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')

  const submit = useMutation({
    mutationFn: async () => adopt(await api.changePassword(current, next)),
    // When it was required, the navigation guard opens the app by itself.
    onSuccess: () => {
      if (!required) router.back()
    },
  })

  const differs = repeat.length > 0 && next !== repeat
  const ready = current.length > 0 && next.length >= MIN_PASSWORD_LENGTH && next === repeat

  return (
    <Screen>
      <AppText color="muted">
        {required
          ? 'You signed in with a temporary password. Choose your own to continue.'
          : 'Your other devices will be signed out.'}
      </AppText>
      <Card>
        <TextField
          label={required ? 'Temporary password' : 'Current password'}
          value={current}
          onChangeText={setCurrent}
          secureTextEntry
          autoComplete="current-password"
          autoCapitalize="none"
        />
        <TextField
          label="New password"
          hint={`At least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words work well.`}
          value={next}
          onChangeText={setNext}
          secureTextEntry
          autoComplete="new-password"
          autoCapitalize="none"
        />
        <TextField
          label="Repeat new password"
          value={repeat}
          error={differs ? 'The passwords are different' : undefined}
          onChangeText={setRepeat}
          secureTextEntry
          autoComplete="new-password"
          autoCapitalize="none"
        />
        <Button label="Save password" onPress={() => submit.mutate()} disabled={!ready} busy={submit.isPending} />
      </Card>
      {submit.isError && <ErrorNotice error={submit.error} />}
      {required && <Button label="Sign out" onPress={() => void signOut()} secondary />}
    </Screen>
  )
}
