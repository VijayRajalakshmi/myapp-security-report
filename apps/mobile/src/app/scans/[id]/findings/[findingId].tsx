import { useLocalSearchParams } from 'expo-router'
import { FindingScreen } from '../../../../screens/FindingScreen'

export default function FindingRoute() {
  const { id, findingId } = useLocalSearchParams<{ id: string; findingId: string }>()
  return <FindingScreen scanId={id} findingId={findingId} />
}
