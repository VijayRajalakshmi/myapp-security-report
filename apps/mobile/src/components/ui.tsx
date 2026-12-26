import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { type ReactNode, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  type TextProps,
  View,
} from 'react-native'
import { describeError } from '../api/messages'
import { useColors } from '../settings/SettingsProvider'
import { type Colors, type IconName, space } from '../theme'

const textStyles = StyleSheet.create({
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  code: { fontSize: 13, lineHeight: 19, fontFamily: 'monospace' },
})

export function AppText({
  variant = 'body',
  color = 'text',
  style,
  ...props
}: TextProps & { variant?: keyof typeof textStyles; color?: keyof Colors }) {
  const colors = useColors()
  return (
    <Text
      accessibilityRole={variant === 'title' || variant === 'heading' ? 'header' : undefined}
      style={[textStyles[variant], { color: colors[color] }, style]}
      {...props}
    />
  )
}

export function Icon({ name, color = 'muted', size = 20 }: { name: IconName; color?: keyof Colors; size?: number }) {
  const colors = useColors()
  return <MaterialCommunityIcons name={name} size={size} color={colors[color]} aria-hidden />
}

export function Screen({ children, onRefresh }: { children: ReactNode; onRefresh?: () => Promise<unknown> }) {
  const colors = useColors()
  // Only for pulling down: running scans also update by themselves, and should not flash a spinner.
  const [refreshing, setRefreshing] = useState(false)
  const refresh = () => {
    setRefreshing(true)
    void onRefresh?.().finally(() => setRefreshing(false))
  }
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh && (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        )
      }
    >
      {children}
    </ScrollView>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="heading">{title}</AppText>
      {children}
    </View>
  )
}

export function Card({ children }: { children: ReactNode }) {
  const colors = useColors()
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{children}</View>
  )
}

export function PressableCard({
  children,
  onPress,
  label,
}: {
  children: ReactNode
  onPress: () => void
  label: string
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? colors.sunken : colors.surface, borderColor: colors.border },
      ]}
    >
      {children}
    </Pressable>
  )
}

export function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
  busy = false,
}: {
  label: string
  onPress: () => void
  secondary?: boolean
  disabled?: boolean
  busy?: boolean
}) {
  const colors = useColors()
  const inactive = disabled || busy
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary
          ? { backgroundColor: colors.surface, borderColor: colors.border }
          : { backgroundColor: colors.accent, borderColor: colors.accent },
        disabled && { backgroundColor: colors.sunken, borderColor: colors.sunken },
        pressed && styles.pressed,
      ]}
    >
      {busy && <ActivityIndicator size="small" color={secondary ? colors.accent : colors.onAccent} />}
      <AppText variant="heading" color={disabled ? 'muted' : secondary ? 'accent' : 'onAccent'}>
        {label}
      </AppText>
    </Pressable>
  )
}

/** A row for checkboxes and radio buttons. */
export function Choice({
  kind,
  label,
  detail,
  selected,
  onPress,
}: {
  kind: 'checkbox' | 'radio'
  label: string
  detail?: string
  selected: boolean
  onPress: () => void
}) {
  const icons: Record<typeof kind, [IconName, IconName]> = {
    checkbox: ['checkbox-blank-outline', 'checkbox-marked'],
    radio: ['radiobox-blank', 'radiobox-marked'],
  }
  return (
    <Pressable
      accessibilityRole={kind}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={styles.choice}
    >
      <Icon name={icons[kind][selected ? 1 : 0]} color={selected ? 'accent' : 'muted'} size={24} />
      <View style={styles.grow}>
        <AppText>{label}</AppText>
        {detail && (
          <AppText variant="small" color="muted">
            {detail}
          </AppText>
        )}
      </View>
    </Pressable>
  )
}

export function Notice({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <Card>
      <AppText variant="heading">{title}</AppText>
      <AppText color="muted">{body}</AppText>
      {children}
    </Card>
  )
}

export function ErrorNotice({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { title, body, canRetry } = describeError(error)
  return (
    <Notice title={title} body={body}>
      {canRetry && onRetry && <Button label="Try again" onPress={onRetry} secondary />}
    </Notice>
  )
}

type QueryLike<T> = { data: T | undefined; error: unknown; refetch: () => unknown }

/** Shows loading, error or content. A failed refresh keeps the old content but says that it is old. */
export function QueryView<T>({ query, children }: { query: QueryLike<T>; children: (data: T) => ReactNode }) {
  const retry = () => void query.refetch()
  if (query.data === undefined) {
    if (query.error) return <ErrorNotice error={query.error} onRetry={retry} />
    return <ActivityIndicator accessibilityLabel="Loading" style={styles.loading} />
  }
  return (
    <>
      {query.error != null && (
        <Notice title="Showing older information" body={describeError(query.error).title}>
          <Button label="Try again" onPress={retry} secondary />
        </Notice>
      )}
      {children(query.data)}
    </>
  )
}

export function Detail({ label, value, code = false }: { label: string; value: string; code?: boolean }) {
  return (
    <View>
      <AppText variant="small" color="muted">
        {label}
      </AppText>
      <AppText variant={code ? 'code' : 'body'} selectable>
        {value}
      </AppText>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { padding: space.l, paddingBottom: space.xl * 2, gap: space.l, width: '100%', maxWidth: 720, alignSelf: 'center' },
  section: { gap: space.s },
  card: { borderWidth: 1, borderRadius: 10, padding: space.l, gap: space.s },
  button: {
    minHeight: 48,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: space.l,
    flexDirection: 'row',
    gap: space.s,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  choice: { flexDirection: 'row', gap: space.m, minHeight: 48, alignItems: 'center' },
  grow: { flex: 1 },
  loading: { marginVertical: space.xl },
})
