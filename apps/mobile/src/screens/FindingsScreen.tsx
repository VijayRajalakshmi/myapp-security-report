import { SEVERITIES, type Severity, type StoredFinding } from '@apk-analyzer/shared'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useFindings } from '../api/queries'
import { AppText, Notice, PressableCard, QueryView, Screen, Section } from '../components/ui'
import { CATEGORY_LABEL } from '../lib/format'
import { useColors } from '../settings/SettingsProvider'
import { SEVERITY_LABEL, space } from '../theme'

/** One row per severity: count, bar, and a tap to filter the list below. */
function Breakdown({
  findings,
  selected,
  onSelect,
}: {
  findings: StoredFinding[]
  selected: Severity | null
  onSelect: (severity: Severity | null) => void
}) {
  const colors = useColors()
  const counts = SEVERITIES.map((severity) => ({
    severity,
    count: findings.filter((finding) => finding.severity === severity).length,
  }))
  const largest = Math.max(...counts.map(({ count }) => count))

  return (
    <View style={[styles.breakdown, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {counts.map(({ severity, count }) => {
        const isSelected = selected === severity
        return (
          <Pressable
            key={severity}
            accessibilityRole="button"
            accessibilityLabel={`${SEVERITY_LABEL[severity]}, ${count}`}
            accessibilityHint={isSelected ? 'Shows all severities' : 'Shows only this severity'}
            accessibilityState={{ selected: isSelected, disabled: count === 0 }}
            disabled={count === 0}
            onPress={() => onSelect(isSelected ? null : severity)}
            style={[styles.row, isSelected && { backgroundColor: colors.sunken }]}
          >
            <AppText style={styles.label}>{SEVERITY_LABEL[severity]}</AppText>
            <View style={styles.track}>
              <View
                style={[styles.fill, { width: `${(count / largest) * 100}%`, backgroundColor: colors[severity] }]}
              />
            </View>
            <AppText variant="heading" color={count ? 'text' : 'muted'} style={styles.count}>
              {count}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

export function FindingsScreen({ scanId }: { scanId: string }) {
  const router = useRouter()
  const query = useFindings(scanId)
  const [selected, setSelected] = useState<Severity | null>(null)

  return (
    <Screen onRefresh={() => query.refetch()}>
      <QueryView query={query}>
        {({ items }) => {
          if (!items.length) {
            return (
              <Notice
                title="No findings reported"
                body="The stages that finished reported nothing. This does not mean the app is safe. Check which stages ran on the scan page."
              />
            )
          }
          return (
            <>
              <Breakdown findings={items} selected={selected} onSelect={setSelected} />
              {SEVERITIES.filter((severity) => !selected || severity === selected).map((severity) => {
                const group = items.filter((finding) => finding.severity === severity)
                if (!group.length) return null
                return (
                  <Section key={severity} title={SEVERITY_LABEL[severity]}>
                    {group.map((finding) => (
                      <PressableCard
                        key={finding.id}
                        label={`${finding.title}, ${SEVERITY_LABEL[severity]}, ${CATEGORY_LABEL[finding.category]}`}
                        onPress={() =>
                          router.push({
                            pathname: '/scans/[id]/findings/[findingId]',
                            params: { id: scanId, findingId: finding.id },
                          })
                        }
                      >
                        <AppText variant="heading">{finding.title}</AppText>
                        <AppText variant="small" color="muted">
                          {CATEGORY_LABEL[finding.category]}, {finding.confidence} confidence
                        </AppText>
                      </PressableCard>
                    ))}
                  </Section>
                )
              })}
            </>
          )
        }}
      </QueryView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  breakdown: { borderWidth: 1, borderRadius: 10, padding: space.s },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 48,
    paddingHorizontal: space.s,
    borderRadius: 6,
  },
  label: { width: 72 },
  track: { flex: 1, height: 10 },
  fill: { height: 10, borderRadius: 3 },
  count: { minWidth: 28, textAlign: 'right', fontVariant: ['tabular-nums'] },
})
