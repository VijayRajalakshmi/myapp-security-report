import { toQR } from 'toqr'

const QUIET_ZONE = 3

/** Draws the code for a terminal: each character holds two modules, in fixed colors so dark themes can be scanned. */
export function drawQr(text: string): string {
  const modules = toQR(text)
  const size = Math.sqrt(modules.length)
  const isDark = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && modules[y * size + x] === 1
  const lines: string[] = []
  for (let y = -QUIET_ZONE; y < size + QUIET_ZONE; y += 2) {
    let line = ''
    for (let x = -QUIET_ZONE; x < size + QUIET_ZONE; x++) {
      line += `\x1b[${isDark(x, y) ? '38;5;16' : '38;5;231'};${isDark(x, y + 1) ? '48;5;16' : '48;5;231'}m▀`
    }
    lines.push(`${line}\x1b[0m`)
  }
  return lines.join('\n')
}
