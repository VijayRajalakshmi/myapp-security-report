import type { ScanDetail } from '@apk-analyzer/shared'
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { useScan } from '../api/queries'
import { byStage, SeverityBar, severitySummary, StatusLine } from '../components/scan'
import { AppText, Button, Card, Detail, Icon, Notice, QueryView, Screen, Section } from '../components/ui'
import { formatBytes, formatDate, STAGE_LABEL } from '../lib/format'
import { SCAN_STATUS, space, STAGE_STATUS } from '../theme'

function Results({ scan }: { scan: ScanDetail }) {
  const router = useRouter()
  const params = { id: scan.id }
  if (!scan.severityCounts) {
    return (
      <Card>
        <AppText color="muted">
          {scan.status === 'queued' || scan.status === 'running'
            ? 'Results appear when an analysis stage finishes.'
            : 'No analysis stage finished, so there are no results. This says nothing about the app’s security.'}
        </AppText>
      </Card>
    )
  }
  return (
    <Card>
      <SeverityBar counts={scan.severityCounts} />
      <AppText>{severitySummary(scan.severityCounts)}</AppText>
      <Button
        label="View findings"
        onPress={() => router.push({ pathname: '/scans/[id]/findings', params })}
      />
      <Button
        label="Reports"
        onPress={() => router.push({ pathname: '/scans/[id]/reports', params })}
        secondary
      />
    </Card>
  )
}

export function ScanScreen({ id }: { id: string }) {
  const query = useScan(id)
  return (
    <Screen onRefresh={() => query.refetch()}>
      <QueryView query={query}>
        {(scan) => {
          const stages = byStage(scan.stages)
          const limitations = [...new Set(stages.flatMap((stage) => stage.limitations))]
          return (
            <>
              <View style={styles.header}>
                <AppText variant="title">{scan.packageName ?? scan.filename}</AppText>
                <StatusLine look={SCAN_STATUS[scan.status]} />
              </View>
              {scan.failureReason && <Notice title="Why it stopped" body={scan.failureReason} />}

              <Section title="Results">
                <Results scan={scan} />
              </Section>

              <Section title="Progress">
                <Card>
                  {stages.map((stage) => {
                    const look = STAGE_STATUS[stage.status]
                    return (
                      <View key={stage.stage} style={styles.stage}>
                        <Icon name={look.icon} color={look.color} size={22} />
                        <View style={styles.grow}>
                          <AppText>{STAGE_LABEL[stage.stage]}</AppText>
                          <AppText variant="small" color={look.color}>
                            {look.label}
                          </AppText>
                          {stage.reason && (
                            <AppText variant="small" color="muted">
                              {stage.reason}
                            </AppText>
                          )}
                        </View>
                      </View>
                    )
                  })}
                </Card>
              </Section>

              <Section title="File">
                <Card>
                  <Detail label="File name" value={scan.filename} />
                  {scan.versionName && <Detail label="Version" value={scan.versionName} />}
                  <Detail label="Size" value={formatBytes(scan.sizeBytes)} />
                  <Detail label="SHA-256" value={scan.sha256} code />
                  <Detail
                    label="Permission to test"
                    value={scan.authorizationBasis === 'owner' ? 'Owner of the app' : 'Written permission'}
                  />
                  <Detail label="Submitted" value={formatDate(scan.createdAt)} />
                </Card>
              </Section>

              <Section title="Limits of this scan">
                <Card>
                  <AppText color="muted">
                    Automated analysis can’t prove an app is safe and won’t find every vulnerability.
                  </AppText>
                  {limitations.map((limitation) => (
                    <AppText key={limitation} color="muted">
                      {limitation}
                    </AppText>
                  ))}
                </Card>
              </Section>
            </>
          )
        }}
      </QueryView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: { gap: space.xs },
  stage: { flexDirection: 'row', gap: space.m, paddingVertical: space.xs },
  grow: { flex: 1 },
})
