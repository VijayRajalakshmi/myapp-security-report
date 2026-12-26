import { useScans } from '../api/queries'
import { ScanCard } from '../components/scan'
import { Button, Notice, QueryView, Screen } from '../components/ui'

export function ScansScreen() {
  const scans = useScans()
  return (
    <Screen onRefresh={() => scans.refetch()}>
      <QueryView query={scans}>
        {({ pages }) => {
          const items = pages.flatMap((page) => page.items)
          if (!items.length) return <Notice title="No scans yet" body="Upload an APK to start your first scan." />
          return items.map((scan) => <ScanCard key={scan.id} scan={scan} />)
        }}
      </QueryView>
      {scans.hasNextPage && (
        <Button
          label="Show older scans"
          onPress={() => void scans.fetchNextPage()}
          busy={scans.isFetchingNextPage}
          secondary
        />
      )}
    </Screen>
  )
}
