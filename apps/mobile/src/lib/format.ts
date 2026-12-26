import type { FindingCategory, ScanStage } from '@apk-analyzer/shared'

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export const CATEGORY_LABEL: Record<FindingCategory, string> = {
  permissions: 'Permissions',
  exported_component: 'Exported components',
  cleartext_traffic: 'Unencrypted traffic',
  insecure_configuration: 'Configuration',
  embedded_secret: 'Embedded secrets',
  weak_cryptography: 'Weak cryptography',
  vulnerable_dependency: 'Vulnerable libraries',
  runtime_behavior: 'Runtime behavior',
  network_behavior: 'Network behavior',
}

export const STAGE_LABEL: Record<ScanStage, string> = {
  intake: 'File check',
  static: 'Static analysis',
  dynamic: 'Dynamic analysis',
  report: 'Reports',
}
