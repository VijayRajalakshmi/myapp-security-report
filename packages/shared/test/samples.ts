/**
 * INVENTED DATA for automated tests and the screen preview (scripts/sample-server.ts). None of it comes from a real
 * scan. App and API source code must never import this file.
 */
import {
  FEATURES,
  type Meta,
  type Report,
  type ScanDetail,
  type ScanStageState,
  type Session,
  type StoredFinding,
  type UploadedApk,
  type User,
} from '../src/index.ts'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const time = (minute: number) => `2026-01-15T10:${String(minute).padStart(2, '0')}:00.000Z`
const hash = 'ab'.repeat(32)

export const sampleMeta: Meta = {
  version: 'SAMPLE',
  features: FEATURES.map((feature) => ({ ...feature, status: 'available' })),
}

export const sampleUser: User = {
  id: id(1),
  email: 'sample.user@example.test',
  displayName: 'Sample User',
  role: 'analyst',
  mustChangePassword: false,
  disabled: false,
  createdAt: time(0),
}

const stage = (
  name: ScanStageState['stage'],
  status: ScanStageState['status'],
  extra: Partial<ScanStageState> = {},
): ScanStageState => ({
  stage: name,
  status,
  reason: null,
  limitations: [],
  startedAt: null,
  finishedAt: null,
  ...extra,
})

const scan = (n: number, extra: Partial<ScanDetail>): ScanDetail => ({
  id: id(n),
  filename: `sample-${n}.apk`,
  packageName: `com.example.sample${n}`,
  versionName: '1.0.0',
  status: 'completed',
  createdAt: time(n),
  finishedAt: time(n + 5),
  severityCounts: null,
  sha256: hash,
  sizeBytes: 24_500_000,
  authorizationBasis: 'owner',
  failureReason: null,
  stages: [],
  ...extra,
})

export const runningScan = scan(14, {
  status: 'running',
  finishedAt: null,
  stages: [stage('intake', 'succeeded'), stage('static', 'running'), stage('dynamic', 'pending'), stage('report', 'pending')],
})
export const partialScan = scan(13, {
  status: 'partial',
  severityCounts: { critical: 1, high: 1, medium: 2, low: 1, info: 0 },
  stages: [
    // Out of order on purpose: the app must sort them.
    stage('report', 'succeeded'),
    stage('dynamic', 'failed', { reason: 'The app needs an ARM device and did not start in the emulator.' }),
    stage('static', 'succeeded', { limitations: ['Native libraries were not decompiled.'] }),
    stage('intake', 'succeeded'),
  ],
})
export const cleanScan = scan(12, {
  severityCounts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
  stages: [stage('intake', 'succeeded'), stage('static', 'succeeded'), stage('dynamic', 'skipped', { reason: 'Not requested.' }), stage('report', 'succeeded')],
})
export const failedScan = scan(11, {
  packageName: null,
  status: 'failed',
  failureReason: 'The file is not a valid APK.',
  stages: [stage('intake', 'failed', { reason: 'No Android manifest was found.' }), stage('static', 'skipped', { reason: 'The file check failed.' })],
})
export const sampleScans = [runningScan, partialScan, cleanScan, failedScan]

const finding = (n: number, extra: Partial<StoredFinding>): StoredFinding => ({
  id: id(n),
  stage: 'static',
  category: 'insecure_configuration',
  severity: 'medium',
  confidence: 'high',
  title: 'Sample finding',
  description: 'Invented text used to check how this screen looks.',
  evidence: [{ kind: 'manifest', location: 'AndroidManifest.xml', redacted: false }],
  remediation: 'Invented fix text.',
  limitations: ['Invented limitation text.'],
  source: { tool: 'sample-tool', version: '0', ruleId: 'sample.rule' },
  ...extra,
})

/** Matches partialScan.severityCounts. */
export const sampleFindings: StoredFinding[] = [
  finding(101, {
    severity: 'critical',
    category: 'embedded_secret',
    title: 'Private key stored in the app',
    description: 'A private key is included in the APK. Anyone who downloads the app can extract it.',
    evidence: [
      { kind: 'file', location: 'assets/sample.pem, line 1', excerpt: '-----BEGIN PRIVATE KEY-----\n[masked]', redacted: true },
    ],
    remediation: 'Revoke this key, move the operation that needs it to your server, and remove the file from the app.',
    limitations: ['The scan does not check whether the key is still in use.'],
    cwe: 'CWE-321',
  }),
  finding(102, {
    severity: 'high',
    category: 'exported_component',
    title: 'Activity can be opened by any app',
    evidence: [
      {
        kind: 'manifest',
        location: 'AndroidManifest.xml, line 42',
        excerpt: '<activity android:name=".AdminActivity" android:exported="true" />',
        redacted: false,
      },
    ],
  }),
  finding(103, { category: 'cleartext_traffic', title: 'Unencrypted traffic is allowed' }),
  finding(104, { category: 'weak_cryptography', confidence: 'low', title: 'MD5 is used' }),
  finding(105, { severity: 'low', title: 'Backups are allowed' }),
]

export const sampleSession: Session = {
  accessToken: 'sample-access-token',
  accessExpiresInSeconds: 900,
  refreshToken: 'sample-refresh-token',
  user: sampleUser,
}

export const sampleReports: Report[] = [
  { id: id(201), format: 'pdf', sizeBytes: 412_000, sha256: hash, createdAt: time(20) },
  { id: id(202), format: 'json', sizeBytes: 38_000, sha256: hash, createdAt: time(20) },
]

export const sampleUpload: UploadedApk = {
  id: id(301),
  authorizationId: id(302),
  filename: 'sample.apk',
  sizeBytes: 1000,
  sha256: hash,
}
