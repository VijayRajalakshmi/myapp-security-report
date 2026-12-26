import { isTerminal } from '@apk-analyzer/shared'
import { useRouter } from 'expo-router'
import { useScans } from '../api/queries'
import { useUser } from '../auth/AuthProvider'
import { ScanCard } from '../components/scan'
import { AppText, Button, Card, QueryView, Screen, Section } from '../components/ui'

const RECENT = 5

export function DashboardScreen() {
  const router = useRouter()
  const scans = useScans()
  const canUpload = useUser()?.role !== 'viewer'

  return (
    <Screen onRefresh={() => scans.refetch()}>
      {canUpload && (
        <Card>
          <AppText variant="title">Check an Android app</AppText>
          <AppText color="muted">
            Upload an APK you own or have written permission to test. You’ll get findings with evidence and fixes.
          </AppText>
          <Button label="Upload an APK" onPress={() => router.navigate('/upload')} />
        </Card>
      )}

      <QueryView query={scans}>
        {({ pages }) => {
          const items = pages.flatMap((page) => page.items)
          const active = items.filter((scan) => !isTerminal(scan.status))
          const finished = items.filter((scan) => isTerminal(scan.status))
          if (!items.length) return <AppText color="muted">No scans yet.</AppText>
          return (
            <>
              {active.length > 0 && (
                <Section title="In progress">
                  {active.map((scan) => (
                    <ScanCard key={scan.id} scan={scan} />
                  ))}
                </Section>
              )}
              {finished.length > 0 && (
                <Section title="Recent results">
                  {finished.slice(0, RECENT).map((scan) => (
                    <ScanCard key={scan.id} scan={scan} />
                  ))}
                  <Button label="See all scans" onPress={() => router.navigate('/scans')} secondary />
                </Section>
              )}
            </>
          )
        }}
      </QueryView>
    </Screen>
  )
}
