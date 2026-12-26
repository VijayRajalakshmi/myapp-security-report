import type { ScanStatus, Severity, StageStatus } from '@apk-analyzer/shared'

export const lightColors = {
  background: '#f3f5f7',
  surface: '#ffffff',
  sunken: '#e9edf1',
  border: '#d5dce3',
  text: '#16202b',
  muted: '#55636f',
  accent: '#0b6470',
  onAccent: '#ffffff',
  danger: '#b3261e',
  success: '#1d6b3a',
  warning: '#8a5300',
  critical: '#a3123a',
  high: '#b8430c',
  medium: '#8a5f00',
  low: '#2b6496',
  info: '#5a6673',
}
export type Colors = typeof lightColors

export const darkColors: Colors = {
  background: '#10161c',
  surface: '#1a222a',
  sunken: '#27313b',
  border: '#34404b',
  text: '#e8edf2',
  muted: '#a3b0bc',
  accent: '#63c5d1',
  onAccent: '#06262b',
  danger: '#ff9a90',
  success: '#7fd19b',
  warning: '#f0b75e',
  critical: '#ff8fab',
  high: '#ffa273',
  medium: '#e9c053',
  low: '#8cbff0',
  info: '#aab6c2',
}

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
}

type StatusLook = { label: string; color: keyof Colors; icon: IconName }
export type IconName =
  | 'clock-outline'
  | 'progress-clock'
  | 'check-circle-outline'
  | 'alert-circle-outline'
  | 'close-circle-outline'
  | 'minus-circle-outline'
  | 'circle-outline'
  | 'chevron-right'
  | 'file-upload-outline'
  | 'checkbox-marked'
  | 'checkbox-blank-outline'
  | 'radiobox-marked'
  | 'radiobox-blank'

export const SCAN_STATUS: Record<ScanStatus, StatusLook> = {
  queued: { label: 'Queued', color: 'muted', icon: 'clock-outline' },
  running: { label: 'Running', color: 'accent', icon: 'progress-clock' },
  completed: { label: 'Finished', color: 'success', icon: 'check-circle-outline' },
  partial: { label: 'Partly finished', color: 'warning', icon: 'alert-circle-outline' },
  failed: { label: 'Failed', color: 'danger', icon: 'close-circle-outline' },
  cancelled: { label: 'Cancelled', color: 'muted', icon: 'minus-circle-outline' },
}

export const STAGE_STATUS: Record<StageStatus, StatusLook> = {
  pending: { label: 'Waiting', color: 'muted', icon: 'circle-outline' },
  running: { label: 'Running', color: 'accent', icon: 'progress-clock' },
  succeeded: { label: 'Done', color: 'success', icon: 'check-circle-outline' },
  failed: { label: 'Failed', color: 'danger', icon: 'close-circle-outline' },
  skipped: { label: 'Skipped', color: 'muted', icon: 'minus-circle-outline' },
  not_implemented: { label: 'Not built yet', color: 'muted', icon: 'minus-circle-outline' },
}
