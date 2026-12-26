import type { Report } from '@apk-analyzer/shared'
import { useMutation } from '@tanstack/react-query'
import { useReports } from '../api/queries'
import { useApi } from '../auth/AuthProvider'
import { AppText, Button, Card, Notice, QueryView, Screen } from '../components/ui'
import { formatBytes, formatDate } from '../lib/format'
import { openReport } from '../lib/open-report'

const FORMAT_TEXT = {
  pdf: { title: 'PDF report', body: 'For reading and sharing with people.' },
  json: { title: 'JSON report', body: 'For importing into other tools.' },
}

function ReportCard({ report, scanId }: { report: Report; scanId: string }) {
  const api = useApi()
  const download = useMutation({ 
    mutationFn: () =>
      api.report(report.id, (url, headers) => openReport(url, headers, scanId, report.format)),
  })
  const { title, body } = FORMAT_TEXT[report.format]
  return (
    <Card>
      <AppText variant="heading">{title}</AppText>
      <AppText color="muted">{body}</AppText>
      <AppText variant="small" color="muted">
        {formatBytes(report.sizeBytes)}, created {formatDate(report.createdAt)}
      </AppText>
      {download.isError && (
        <AppText color="danger" accessibilityLiveRegion="polite">
          The report could not be downloaded. Check your connection, then try again.
        </AppText>
      )}
      <Button
        label={`Download ${report.format.toUpperCase()}`}
        onPress={() => download.mutate()}
        busy={download.isPending}
      />
    </Card>
  )
}

export function ReportsScreen({ scanId }: { scanId: string }) {
  const query = useReports(scanId)
  return (
    <Screen onRefresh={() => query.refetch()}>
      <AppText color="muted">
        Reports list the app’s weaknesses. Share them only with people who need them.
      </AppText>
      <QueryView query={query}>
        {({ items }) =>
          items.length ? (
            items.map((report) => <ReportCard key={report.id} report={report} scanId={scanId} />)
          ) : (
            <Notice title="No reports yet" body="Reports are created after the analysis finishes." />
          )
        }
      </QueryView>
    </Screen>
  )
}
