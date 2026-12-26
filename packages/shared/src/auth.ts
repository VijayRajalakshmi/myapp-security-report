import { z } from 'zod'
import { UserRoleSchema } from './scan.ts'

const Email = z.string().trim().toLowerCase().max(320).pipe(z.email())

export const UserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string(),
  role: UserRoleSchema,
  /** True after an administrator set a temporary password. Nothing else works until it is changed. */
  mustChangePassword: z.boolean(),
  disabled: z.boolean(),
  createdAt: z.iso.datetime(),
})
export type User = z.infer<typeof UserSchema>

export const MIN_PASSWORD_LENGTH = 12
const NewPassword = z.string().min(MIN_PASSWORD_LENGTH).max(128)

export const LoginSchema = z.strictObject({ email: Email, password: z.string().min(1).max(128) })
/** The one-time code inside the QR code from `npm run connect`. */
export const ConnectSchema = z.strictObject({ code: z.string().min(20).max(64) })
export const RefreshSchema = z.strictObject({ refreshToken: z.string().min(1).max(200) })
export const ChangePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: NewPassword,
})

/** Answer to login, refresh and password change. */
export const SessionSchema = z.object({
  accessToken: z.string(),
  accessExpiresInSeconds: z.number().int().positive(),
  refreshToken: z.string(),
  user: UserSchema,
})
export type Session = z.infer<typeof SessionSchema>

export const CreateUserSchema = z.strictObject({
  email: Email,
  displayName: z.string().trim().min(1).max(200),
  role: UserRoleSchema,
})
export const UpdateUserSchema = z
  .strictObject({ role: UserRoleSchema, disabled: z.boolean() })
  .partial()
  .refine((change) => Object.keys(change).length > 0, 'Nothing to change')

export const AuditEntrySchema = z.object({
  id: z.string(),
  occurredAt: z.iso.datetime(),
  actorId: z.uuid().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.uuid().nullable(),
  requestId: z.string().nullable(),
  ipAddress: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
})
export const AuditPageSchema = z.object({ items: z.array(AuditEntrySchema), nextCursor: z.string().nullable() })
