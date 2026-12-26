import { z } from 'zod'

export const SCAN_STATUSES = ['queued', 'running', 'completed', 'partial', 'failed', 'cancelled'] as const
export const ScanStatusSchema = z.enum(SCAN_STATUSES)
export type ScanStatus = z.infer<typeof ScanStatusSchema>

export const SCAN_STAGES = ['intake', 'static', 'dynamic', 'report'] as const
export const ScanStageSchema = z.enum(SCAN_STAGES)
export type ScanStage = z.infer<typeof ScanStageSchema>

export const STAGE_STATUSES = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'not_implemented',
] as const
export const StageStatusSchema = z.enum(STAGE_STATUSES)
export type StageStatus = z.infer<typeof StageStatusSchema>

export const USER_ROLES = ['admin', 'analyst', 'viewer'] as const
export const UserRoleSchema = z.enum(USER_ROLES)
export type UserRole = z.infer<typeof UserRoleSchema>

export const AUTHORIZATION_BASES = ['owner', 'written_authorization'] as const
export const AuthorizationBasisSchema = z.enum(AUTHORIZATION_BASES)
export type AuthorizationBasis = z.infer<typeof AuthorizationBasisSchema>

/** Terminal states have no exits: running a scan again creates a new scan. */
const TRANSITIONS: Record<ScanStatus, readonly ScanStatus[]> = {
  queued: ['running', 'failed', 'cancelled'],
  running: ['completed', 'partial', 'failed', 'cancelled'],
  completed: [],
  partial: [],
  failed: [],
  cancelled: [],
}

export function canTransition(from: ScanStatus, to: ScanStatus): boolean {
  return TRANSITIONS[from].includes(to)
}

export function isTerminal(status: ScanStatus): boolean {
  return TRANSITIONS[status].length === 0
}
