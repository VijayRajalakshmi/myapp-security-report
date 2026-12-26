import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native'
import { useColors } from '../settings/SettingsProvider'
import { space } from '../theme'
import { AppText } from './ui'

export function TextField({
  label,
  hint,
  error,
  url = false,
  ...input
}: Omit<TextInputProps, 'style'> & { label: string; hint?: string; error?: string | undefined; url?: boolean }) {
  const colors = useColors()
  return (
    <View style={styles.field}>
      <AppText variant="heading">{label}</AppText>
      {hint && (
        <AppText variant="small" color="muted">
          {hint}
        </AppText>
      )}
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        style={[
          styles.input,
          { color: colors.text, backgroundColor: colors.background, borderColor: error ? colors.danger : colors.muted },
          input.multiline && styles.multiline,
        ]}
        {...(url && { autoCapitalize: 'none', autoCorrect: false, spellCheck: false })}
        {...input}
      />
      {error && (
        <AppText variant="small" color="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: space.m, fontSize: 16 },
  multiline: { minHeight: 96, paddingVertical: space.m, textAlignVertical: 'top' },
})
