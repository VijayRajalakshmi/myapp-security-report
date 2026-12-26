import { useLocalSearchParams } from 'expo-router'
import { ScanScreen } from '../../../screens/ScanScreen'

export default function ScanRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <ScanScreen id={id} />
}
