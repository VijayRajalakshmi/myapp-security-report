import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { Tabs } from 'expo-router/js-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '../../settings/SettingsProvider'

const TAB_BAR_HEIGHT = 60
const TABS = [
  { name: 'index', title: 'Dashboard', icon: 'view-dashboard-outline' },
  { name: 'scans', title: 'Scans', icon: 'history' },
  { name: 'upload', title: 'Upload', icon: 'file-upload-outline' },
  { name: 'settings', title: 'Settings', icon: 'cog-outline' },
  { name: 'profile', title: 'Profile', icon: 'account-outline' },
] as const

export default function TabsLayout() {
  const colors = useColors()
  const { bottom } = useSafeAreaInsets()
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          // The default height cuts off the labels.
          height: TAB_BAR_HEIGHT + bottom,
        },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 11, lineHeight: 16 },
      }}
    >
      {TABS.map(({ name, title, icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            // Otherwise screen readers also read the icon's character.
            tabBarAccessibilityLabel: title,
            tabBarIcon: ({ focused, size }: { focused: boolean; size: number }) => (
              <MaterialCommunityIcons name={icon} color={focused ? colors.accent : colors.muted} size={size} />
            ),
          }}
        />
      ))}
    </Tabs>
  )
}
