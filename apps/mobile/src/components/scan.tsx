import { SCAN_STAGES, type ScanSummary, SEVERITIES, type SeverityCounts } from '@apk-analyzer/shared'
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { formatDate } from '../lib/format'
import { useColors } from '../settings/SettingsProvider'
import { SCAN_STATUS, SEVERITY_LABEL, space } from '../theme'
import { AppText, Icon, PressableCard } from './ui'

export function StatusLine({ look }: { look: (typeof SCAN_STATUS)[keyof typeof SCAN_STATUS] }) {
  return (
    <View style={styles.line}>
      <Icon name={look.icon} color={look.color} size={18} />
      <AppText variant="small" color={look.color}>
        {look.label}
      </AppText>
    </View>
  )
}

export function severitySummary(counts: SeverityCounts): string {
  const parts = SEVERITIES.filter((severity) => counts[severity] > 0).map(
    (severity) => `${counts[severity]} ${SEVERITY_LABEL[severity].toLowerCase()}`,
  )
  return parts.length ? parts.join(', ') : 'No findings reported'
}

/** Proportional bar. The text beside it carries the same information, so it is hidden from screen readers. */
export function SeverityBar({ counts }: { counts: SeverityCounts }) {
  const colors = useColors()
  const present = SEVERITIES.filter((severity) => counts[severity] > 0)
  if (!present.length) return null
  return (
    <View style={styles.bar} aria-hidden>
      {present.map((severity) => (
        <View key={severity} style={{ flex: counts[severity], backgroundColor: colors[severity] }} />
      ))}
    </View>
  )
}

export function ScanCard({ scan }: { scan: ScanSummary }) {
  const router = useRouter()
  const name = scan.packageName ?? scan.filename
  const look = SCAN_STATUS[scan.status]
  return (
    <PressableCard
      label={`${name}, ${look.label}${scan.severityCounts ? `, ${severitySummary(scan.severityCounts)}` : ''}`}
      onPress={() => router.push({ pathname: '/scans/[id]', params: { id: scan.id } })}
    >
      <AppText variant="heading" numberOfLines={1}>
        {name}
      </AppText>
      <View style={styles.spread}>
        <StatusLine look={look} />
        <AppText variant="small" color="muted">
          {formatDate(scan.createdAt)}
        </AppText>
      </View>
      {scan.severityCounts && (
        <>
          <SeverityBar counts={scan.severityCounts} />
          <AppText variant="small" color="muted">
            {severitySummary(scan.severityCounts)}
          </AppText>
        </>
      )}
    </PressableCard>
  )
}

export function byStage<T extends { stage: (typeof SCAN_STAGES)[number] }>(stages: T[]): T[] {
  return [...stages].sort((a, b) => SCAN_STAGES.indexOf(a.stage) - SCAN_STAGES.indexOf(b.stage))
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  spread: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.s },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
})
