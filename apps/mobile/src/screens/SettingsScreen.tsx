import { StyleSheet, View } from 'react-native'
import { useMeta } from '../api/queries'
import { ServerAddress } from '../components/ServerAddress'
import { AppText, Card, Choice, QueryView, Screen, Section } from '../components/ui'
import { APPEARANCES, useSettings } from '../settings/SettingsProvider'

const APPEARANCE_LABEL = { system: 'Same as phone', light: 'Light', dark: 'Dark' }

export function SettingsScreen() {
  const { appearance, update } = useSettings()
  const meta = useMeta()

  return (
    <Screen>
      <Section title="Server">
        <ServerAddress hint="Changing the address signs you out." />
      </Section>

      <Section title="Appearance">
        <Card>
          {APPEARANCES.map((option) => (
            <Choice
              key={option}
              kind="radio"
              label={APPEARANCE_LABEL[option]}
              selected={appearance === option}
              onPress={() => void update({ appearance: option })}
            />
          ))}
        </Card>
      </Section>

      <Section title="What this server supports">
        <QueryView query={meta}>
          {({ version, features }) => (
            <Card>
              {features.map((feature) => (
                <View key={feature.id} style={styles.row}>
                  <AppText style={styles.grow}>{feature.name}</AppText>
                  <AppText variant="small" color={feature.status === 'available' ? 'success' : 'muted'}>
                    {feature.status === 'available' ? 'Available' : `Planned, Phase ${feature.phase}`}
                  </AppText>
                </View>
              ))}
              <AppText variant="small" color="muted">
                Server version {version}
              </AppText>
            </Card>
          )}
        </QueryView>
      </Section>
    </Screen>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  grow: { flex: 1 },
})
