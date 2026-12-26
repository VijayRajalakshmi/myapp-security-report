import { useLocalSearchParams } from 'expo-router'
import { FindingsScreen } from '../../../../screens/FindingsScreen'

export default function FindingsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <FindingsScreen scanId={id} />
}
