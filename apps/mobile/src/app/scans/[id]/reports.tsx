import { useLocalSearchParams } from 'expo-router'
import { ReportsScreen } from '../../../screens/ReportsScreen'

export default function ReportsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ReportsScreen scanId={id} />
}
