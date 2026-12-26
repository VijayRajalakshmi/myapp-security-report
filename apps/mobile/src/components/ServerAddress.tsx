import { useState } from 'react'
import { checkServerUrl } from '../settings/server-url'
import { useSettings } from '../settings/SettingsProvider'
import { TextField } from './TextField'
import { Button, Card } from './ui'

export function ServerAddress({ hint }: { hint?: string }) {
  const { serverUrl, update } = useSettings()
  const [draft, setDraft] = useState(serverUrl)
  const [error, setError] = useState<string | undefined>()

  function save() {
    const result = checkServerUrl(draft)
    if ('error' in result) return setError(result.error)
    setDraft(result.url)
    void update({ serverUrl: result.url })
  }

  return (
    <Card>
      <TextField
        label="Server address"
        {...(hint && { hint })}
        value={draft}
        error={error}
        onChangeText={(text) => {
          setDraft(text)
          setError(undefined)
        }}
        keyboardType="url"
        url
      />
      <Button label="Save address" onPress={save} disabled={draft === serverUrl} secondary />
    </Card>
  )
}
