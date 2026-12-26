/** Runs the analyzer's virtual-environment Python, so npm scripts work the same on Windows and Linux. */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { analyzerDir, venvPython } from './python-path.ts'

if (!existsSync(venvPython)) {
  console.error('Analyzer environment missing. Run: npm run setup:python')
  process.exit(1)
}
const result = spawnSync(venvPython, process.argv.slice(2), { cwd: analyzerDir, stdio: 'inherit' })
process.exit(result.status ?? 1)
