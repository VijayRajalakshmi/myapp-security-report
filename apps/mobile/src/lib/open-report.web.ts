import { Linking } from 'react-native'

/** The browser preview lets the browser handle the download. */
export async function openReport(url: string): Promise<void> {
  await Linking.openURL(url)
}
