import { expect, it } from 'vitest'
import {
  FindingListSchema,
  MetaSchema,
  ReportListSchema,
  ScanDetailSchema,
  SEVERITIES,
  UploadedApkSchema,
  UserSchema,
} from '../src/index.ts'
import * as samples from './samples.ts'

it('sample data follows the API contract', () => {
  MetaSchema.parse(samples.sampleMeta)
  UserSchema.parse(samples.sampleUser)
  UploadedApkSchema.parse(samples.sampleUpload)
  FindingListSchema.parse({ items: samples.sampleFindings })
  ReportListSchema.parse({ items: samples.sampleReports })
  for (const scan of samples.sampleScans) ScanDetailSchema.parse(scan)
})

it('sample counts match the sample findings', () => {
  for (const severity of SEVERITIES) {
    expect(samples.sampleFindings.filter((finding) => finding.severity === severity)).toHaveLength(
      samples.partialScan.severityCounts![severity],
    )
  }
})
