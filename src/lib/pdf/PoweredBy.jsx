import { Text } from '@react-pdf/renderer'

/** The "Powered by Tercero" line every PDF footer uses. Each document passes its own footer text style. */
export function PoweredBy({ style }) {
  return <Text style={style}>Powered by Tercero</Text>
}
