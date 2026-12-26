import { Directory, File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

const MIME = { pdf: 'application/pdf', json: 'application/json' }

/**
 * Downloads a report and opens the system share sheet, where the user picks an app or a place to save it.
 * Reports describe weaknesses, so older copies in the app cache are deleted first.
 */
export async function openReport(
  url: string,
  headers: Record<string, string>,
  scanId: string,
  format: 'pdf' | 'json',
): Promise<void> {
  const folder = new Directory(Paths.cache, 'reports')
  if (folder.exists) folder.delete()
  folder.create()
  const target = new File(folder, `apk-report-${scanId.slice(0, 8)}.${format}`)
  const file = await File.downloadFileAsync(url, target, { headers })
  await Sharing.shareAsync(file.uri, { mimeType: MIME[format], dialogTitle: 'Save or share report' })
}
