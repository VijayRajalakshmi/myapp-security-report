import { z } from 'zod'

export const FeatureSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['available', 'not_implemented']),
  phase: z.number().int().min(1).max(7),
})
export type Feature = z.infer<typeof FeatureSchema>

export const MetaSchema = z.object({ version: z.string(), features: z.array(FeatureSchema) })
export type Meta = z.infer<typeof MetaSchema>

/** The honest list of what works. Change a status only in the commit that ships the feature. */
export const FEATURES: readonly Feature[] = [
  { id: 'service_health', name: 'Service health', status: 'available', phase: 1 },
  { id: 'mobile_screens', name: 'Mobile screens', status: 'available', phase: 2 },
  { id: 'accounts', name: 'Sign-in and roles', status: 'available', phase: 3 },
  { id: 'apk_upload', name: 'APK upload', status: 'available', phase: 3 },
  { id: 'static_analysis', name: 'Static analysis', status: 'not_implemented', phase: 4 },
  { id: 'dynamic_analysis', name: 'Dynamic analysis', status: 'not_implemented', phase: 5 },
  { id: 'reports', name: 'PDF and JSON reports', status: 'not_implemented', phase: 6 },
]
