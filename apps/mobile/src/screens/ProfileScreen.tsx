import type { UserRole } from '@apk-analyzer/shared'
import { useRouter } from 'expo-router'
import { useAuth, useUser } from '../auth/AuthProvider'
import { AppText, Button, Card, Detail, Screen, Section } from '../components/ui'
import { formatDate } from '../lib/format'

const ROLE_TEXT: Record<UserRole, { name: string; can: string }> = {
  admin: { name: 'Administrator', can: 'Manage people, see all scans and read the audit log.' },
  analyst: { name: 'Analyst', can: 'Upload APKs, run scans and see your own results.' },
  viewer: { name: 'Viewer', can: 'Read all scans and reports, without starting new ones.' },
}

export function ProfileScreen() {
  const user = useUser()
  const { signOut } = useAuth()
  const router = useRouter()
  if (!user) return null
  return (
    <Screen>
      <AppText variant="title">{user.displayName}</AppText>
      <Card>
        <Detail label="Email" value={user.email} />
        <Detail label="Member since" value={formatDate(user.createdAt)} />
      </Card>
      <Section title="Your role">
        <Card>
          <AppText variant="heading">{ROLE_TEXT[user.role].name}</AppText>
          <AppText color="muted">{ROLE_TEXT[user.role].can}</AppText>
        </Card>
      </Section>
      <Button label="Change password" onPress={() => router.push('/change-password')} secondary />
      <Button label="Sign out" onPress={() => void signOut()} secondary />
    </Screen>
  )
}
