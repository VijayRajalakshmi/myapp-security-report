import { StyleSheet, View } from 'react-native'
import { ApiError } from '../api/client'
import { useFindings } from '../api/queries'
import { AppText, Card, Detail, ErrorNotice, QueryView, Screen, Section } from '../components/ui'
import { CATEGORY_LABEL, STAGE_LABEL } from '../lib/format'
import { useColors } from '../settings/SettingsProvider'
import { SEVERITY_LABEL, space } from '../theme'

const CONFIDENCE_TEXT = {
  high: 'High: the evidence shows it directly',
  medium: 'Medium: likely, but worth checking',
  low: 'Low: may be a false alarm, check it by hand',
}

export function FindingScreen({ scanId, findingId }: { scanId: string; findingId: string }) {
  const colors = useColors()
  return (
    <Screen>
      <QueryView query={useFindings(scanId)}>
        {({ items }) => {
          const finding = items.find((item) => item.id === findingId)
          if (!finding) return <ErrorNotice error={new ApiError('not_found')} />
          return (
            <>
              <View style={styles.header}>
                <AppText variant="heading" color={finding.severity}>
                  {SEVERITY_LABEL[finding.severity]}
                </AppText>
                <AppText variant="title">{finding.title}</AppText>
              </View>
              <AppText>{finding.description}</AppText>

              <Section title="Evidence">
                {finding.evidence.map((evidence, index) => (
                  <Card key={index}>
                    <AppText variant="small" color="muted" selectable>
                      {evidence.location}
                    </AppText>
                    {evidence.excerpt && (
                      <View style={[styles.excerpt, { backgroundColor: colors.sunken }]}>
                        <AppText variant="code" selectable>
                          {evidence.excerpt}
                        </AppText>
                      </View>
                    )}
                    {evidence.redacted && (
                      <AppText variant="small" color="muted">
                        Sensitive values are masked.
                      </AppText>
                    )}
                  </Card>
                ))}
              </Section>

              <Section title="How to fix it">
                <AppText>{finding.remediation}</AppText>
              </Section>

              <Section title="Limits of this finding">
                {finding.limitations.map((limitation) => (
                  <AppText key={limitation} color="muted">
                    {limitation}
                  </AppText>
                ))}
              </Section>

              <Section title="Details">
                <Card>
                  <Detail label="Confidence" value={CONFIDENCE_TEXT[finding.confidence]} />
                  <Detail label="Category" value={CATEGORY_LABEL[finding.category]} />
                  {finding.cwe && <Detail label="Weakness type" value={finding.cwe} />}
                  <Detail
                    label="Found by"
                    value={`${finding.source.tool} ${finding.source.version}, ${STAGE_LABEL[finding.stage].toLowerCase()}`}
                  />
                  <Detail label="Rule" value={finding.source.ruleId} code />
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
  excerpt: { padding: space.m, borderRadius: 6 },
})
